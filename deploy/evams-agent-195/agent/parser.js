const DEFAULT_REGEX_PATTERN =
  '^(?<time>\\d{4}[-/]\\d{2}[-/]\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,6})?(?:Z|[+-]\\d{2}:?\\d{2})?)\\s+(?<level>[A-Za-z]+)\\s+(?:\\[(?<thread>[^\\]]+)\\]\\s+)?(?<logger>[\\w.$:-]+)\\s*(?:-\\s*)?(?<message>.*)$';

export const FORMAT_PRESETS = {
  json: {
    label: 'JSON Lines (Node.js / Pino / Serilog)',
    format: {
      type: 'json',
    },
  },
  logfmt: {
    label: 'Logfmt Key=Value (Go slog / Ruby / Heroku)',
    format: {
      type: 'logfmt',
    },
  },
  access: {
    label: 'HTTP Access Log (Nginx / Apache)',
    format: {
      type: 'access',
    },
  },
  php: {
    label: 'PHP / Laravel (Monolog)',
    format: {
      type: 'regex',
      pattern:
        '^\\[(?<time>\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,6})?(?:Z|[+-]\\d{2}:?\\d{2})?)\\]\\s+(?<logger>[\\w.-]+)\\.(?<level>[A-Za-z]+):\\s*(?<message>.*)$',
    },
  },
  log4j_bracketed: {
    label: 'Java Log4j Bracketed ([time] [level] [logger])',
    format: {
      type: 'regex',
      pattern:
        '^\\[(?<time>\\d{4}[-/]\\d{2}[-/]\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,6})?(?:Z|\\s?[+-]\\d{2}:?\\d{2})?)\\]\\s+\\[(?<level>TRACE|DEBUG|DBG|INFO|INF|NOTICE|WARN|WARNING|WRN|ERROR|ERR|FATAL|FTL|CRITICAL|CRIT|SEVERE|ALERT|EMERG)\\]\\s+(?:\\[(?<thread>[^\\]]+)\\]\\s+)?\\[(?<logger>[^\\]]+)\\]\\s*(?:-\\s*)?(?<message>.*)$',
    },
  },
  php_block: {
    label: 'PHP / Payroll Block Error Log ([time] [req] [LEVEL])',
    format: {
      type: 'regex',
      pattern:
        '^\\[(?<time>\\d{4}[-/]\\d{2}[-/]\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,6})?(?:Z|\\s?[+-]\\d{2}:?\\d{2})?)\\]\\s+(?:\\[(?<thread>[^\\]]+)\\]\\s+)?\\[(?<level>TRACE|DEBUG|DBG|INFO|INF|NOTICE|WARN|WARNING|WRN|ERROR|ERR|FATAL|FTL|CRITICAL|CRIT|SEVERE|ALERT|EMERG)\\](?:\\s+(?<message>.*))?$',
    },
  },
  nginx: {
    label: 'Nginx Error Log',
    format: {
      type: 'regex',
      pattern:
        '^(?<time>\\d{4}/\\d{2}/\\d{2}\\s+\\d{2}:\\d{2}:\\d{2})\\s+\\[(?<level>[A-Za-z]+)\\]\\s+(?<thread>\\d+#\\d+):\\s+(?<message>.*)$',
    },
  },
  python: {
    label: 'Python (logging / Django / FastAPI)',
    format: {
      type: 'regex',
      pattern:
        '^(?<time>\\d{4}[-/]\\d{2}[-/]\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,6})?)\\s+(?:-\\s+)?(?<logger>[\\w.$:-]+)\\s+-\\s+(?<level>[A-Za-z]+)\\s+-\\s+(?:\\[(?<thread>[^\\]]+)\\]\\s+)?(?<message>.*)$',
    },
  },
  nodejs: {
    label: 'Node.js (Winston / Console)',
    format: {
      type: 'regex',
      pattern:
        '^(?<time>\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,6})?(?:Z|[+-]\\d{2}:?\\d{2})?)\\s+\\[(?<level>[A-Za-z]+)\\]\\s+\\[(?<logger>[^\\]]+)\\]:?\\s+(?<message>.*)$',
    },
  },
  catalina: {
    label: 'Java Tomcat / Catalina (JULI)',
    format: {
      type: 'regex',
      pattern:
        '^(?<time>\\d{2}-[A-Za-z]{3}-\\d{4}\\s+\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,6})?)\\s+(?<level>[A-Za-z]+)\\s+(?:\\[(?<thread>[^\\]]+)\\]\\s+)?(?<logger>[\\w.$:-]+)\\s+(?<message>.*)$',
    },
  },
  dotnet: {
    label: '.NET (Serilog / Bracketed)',
    format: {
      type: 'regex',
      pattern:
        '^(?<time>\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,7})?(?:\\s?[+-]\\d{2}:\\d{2}|Z)?)\\s+\\[(?<level>[A-Za-z]+)\\]\\s+(?:\\((?<thread>[^)]+)\\)\\s+)?(?:(?<logger>[\\w.$:-]+):\\s*)?(?<message>.*)$',
    },
  },
  pipe: {
    label: 'Pipe-Delimited (NLog)',
    format: {
      type: 'regex',
      pattern: '^(?<time>\\d{4}[-/]\\d{2}[-/]\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,7})?)\\|(?<level>[A-Za-z]+)\\|(?<logger>[^|]*)\\|(?<message>.*)$',
    },
  },
  syslog: {
    label: 'Linux Syslog / Systemd / DB',
    format: {
      type: 'regex',
      pattern:
        '^(?<time>[A-Z][a-z]{2}\\s+\\d{1,2}\\s+\\d{2}:\\d{2}:\\d{2})\\s+(?<thread>\\S+)\\s+(?<logger>[^\\[:]+)(?:\\[\\d+\\])?:\\s+(?:(?<level>ERROR|ERR|WARN|WARNING|INFO|DEBUG|FATAL|CRIT|NOTICE|ALERT|EMERG):?\\s+)?(?<message>.*)$',
    },
  },
  java: {
    label: 'Java (Logback / Log4j)',
    format: {
      type: 'regex',
      pattern: DEFAULT_REGEX_PATTERN,
    },
  },
  generic: {
    label: 'Generic Timestamped',
    format: {
      type: 'regex',
      pattern:
        '^(?:\\[)?(?<time>\\d{4}[-/]\\d{2}[-/]\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{1,7})?(?:Z|\\s?[+-]\\d{2}:?\\d{2})?)(?:\\])?\\s+(?:\\[)?(?<level>ERROR|ERR|WARN|WARNING|INFO|INF|DEBUG|DBG|TRACE|TRC|FATAL|FTL|CRITICAL|CRIT|NOTICE)(?:\\])?\\b\\s*(?:[:-]?\\s*)(?<message>.*)$',
    },
  },
};

