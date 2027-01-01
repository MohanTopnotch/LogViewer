import fs from 'node:fs';
import readline from 'node:readline';
import zlib from 'node:zlib';
import {
  compileFormat,
  createEntryCounter,
  detectLogFormat,
  isStackTraceLine,
  matchesFilters,
  normalizeLevel,
  parseLines,
  tryParseLine,
} from './parser.js';

/**
 * Resolves format.type === 'auto' by inspecting the first ~60 non-empty lines of the file.
 */
async function resolveEffectiveFormat(filePath, formatConfig) {
  if (!formatConfig || (formatConfig.type || '').toLowerCase() !== 'auto') {
    return formatConfig;
  }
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
  const detected = detectLogFormat(lines);
  return {
    ...detected.format,
    stackTracePattern: formatConfig.stackTracePattern || undefined,
  };
}

const DEFAULT_CHUNK_SIZE = 64 * 1024; // 64 KB chunks when reading from end
const MAX_PENDING_LINES = 5000;

/**
 * Splits a Buffer of complete lines on '\n', stripping optional '\r', and decodes UTF-8.
 * @param {Buffer} buf
 * @returns {string[]}
 */
function splitBufferLines(buf) {
  if (!buf || buf.length === 0) return [];
  const lines = [];
  let start = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0a) {
      let end = i;
      if (end > start && buf[end - 1] === 0x0d) {
        end--;
      }
      lines.push(buf.subarray(start, end).toString('utf8'));
      start = i + 1;
    }
  }
  if (start < buf.length) {
    let end = buf.length;
    if (end > start && buf[end - 1] === 0x0d) {
      end--;
    }
    lines.push(buf.subarray(start, end).toString('utf8'));
  }
  return lines;
}

/**
 * Reads a plain text log file from the end in reverse chunks, returning newest matching entries first.
 * Stops reading as soon as (offset + pageSize + 1) matching entries are found.
 *
 * @param {string} filePath
 * @param {object} formatConfig
 * @param {object} filters
 * @param {{ page?: number, pageSize?: number, chunkSize?: number }} [options]
 * @returns {Promise<{ entries: object[], hasMore: boolean, fileSize: number, bytesScanned: number }>}
 */
export async function readPlainFileReverse(filePath, formatConfig, filters, options = {}) {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(500, Math.max(1, Number(options.pageSize) || 100));
  const chunkSize = options.chunkSize || DEFAULT_CHUNK_SIZE;
  const offset = (page - 1) * pageSize;
  const needed = offset + pageSize + 1;

  const compiled = compileFormat(formatConfig);
  const fh = await fs.promises.open(filePath, 'r');

  try {
    const stat = await fh.stat();
    const fileSize = stat.size;
    if (fileSize === 0) {
      return { entries: [], hasMore: false, fileSize: 0, bytesScanned: 0 };
    }

    let pos = fileSize;
    let bytesScanned = 0;
    let trailingBuf = Buffer.alloc(0);
    let pendingTopLines = [];
    const matchedEntries = [];
    let chunkIndex = 0;

    while (pos > 0 && matchedEntries.length < needed) {
      const readLen = Math.min(chunkSize, pos);
      const readStart = pos - readLen;
      const readBuf = Buffer.allocUnsafe(readLen);
      const { bytesRead } = await fh.read(readBuf, 0, readLen, readStart);
      pos = readStart;
      bytesScanned += bytesRead;
      chunkIndex++;

      const combined = trailingBuf.length > 0 ? Buffer.concat([readBuf.subarray(0, bytesRead), trailingBuf]) : readBuf.subarray(0, bytesRead);

      let completeBuf;
      if (pos > 0) {
        const firstNewline = combined.indexOf(0x0a);
        if (firstNewline === -1) {
          // Entire chunk has no newline; carry it all backward to prepend to earlier bytes
          trailingBuf = combined;
          continue;
        }
        trailingBuf = combined.subarray(0, firstNewline);
        completeBuf = combined.subarray(firstNewline + 1);
      } else {
        trailingBuf = Buffer.alloc(0);
        completeBuf = combined;
      }

      const chunkLines = splitBufferLines(completeBuf);
      const lines = pendingTopLines.length > 0 ? chunkLines.concat(pendingTopLines) : chunkLines;

      if (lines.length === 0) {
        pendingTopLines = [];
        continue;
      }

      let flushStartIdx = 0;
      if (pos > 0) {
        // Find the earliest line that begins a formatted entry so stack traces above it stay attached to earlier chunks
        const firstHeaderIdx = lines.findIndex((line) => line !== '' && tryParseLine(line, compiled) !== null);
        if (firstHeaderIdx === -1) {
          if (lines.length < MAX_PENDING_LINES) {
            pendingTopLines = lines;
            continue;
          }
          flushStartIdx = 0;
        } else {
          flushStartIdx = firstHeaderIdx;
        }
      }

      pendingTopLines = lines.slice(0, flushStartIdx);
      const readyLines = lines.slice(flushStartIdx);

      const parsedEntries = parseLines(readyLines, compiled, 1);
      for (let i = parsedEntries.length - 1; i >= 0; i--) {
        const entry = parsedEntries[i];
        entry.id = `c${chunkIndex}-${i}-${entry.lineNumber}`;
        if (matchesFilters(entry, filters)) {
          matchedEntries.push(entry);
          if (matchedEntries.length >= needed) {
            break;
          }
        }
      }
    }

    // If we exited the loop at pos === 0 with leftover pendingTopLines (not yet flushed)
    if (pos === 0 && pendingTopLines.length > 0 && matchedEntries.length < needed) {
      const parsedEntries = parseLines(pendingTopLines, compiled, 1);
      for (let i = parsedEntries.length - 1; i >= 0; i--) {
        const entry = parsedEntries[i];
        entry.id = `head-${i}-${entry.lineNumber}`;
        if (matchesFilters(entry, filters)) {
          matchedEntries.push(entry);
          if (matchedEntries.length >= needed) {
            break;
          }
        }
      }
    }

    const pageEntries = matchedEntries.slice(offset, offset + pageSize);
    const hasMore = matchedEntries.length > offset + pageSize;

    return {
      entries: pageEntries,
      hasMore,
      fileSize,
      bytesScanned,
    };
  } finally {
    await fh.close();
  }
}

