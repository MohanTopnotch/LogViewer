import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { AgentRequestError, fetchFromAgent, fetchStreamFromAgent } from './agentClient.js';
import {
  buildLogoutCookie,
  buildSessionCookie,
  createSessionToken,
  getAuthenticatedUser,
  verifyUserPassword,
} from './auth.js';
import {
  createViewerConfigStore,
  readLocalAgentAppSettings,
  updateAppSourceConfig,
} from './config.js';
import { clusterEntries } from './ai/cluster.js';
import {
  OpenSourceLlmError,
  checkOpenSourceLlmStatus,
  explainEntryWithOpenSourceLlm,
  summarizeClustersWithOpenSourceLlm,
} from './ai/openSourceLlm.js';
import {
  deleteUploadedLog,
  getUploadRecord,
  listUploadedLogs,
  readUploadedEntries,
  saveUploadedLog,
} from './uploads.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/**
 * Sends a JSON response.
 */
function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

/**
 * Reads raw request body buffer with a strict byte size limit.
 */
async function readRawBody(req, maxBytes = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * Reads a JSON request body with a strict size limit.
 */
async function readJsonBody(req, maxBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Serves static UI files from viewer/public/.
 */
function serveStaticFile(reqPath, res) {
  const cleanPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  if (cleanPath.includes('..') || cleanPath.includes('\\') || cleanPath.includes('\0')) {
    return sendJson(res, 403, { error: 'FORBIDDEN', message: 'Invalid path.' });
  }
  const fullPath = path.join(PUBLIC_DIR, cleanPath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    return sendJson(res, 403, { error: 'FORBIDDEN', message: 'Invalid path.' });
  }
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return sendJson(res, 404, { error: 'NOT_FOUND', message: 'Static asset not found.' });
  }
  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const data = fs.readFileSync(fullPath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': data.length,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

/**
 * Builds query string for forwarding filter & paging params to Log Agent.
 */
function buildAgentQuery(searchParams, allowedKeys) {
  const qs = new URLSearchParams();
  for (const key of allowedKeys) {
    const val = searchParams.get(key);
    if (val !== null && val !== '') {
      qs.set(key, val);
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

/**
 * Creates the Log Viewer Web App + REST API HTTP server.
 * @param {string} configPath
 * @returns {http.Server}
 */
export function createViewerServer(configPath) {
  const configStore = createViewerConfigStore(configPath);

  const server = http.createServer(async (req, res) => {
    try {
      const config = configStore.getConfig();
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      // Serve static UI files
      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        return serveStaticFile(pathname, res);
      }

      // POST /api/auth/login
      if (req.method === 'POST' && pathname === '/api/auth/login') {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          return sendJson(res, 400, {
            error: 'BAD_REQUEST',
            message: err.message === 'PAYLOAD_TOO_LARGE' ? 'Request too large.' : 'Invalid JSON body.',
          });
        }

        const username = typeof body.username === 'string' ? body.username.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const user = config.usersByUsername.get(username);

        if (!user || !verifyUserPassword(password, user)) {
          return sendJson(res, 401, {
            error: 'INVALID_CREDENTIALS',
            message: 'Invalid username or password.',
          });
        }

        const token = createSessionToken(user, config.sessionSecret, config.sessionTtlSeconds);
        return sendJson(
          res,
          200,
          {
            user: {
              username: user.username,
              displayName: user.displayName,
              role: user.role,
            },
          },
          { 'Set-Cookie': buildSessionCookie(token, config.sessionTtlSeconds) }
        );
      }

      // POST /api/auth/logout
      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': buildLogoutCookie() }
        );
      }

      // GET /api/auth/me
      if (req.method === 'GET' && pathname === '/api/auth/me') {
        const user = getAuthenticatedUser(req, config);
        if (!user) {
          return sendJson(res, 401, { error: 'UNAUTHORIZED', message: 'Not logged in.' });
        }
        return sendJson(res, 200, { user });
      }

      // All remaining /api/* routes require authentication
      const user = getAuthenticatedUser(req, config);
      if (!user) {
        return sendJson(res, 401, {
          error: 'UNAUTHORIZED',
          message: 'Authentication required. Please log in.',
        });
      }

      // GET /api/apps
      if (req.method === 'GET' && pathname === '/api/apps') {
        const applications = config.applications.map((app) => ({
          id: app.id,
          name: app.name,
          description: app.description,
        }));
        return sendJson(res, 200, { applications });
      }

      // GET /api/uploads
      if (req.method === 'GET' && pathname === '/api/uploads') {
        const uploads = listUploadedLogs(config.uploadsDir);
        return sendJson(res, 200, { uploads });
      }

      // POST /api/uploads (supports raw file stream or JSON { fileName, content, format, pattern })
      if (req.method === 'POST' && pathname === '/api/uploads') {
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        let fileName = url.searchParams.get('fileName') || req.headers['x-file-name'] || 'uploaded.log';
        let formatPreset = url.searchParams.get('format') || 'auto';
        let customPattern = url.searchParams.get('pattern') || '';
        let buffer;

        try {
          if (contentType.includes('application/json')) {
            const body = await readJsonBody(req, 20 * 1024 * 1024);
            fileName = body.fileName || fileName;
            formatPreset = body.format || formatPreset;
            customPattern = body.pattern || customPattern;
            if (typeof body.contentBase64 === 'string') {
              buffer = Buffer.from(body.contentBase64, 'base64');
            } else if (typeof body.content === 'string') {
              buffer = Buffer.from(body.content, 'utf8');
            } else {
              return sendJson(res, 400, {
                error: 'BAD_REQUEST',
                message: 'JSON upload requires "content" or "contentBase64".',
              });
            }
          } else {
            buffer = await readRawBody(req, 50 * 1024 * 1024);
          }

          if (typeof fileName === 'string' && fileName.includes('%')) {
            try {
              fileName = decodeURIComponent(fileName);
            } catch {
              // keep raw
            }
          }

          const meta = await saveUploadedLog(config.uploadsDir, {
            fileName,
            buffer,
            formatPreset,
            customPattern,
            uploadedBy: user.username,
          });
          return sendJson(res, 201, { upload: meta });
        } catch (err) {
          return sendJson(res, 400, {
            error: 'UPLOAD_ERROR',
            message: err.message === 'PAYLOAD_TOO_LARGE' ? 'Uploaded file exceeds maximum allowed size.' : err.message,
          });
        }
      }

      // /api/uploads/:uploadId/(entries|summary|download) or DELETE /api/uploads/:uploadId
      const uploadIdMatch = pathname.match(/^\/api\/uploads\/([^/]+)$/);
      if (req.method === 'DELETE' && uploadIdMatch) {
        const uploadId = decodeURIComponent(uploadIdMatch[1]);
        const removed = deleteUploadedLog(config.uploadsDir, uploadId);
        if (!removed) {
          return sendJson(res, 404, { error: 'UPLOAD_NOT_FOUND', message: 'Uploaded log not found.' });
        }
        return sendJson(res, 200, { ok: true });
      }

      const uploadActionMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/(entries|summary|download)$/);
      if (req.method === 'GET' && uploadActionMatch) {
        const uploadId = decodeURIComponent(uploadActionMatch[1]);
        const action = uploadActionMatch[2];
        const record = getUploadRecord(config.uploadsDir, uploadId);
        if (!record) {
          return sendJson(res, 404, { error: 'UPLOAD_NOT_FOUND', message: 'Uploaded log not found.' });
        }

        if (action === 'summary') {
          return sendJson(res, 200, {
            uploadId: record.meta.id,
            fileName: record.meta.fileName,
            formatPreset: record.meta.formatPreset,
            formatLabel: record.meta.formatLabel,
            summary: record.meta.summary,
            recentErrors: record.meta.recentErrors || [],
          });
        }

        if (action === 'download') {
          const isGzip = record.meta.fileName.toLowerCase().endsWith('.gz');
          res.writeHead(200, {
            'Content-Type': isGzip ? 'application/gzip' : 'text/plain; charset=utf-8',
            'Content-Length': record.meta.size,
            'Content-Disposition': `attachment; filename="${record.meta.fileName.replace(/["\\\r\n]/g, '_')}"`,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          fs.createReadStream(record.filePath).pipe(res);
          return;
        }

        const result = await readUploadedEntries(config.uploadsDir, uploadId, {
          page: url.searchParams.get('page') || undefined,
          pageSize: url.searchParams.get('pageSize') || undefined,
          level: url.searchParams.get('level') || undefined,
          from: url.searchParams.get('from') || undefined,
          to: url.searchParams.get('to') || undefined,
          logger: url.searchParams.get('logger') || undefined,
          q: url.searchParams.get('q') || undefined,
        });
        return sendJson(res, 200, result);
      }

      // GET / PUT /api/apps/:appId/config (admin only)
      const appConfigMatch = pathname.match(/^\/api\/apps\/([^/]+)\/config$/);
      if (appConfigMatch && (req.method === 'GET' || req.method === 'PUT')) {
        if (user.role !== 'admin') {
          return sendJson(res, 403, {
            error: 'FORBIDDEN',
            message: 'Administrator access is required to modify application server or path settings.',
          });
        }
        const appId = decodeURIComponent(appConfigMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured.`,
          });
        }

        if (req.method === 'GET') {
          const local = readLocalAgentAppSettings(app);
          let remoteLogDir = local.logDir;
          if (!remoteLogDir) {
            try {
              const remoteData = await fetchFromAgent(
                app,
                `/api/apps/${encodeURIComponent(app.agentAppId)}/files`,
                Math.min(config.agentTimeoutMs, 3000)
              );
              remoteLogDir = remoteData.logDir || '';
            } catch {
              remoteLogDir = '';
            }
          }
          return sendJson(res, 200, {
            id: app.id,
            name: app.name,
            agentUrl: app.agentUrl,
            agentAppId: app.agentAppId,
            hasToken: Boolean(app.apiToken),
            canEditLogDir: local.canEditLogDir,
            logDir: remoteLogDir,
            filePattern: local.filePattern || '*.log*',
            format: local.format || { type: 'auto' },
          });
        }

        // PUT /api/apps/:appId/config
        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          return sendJson(res, 400, {
            error: 'BAD_REQUEST',
            message: err.message === 'PAYLOAD_TOO_LARGE' ? 'Request too large.' : 'Invalid JSON body.',
          });
        }

        let rollback = null;
        try {
          const resUpdate = updateAppSourceConfig(config.configPath, appId, body);
          rollback = resUpdate.rollback;
          const updatedApp = resUpdate.updatedApp;

          // Verify connectivity and fetch file list from the new server/path immediately
          const data = await fetchFromAgent(
            updatedApp,
            `/api/apps/${encodeURIComponent(updatedApp.agentAppId)}/files`,
            config.agentTimeoutMs
          );

          return sendJson(res, 200, {
            appId: updatedApp.id,
            appName: updatedApp.name,
            agentUrl: updatedApp.agentUrl,
            agentAppId: updatedApp.agentAppId,
            logDir: data.logDir || '',
            files: data.files || [],
          });
        } catch (err) {
          if (rollback) {
            try {
              rollback();
            } catch {
              // ignore rollback failure
            }
          }
          if (err instanceof AgentRequestError) {
            return sendJson(res, err.statusCode, {
              error: err.code,
              message: err.message,
            });
          }
          return sendJson(res, 400, {
            error: 'CONFIG_UPDATE_ERROR',
            message: err.message || 'Failed to update application source.',
          });
        }
      }

      // GET /api/apps/:appId/files
      const filesMatch = pathname.match(/^\/api\/apps\/([^/]+)\/files$/);
      if (req.method === 'GET' && filesMatch) {
        const appId = decodeURIComponent(filesMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured.`,
          });
        }
        const data = await fetchFromAgent(
          app,
          `/api/apps/${encodeURIComponent(app.agentAppId)}/files`,
          config.agentTimeoutMs
        );
        return sendJson(res, 200, {
          appId: app.id,
          appName: app.name,
          logDir: data.logDir || '',
          files: data.files || [],
        });
      }

      // GET /api/apps/:appId/entries (merged across files)
      const mergedMatch = pathname.match(/^\/api\/apps\/([^/]+)\/entries$/);
      if (req.method === 'GET' && mergedMatch) {
        const appId = decodeURIComponent(mergedMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured.`,
          });
        }
        const qs = buildAgentQuery(url.searchParams, [
          'page',
          'pageSize',
          'level',
          'from',
          'to',
          'logger',
          'q',
          'technologies',
          'includeGz',
        ]);
        const data = await fetchFromAgent(
          app,
          `/api/apps/${encodeURIComponent(app.agentAppId)}/entries${qs}`,
          Math.max(config.agentTimeoutMs, 15000)
        );
        return sendJson(res, 200, {
          ...data,
          appId: app.id,
          appName: app.name,
        });
      }

      // GET /api/ai/status (local open-source LLM runtime check)
      if (req.method === 'GET' && pathname === '/api/ai/status') {
        const status = await checkOpenSourceLlmStatus(config.ai);
        return sendJson(res, 200, status);
      }

      // POST /api/ai/explain (analyze a single log entry using local open-source LLM only)
      if (req.method === 'POST' && pathname === '/api/ai/explain') {
        const body = await readJsonBody(req, 64 * 1024);
        const result = await explainEntryWithOpenSourceLlm(body.entry || body, config.ai);
        return sendJson(res, 200, result);
      }

      // POST /api/ai/summarize-clusters (summarize deduplicated incidents using local open-source LLM only)
      if (req.method === 'POST' && pathname === '/api/ai/summarize-clusters') {
        const body = await readJsonBody(req, 128 * 1024);
        const result = await summarizeClustersWithOpenSourceLlm(body, config.ai);
        return sendJson(res, 200, result);
      }

      // GET /api/apps/:appId/clusters (deduplicated incident clusters across merged files)
      const mergedClustersMatch = pathname.match(/^\/api\/apps\/([^/]+)\/clusters$/);
      if (req.method === 'GET' && mergedClustersMatch) {
        const appId = decodeURIComponent(mergedClustersMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured.`,
          });
        }
        const clusterParams = new URLSearchParams(url.searchParams);
        if (!clusterParams.get('level') || clusterParams.get('level').toUpperCase() === 'ALL') {
          clusterParams.set('level', 'ERROR,WARN');
        }
        clusterParams.set('page', '1');
        clusterParams.set('pageSize', '500');
        const qs = buildAgentQuery(clusterParams, [
          'page',
          'pageSize',
          'level',
          'from',
          'to',
          'logger',
          'q',
          'technologies',
          'includeGz',
        ]);
        const data = await fetchFromAgent(
          app,
          `/api/apps/${encodeURIComponent(app.agentAppId)}/entries${qs}`,
          Math.max(config.agentTimeoutMs, 20000)
        );
        const clustered = clusterEntries(data.entries || []);
        return sendJson(res, 200, {
          appId: app.id,
          appName: app.name,
          fileName: data.fileName || 'All Files (Merged)',
          hasMoreEntries: Boolean(data.hasMore),
          ...clustered,
        });
      }

      // GET /api/apps/:appId/files/:fileName/clusters (deduplicated incident clusters for one file)
      const fileClustersMatch = pathname.match(/^\/api\/apps\/([^/]+)\/files\/([^/]+)\/clusters$/);
      if (req.method === 'GET' && fileClustersMatch) {
        const appId = decodeURIComponent(fileClustersMatch[1]);
        const rawFileName = fileClustersMatch[2];
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured.`,
          });
        }
        const clusterParams = new URLSearchParams(url.searchParams);
        if (!clusterParams.get('level') || clusterParams.get('level').toUpperCase() === 'ALL') {
          clusterParams.set('level', 'ERROR,WARN');
        }
        clusterParams.set('page', '1');
        clusterParams.set('pageSize', '500');
        const qs = buildAgentQuery(clusterParams, [
          'page',
          'pageSize',
          'level',
          'from',
          'to',
          'logger',
          'q',
          'technologies',
        ]);
        const data = await fetchFromAgent(
          app,
          `/api/apps/${encodeURIComponent(app.agentAppId)}/files/${rawFileName}/entries${qs}`,
          Math.max(config.agentTimeoutMs, 20000)
        );
        const clustered = clusterEntries(data.entries || []);
        return sendJson(res, 200, {
          appId: app.id,
          appName: app.name,
          fileName: data.fileName || decodeURIComponent(rawFileName),
          hasMoreEntries: Boolean(data.hasMore),
          ...clustered,
        });
      }

      // GET /api/apps/:appId/summary (exact counts across merged files)
      const mergedSummaryMatch = pathname.match(/^\/api\/apps\/([^/]+)\/summary$/);
      if (req.method === 'GET' && mergedSummaryMatch) {
        const appId = decodeURIComponent(mergedSummaryMatch[1]);
        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured.`,
          });
        }
        const qs = buildAgentQuery(url.searchParams, [
          'from',
          'to',
          'logger',
          'q',
          'technologies',
          'includeGz',
        ]);
        const data = await fetchFromAgent(
          app,
          `/api/apps/${encodeURIComponent(app.agentAppId)}/summary${qs}`,
          Math.max(config.agentTimeoutMs, 30000)
        );
        return sendJson(res, 200, {
          ...data,
          appId: app.id,
          appName: app.name,
        });
      }

      // GET /api/apps/:appId/files/:fileName/(entries|tail|stream|download|summary)
      const fileActionMatch = pathname.match(
        /^\/api\/apps\/([^/]+)\/files\/([^/]+)\/(entries|tail|stream|download|summary)$/
      );
      if (req.method === 'GET' && fileActionMatch) {
        const appId = decodeURIComponent(fileActionMatch[1]);
        const rawFileName = fileActionMatch[2];
        const action = fileActionMatch[3];

        const app = config.appsById.get(appId);
        if (!app) {
          return sendJson(res, 404, {
            error: 'APP_NOT_FOUND',
            message: `Application "${appId}" is not configured.`,
          });
        }

        const baseAgentPath = `/api/apps/${encodeURIComponent(app.agentAppId)}/files/${rawFileName}`;

        if (action === 'download') {
          const agentResp = await fetchStreamFromAgent(app, `${baseAgentPath}/download`, 60000);
          const headers = {
            'Content-Type': agentResp.headers.get('content-type') || 'application/octet-stream',
            'Content-Disposition':
              agentResp.headers.get('content-disposition') ||
              `attachment; filename="${decodeURIComponent(rawFileName).replace(/["\\\r\n]/g, '_')}"`,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          };
          const contentLen = agentResp.headers.get('content-length');
          if (contentLen) {
            headers['Content-Length'] = contentLen;
          }
          res.writeHead(200, headers);
          if (agentResp.body) {
            Readable.fromWeb(agentResp.body).pipe(res);
          } else {
            res.end();
          }
          return;
        }

        if (action === 'entries') {
          const qs = buildAgentQuery(url.searchParams, [
            'page',
            'pageSize',
            'level',
            'from',
            'to',
            'logger',
            'q',
            'technologies',
          ]);
          const data = await fetchFromAgent(
            app,
            `${baseAgentPath}/entries${qs}`,
            config.agentTimeoutMs
          );
          return sendJson(res, 200, {
            ...data,
            appId: app.id,
            appName: app.name,
          });
        }

        if (action === 'summary') {
          const qs = buildAgentQuery(url.searchParams, ['from', 'to', 'logger', 'q', 'technologies']);
          const data = await fetchFromAgent(
            app,
            `${baseAgentPath}/summary${qs}`,
            Math.max(config.agentTimeoutMs, 30000)
          );
          return sendJson(res, 200, {
            ...data,
            appId: app.id,
            appName: app.name,
          });
        }

        if (action === 'tail') {
          const qs = buildAgentQuery(url.searchParams, ['afterOffset', 'level', 'from', 'to', 'logger', 'q']);
          const data = await fetchFromAgent(
            app,
            `${baseAgentPath}/tail${qs}`,
            config.agentTimeoutMs
          );
          return sendJson(res, 200, {
            ...data,
            appId: app.id,
            appName: app.name,
          });
        }

        if (action === 'stream') {
          // Server-Sent Events (SSE) live tail backed by Log Agent /tail endpoint
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });

          let closed = false;
          let currentOffset = url.searchParams.get('afterOffset');
          const filterQuery = buildAgentQuery(url.searchParams, ['level', 'from', 'to', 'logger', 'q']);

          const sendEvent = (eventName, data) => {
            if (closed || res.writableEnded) return;
            res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
          };

          const pollOnce = async () => {
            if (closed) return;
            try {
              const params = new URLSearchParams(filterQuery.startsWith('?') ? filterQuery.slice(1) : '');
              if (currentOffset !== null && currentOffset !== '') {
                params.set('afterOffset', String(currentOffset));
              }
              const qs = params.toString() ? `?${params.toString()}` : '';
              const data = await fetchFromAgent(
                app,
                `${baseAgentPath}/tail${qs}`,
                config.agentTimeoutMs
              );
              currentOffset = data.offset;
              if (data.reset || (Array.isArray(data.entries) && data.entries.length > 0)) {
                sendEvent('entries', {
                  offset: data.offset,
                  fileSize: data.fileSize,
                  reset: Boolean(data.reset),
                  entries: data.entries || [],
                });
              } else {
                sendEvent('heartbeat', { offset: data.offset, fileSize: data.fileSize });
              }
            } catch (err) {
              const message =
                err instanceof AgentRequestError
                  ? err.message
                  : `Unable to stream logs from "${app.name}".`;
              sendEvent('agent_error', { error: err?.code || 'AGENT_ERROR', message });
            }
          };

          // Initial handshake poll sets baseline offset
          await pollOnce();
          const timer = setInterval(pollOnce, 1500);

          req.on('close', () => {
            closed = true;
            clearInterval(timer);
          });
          return;
        }
      }

      return sendJson(res, 404, {
        error: 'NOT_FOUND',
        message: `Endpoint not found: ${req.method} ${pathname}`,
      });
    } catch (err) {
      if (err instanceof AgentRequestError || err instanceof OpenSourceLlmError) {
        return sendJson(res, err.statusCode, {
          error: err.code,
          message: err.message,
        });
      }
      console.error('[LogViewer Error]', err);
      return sendJson(res, 500, {
        error: 'INTERNAL_ERROR',
        message: 'Unexpected error in Log Viewer server.',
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
  return process.env.VIEWER_CONFIG || path.resolve(process.cwd(), 'viewer', 'config.json');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const configPath = parseCliConfigPath();
  const server = createViewerServer(configPath);
  const cfg = server.getConfig();
  server.listen(cfg.port, cfg.host, () => {
    console.log(`[LogViewer] Web UI & REST API listening on http://${cfg.host}:${cfg.port}`);
    console.log(`[LogViewer] Configured applications: ${cfg.applications.map((a) => a.name).join(', ') || '(none)'}`);
  });
}