const DIVIDER_LINE_REGEX = /^[-=*_]{10,}\s*$/;

/**
 * Inspects sample log lines and selects the best matching built-in format preset.
 * @param {string[]} sampleLines
 * @returns {{ preset: string, label: string, format: object }}
 */
export function detectLogFormat(sampleLines) {
  const nonEmpty = (sampleLines || [])
    .map((l) => l.trimEnd())
    .filter((l) => l && !DIVIDER_LINE_REGEX.test(l))
    .slice(0, 60);
  if (nonEmpty.length === 0) {
    return { preset: 'java', ...FORMAT_PRESETS.java };
  }

  let bestPreset = 'java';
  let bestScore = 0;

  for (const [name, def] of Object.entries(FORMAT_PRESETS)) {
    const compiled = compileFormat(def.format);
    let score = 0;
    for (const line of nonEmpty) {
      if (tryParseLine(line, compiled) !== null) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestPreset = name;
    }
  }

  return {
    preset: bestPreset,
    label: FORMAT_PRESETS[bestPreset].label,
    format: FORMAT_PRESETS[bestPreset].format,
  };
}

const DEFAULT_JSON_FIELDS = {
  time: ['timestamp', 'time', 'ts', '@timestamp', '@t', 'date', 'datetime', 'Timestamp'],
  level: ['level', 'severity', 'lvl', 'logLevel', 'log_level', '@l', 'Level'],
  thread: ['thread', 'threadName', 'thread_name', 'ThreadId', 'correlation_id', 'request_id'],
  logger: ['logger', 'loggerName', 'logger_name', 'name', 'component', 'service', 'caller', 'SourceContext', 'category', 'event', 'module', 'source', 'type'],
  message: ['message', 'msg', 'text', 'event', '@m', '@mt', 'Message', 'RenderedMessage'],
  stackTrace: ['stackTrace', 'stack', 'stack_trace', 'exception', 'Exception', '@x', 'traceback'],
};

