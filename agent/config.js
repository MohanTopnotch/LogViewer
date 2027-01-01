import fs from 'node:fs';
import path from 'node:path';

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
    this.statusCode = 500;
    this.code = 'CONFIG_ERROR';
  }
}

/**
 * Validates and normalizes an application config entry for the Log Agent.
 * @param {object} rawApp
 * @param {string} baseDir
 * @returns {object}
 */
function normalizeAppConfig(rawApp, baseDir) {
  if (!rawApp || typeof rawApp !== 'object') {
    throw new Error('Application entry must be an object');
  }
  if (!rawApp.id || typeof rawApp.id !== 'string') {
    throw new Error('Application entry requires a string "id"');
  }
  if (!rawApp.logDir || typeof rawApp.logDir !== 'string') {
    throw new Error(`Application "${rawApp.id}" requires a string "logDir"`);
  }

  const resolvedLogDir = path.isAbsolute(rawApp.logDir)
    ? rawApp.logDir
    : path.resolve(baseDir, rawApp.logDir);

  const format = rawApp.format && typeof rawApp.format === 'object' ? rawApp.format : {};
  const formatType = (format.type || 'regex').toLowerCase();
  const allowedTypes = new Set(['regex', 'json', 'auto', 'preset', 'logfmt', 'access']);
  if (!allowedTypes.has(formatType)) {
    throw new Error(`Application "${rawApp.id}" has unsupported format.type "${formatType}"`);
  }

  if (formatType === 'regex' && format.pattern) {
    // Validate regex compiles cleanly at config load time
    new RegExp(format.pattern);
  }
  if (format.stackTracePattern) {
    new RegExp(format.stackTracePattern);
  }

  return {
    id: rawApp.id,
    name: rawApp.name || rawApp.id,
    logDir: resolvedLogDir,
    filePattern: rawApp.filePattern || '*.log*',
    format: {
      type: formatType,
      preset: format.preset || null,
      pattern: format.pattern || null,
      groups: format.groups || null,
      stackTracePattern: format.stackTracePattern || null,
      jsonFields: format.jsonFields || null,
    },
  };
}

/**
 * Loads and validates a Log Agent JSON configuration file.
 * @param {string} configPath
 * @returns {object}
 */
export function loadAgentConfig(configPath) {
  const absPath = path.resolve(configPath);
  const rawText = fs.readFileSync(absPath, 'utf8');
  const parsed = JSON.parse(rawText);
  const baseDir = path.dirname(absPath);

  const apiToken = process.env.AGENT_API_TOKEN || parsed.apiToken;
  if (!apiToken || typeof apiToken !== 'string') {
    throw new Error('Agent config requires "apiToken" (or AGENT_API_TOKEN env var)');
  }

  const appsList = Array.isArray(parsed.apps) ? parsed.apps : [];
  const apps = appsList.map((app) => normalizeAppConfig(app, baseDir));
  const appsById = new Map();
  for (const app of apps) {
    if (appsById.has(app.id)) {
      throw new Error(`Duplicate application id "${app.id}" in agent config`);
    }
    appsById.set(app.id, app);
  }

  return {
    configPath: absPath,
    host: process.env.AGENT_HOST || parsed.host || '127.0.0.1',
    port: Number(process.env.AGENT_PORT || parsed.port || 4101),
    apiToken,
    apps,
    appsById,
  };
}

/**
 * Creates a config store that automatically reloads when the config file changes on disk.
 * @param {string} configPath
 * @returns {{ getConfig: () => object }}
 */
export function createAgentConfigStore(configPath) {
  const absPath = path.resolve(configPath);
  let lastMtimeMs = -1;
  let cachedConfig = null;

  function getConfig() {
    try {
      const stat = fs.statSync(absPath);
      if (!cachedConfig || stat.mtimeMs !== lastMtimeMs) {
        cachedConfig = loadAgentConfig(absPath);
        lastMtimeMs = stat.mtimeMs;
      }
    } catch (err) {
      if (!cachedConfig) {
        throw err;
      }
      const hint = err instanceof SyntaxError ? ' (Tip: escape Windows backslashes as \\\\ in JSON)' : '';
      throw new ConfigError(`Invalid agent configuration in ${path.basename(absPath)}: ${err.message}${hint}`);
    }
    return cachedConfig;
  }

  // Eagerly load on startup so misconfiguration fails fast
  getConfig();
  return { getConfig };
}

