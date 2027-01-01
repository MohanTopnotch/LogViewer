/**
 * Scrubs common secrets, credentials, and PII from log snippets
 * before passing them to a local open-source LLM prompt.
 */

export function redactSensitiveText(input) {
  if (!input) return '';
  return String(input)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\b(password|passwd|pwd|secret|api[_-]?key|token|auth)\s*([:=])\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1$2[REDACTED]')
    .replace(/(jdbc:[^:\s]+:\/\/[^:\s/]+:)([^@\s]+)(@)/gi, '$1[REDACTED]$3')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
}

export function sanitizeEntryForLlm(entry, maxStackChars = 2200) {
  const stackRaw = String(entry?.stackTrace || '');
  const trimmedStack =
    stackRaw.length > maxStackChars
      ? `${stackRaw.slice(0, maxStackChars)}\n... [truncated ${stackRaw.length - maxStackChars} chars]`
      : stackRaw;

  return {
    level: String(entry?.level || 'INFO'),
    time: String(entry?.time || ''),
    logger: String(entry?.logger || ''),
    sourceFile: String(entry?.sourceFile || ''),
    message: redactSensitiveText(entry?.message || ''),
    stackTrace: redactSensitiveText(trimmedStack),
    extra: entry?.extra ? redactSensitiveText(JSON.stringify(entry.extra).slice(0, 1200)) : '',
  };
}