function inferJsonLevel(obj) {
  const data = obj && typeof obj.data === 'object' && obj.data ? obj.data : obj;
  const candidate = [
    data.decision,
    data.status,
    data.outcome,
    data.result,
    data.error ? 'ERROR' : '',
    data.reason,
  ]
    .filter(Boolean)
    .join(' ')
    .toUpperCase();

  if (/\b(ERROR|FAIL|FAILED|FATAL|EXCEPTION|CRITICAL|CRASH)\b/.test(candidate)) {
    return 'ERROR';
  }
  if (
    /\b(WARN|WARNING|REJECT|REJECTED|DENY|DENIED|DUPLICATE_IGNORED|TIMEOUT|BLOCKED|MISMATCH|UNKNOWN_FACE|COOLDOWN_ACTIVE)\b/.test(
      candidate
    )
  ) {
    return 'WARN';
  }
  return 'INFO';
}

function summarizeJsonMessage(obj, trimmed) {
  const data = obj && typeof obj.data === 'object' && obj.data && !Array.isArray(obj.data) ? obj.data : null;
  const src = data || obj;
  const parts = [];

  const headline = [src.decision || src.status || src.action || src.outcome, src.reason ? `(${src.reason})` : '']
    .filter(Boolean)
    .join(' ');
  if (headline) {
    parts.push(headline);
  } else if (obj.category) {
    parts.push(String(obj.category));
  }

  const summaryKeys = [
    'employee_id',
    'user_id',
    'userId',
    'mode',
    'requested_type',
    'shift_name',
    'confidence',
    'camera_status',
    'daily_record_id',
    'error',
  ];
  for (const k of summaryKeys) {
    if (src[k] !== undefined && src[k] !== null && src[k] !== '') {
      parts.push(`${k}=${src[k]}`);
    }
  }

  if (parts.length > 0) {
    return parts.join(' • ');
  }
  return trimmed;
}

const DEFAULT_STACK_PATTERNS = [
  /^\s+\S/, // indented frame: "    at ...", "\tat ...", "  File ..."
  /^(?:Caused by|Suppressed):\s/,
  /^\.\.\.\s+\d+\s+(?:more|common frames omitted)/,
  /^Traceback \(most recent call last\):/,
  /^--->/,
  /^--- End of inner exception stack trace ---/,
  /^[A-Za-z_][\w.$]*(?:Exception|Error|Throwable|Fault)(?::|\s|$)/,
  /^(?:Error|TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|AggregateError):\s/,
  /^\[stacktrace\]\s*$/i, // PHP / Laravel Monolog stack trace header
  /^\[previous exception\]/i, // PHP / Laravel Monolog chained exception
  /^Stack trace:\s*$/i, // PHP fatal error stack trace header
  /^#\d+\s+/, // PHP / Laravel stack frames: "#0 ...", "#74 {main}"
  /^"\}\s*$/, // Laravel Monolog closing JSON context brace
  /^\*\*\s*(?:BEGIN|END)\s+NESTED\s+EXCEPTION\s*\*\*\s*$/i, // MySQL Connector/J nested exception markers
  /^(?:MESSAGE|STACKTRACE):\s*/, // MySQL Connector/J nested exception fields
  /^Last packet sent to the server was\s+/i, // MySQL Connector/J packet timing trailer
];

/**
 * Compiles an application's log format configuration into reusable matchers.
 * @param {object} formatConfig
 * @returns {object}
 */
export function compileFormat(formatConfig = {}) {
  const stackTraceRegex = formatConfig.stackTracePattern
    ? new RegExp(formatConfig.stackTracePattern)
    : null;

  let effective = formatConfig;
  if ((formatConfig.type || '').toLowerCase() === 'preset' && formatConfig.preset && FORMAT_PRESETS[formatConfig.preset]) {
    effective = FORMAT_PRESETS[formatConfig.preset].format;
  }

  const type = (effective.type || 'regex').toLowerCase();

  if (type === 'json') {
    const fields = {
      time: effective.jsonFields?.time || DEFAULT_JSON_FIELDS.time,
      level: effective.jsonFields?.level || DEFAULT_JSON_FIELDS.level,
      thread: effective.jsonFields?.thread || DEFAULT_JSON_FIELDS.thread,
      logger: effective.jsonFields?.logger || DEFAULT_JSON_FIELDS.logger,
      message: effective.jsonFields?.message || DEFAULT_JSON_FIELDS.message,
      stackTrace: effective.jsonFields?.stackTrace || DEFAULT_JSON_FIELDS.stackTrace,
    };
    return { type: 'json', fields, stackTraceRegex };
  }

  if (type === 'multi') {
    const presetKeys = Array.isArray(formatConfig.presets)
      ? formatConfig.presets.filter((k) => Boolean(FORMAT_PRESETS[k]))
      : Object.keys(FORMAT_PRESETS);
    const matchers = presetKeys.map((k) => compileFormat(FORMAT_PRESETS[k].format));
    return { type: 'multi', matchers, stackTraceRegex };
  }

  if (type === 'logfmt' || type === 'access') {
    return { type, stackTraceRegex };
  }

  const patternStr = effective.pattern || DEFAULT_REGEX_PATTERN;
  const regex = new RegExp(patternStr);
  return {
    type: 'regex',
    regex,
    groups: effective.groups || null,
    stackTraceRegex,
  };
}