/**
 * Streams and parses a .gz compressed log file, keeping only the tail window needed
 * for the requested page (newest entries first).
 *
 * @param {string} filePath
 * @param {object} formatConfig
 * @param {object} filters
 * @param {{ page?: number, pageSize?: number }} [options]
 * @returns {Promise<{ entries: object[], hasMore: boolean, fileSize: number, bytesScanned: number }>}
 */
export async function readGzipFileEntries(filePath, formatConfig, filters, options = {}) {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(500, Math.max(1, Number(options.pageSize) || 100));
  const offset = (page - 1) * pageSize;
  const keepCount = offset + pageSize + 1;

  const stat = await fs.promises.stat(filePath);
  const compiled = compileFormat(formatConfig);

  const fileStream = fs.createReadStream(filePath);
  const gunzip = zlib.createGunzip();
  const rl = readline.createInterface({
    input: fileStream.pipe(gunzip),
    crlfDelay: Infinity,
  });

  // Ring-style bounded tail buffer of matching entries (oldest->newest in buffer, reversed at end)
  const tailBuffer = [];
  let current = null;
  let lineNumber = 0;

  const flushCurrent = () => {
    if (!current) return;
    if (matchesFilters(current, filters)) {
      tailBuffer.push(current);
      if (tailBuffer.length > keepCount) {
        tailBuffer.shift();
      }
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
        parsed.id = `gz-${lineNumber}`;
        current = parsed;
        continue;
      }

      if (isStackTraceLine(line, current, compiled)) {
        current.stackTrace = current.stackTrace ? `${current.stackTrace}\n${line}` : line;
        continue;
      }

      flushCurrent();
      current = {
        id: `gz-${lineNumber}`,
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
    gunzip.destroy();
    fileStream.destroy();
  }

  const newestFirst = tailBuffer.slice().reverse();
  const pageEntries = newestFirst.slice(offset, offset + pageSize);
  const hasMore = newestFirst.length > offset + pageSize;

  return {
    entries: pageEntries,
    hasMore,
    fileSize: stat.size,
    bytesScanned: stat.size,
  };
}

/**
 * Unified entry reader that dispatches to reverse chunk reader (plain files) or gzip stream reader (.gz files).
 */
export async function readLogEntries(filePath, formatConfig, filters, options = {}) {
  const effectiveFormat = await resolveEffectiveFormat(filePath, formatConfig);
  if (filePath.toLowerCase().endsWith('.gz')) {
    return readGzipFileEntries(filePath, effectiveFormat, filters, options);
  }
  return readPlainFileReverse(filePath, effectiveFormat, filters, options);
}

function selectMergedCandidates(files, filters = {}, options = {}) {
  const includeGz = Boolean(options.includeGz) || (filters.fromMs !== null && filters.fromMs !== undefined);
  const maxFiles = Math.max(1, Number(options.maxFiles) || 25);

  const candidates = files.filter((f) => {
    if (f.isGzip && !includeGz) return false;
    if (f.fileDate) {
      const dayStartMs = new Date(`${f.fileDate}T00:00:00`).getTime();
      const dayEndMs = new Date(`${f.fileDate}T23:59:59.999`).getTime();
      if (Number.isFinite(dayEndMs) && filters.fromMs !== null && filters.fromMs !== undefined && dayEndMs < filters.fromMs) {
        return false;
      }
      if (Number.isFinite(dayStartMs) && filters.toMs !== null && filters.toMs !== undefined && dayStartMs > filters.toMs) {
        return false;
      }
    }
    if (filters.fromMs !== null && filters.fromMs !== undefined) {
      const mtimeMs = new Date(f.lastModified).getTime();
      if (Number.isFinite(mtimeMs) && mtimeMs + 60_000 < filters.fromMs) {
        return false;
      }
    }
    return true;
  });

  return { candidates, toScan: candidates.slice(0, maxFiles) };
}

/**
 * Reads and merges log entries across multiple log files (newest entries first).
 * Skips files older than `filters.fromMs` when a start time is provided.
 *
 * @param {Array<{ name: string, path: string, size: number, lastModified: string, isGzip: boolean }>} files
 * @param {object} formatConfig
 * @param {object} filters
 * @param {{ page?: number, pageSize?: number, includeGz?: boolean, maxFiles?: number }} [options]
 */
export async function readMergedLogEntries(files, formatConfig, filters = {}, options = {}) {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(500, Math.max(1, Number(options.pageSize) || 100));
  const offset = (page - 1) * pageSize;
  const needed = offset + pageSize + 1;

  const { candidates, toScan } = selectMergedCandidates(files, filters, options);
  const collected = [];
  let totalSize = 0;
  let hasMoreInAnyFile = candidates.length > toScan.length;

  for (const file of toScan) {
    totalSize += file.size || 0;
    const res = await readLogEntries(file.path, formatConfig, filters, {
      page: 1,
      pageSize: needed,
    });
    if (res.hasMore) {
      hasMoreInAnyFile = true;
    }
    for (const entry of res.entries) {
      collected.push({
        ...entry,
        id: `${file.name}:${entry.id}`,
        sourceFile: file.name,
      });
    }
  }

  // Sort merged entries by timestamp descending (newest first); preserve scan order when timeMs is missing
  collected.sort((a, b) => {
    const aMs = a.timeMs;
    const bMs = b.timeMs;
    if (aMs !== null && bMs !== null) {
      return bMs - aMs;
    }
    if (bMs !== null) return 1;
    if (aMs !== null) return -1;
    return 0;
  });

  const pageEntries = collected.slice(offset, offset + pageSize);
  const hasMore = collected.length > offset + pageSize || hasMoreInAnyFile;

  return {
    entries: pageEntries,
    hasMore,
    totalSize,
    filesScanned: toScan.length,
    totalCandidateFiles: candidates.length,
  };
}

const SUMMARY_CACHE_MAX = 64;
const summaryCache = new Map();

/**
 * Streams a plain or .gz log file to compute exact entry counts per level.
 * Results are cached by path, file size, mtime, format, and active filters.
 */
export async function summarizeLogCounts(filePath, formatConfig, filters = {}) {
  const stat = await fs.promises.stat(filePath);
  if (stat.size === 0) {
    return { total: 0, info: 0, error: 0, warn: 0, debug: 0, raw: 0 };
  }

  const cacheKey = JSON.stringify([
    filePath,
    stat.size,
    stat.mtimeMs,
    formatConfig?.type || '',
    formatConfig?.preset || '',
    formatConfig?.pattern || '',
    filters.fromMs ?? null,
    filters.toMs ?? null,
    filters.loggerLower ?? null,
    filters.queryLower ?? null,
  ]);

  if (summaryCache.has(cacheKey)) {
    return { ...summaryCache.get(cacheKey) };
  }

  const effectiveFormat = await resolveEffectiveFormat(filePath, formatConfig);
  const compiled = compileFormat(effectiveFormat);
  const counter = createEntryCounter(compiled, filters);

  const isGz = filePath.toLowerCase().endsWith('.gz');
  const fileStream = fs.createReadStream(filePath);
  const input = isGz ? fileStream.pipe(zlib.createGunzip()) : fileStream;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  try {
    for await (const line of rl) {
      counter.pushLine(line);
    }
  } finally {
    rl.close();
    input.destroy();
    fileStream.destroy();
  }

  const counts = counter.finish();
  if (summaryCache.size >= SUMMARY_CACHE_MAX) {
    const oldestKey = summaryCache.keys().next().value;
    summaryCache.delete(oldestKey);
  }
  summaryCache.set(cacheKey, counts);
  return { ...counts };
}

/**
 * Aggregates exact entry counts across candidate log files matching the merged scope.
 */
export async function summarizeMergedLogCounts(files, formatConfig, filters = {}, options = {}) {
  const { candidates, toScan } = selectMergedCandidates(files, filters, options);
  const totals = {
    total: 0,
    info: 0,
    error: 0,
    warn: 0,
    debug: 0,
    raw: 0,
    filesScanned: toScan.length,
    totalCandidateFiles: candidates.length,
  };

  for (const file of toScan) {
    const c = await summarizeLogCounts(file.path, formatConfig, filters);
    totals.total += c.total;
    totals.info += c.info;
    totals.error += c.error;
    totals.warn += c.warn;
    totals.debug += c.debug;
    totals.raw += c.raw;
  }

  return totals;
}

/**
 * Reads newly appended entries from a plain log file since `afterOffset`.
 * If `afterOffset` is null/undefined, returns the current EOF offset with no entries.
 * If the file shrunk (truncated/rotated), sets `reset: true` and reads from 0.
 *
 * @param {string} filePath
 * @param {object} formatConfig
 * @param {number | null | undefined} afterOffset
 * @param {object} [filters]
 * @returns {Promise<{ entries: object[], offset: number, fileSize: number, reset: boolean }>}
 */
export async function tailLogFile(filePath, formatConfig, afterOffset, filters = {}) {
  if (filePath.toLowerCase().endsWith('.gz')) {
    const stat = await fs.promises.stat(filePath);
    return {
      entries: [],
      offset: stat.size,
      fileSize: stat.size,
      reset: false,
      note: 'Live tail is not applicable to compressed .gz archives',
    };
  }

  const fh = await fs.promises.open(filePath, 'r');
  try {
    const stat = await fh.stat();
    const fileSize = stat.size;

    if (afterOffset === null || afterOffset === undefined || Number.isNaN(Number(afterOffset))) {
      return { entries: [], offset: fileSize, fileSize, reset: false };
    }

    let startOffset = Math.max(0, Number(afterOffset));
    let reset = false;
    if (fileSize < startOffset) {
      // File was truncated or rotated
      startOffset = 0;
      reset = true;
    }

    if (fileSize === startOffset) {
      return { entries: [], offset: fileSize, fileSize, reset };
    }

    // Cap single tail read at 2MB for safety
    const maxTailRead = 2 * 1024 * 1024;
    const toRead = Math.min(fileSize - startOffset, maxTailRead);
    const buf = Buffer.allocUnsafe(toRead);
    const { bytesRead } = await fh.read(buf, 0, toRead, startOffset);
    const slice = buf.subarray(0, bytesRead);

    // Only parse complete lines ending with '\n' so partially-written lines aren't split
    const lastNewline = slice.lastIndexOf(0x0a);
    if (lastNewline === -1) {
      return { entries: [], offset: startOffset, fileSize, reset };
    }

    const completeSlice = slice.subarray(0, lastNewline + 1);
    const newOffset = startOffset + completeSlice.length;
    const lines = splitBufferLines(completeSlice);

    const effectiveFormat = await resolveEffectiveFormat(filePath, formatConfig);
    const compiled = compileFormat(effectiveFormat);
    const parsed = parseLines(lines, compiled, 1);
    const filtered = parsed
      .map((entry, idx) => ({
        ...entry,
        id: `tail-${startOffset}-${idx}`,
        level: normalizeLevel(entry.level),
      }))
      .filter((entry) => matchesFilters(entry, filters))
      .reverse(); // newest first

    return {
      entries: filtered,
      offset: newOffset,
      fileSize,
      reset,
    };
  } finally {
    await fh.close();
  }
}

