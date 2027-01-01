import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, createAgentConfigStore } from './config.js';
import { buildFilters, resolveTechnologyOverride } from './parser.js';
import {
  readLogEntries,
  readMergedLogEntries,
  summarizeLogCounts,
  summarizeMergedLogCounts,
  tailLogFile,
} from './reader.js';
import {
  SecurityError,
  extractApiToken,
  listSafeLogFiles,
  resolveSafeLogFile,
  verifyToken,
} from './security.js';

/**
 * Sends a JSON response.
 * @param {import('node:http').ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} payload
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

/**
 * Sanitizes a filename for Content-Disposition header.
 * @param {string} name
 * @returns {string}
 */
function safeDispositionName(name) {
  return name.replace(/["\\\r\n]/g, '_');
}

/**
 * Creates a read-only Log Agent HTTP server.
 * @param {string} configPath
 * @returns {http.Server}
 */
export function createAgentServer(configPath) {
  const configStore = createAgentConfigStore(configPath);

  const server = http.createServer(async (req, res) => {
    try {
      const config = configStore.getConfig();

      // Strictly read-only: only GET is permitted
      if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return sendJson(res, 405, {
          error: 'METHOD_NOT_ALLOWED',
          message: 'Log Agent is strictly read-only; only GET requests are permitted.',
        });
      }

      // Every request requires a valid API token
      const token = extractApiToken(req);
      if (!verifyToken(token, config.apiToken)) {
        return sendJson(res, 401, {
          error: 'UNAUTHORIZED',
          message: 'Missing or invalid API token.',
        });
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      // GET /api/apps
      if (pathname === '/api/apps') {
        const applications = config.apps.map((app) => ({
          id: app.id,
          name: app.name,
          logDir: app.logDir,
          filePattern: app.filePattern,
          formatType: app.format.type,
        }));
        return sendJson(res, 200, { applications });
      }

      // GET /api/apps/:appId/files
      const filesMatch = pathname.match(/^\/api\/apps\/([^/]+)\/files$/);
      if (filesMatch) {
        const appId = decodeURIComponent(filesMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured on this agent.`,
          });
        }
        const files = listSafeLogFiles(app);
        return sendJson(res, 200, { appId: app.id, logDir: app.logDir, files });
      }

      // GET /api/apps/:appId/entries (merged across matching files)
      const mergedEntriesMatch = pathname.match(/^\/api\/apps\/([^/]+)\/entries$/);
      if (mergedEntriesMatch) {
        const appId = decodeURIComponent(mergedEntriesMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured on this agent.`,
          });
        }
        const files = listSafeLogFiles(app);
        const filters = buildFilters({
          level: url.searchParams.get('level') || undefined,
          from: url.searchParams.get('from') || undefined,
          to: url.searchParams.get('to') || undefined,
          logger: url.searchParams.get('logger') || undefined,
          q: url.searchParams.get('q') || undefined,
        });
        const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
        const pageSize = Math.min(
          500,
          Math.max(1, Number.parseInt(url.searchParams.get('pageSize') || '100', 10) || 100)
        );
        const includeGz = url.searchParams.get('includeGz') === 'true';
        const effectiveFormat = resolveTechnologyOverride(
          url.searchParams.get('technologies'),
          app.format
        );
        const result = await readMergedLogEntries(files, effectiveFormat, filters, {
          page,
          pageSize,
          includeGz,
        });
        return sendJson(res, 200, {
          appId: app.id,
          logDir: app.logDir,
          fileName: 'All Files (Merged)',
          filePath: app.logDir,
          fileSize: result.totalSize,
          lastModified: files[0]?.lastModified || new Date().toISOString(),
          filesScanned: result.filesScanned,
          totalCandidateFiles: result.totalCandidateFiles,
          page,
          pageSize,
          hasMore: result.hasMore,
          totalReturned: result.entries.length,
          entries: result.entries,
        });
      }

      // GET /api/apps/:appId/summary (exact counts across matching files)
      const mergedSummaryMatch = pathname.match(/^\/api\/apps\/([^/]+)\/summary$/);
      if (mergedSummaryMatch) {
        const appId = decodeURIComponent(mergedSummaryMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured on this agent.`,
          });
        }
        const files = listSafeLogFiles(app);
        const filters = buildFilters({
          from: url.searchParams.get('from') || undefined,
          to: url.searchParams.get('to') || undefined,
          logger: url.searchParams.get('logger') || undefined,
          q: url.searchParams.get('q') || undefined,
        });
        const includeGz = url.searchParams.get('includeGz') === 'true';
        const effectiveFormat = resolveTechnologyOverride(
          url.searchParams.get('technologies'),
          app.format
        );
        const counts = await summarizeMergedLogCounts(files, effectiveFormat, filters, { includeGz });
        return sendJson(res, 200, {
          appId: app.id,
          logDir: app.logDir,
          fileName: 'All Files (Merged)',
          exact: true,
          ...counts,
        });
      }

      // GET /api/apps/:appId/files/:fileName/(entries|tail|download|summary)
      const fileActionMatch = pathname.match(
        /^\/api\/apps\/([^/]+)\/files\/([^/]+)\/(entries|tail|download|summary)$/
      );
      if (fileActionMatch) {
        const appId = decodeURIComponent(fileActionMatch[1]);
        const rawFileName = fileActionMatch[2];
        const action = fileActionMatch[3];

        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured on this agent.`,
          });
        }

        const { resolvedPath, stat } = resolveSafeLogFile(app, rawFileName);
        const safeName = path.basename(resolvedPath);

        if (action === 'download') {
          const isGzip = safeName.toLowerCase().endsWith('.gz');
          res.writeHead(200, {
            'Content-Type': isGzip ? 'application/gzip' : 'text/plain; charset=utf-8',
            'Content-Length': stat.size,
            'Content-Disposition': `attachment; filename="${safeDispositionName(safeName)}"`,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          const stream = fs.createReadStream(resolvedPath);
          stream.on('error', () => {
            if (!res.headersSent) {
              sendJson(res, 500, { error: 'READ_ERROR', message: 'Failed to read log file.' });
            } else {
              res.destroy();
            }
          });
          stream.pipe(res);
          return;
        }

        const filters = buildFilters({
          level: url.searchParams.get('level') || undefined,
          from: url.searchParams.get('from') || undefined,
          to: url.searchParams.get('to') || undefined,
          logger: url.searchParams.get('logger') || undefined,
          q: url.searchParams.get('q') || undefined,
        });

        if (action === 'entries') {
          const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
          const pageSize = Math.min(
            500,
            Math.max(1, Number.parseInt(url.searchParams.get('pageSize') || '100', 10) || 100)
          );

          const effectiveFormat = resolveTechnologyOverride(
            url.searchParams.get('technologies'),
            app.format
          );
          const result = await readLogEntries(resolvedPath, effectiveFormat, filters, { page, pageSize });
          return sendJson(res, 200, {
            appId: app.id,
            logDir: app.logDir,
            fileName: safeName,
            filePath: resolvedPath,
            fileSize: result.fileSize,
            lastModified: stat.mtime.toISOString(),
            page,
            pageSize,
            hasMore: result.hasMore,
            totalReturned: result.entries.length,
            bytesScanned: result.bytesScanned,
            entries: result.entries,
          });
        }

        if (action === 'summary') {
          const effectiveFormat = resolveTechnologyOverride(
            url.searchParams.get('technologies'),
            app.format
          );
          const counts = await summarizeLogCounts(resolvedPath, effectiveFormat, filters);
          return sendJson(res, 200, {
            appId: app.id,
            fileName: safeName,
            exact: true,
            ...counts,
          });
        }

        if (action === 'tail') {
          const afterOffsetParam = url.searchParams.get('afterOffset');
          const afterOffset = afterOffsetParam !== null ? Number(afterOffsetParam) : null;
          const result = await tailLogFile(resolvedPath, app.format, afterOffset, filters);
          return sendJson(res, 200, {
            appId: app.id,
            fileName: safeName,
            ...result,
          });
        }
      }

      return sendJson(res, 404, {
        error: 'NOT_FOUND',
        message: `Unknown endpoint: ${pathname}`,
      });
    } catch (err) {
      if (err instanceof SecurityError || err instanceof ConfigError) {
        return sendJson(res, err.statusCode, {
          error: err.code,
          message: err.message,
        });
      }
      console.error('[LogAgent Error]', err);
      return sendJson(res, 500, {
        error: 'INTERNAL_ERROR',
        message: 'Unexpected error while processing request.',
      });
    }
  });

  server.getConfig = () => configStore.getConfig();
  return server;
}

function parseCliConfigPath() {
  const args = process.argv.slice(2);
  const idx = args.indexOf('--config');
  if (idx !== -1 && args[idx + 1]) {
    return args[idx + 1];
  }
  return process.env.AGENT_CONFIG || path.resolve(process.cwd(), 'agent', 'config.json');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const configPath = parseCliConfigPath();
  const server = createAgentServer(configPath);
  const cfg = server.getConfig();
  server.listen(cfg.port, cfg.host, () => {
    console.log(`[LogAgent] Listening on http://${cfg.host}:${cfg.port} (config: ${cfg.configPath})`);
    console.log(`[LogAgent] Configured apps: ${cfg.apps.map((a) => a.id).join(', ') || '(none)'}`);
  });
}