const LEVEL_ALIASES = {
  SEVERE: 'ERROR',
  ALERT: 'ERROR',
  EMERG: 'FATAL',
  WARNING: 'WARN',
  WRN: 'WARN',
  ERR: 'ERROR',
  FAIL: 'ERROR',
  CRITICAL: 'FATAL',
  CRIT: 'FATAL',
  FTL: 'FATAL',
  INFORMATION: 'INFO',
  INF: 'INFO',
  CONFIG: 'INFO',
  NOTICE: 'INFO',
  DBUG: 'DEBUG',
  DBG: 'DEBUG',
  FINE: 'DEBUG',
  FINER: 'TRACE',
  FINEST: 'TRACE',
  TRC: 'TRACE',
  VERBOSE: 'TRACE',
  VRB: 'TRACE',
};

/**
 * Normalizes a log level string across Java and .NET logging conventions.
 * @param {string} rawLevel
 * @returns {string}
 */
export function normalizeLevel(rawLevel) {
  if (!rawLevel) return 'INFO';
  const upper = String(rawLevel).trim().toUpperCase();
  return LEVEL_ALIASES[upper] || upper;
}

/**
 * Parses common log timestamps into epoch milliseconds (or null if unparseable).
 * @param {string | number | null | undefined} value
 * @returns {number | null}
 */
export function parseTimestampMs(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Heuristic: seconds vs milliseconds
    return value < 1e12 ? value * 1000 : value;
  }
  const str = String(value).trim();
  if (!str) return null;

  if (/^\d+(?:\.\d+)?$/.test(str)) {
    const num = Number(str);
    return num < 1e12 ? num * 1000 : num;
  }

  // Normalize "17/Dec/2026:10:15:01 +0530", syslog "Dec 17 10:15:01", "DD-MM-YYYY HH:mm:ss", or "2026-12-16 10:00:01,123 +05:30"
  let isoCandidate = str
    .replace(/^(\d{4}-\d{2}-\d{2})$/, '$1T00:00:00')
    .replace(/^(\d{2})[-/](\d{2})[-/](\d{4})(?:[T ](\d{2}:\d{2}:\d{2}.*))?$/, (_, dd, mm, yyyy, rest) =>
      `${yyyy}-${mm}-${dd}T${rest || '00:00:00'}`
    )
    .replace(/^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}:\d{2}:\d{2})/, '$1-$2-$3 $4')
    .replace(/^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})$/, `${new Date().getFullYear()} $1`)
    .replace(/^(\d{4})\/(\d{2})\/(\d{2})/, '$1-$2-$3')
    .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/, '$1T$2')
    .replace(/,(\d{1,6})/, '.$1')
    .replace(/\s+(Z|[+-]\d{2}:?\d{2})$/i, '$1');

  // Trim sub-millisecond digits to 3 digits for JS Date compatibility
  isoCandidate = isoCandidate.replace(/\.(\d{3})\d+/, '.$1');

  const parsed = Date.parse(isoCandidate);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Picks the first present non-empty field value from an object.
 * @param {object} obj
 * @param {string[]} keys
 * @returns {unknown}
 */
function pickField(obj, keys) {
  for (const key of keys) {
    if (key.includes('.')) {
      const parts = key.split('.');
      let cur = obj;
      for (const part of parts) {
        if (cur && typeof cur === 'object' && part in cur) {
          cur = cur[part];
        } else {
          cur = undefined;
          break;
        }
      }
      if (cur !== undefined && cur !== null && cur !== '') return cur;
    } else if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
      return obj[key];
    }
  }
  return undefined;
}

/**
 * Attempts to parse a single log line using the compiled format.
 * Returns null if the line does not match the configured format.
 * @param {string} line
 * @param {object} compiledFormat
 * @param {number} [lineNumber]
 * @returns {object | null}
 */
