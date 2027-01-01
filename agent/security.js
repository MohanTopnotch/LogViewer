import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Custom error with an HTTP status code for security and validation rejections.
 */
export class SecurityError extends Error {
  /**
   * @param {string} message
   * @param {number} statusCode
   * @param {string} code
   */
  constructor(message, statusCode = 403, code = 'FORBIDDEN') {
    super(message);
    this.name = 'SecurityError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Constant-time token comparison using SHA-256 digests so lengths never leak.
 * @param {string} provided
 * @param {string} expected
 * @returns {boolean}
 */
export function verifyToken(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !provided || !expected) {
    return false;
  }
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Extracts API token from Authorization: Bearer <token> or X-API-Key header.
 * @param {import('node:http').IncomingMessage} req
 * @returns {string | null}
 */
export function extractApiToken(req) {
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match) {
      return match[1].trim();
    }
  }
  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey.trim()) {
    return apiKey.trim();
  }
  return null;
}

/**
 * Converts a simple glob pattern (e.g. "*.log*", "*.log*,*.txt*") or "regex:<expr>" to a RegExp.
 * @param {string} pattern
 * @returns {RegExp}
 */
export function compileFilePattern(pattern) {
  const raw = (pattern || '*').trim();
  if (raw.startsWith('regex:')) {
    return new RegExp(raw.slice(6));
  }
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return /^.*$/;
  }
  const regexParts = parts.map((part) =>
    part
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')
  );
  return new RegExp(`^(?:${regexParts.join('|')})$`, 'i');
}

/**
 * Normalizes a path for case-insensitive comparison on Windows, exact on POSIX.
 * @param {string} p
 * @returns {string}
 */
