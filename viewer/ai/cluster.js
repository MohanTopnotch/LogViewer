/**
 * Zero-dependency Drain-style log template normalizer and incident clusterer.
 * Groups repeated ERROR/WARN/diagnostic entries into deduplicated incidents
 * while preserving distinct secondary errors and latest sample details.
 */

function normalizeLevelBucket(level) {
  const up = String(level || 'INFO').trim().toUpperCase();
  if (up === 'ERROR' || up === 'FATAL' || up === 'CRITICAL' || up === 'ERR') return 'error';
  if (up === 'WARN' || up === 'WARNING' || up === 'WRN') return 'warn';
  if (up === 'DEBUG' || up === 'TRACE') return 'debug';
  if (up === 'RAW') return 'raw';
  return 'info';
}

function extractExceptionClass(stackTrace) {
  if (!stackTrace) return '';
  const lines = String(stackTrace).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const causedBy = lines.find((l) => /^Caused by:\s*/i.test(l));
  const target = causedBy ? causedBy.replace(/^Caused by:\s*/i, '') : lines[0] || '';
  const m = target.match(/([A-Za-z_][\w.$\\]*(?:Exception|Error|Throwable|Fault))/);
  if (m) return m[1];
  return target.slice(0, 80);
}

/**
 * Replaces variable tokens (IDs, timestamps, IPs, emails, numbers, hashes)
 * with placeholders so identical failure patterns share one template signature.
 * @param {string} text
 * @returns {string}
 */
export function normalizeTemplateText(text) {
  return String(text || '')
    .trim()
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>')
    .replace(/\b\d{4}[-/]\d{2}[-/]\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g, '<TIME>')
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '<EMAIL>')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '<IP>')
    .replace(/\breq_[0-9a-f]+\b/gi, '<REQ_ID>')
    .replace(/@[0-9a-f]{6,}\b/gi, '@<HASH>')
    .replace(/\b0x[0-9a-f]+\b/gi, '<HEX>')
    .replace(/'[^'\r\n]{1,60}'/g, "'<STR>'")
    .replace(/#\d+\b/g, '#<NUM>')
    .replace(/\b\d+(?:\.\d+)?\b/g, '<NUM>')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildIncidentTitle(entry, template) {
  const combined = `${entry.message || ''}\n${entry.stackTrace || ''}`;

  if (/Cannot create PoolableConnectionFactory/i.test(combined)) {
    return 'DB Pool Failure (Cannot create PoolableConnectionFactory)';
  }
  if (/Communications link failure|SocketTimeoutException/i.test(combined)) {
    return 'MySQL Communications Link / Timeout Failure';
  }
  if (/NullPointerException/i.test(combined)) {
    return 'Java NullPointerException';
  }
  if (/Call to a member function .* on null/i.test(combined)) {
    return 'PHP Null Member Function Call';
  }
  if (/SQLSTATE\[42S22\]|Unknown column/i.test(combined)) {
    return 'Database Schema Error (Unknown Column)';
  }
  if (/SQLSTATE\[23000\]|Duplicate entry/i.test(combined)) {
    return 'Database Integrity / Duplicate Entry Error';
  }
  if (/Undefined array key/i.test(combined)) {
    return 'PHP Undefined Array Key Warning';
  }
  if (/Undefined variable/i.test(combined)) {
    return 'PHP Undefined Variable Warning';
  }
  if (/Maximum execution time/i.test(combined)) {
    return 'PHP Maximum Execution Time Exceeded';
  }
  if (/Page not found|NotFoundException/i.test(combined)) {
    return 'HTTP 404 / Page Not Found';
  }
  if (/UNKNOWN_FACE|FACE_MISMATCH/i.test(combined)) {
    return 'Face Recognition Rejection';
  }
  if (/NO_ACTIVE_PUNCH_IN|DUPLICATE_PUNCH|COOLDOWN_ACTIVE|SHIFT_COMPLETED/i.test(combined)) {
    return 'Attendance Validation Rejection';
  }

  const base = template || entry.message || '(empty message)';
  return base.length > 110 ? `${base.slice(0, 107)}...` : base;
}

function shortTimeDisplay(entry) {
  return entry?.time || '—';
}

/**
 * Clusters log entries into deduplicated incident groups.
 * @param {object[]} entries
 * @param {{ sortBy?: 'count' | 'latest' }} [options]
 */
export function clusterEntries(entries = [], options = {}) {
  const groups = new Map();

  for (const entry of entries) {
    if (!entry) continue;
    const bucket = normalizeLevelBucket(entry.level);
    const loggerNorm = String(entry.logger || '').trim();
    const template = normalizeTemplateText(entry.message || '');
    const exClass = extractExceptionClass(entry.stackTrace);
    const key = `${bucket}|${loggerNorm}|${template}|${exClass}`;

    let group = groups.get(key);
    if (!group) {
      group = {
        id: `cluster-${groups.size + 1}`,
        title: buildIncidentTitle(entry, template),
        level: entry.level || 'INFO',
        levelClass: bucket,
        logger: loggerNorm,
        template,
        exceptionHeadline: exClass,
        count: 0,
        firstSeen: shortTimeDisplay(entry),
        firstSeenMs: entry.timeMs ?? null,
        latestSeen: shortTimeDisplay(entry),
        latestSeenMs: entry.timeMs ?? null,
        sourceFilesSet: new Set(),
        sampleEntry: entry,
      };
      groups.set(key, group);
    }

    group.count++;
    if (entry.sourceFile) {
      group.sourceFilesSet.add(entry.sourceFile);
    }

    const ms = entry.timeMs;
    if (ms !== null && ms !== undefined) {
      if (group.firstSeenMs === null || ms < group.firstSeenMs) {
        group.firstSeenMs = ms;
        group.firstSeen = shortTimeDisplay(entry);
      }
      if (group.latestSeenMs === null || ms > group.latestSeenMs) {
        group.latestSeenMs = ms;
        group.latestSeen = shortTimeDisplay(entry);
        group.sampleEntry = entry;
      }
    } else if (group.count === 1) {
      group.sampleEntry = entry;
    }
  }

  const clusters = Array.from(groups.values()).map((g) => ({
    id: g.id,
    title: g.title,
    level: g.level,
    levelClass: g.levelClass,
    logger: g.logger,
    template: g.template,
    exceptionHeadline: g.exceptionHeadline,
    count: g.count,
    firstSeen: g.firstSeen,
    firstSeenMs: g.firstSeenMs,
    latestSeen: g.latestSeen,
    latestSeenMs: g.latestSeenMs,
    sourceFiles: Array.from(g.sourceFilesSet),
    sampleEntry: g.sampleEntry,
  }));

  clusters.sort((a, b) => {
    if (options.sortBy === 'latest') {
      const diff = (b.latestSeenMs ?? 0) - (a.latestSeenMs ?? 0);
      if (diff !== 0) return diff;
      return b.count - a.count;
    }
    if (b.count !== a.count) return b.count - a.count;
    return (b.latestSeenMs ?? 0) - (a.latestSeenMs ?? 0);
  });

  return {
    scannedEntries: entries.length,
    clusterCount: clusters.length,
    clusters,
  };
}