export function tryParseLine(line, compiledFormat, lineNumber = 0) {
  if (compiledFormat.type === 'multi') {
    for (const matcher of compiledFormat.matchers) {
      const hit = tryParseLine(line, matcher, lineNumber);
      if (hit) return hit;
    }
    return null;
  }

  if (compiledFormat.type === 'json') {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
      return null;
    }
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return null;
    }

    const { fields } = compiledFormat;
    const rawTime = pickField(obj, fields.time);
    const rawLevel = pickField(obj, fields.level);
    const rawThread = pickField(obj, fields.thread);
    const rawLogger = pickField(obj, fields.logger);
    const rawMessage = pickField(obj, fields.message);
    const rawStack = pickField(obj, fields.stackTrace);

    const knownKeys = new Set([
      ...fields.time,
      ...fields.level,
      ...fields.thread,
      ...fields.logger,
      ...fields.message,
      ...fields.stackTrace,
    ]);
    const extra = {};
    for (const [k, v] of Object.entries(obj)) {
      if (!knownKeys.has(k)) {
        extra[k] = v;
      }
    }

    const timeStr = rawTime !== undefined ? String(rawTime) : '';
    const stackStr =
      rawStack !== undefined
        ? typeof rawStack === 'string'
          ? rawStack
          : JSON.stringify(rawStack, null, 2)
        : '';
    const effectiveLevel =
      rawLevel !== undefined ? normalizeLevel(String(rawLevel)) : inferJsonLevel(obj);
    const effectiveMessage =
      rawMessage !== undefined ? String(rawMessage) : summarizeJsonMessage(obj, trimmed);

    return {
      lineNumber,
      time: timeStr,
      timeMs: parseTimestampMs(rawTime),
      level: effectiveLevel,
      thread: rawThread !== undefined ? String(rawThread) : '',
      logger: rawLogger !== undefined ? String(rawLogger) : '',
      message: effectiveMessage,
      stackTrace: stackStr,
      extra: Object.keys(extra).length > 0 ? extra : undefined,
      raw: false,
    };
  }

  if (compiledFormat.type === 'logfmt') {
    const kvRegex = /([A-Za-z_][\w.-]*)=(?:"((?:\\.|[^"\\])*)"|(\S+))/g;
    const obj = {};
    let count = 0;
    let m;
    while ((m = kvRegex.exec(line)) !== null) {
      const val = m[2] !== undefined ? m[2].replace(/\\"/g, '"') : m[3];
      obj[m[1]] = val;
      count++;
    }
    if (count < 2 || (!obj.time && !obj.ts && !obj.level && !obj.lvl && !obj.msg && !obj.message)) {
      return null;
    }
    const timeStr = obj.time || obj.ts || obj.timestamp || '';
    const levelRaw = obj.level || obj.lvl || obj.severity || 'INFO';
    const loggerStr = obj.logger || obj.component || obj.service || obj.source || obj.caller || '';
    const threadStr = obj.thread || obj.goroutine || obj.pid || '';
    const msgStr = obj.msg || obj.message || line;
    const stackStr = obj.err || obj.error || obj.stack || '';
    const known = new Set(['time', 'ts', 'timestamp', 'level', 'lvl', 'severity', 'logger', 'component', 'service', 'source', 'caller', 'thread', 'goroutine', 'pid', 'msg', 'message', 'err', 'error', 'stack']);
    const extra = {};
    for (const [k, v] of Object.entries(obj)) {
      if (!known.has(k)) extra[k] = v;
    }
    return {
      lineNumber,
      time: timeStr,
      timeMs: parseTimestampMs(timeStr),
      level: normalizeLevel(levelRaw),
      thread: threadStr,
      logger: loggerStr,
      message: msgStr,
      stackTrace: stackStr,
      extra: Object.keys(extra).length > 0 ? extra : undefined,
      raw: false,
    };
  }

  if (compiledFormat.type === 'access') {
    const accessRx =
      /^(?<ip>\S+)\s+\S+\s+(?<user>\S+)\s+\[(?<time>[^\]]+)\]\s+"(?<method>[A-Z]+)\s+(?<path>\S+)(?:\s+(?<proto>[^"]+))?"\s+(?<status>\d{3})\s+(?<bytes>\S+)(?:\s+"(?<ref>[^"]*)"\s+"(?<ua>[^"]*)")?/;
    const am = accessRx.exec(line);
    if (!am || !am.groups) {
      return null;
    }
    const { ip, user, time, method, path: reqPath, status, bytes, ua } = am.groups;
    const statusNum = Number(status);
    const level = statusNum >= 500 ? 'ERROR' : statusNum >= 400 ? 'WARN' : 'INFO';
    return {
      lineNumber,
      time,
      timeMs: parseTimestampMs(time),
      level,
      thread: ip,
      logger: `${method} ${status}`,
      message: `${method} ${reqPath} -> HTTP ${status} (${bytes} B)${user && user !== '-' ? ` [user=${user}]` : ''}`,
      stackTrace: ua && ua !== '-' ? `User-Agent: ${ua}` : '',
      raw: false,
    };
  }

  // Regex mode
  const match = compiledFormat.regex.exec(line);
  if (!match) {
    return null;
  }

  const named = match.groups || {};
  const grpMap = compiledFormat.groups || {};

  const getField = (aliases, groupKey) => {
    for (const alias of aliases) {
      if (named[alias] !== undefined) return named[alias];
    }
    if (groupKey && grpMap[groupKey] !== undefined) {
      return match[grpMap[groupKey]];
    }
    return undefined;
  };

  const rawTime = getField(['time', 'timestamp', 'ts', 'date'], 'time');
  const rawLevel = getField(['level', 'severity', 'lvl'], 'level');
  const rawThread = getField(['thread', 'threadName'], 'thread');
  const rawLogger = getField(['logger', 'class', 'component', 'name'], 'logger');
  const rawMessage = getField(['message', 'msg', 'text'], 'message');

  const timeStr = rawTime !== undefined ? String(rawTime).trim() : '';
  const hasMessageGroup =
    'message' in named || 'msg' in named || 'text' in named || grpMap.message !== undefined;

  return {
    lineNumber,
    time: timeStr,
    timeMs: parseTimestampMs(timeStr),
    level: normalizeLevel(rawLevel),
    thread: rawThread !== undefined ? String(rawThread).trim() : '',
    logger: rawLogger !== undefined ? String(rawLogger).trim() : '',
    message: rawMessage !== undefined ? String(rawMessage) : hasMessageGroup ? '' : line,
    stackTrace: '',
    raw: false,
  };
}

