import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Checks whether an agentUrl points to the current host machine.
 * @param {string} agentUrl
 * @returns {boolean}
 */
function isLocalAgentUrl(agentUrl) {
  try {
    const u = new URL(agentUrl);
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return true;
    }
    const ifaces = os.networkInterfaces();
    for (const addrs of Object.values(ifaces)) {
      for (const addr of addrs || []) {
        if (addr.address.toLowerCase() === host) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Normalizes a Log Viewer application entry.
 * @param {object} rawApp
 * @returns {object}
 */
function normalizeViewerApp(rawApp, baseDir) {
  if (!rawApp || typeof rawApp !== 'object') {
    throw new Error('Viewer application entry must be an object');
  }
  if (!rawApp.id || typeof rawApp.id !== 'string') {
    throw new Error('Viewer application entry requires a string "id"');
  }
  if (!rawApp.agentUrl || typeof rawApp.agentUrl !== 'string') {
    throw new Error(`Viewer application "${rawApp.id}" requires "agentUrl"`);
  }
  if (!rawApp.apiToken || typeof rawApp.apiToken !== 'string') {
    throw new Error(`Viewer application "${rawApp.id}" requires "apiToken"`);
  }

  // Strip trailing slash from agentUrl
  const agentUrl = rawApp.agentUrl.replace(/\/+$/, '');
  const agentConfigPath = rawApp.agentConfigPath
    ? path.isAbsolute(rawApp.agentConfigPath)
      ? rawApp.agentConfigPath
      : path.resolve(baseDir, rawApp.agentConfigPath)
    : null;

  return {
    id: rawApp.id,
    name: rawApp.name || rawApp.id,
    description: rawApp.description || '',
    agentUrl,
    agentAppId: rawApp.agentAppId || rawApp.id,
    apiToken: rawApp.apiToken,
    agentConfigPath,
  };
}

/**
 * Loads and validates a Log Viewer JSON configuration file.
 * @param {string} configPath
 * @returns {object}
 */
export function loadViewerConfig(configPath) {
  const absPath = path.resolve(configPath);
  const rawText = fs.readFileSync(absPath, 'utf8');
  const parsed = JSON.parse(rawText);

  const users = Array.isArray(parsed.users) ? parsed.users : [];
  if (users.length === 0) {
    throw new Error('Viewer config requires at least one configured user in "users"');
  }

  const usersByUsername = new Map();
  for (const u of users) {
    if (!u.username || (!u.password && !u.passwordHash)) {
      throw new Error('Each configured user requires "username" and "password" (or "passwordHash")');
    }
    usersByUsername.set(u.username, {
      username: u.username,
      displayName: u.displayName || u.username,
      role: u.role || 'viewer',
      password: u.password || null,
      passwordHash: u.passwordHash || null,
    });
  }

  const baseDir = path.dirname(absPath);
  const rawApps = Array.isArray(parsed.applications) ? parsed.applications : [];
  const applications = rawApps.map((app) => normalizeViewerApp(app, baseDir));
  const appsById = new Map();
  for (const app of applications) {
    if (appsById.has(app.id)) {
      throw new Error(`Duplicate application id "${app.id}" in viewer config`);
    }
    appsById.set(app.id, app);
  }

  const sessionSecret =
    process.env.VIEWER_SESSION_SECRET ||
    parsed.sessionSecret ||
    crypto.randomBytes(32).toString('hex');

  const uploadsDir = parsed.uploadsDir
    ? path.isAbsolute(parsed.uploadsDir)
      ? parsed.uploadsDir
      : path.resolve(path.dirname(absPath), parsed.uploadsDir)
    : path.join(path.dirname(absPath), 'uploads');

  const rawAi = parsed.ai && typeof parsed.ai === 'object' ? parsed.ai : {};
  const ai = {
    enabled: rawAi.enabled !== undefined ? Boolean(rawAi.enabled) : true,
    provider: process.env.VIEWER_LLM_PROVIDER || rawAi.provider || 'ollama',
    baseUrl: (process.env.VIEWER_LLM_URL || rawAi.baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    model: process.env.VIEWER_LLM_MODEL || rawAi.model || 'qwen2.5-coder:7b',
    timeoutMs: Number(rawAi.timeoutMs || 90000),
    redactPii: rawAi.redactPii !== undefined ? Boolean(rawAi.redactPii) : true,
    cacheTtlSeconds: Number(rawAi.cacheTtlSeconds || 3600),
  };

  return {
    configPath: absPath,
    uploadsDir,
    host: process.env.VIEWER_HOST || parsed.host || '127.0.0.1',
    port: Number(process.env.VIEWER_PORT || parsed.port || 4000),
    agentTimeoutMs: Number(parsed.agentTimeoutMs || 8000),
    sessionSecret,
    sessionTtlSeconds: Number(parsed.sessionTtlSeconds || 86400),
    usersByUsername,
    applications,
    appsById,
    ai,
  };
}

/**
 * Creates a hot-reloading config store for the Log Viewer.
 * Preserves the generated sessionSecret across config reloads if omitted from the file.
 * @param {string} configPath
 * @returns {{ getConfig: () => object }}
 */
export function createViewerConfigStore(configPath) {
  const absPath = path.resolve(configPath);
  let lastMtimeMs = -1;
  let cachedConfig = null;
  let fallbackSecret = null;

  function getConfig() {
    try {
      const stat = fs.statSync(absPath);
      if (!cachedConfig || stat.mtimeMs !== lastMtimeMs) {
        const next = loadViewerConfig(absPath);
        if (!fallbackSecret) {
          fallbackSecret = next.sessionSecret;
        } else if (!process.env.VIEWER_SESSION_SECRET) {
          // Keep consistent secret if config file didn't specify one
          const raw = JSON.parse(fs.readFileSync(absPath, 'utf8'));
          if (!raw.sessionSecret) {
            next.sessionSecret = fallbackSecret;
          }
        }
        cachedConfig = next;
        lastMtimeMs = stat.mtimeMs;
      }
    } catch (err) {
      if (!cachedConfig) {
        throw err;
      }
      const hint = err instanceof SyntaxError ? ' (Tip: escape Windows backslashes as \\\\ in JSON)' : '';
      throw new Error(`Invalid viewer configuration in ${path.basename(absPath)}: ${err.message}${hint}`);
    }
    return cachedConfig;
  }

  getConfig();
  return { getConfig };
}

/**
 * Reads local agent metadata (logDir, filePattern) if agentConfigPath is configured.
 * @param {object} app
 * @returns {{ canEditLogDir: boolean, logDir: string, filePattern: string }}
 */
export function readLocalAgentAppSettings(app) {
  if (!app?.agentConfigPath || !fs.existsSync(app.agentConfigPath) || !isLocalAgentUrl(app.agentUrl)) {
    return { canEditLogDir: false, logDir: '', filePattern: '', format: null };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(app.agentConfigPath, 'utf8'));
    const match = Array.isArray(parsed.apps)
      ? parsed.apps.find((a) => a.id === app.agentAppId)
      : null;
    if (!match) {
      return { canEditLogDir: false, logDir: '', filePattern: '' };
    }
    const baseDir = path.dirname(app.agentConfigPath);
    const resolvedLogDir = path.isAbsolute(match.logDir)
      ? match.logDir
      : path.resolve(baseDir, match.logDir);
    return {
      canEditLogDir: true,
      logDir: resolvedLogDir,
      filePattern: match.filePattern || '*.log*',
      format: match.format || { type: 'regex' },
    };
  } catch {
    return { canEditLogDir: false, logDir: '', filePattern: '', format: null };
  }
}

/**
 * Updates an application's server URL / token / remote app ID and optional local agent logDir.
 * Returns a rollback function so callers can revert if the new target fails verification.
 */
export function updateAppSourceConfig(viewerConfigPath, appId, updates) {
  const absViewerPath = path.resolve(viewerConfigPath);
  const origViewerRaw = fs.readFileSync(absViewerPath, 'utf8');
  const viewerJson = JSON.parse(origViewerRaw);

  const idx = Array.isArray(viewerJson.applications)
    ? viewerJson.applications.findIndex((a) => a.id === appId)
    : -1;
  if (idx === -1) {
    throw new Error(`Application "${appId}" not found in viewer config.`);
  }

  const targetRawApp = { ...viewerJson.applications[idx] };
  const normalizedCurrent = normalizeViewerApp(targetRawApp, path.dirname(absViewerPath));

  if (typeof updates.agentUrl === 'string' && updates.agentUrl.trim()) {
    let parsedUrl;
    try {
      parsedUrl = new URL(updates.agentUrl.trim());
    } catch {
      throw new Error('Server / Agent URL must be a valid URL (e.g. http://192.168.5.200:4101).');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Server / Agent URL must use http:// or https://.');
    }
    targetRawApp.agentUrl = updates.agentUrl.trim().replace(/\/+$/, '');
  }

  if (typeof updates.agentAppId === 'string' && updates.agentAppId.trim()) {
    targetRawApp.agentAppId = updates.agentAppId.trim();
  }

  if (typeof updates.apiToken === 'string' && updates.apiToken.trim()) {
    targetRawApp.apiToken = updates.apiToken.trim();
  }

  let agentBackup = null;
  const targetAgentAppId = targetRawApp.agentAppId || targetRawApp.id;
  const localSettings = readLocalAgentAppSettings(normalizedCurrent);
  const incomingLogDir = typeof updates.logDir === 'string' ? updates.logDir.trim() : '';
  const incomingPattern = typeof updates.filePattern === 'string' ? updates.filePattern.trim() : '';
  const incomingFormat = updates.format && typeof updates.format === 'object' ? updates.format : null;
  const wantsLogDirChange =
    incomingLogDir !== '' &&
    (!localSettings.canEditLogDir || path.resolve(incomingLogDir) !== path.resolve(localSettings.logDir));
  const wantsPatternChange =
    incomingPattern !== '' &&
    (!localSettings.canEditLogDir || incomingPattern !== localSettings.filePattern);
  const wantsFormatChange = Boolean(incomingFormat);

  if (wantsLogDirChange || wantsPatternChange || wantsFormatChange) {
    if (!normalizedCurrent.agentConfigPath || !fs.existsSync(normalizedCurrent.agentConfigPath)) {
      throw new Error(
        'Log Folder Path can only be edited here when the agent config is local; for remote servers, update logDir on that server\'s agent config and set its Server URL above.'
      );
    }

    const absAgentPath = normalizedCurrent.agentConfigPath;
    const origAgentRaw = fs.readFileSync(absAgentPath, 'utf8');
    const agentJson = JSON.parse(origAgentRaw);
    const agentAppIdx = Array.isArray(agentJson.apps)
      ? agentJson.apps.findIndex((a) => a.id === targetAgentAppId)
      : -1;
    if (agentAppIdx === -1) {
      throw new Error(`Application "${targetAgentAppId}" was not found in ${path.basename(absAgentPath)}.`);
    }

    if (wantsLogDirChange) {
      const rawDir = updates.logDir.trim();
      const baseDir = path.dirname(absAgentPath);
      const resolvedDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(baseDir, rawDir);
      let lstat;
      try {
        lstat = fs.lstatSync(resolvedDir);
      } catch {
        throw new Error(`Log folder does not exist or is not accessible: ${resolvedDir}`);
      }
      if (lstat.isSymbolicLink()) {
        throw new Error(`Symlinked log folders are not permitted: ${resolvedDir}`);
      }
      if (!lstat.isDirectory()) {
        throw new Error(`Configured path is not a directory: ${resolvedDir}`);
      }
      agentJson.apps[agentAppIdx].logDir = rawDir;
    }

    if (wantsPatternChange) {
      agentJson.apps[agentAppIdx].filePattern = updates.filePattern.trim();
    }

    if (wantsFormatChange) {
      const fType = String(incomingFormat.type || 'auto').toLowerCase();
      if (fType === 'regex' && incomingFormat.pattern) {
        new RegExp(incomingFormat.pattern);
      }
      agentJson.apps[agentAppIdx].format = incomingFormat;
    }

    agentBackup = { path: absAgentPath, content: origAgentRaw };
    fs.writeFileSync(absAgentPath, JSON.stringify(agentJson, null, 2) + '\n', 'utf8');
  }

  viewerJson.applications[idx] = targetRawApp;
  fs.writeFileSync(absViewerPath, JSON.stringify(viewerJson, null, 2) + '\n', 'utf8');

  const updatedApp = normalizeViewerApp(targetRawApp, path.dirname(absViewerPath));

  const rollback = () => {
    fs.writeFileSync(absViewerPath, origViewerRaw, 'utf8');
    if (agentBackup) {
      fs.writeFileSync(agentBackup.path, agentBackup.content, 'utf8');
    }
  };

  return { updatedApp, rollback };
}

