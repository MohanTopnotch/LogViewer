import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import {
  FORMAT_PRESETS,
  buildFilters,
  compileFormat,
  detectLogFormat,
  isStackTraceLine,
  normalizeLevel,
  tryParseLine,
} from '../agent/parser.js';
import { readLogEntries } from '../agent/reader.js';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const VALID_ID_RE = /^[a-f0-9]{16}$/;

/**
 * Reads up to ~60 sample lines from a plain or .gz log file for format auto-detection.
 * @param {string} filePath
 * @returns {Promise<string[]>}
 */
async function readSampleLines(filePath) {
  const isGz = filePath.toLowerCase().endsWith('.gz');
  const lines = [];
  const fileStream = fs.createReadStream(filePath);
  const input = isGz ? fileStream.pipe(zlib.createGunzip()) : fileStream;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  try {
    for await (const line of rl) {
      if (line.trim()) {
        lines.push(line);
        if (lines.length >= 60) break;
      }
    }
  } finally {
    rl.close();
    input.destroy();
    fileStream.destroy();
  }
  return lines;
}

/**
 * Extracts a concise human-friendly root-cause / exception line from a stack trace.
 * @param {string} stackTrace
 * @returns {string}
 */
export function extractExceptionHeadline(stackTrace) {
  if (!stackTrace) return '';
  const lines = stackTrace
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const causedBy = lines.find((l) => l.startsWith('Caused by:') || l.startsWith('--->'));
  if (causedBy && causedBy !== lines[0]) {
    return `${lines[0]} (${causedBy})`;
  }
  return lines[0];
}

/**
 * Streams a file once to compute level counts and collect the newest error entries cleanly.
 * @param {string} filePath
 * @param {object} formatConfig
 * @param {number} [maxErrors=25]
 * @returns {Promise<{ summary: object, recentErrors: object[] }>}
 */
export async function analyzeLogFile(filePath, formatConfig, maxErrors = 25) {
  const isGz = filePath.toLowerCase().endsWith('.gz');
  const compiled = compileFormat(formatConfig);
  const fileStream = fs.createReadStream(filePath);
  const input = isGz ? fileStream.pipe(zlib.createGunzip()) : fileStream;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  const summary = {
    totalEntries: 0,
    errorCount: 0,
    warnCount: 0,
    infoCount: 0,
    debugCount: 0,
    rawCount: 0,
  };
  const errorTail = [];
  let current = null;
  let lineNumber = 0;

  const flushCurrent = () => {
    if (!current) return;
    summary.totalEntries++;
    const lvl = normalizeLevel(current.level);
    if (current.raw || lvl === 'RAW') {
      summary.rawCount++;
    } else if (lvl === 'ERROR' || lvl === 'FATAL') {
      summary.errorCount++;
      errorTail.push({
        ...current,
        exceptionHeadline: extractExceptionHeadline(current.stackTrace),
      });
      if (errorTail.length > maxErrors) {
        errorTail.shift();
      }
    } else if (lvl === 'WARN') {
      summary.warnCount++;
    } else if (lvl === 'DEBUG' || lvl === 'TRACE') {
      summary.debugCount++;
    } else {
      summary.infoCount++;
    }
    current = null;
  };

  try {
    for await (const line of rl) {
      lineNumber++;
      if (line === '') continue;

      const parsed = tryParseLine(line, compiled, lineNumber);
      if (parsed) {
        flushCurrent();
        parsed.id = `up-${lineNumber}`;
        current = parsed;
        continue;
      }

      if (isStackTraceLine(line, current, compiled)) {
        current.stackTrace = current.stackTrace ? `${current.stackTrace}\n${line}` : line;
        continue;
      }

      flushCurrent();
      current = {
        id: `up-${lineNumber}`,
        lineNumber,
        time: '',
        timeMs: null,
        level: 'RAW',
        thread: '',
        logger: '',
        message: line,
        stackTrace: '',
        raw: true,
      };
    }
    flushCurrent();
  } finally {
    rl.close();
    input.destroy();
    fileStream.destroy();
  }

  return {
    summary,
    recentErrors: errorTail.reverse(),
  };
}

/**
 * Resolves format config from user-selected preset ('auto', 'dotnet', 'java', 'pipe', 'json', 'custom').
 */
async function resolveFormatSelection(filePath, formatPreset = 'auto', customPattern = '') {
  const mode = (formatPreset || 'auto').toLowerCase();

  if (mode === 'custom') {
    if (!customPattern || typeof customPattern !== 'string') {
      throw new Error('Custom format requires a valid regex pattern.');
    }
    // Validate regex compiles
    new RegExp(customPattern);
    return {
      preset: 'custom',
      label: 'Custom Regex',
      format: { type: 'regex', pattern: customPattern },
    };
  }

  if (mode !== 'auto' && FORMAT_PRESETS[mode]) {
    return {
      preset: mode,
      label: FORMAT_PRESETS[mode].label,
      format: FORMAT_PRESETS[mode].format,
    };
  }

  const sampleLines = await readSampleLines(filePath);
  return detectLogFormat(sampleLines);
}