/**
 * Checks whether an unmatched line is a stack trace continuation of the previous parsed entry.
 * @param {string} line
 * @param {object | null} previousEntry
 * @param {object} compiledFormat
 * @returns {boolean}
 */
export function isStackTraceLine(line, previousEntry, compiledFormat) {
  if (!previousEntry || previousEntry.raw) {
    return false;
  }
  if (compiledFormat.stackTraceRegex) {
    return compiledFormat.stackTraceRegex.test(line);
  }
  return DEFAULT_STACK_PATTERNS.some((rx) => rx.test(line));
}

const MAX_MULTILINE_CONTINUATION_LINES = 500;

/**
 * Detects whether the current parsed entry has an unclosed multi-line message,
 * parenthesized detail, or Laravel exception JSON payload awaiting continuation lines.
 * @param {object | null} entry
 * @returns {boolean}
 */
function hasOpenMultilineContext(entry) {
  if (!entry || entry.raw) return false;
  const text = entry.stackTrace ? `${entry.message}\n${entry.stackTrace}` : (entry.message || '');

  if (text.includes('{"exception":') && !/"\}\s*$/.test(text)) {
    return true;
  }

  let parens = 0;
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === '(') parens++;
      else if (ch === ')' && parens > 0) parens--;
    }
  }
  return inQuotes || parens > 0;
}

const BLOCK_FIELD_REGEX = /^(Request|Context|Message|Exception|Location|Extra|Stack Trace):\s*(.*)$/i;

function shortenLocationLabel(rawLoc) {
  if (!rawLoc) return '';
  const cleaned = rawLoc.trim();
  const parts = cleaned.split(/[/\\]/);
  return parts[parts.length - 1] || cleaned;
}

/**
 * Applies a structured block-log continuation line (Request/Context/Message/Exception/Location/Extra)
 * to the active parsed entry so block logs show clear Message, Logger, Stack Trace, and Extra JSON.
 */