function normalizeForComparison(p) {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

/**
 * Resolves and validates the configured log folder path.
 * Note: rejects if the folder does not exist, is not a directory, or itself is a symlink when disallowRootSymlink is true.
 * @param {string} logDir
 * @returns {string} canonical realpath of logDir
 */
export function resolveConfiguredLogDir(logDir) {
  if (!logDir || typeof logDir !== 'string') {
    throw new SecurityError('Configured logDir is invalid', 500, 'INVALID_CONFIG');
  }
  const resolved = path.resolve(logDir);
  let lstat;
  try {
    lstat = fs.lstatSync(resolved);
  } catch {
    throw new SecurityError(`Configured log folder does not exist: ${resolved}`, 404, 'DIR_NOT_FOUND');
  }
  if (lstat.isSymbolicLink()) {
    throw new SecurityError('Symlinked log folders are not permitted', 403, 'SYMLINK_BLOCKED');
  }
  if (!lstat.isDirectory()) {
    throw new SecurityError('Configured logDir is not a directory', 500, 'NOT_A_DIRECTORY');
  }
  return fs.realpathSync(resolved);
}

/**
 * Validates that a requested filename is a plain filename (no ../, slashes, null bytes, or symlinks)
 * inside the application's configured log folder and matches its filePattern.
 * @param {object} appConfig
 * @param {string} requestedFileName
 * @returns {{ resolvedPath: string, realDir: string, stat: fs.Stats }}
 */
export function resolveSafeLogFile(appConfig, requestedFileName) {
  if (typeof requestedFileName !== 'string' || !requestedFileName) {
    throw new SecurityError('File name is required', 400, 'INVALID_FILENAME');
  }

  let decodedName = requestedFileName;
  try {
    // Detect double-encoded traversal attempts by checking both raw and decoded
    decodedName = decodeURIComponent(requestedFileName);
  } catch {
    throw new SecurityError('Malformed file name encoding', 400, 'INVALID_FILENAME');
  }

  for (const candidate of [requestedFileName, decodedName]) {
    if (
      candidate.includes('\0') ||
      candidate.includes('..') ||
      candidate.includes('/') ||
      candidate.includes('\\') ||
      path.isAbsolute(candidate)
    ) {
      throw new SecurityError('Path traversal and directory separators are blocked', 403, 'PATH_TRAVERSAL_BLOCKED');
    }
  }

  const filePatternRegex = compileFilePattern(appConfig.filePattern);
  if (!filePatternRegex.test(decodedName)) {
    throw new SecurityError(`File "${decodedName}" does not match configured filePattern`, 403, 'FILE_PATTERN_MISMATCH');
  }

  const realDir = resolveConfiguredLogDir(appConfig.logDir);
  const candidatePath = path.join(realDir, decodedName);

  let lstat;
  try {
    lstat = fs.lstatSync(candidatePath);
  } catch {
    throw new SecurityError(`Log file "${decodedName}" not found`, 404, 'FILE_NOT_FOUND');
  }

  if (lstat.isSymbolicLink()) {
    throw new SecurityError('Symbolic links are blocked', 403, 'SYMLINK_BLOCKED');
  }
  if (!lstat.isFile()) {
    throw new SecurityError('Requested path is not a regular file', 403, 'NOT_A_FILE');
  }

  const realFile = fs.realpathSync(candidatePath);
  const normalizedDir = normalizeForComparison(realDir.endsWith(path.sep) ? realDir : realDir + path.sep);
  const normalizedFile = normalizeForComparison(realFile);

  if (!normalizedFile.startsWith(normalizedDir)) {
    throw new SecurityError('Access outside configured log folder is blocked', 403, 'OUTSIDE_LOG_DIR');
  }

  return {
    resolvedPath: realFile,
    realDir,
    stat: lstat,
  };
}

/**
 * Lists safe regular log files inside the configured folder, skipping symlinks and non-matching files.
 * @param {object} appConfig
 * @returns {Array<{ name: string, size: number, lastModified: string, isGzip: boolean, isRotated: boolean }>}
 */
export function listSafeLogFiles(appConfig) {
  const realDir = resolveConfiguredLogDir(appConfig.logDir);
  const filePatternRegex = compileFilePattern(appConfig.filePattern);
  const entries = fs.readdirSync(realDir, { withFileTypes: true });
  const results = [];

  for (const entry of entries) {
    // Strictly skip symlinks and directories
    if (entry.isSymbolicLink() || !entry.isFile()) {
      continue;
    }
    if (!filePatternRegex.test(entry.name)) {
      continue;
    }

    const fullPath = path.join(realDir, entry.name);
    let lstat;
    let realFile;
    try {
      lstat = fs.lstatSync(fullPath);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        continue;
      }
      realFile = fs.realpathSync(fullPath);
      const normalizedDir = normalizeForComparison(realDir.endsWith(path.sep) ? realDir : realDir + path.sep);
      if (!normalizeForComparison(realFile).startsWith(normalizedDir)) {
        continue;
      }
    } catch {
      continue;
    }

    const now = new Date();
    const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const lower = entry.name.toLowerCase();
    const isGzip = lower.endsWith('.gz');
    const hasNumericRotation = /\.\d+(\.gz)?$/i.test(entry.name);
    const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(entry.name);
    const isPastDated = dateMatch ? dateMatch[1] < todayYmd : false;
    const isRotated = isGzip || hasNumericRotation || isPastDated;

    results.push({
      name: entry.name,
      path: realFile,
      size: lstat.size,
      lastModified: lstat.mtime.toISOString(),
      isGzip,
      isRotated,
      fileDate: dateMatch ? dateMatch[1] : null,
    });
  }

  results.sort((a, b) => {
    // Active plain log files first, then rotated plain files, then .gz archives
    const rank = (f) => (f.isGzip ? 2 : f.isRotated ? 1 : 0);
    const rankDiff = rank(a) - rank(b);
    if (rankDiff !== 0) return rankDiff;
    const timeDiff = new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.name.localeCompare(b.name);
  });
  return results;
}