/**
 * Ensures uploads directory exists.
 */
function ensureUploadsDir(uploadsDir) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

/**
 * Validates uploadId and loads metadata + disk file path.
 */
export function getUploadRecord(uploadsDir, uploadId) {
  if (!uploadId || !VALID_ID_RE.test(uploadId)) {
    return null;
  }
  const metaPath = path.join(uploadsDir, `${uploadId}.meta.json`);
  if (!fs.existsSync(metaPath)) {
    return null;
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const filePath = path.join(uploadsDir, meta.storedName);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return { meta, filePath, metaPath };
}

/**
 * Saves an uploaded log buffer, detects/compiles its format, and analyzes errors & summary.
 */
export async function saveUploadedLog(uploadsDir, { fileName, buffer, formatPreset = 'auto', customPattern = '', uploadedBy = '' }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error(`Uploaded file exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB limit.`);
  }

  ensureUploadsDir(uploadsDir);

  const safeBaseName = path.basename(String(fileName || 'uploaded.log')).replace(/[\0\r\n"\\]/g, '_') || 'uploaded.log';
  const isGzip = safeBaseName.toLowerCase().endsWith('.gz');
  const id = crypto.randomBytes(8).toString('hex');
  const storedName = `${id}${isGzip ? '.log.gz' : '.log'}`;
  const filePath = path.join(uploadsDir, storedName);
  const metaPath = path.join(uploadsDir, `${id}.meta.json`);

  fs.writeFileSync(filePath, buffer);

  try {
    const resolvedFormat = await resolveFormatSelection(filePath, formatPreset, customPattern);
    const analysis = await analyzeLogFile(filePath, resolvedFormat.format);

    const meta = {
      id,
      fileName: safeBaseName,
      storedName,
      size: buffer.length,
      isGzip,
      uploadedAt: new Date().toISOString(),
      uploadedBy,
      formatPreset: resolvedFormat.preset,
      formatLabel: resolvedFormat.label,
      format: resolvedFormat.format,
      summary: analysis.summary,
      recentErrors: analysis.recentErrors,
    };

    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
    return meta;
  } catch (err) {
    fs.rmSync(filePath, { force: true });
    fs.rmSync(metaPath, { force: true });
    throw err;
  }
}

/**
 * Lists all uploaded log metadata sorted newest first.
 */
export function listUploadedLogs(uploadsDir) {
  if (!fs.existsSync(uploadsDir)) return [];
  const files = fs.readdirSync(uploadsDir);
  const items = [];
  for (const name of files) {
    if (!name.endsWith('.meta.json')) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(uploadsDir, name), 'utf8'));
      items.push({
        id: meta.id,
        fileName: meta.fileName,
        size: meta.size,
        isGzip: Boolean(meta.isGzip),
        uploadedAt: meta.uploadedAt,
        uploadedBy: meta.uploadedBy,
        formatPreset: meta.formatPreset,
        formatLabel: meta.formatLabel,
        summary: meta.summary,
      });
    } catch {
      // skip corrupt meta file
    }
  }
  items.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  return items;
}

/**
 * Reads filtered & paged entries from an uploaded log file using the shared Log Agent reader.
 */
export async function readUploadedEntries(uploadsDir, uploadId, query = {}) {
  const record = getUploadRecord(uploadsDir, uploadId);
  if (!record) return null;

  const { meta, filePath } = record;
  const filters = buildFilters({
    level: query.level,
    from: query.from,
    to: query.to,
    logger: query.logger,
    q: query.q,
  });

  const page = Math.max(1, Number.parseInt(query.page || '1', 10) || 1);
  const pageSize = Math.min(500, Math.max(1, Number.parseInt(query.pageSize || '100', 10) || 100));
  const result = await readLogEntries(filePath, meta.format, filters, { page, pageSize });

  return {
    uploadId: meta.id,
    fileName: meta.fileName,
    fileSize: result.fileSize,
    lastModified: meta.uploadedAt,
    formatPreset: meta.formatPreset,
    formatLabel: meta.formatLabel,
    summary: meta.summary,
    recentErrors: meta.recentErrors || [],
    page,
    pageSize,
    hasMore: result.hasMore,
    totalReturned: result.entries.length,
    entries: result.entries,
  };
}

/**
 * Deletes an uploaded log file and its metadata.
 */
export function deleteUploadedLog(uploadsDir, uploadId) {
  const record = getUploadRecord(uploadsDir, uploadId);
  if (!record) return false;
  fs.rmSync(record.filePath, { force: true });
  fs.rmSync(record.metaPath, { force: true });
  return true;
}