function applyStructuredBlockLine(entry, line) {
  if (!entry || entry.raw) return false;
  if (/^Stack\s*Trace:\s*$/i.test(line)) {
    entry.stackTrace = entry.stackTrace ? `${entry.stackTrace}\nStack Trace:` : 'Stack Trace:';
    return true;
  }
  const m = line.match(BLOCK_FIELD_REGEX);
  if (!m) return false;

  const key = m[1].toLowerCase();
  const val = (m[2] || '').trim();
  if (!entry.extra) entry.extra = {};

  if (key === 'message') {
    if (entry.message && !entry.extra?.request && !entry.extra?.context) {
      return false;
    }
    entry.message = entry.message ? `${entry.message} ${val}` : val;
  } else if (key === 'request') {
    entry.extra.request = val;
  } else if (key === 'context') {
    entry.extra.context = val;
    const ctrlMatch = val.match(/Controller:\s*([^\s|]+)/i);
    if (ctrlMatch && ctrlMatch[1] && ctrlMatch[1] !== '-' && !entry.logger) {
      entry.logger = ctrlMatch[1];
    }
  } else if (key === 'exception') {
    entry.extra.exception = val;
    entry.stackTrace = entry.stackTrace ? `${val}\n${entry.stackTrace}` : val;
  } else if (key === 'location') {
    entry.extra.location = val;
    if (!entry.logger) {
      entry.logger = shortenLocationLabel(val);
    }
  } else if (key === 'extra') {
    try {
      const parsedExtra = JSON.parse(val);
      if (parsedExtra && typeof parsedExtra === 'object' && !Array.isArray(parsedExtra)) {
        Object.assign(entry.extra, parsedExtra);
        if (!entry.logger && parsedExtra.file) {
          const lineSuffix = parsedExtra.line ? `:${parsedExtra.line}` : '';
          entry.logger = `${shortenLocationLabel(String(parsedExtra.file))}${lineSuffix}`;
        }
      } else {
        entry.extra.details = val;
      }
    } catch {
      entry.extra.details = val;
    }
  }
  return true;
}

/**
 * Parses an ordered list of lines (top-to-bottom) into log entries,
 * joining multi-line stack traces and block metadata to their parent entry.
 * @param {string[]} lines
 * @param {object} compiledFormat
 * @param {number} [startLineNumber=1]
 * @returns {object[]}
 */
export function parseLines(lines, compiledFormat, startLineNumber = 1) {
  const entries = [];
  let current = null;
  let continuationCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === '' || DIVIDER_LINE_REGEX.test(line)) {
      continue;
    }

    const lineNumber = startLineNumber + i;
    const parsed = tryParseLine(line, compiledFormat, lineNumber);

    if (parsed) {
      entries.push(parsed);
      current = parsed;
      continuationCount = 0;
      continue;
    }

    if (applyStructuredBlockLine(current, line)) {
      continuationCount++;
      continue;
    }

    if (
      isStackTraceLine(line, current, compiledFormat) ||
      (continuationCount < MAX_MULTILINE_CONTINUATION_LINES && hasOpenMultilineContext(current))
    ) {
      current.stackTrace = current.stackTrace ? `${current.stackTrace}\n${line}` : line;
      continuationCount++;
      continue;
    }

    const rawEntry = {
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
    entries.push(rawEntry);
    current = rawEntry;
    continuationCount = 0;
  }

  return entries;
}

/**
 * Creates a streaming entry counter that aggregates exact entry counts by normalized level
 * without buffering all entries in memory (supports large files and multi-line stack traces).
 * @param {object} compiledFormat
 * @param {object} [filters]
 */
export function createEntryCounter(compiledFormat, filters = {}) {
  const countFilters = {
    levels: null,
    fromMs: filters.fromMs ?? null,
    toMs: filters.toMs ?? null,
    loggerLower: filters.loggerLower ?? null,
    queryLower: filters.queryLower ?? null,
  };
  const counts = { total: 0, info: 0, error: 0, warn: 0, debug: 0, raw: 0 };
  let current = null;
  let continuationCount = 0;
  let lineNumber = 0;

  function flushCurrent() {
    if (!current) return;
    if (matchesFilters(current, countFilters)) {
      counts.total++;
      if (current.raw) {
        counts.raw++;
      } else {
        const lvl = normalizeLevel(current.level);
        if (lvl === 'ERROR' || lvl === 'FATAL' || lvl === 'CRITICAL') {
          counts.error++;
        } else if (lvl === 'WARN' || lvl === 'WARNING') {
          counts.warn++;
        } else if (lvl === 'DEBUG' || lvl === 'TRACE') {
          counts.debug++;
        } else {
          counts.info++;
        }
      }
    }
    current = null;
    continuationCount = 0;
  }

  return {
    pushLine(line) {
      lineNumber++;
      if (line === '' || DIVIDER_LINE_REGEX.test(line)) return;

      const parsed = tryParseLine(line, compiledFormat, lineNumber);
      if (parsed) {
        flushCurrent();
        current = parsed;
        return;
      }

      if (applyStructuredBlockLine(current, line)) {
        continuationCount++;
        return;
      }

      if (
        isStackTraceLine(line, current, compiledFormat) ||
        (continuationCount < MAX_MULTILINE_CONTINUATION_LINES && hasOpenMultilineContext(current))
      ) {
        current.stackTrace = current.stackTrace ? `${current.stackTrace}\n${line}` : line;
        continuationCount++;
        return;
      }

      flushCurrent();
      current = {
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
    },
    finish() {
      flushCurrent();
      return counts;
    },
  };
}

/**
 * Checks whether an entry matches the given query filters.
 * @param {object} entry
 * @param {object} filters
 * @returns {boolean}
 */
export function matchesFilters(entry, filters = {}) {
  if (filters.levels && filters.levels.size > 0) {
    const entryLevel = normalizeLevel(entry.level);
    if (!filters.levels.has(entryLevel)) {
      return false;
    }
  }

  if (filters.fromMs !== null && filters.fromMs !== undefined) {
    if (entry.timeMs === null || entry.timeMs < filters.fromMs) {
      return false;
    }
  }

  if (filters.toMs !== null && filters.toMs !== undefined) {
    if (entry.timeMs === null || entry.timeMs > filters.toMs) {
      return false;
    }
  }

  if (filters.loggerLower) {
    const logger = (entry.logger || '').toLowerCase();
    if (!logger.includes(filters.loggerLower)) {
      return false;
    }
  }

  if (filters.queryLower) {
    const q = filters.queryLower;
    const haystack = [
      entry.message || '',
      entry.stackTrace || '',
      entry.logger || '',
      entry.thread || '',
      entry.time || '',
      entry.extra ? JSON.stringify(entry.extra) : '',
    ]
      .join('\n')
      .toLowerCase();

    if (!haystack.includes(q)) {
      return false;
    }
  }

  return true;
}

/**
 * Builds a normalized filter object from query parameters.
 * @param {object} params
 * @returns {object}
 */
export function buildFilters({ level, from, to, q, logger } = {}) {
  let levels = null;
  if (level && typeof level === 'string' && level.trim() && level.trim().toUpperCase() !== 'ALL') {
    levels = new Set(
      level
        .split(',')
        .map((s) => normalizeLevel(s))
        .filter(Boolean)
    );
    if (levels.has('ERROR')) {
      levels.add('FATAL');
    }
  }

  const fromMs = from ? parseTimestampMs(from) : null;
  let toMs = null;
  if (to) {
    const trimmedTo = String(to).trim();
    toMs = /^\d{4}-\d{2}-\d{2}$/.test(trimmedTo)
      ? parseTimestampMs(`${trimmedTo}T23:59:59.999`)
      : parseTimestampMs(trimmedTo);
  }
  const loggerLower = logger && typeof logger === 'string' && logger.trim() ? logger.trim().toLowerCase() : null;
  const queryLower = q && typeof q === 'string' && q.trim() ? q.trim().toLowerCase() : null;

  return { levels, fromMs, toMs, loggerLower, queryLower };
}

/**
 * Resolves an optional comma-separated `technologies` query override against known presets.
 * @param {string | null | undefined} technologiesParam
 * @param {object} fallbackFormat
 * @returns {object}
 */
export function resolveTechnologyOverride(technologiesParam, fallbackFormat) {
  if (!technologiesParam || typeof technologiesParam !== 'string') {
    return fallbackFormat;
  }
  const raw = technologiesParam.trim().toLowerCase();
  if (!raw) return fallbackFormat;
  if (raw === 'auto') {
    return {
      type: 'auto',
      stackTracePattern: fallbackFormat?.stackTracePattern || null,
    };
  }
  const keys = raw
    .split(',')
    .map((s) => s.trim())
    .filter((k) => Boolean(FORMAT_PRESETS[k]));
  if (keys.length === 0) {
    return fallbackFormat;
  }
  if (keys.length === 1) {
    return {
      type: 'preset',
      preset: keys[0],
      stackTracePattern: fallbackFormat?.stackTracePattern || null,
    };
  }
  return {
    type: 'multi',
    presets: keys,
    stackTracePattern: fallbackFormat?.stackTracePattern || null,
  };
}

