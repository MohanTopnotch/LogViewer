# Log Viewer

A lightweight, read-only **Log Agent** + **Log Viewer** web application and REST API for searching, filtering, clustering, and inspecting application log files without logging in to application servers.

Adding a new application or log path requires **configuration only**—no code changes in the viewer or the application. Both agent and viewer configurations hot-reload automatically on save.

---

## Architecture

1. **Log Agent (`agent/`)**
   - Lightweight, zero-dependency Node.js HTTP service (`GET`-only, strictly read-only) installed on each application server.
   - Reads configured log folders, blocks `../` path traversal and symlinks, enforces `filePattern` (comma-separated globs like `*.log*,*.txt*` or `regex:...`), and requires a valid `Authorization: Bearer <token>` (or `X-API-Key`) on every request.
   - Reads large plain-text log files backwards in `64 KB` chunks so the newest entries load fast without loading multi-GB files into memory.
   - Supports **Multi-Technology Auto-Detection (`format: { "type": "auto" }`)**, regex presets, and JSON logs (`.NET`, `Java` / `Log4j` / `Tomcat`, `PHP / Laravel`, `JSON` including diagnostic JSON, `Python`, `Node.js`, `Go`, `Nginx`, `HTTP Access`, `Syslog`), joins multi-line stack traces to their parent entry, and preserves unmatched lines as `RAW` text.
   - Supports rotated files (`.log.1`, date-rotated logs), compressed `.gz` archives, merged multi-file queries, and exact streaming summary counts.

2. **Log Viewer (`viewer/`)**
   - Web UI (`viewer/public/`) + Backend-for-Frontend REST API (`viewer/server.js`).
   - Configured users log in via `/api/auth/login` (signed `HttpOnly` session cookie). Roles: `admin` (can edit `Server / Path` config) and `viewer` (read-only). Agent API tokens stay on the viewer server and are never exposed to the browser.
   - Proxies file listing, merged or single-file entries, exact level summary counts (`All`, `Info`, `Errors`, `Warnings`), live tail (REST & SSE stream), file downloads, and uploaded log inspection, and surfaces clear error messages when an agent is unreachable.
   - **Error Clustering & Deduplication (`viewer/ai/cluster.js`)**: On-demand `Group Similar Errors` mode normalizes variable tokens (UUIDs, timestamps, IPs, emails, request IDs, hashes, numbers) and groups repeated failures into ranked incident cards with hit counts and first/latest timestamps.
   - **On-Premises Open-Source AI (`viewer/ai/openSourceLlm.js` + `viewer/ai/redact.js`)**: Connects strictly to a local/LAN open-source LLM server (such as Ollama on `http://192.168.5.195:11434`), blocks commercial cloud AI hosts, scrubs PII/secrets (`Bearer` tokens, passwords, JDBC URLs, JWTs, emails) before sending prompts, and powers on-demand **Analyze with Open-Source AI** and **AI Incident Summary** actions.

---

## Quick Start: Working Demo

Prerequisites: **Node.js 20+**. No `npm install` is required.

```bash
# Start Pilot Agent 1, Pilot Agent 2, and Log Viewer (configured for 192.168.5.194)
npm run start:demo

# Optional: append live lines every 3s to test Live Tail
node demo/start-demo.js --live
```

Open **http://192.168.5.194:4000** in your browser (per `demo/viewer.config.json`).

- **Demo logins**:
  - `admin` / `admin123` (`admin` role)
  - `operator` / `ops123` (`viewer` role)
- **Configured demo services**:
  - **Log Viewer Web UI & API** (`http://192.168.5.194:4000`, `demo/viewer.config.json`)
  - **Log Agent 1** (`http://192.168.5.194:4101`, `demo/agent1.config.json`): `.NET` pilot (`app1-dotnet` reading `./logs/app1-dotnet`)
  - **Log Agent 2** (`http://192.168.5.194:4102`, `demo/agent2.config.json`): Java pilot (`app2-java`), JSON logs (`app2-json`), and unified Multi-Technology source (`app3-multitech` with `format.type = "auto"`)
  - **App 3 - Offline Server (Unreachable Demo)** (`http://192.168.5.194:4199`): Deliberately offline to demonstrate unreachable-agent error reporting
  - **Open-Source Ollama LLM (External LAN)**: Configured in `demo/viewer.config.json` at `http://192.168.5.195:11434` (`model: "qwen2.5:7b"`)

---

## How to Install the Log Agent on a Server

1. Copy the `agent/` folder and `package.json` onto the application server (requires Node.js >= 20), or use the pre-packaged remote bundle in `deploy/evams-agent-195/` (see [INSTALL-ON-195.txt](deploy/evams-agent-195/INSTALL-ON-195.txt)).
2. Create a config file (see `agent/config.example.json`), e.g. `agent-config.json`:
   ```json
   {
     "host": "0.0.0.0",
     "port": 4103,
     "apiToken": "generate-a-long-random-secret-token",
     "apps": [
       {
         "id": "evams",
         "name": "EVAMS Application",
         "logDir": "D:\\evams\\logs",
         "filePattern": "*.log*,*.txt*",
         "format": {
           "type": "auto"
         }
       }
     ]
   }
   ```
3. Run the agent with a dedicated read-only OS user that only has read permission to the configured `logDir` folders and allow inbound TCP traffic on the configured port:
   ```bash
   node agent/server.js --config agent-config.json
   ```
   *(Run behind Windows Service / NSSM / Task Scheduler / systemd / PM2 and reverse proxy with TLS in production.)*

---

## How to Add or Update an Application (Config Only)

No code changes are needed in the viewer or the application. Config files hot-reload automatically on save, and admins can also update the active source from the UI via **Server / Path** (`PUT /api/apps/:appId/config`):

1. **On the Log Agent**, add an entry to `"apps"`:
   ```json
   {
     "id": "payments-api",
     "name": "Payments API",
     "logDir": "/var/log/payments-api",
     "filePattern": "payments.log*",
     "format": {
       "type": "auto"
     }
   }
   ```
   - Supported `"format.type"` values include `"auto"`, `"json"`, `"regex"`, or built-in presets.
   - For custom regex formats, use named capture groups `(?<time>...)`, `(?<level>...)`, `(?<thread>...)`, `(?<logger>...)`, `(?<message>...)`.

2. **On the Log Viewer** (`viewer.config.json`), add an entry to `"applications"`:
   ```json
   {
     "id": "payments-api",
     "name": "Payments API",
     "description": "Payments microservice logs",
     "agentUrl": "http://192.168.5.195:4103",
     "agentAppId": "payments-api",
     "apiToken": "matching-agent-api-token"
   }
   ```

3. **Optional Open-Source AI Configuration** (`"ai"` block in `viewer.config.json`):
   ```json
   "ai": {
     "enabled": true,
     "provider": "ollama",
     "baseUrl": "http://192.168.5.195:11434",
     "model": "qwen2.5:7b",
     "timeoutMs": 90000,
     "redactPii": true,
     "cacheTtlSeconds": 3600
   }
   ```
   Only local/LAN open-source LLM endpoints (Ollama, vLLM, llama.cpp, LM Studio) are permitted.

---

## REST API Reference

### Log Viewer Web App REST API (`/api/*`)

All endpoints except `/api/auth/login` and `/api/auth/logout` require a valid authenticated session cookie.

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Authenticate with `{ "username", "password" }`, sets `HttpOnly` session cookie |
| `POST` | `/api/auth/logout` | Clears the session cookie |
| `GET` | `/api/auth/me` | Returns current logged-in user and role |
| `GET` | `/api/apps` | Lists configured applications (tokens omitted) |
| `GET` / `PUT` | `/api/apps/:appId/config` | Reads or updates server/agent/log-path config (`admin` role only) |
| `GET` | `/api/apps/:appId/files` | Lists log files (`name`, `size`, `lastModified`, `isGzip`, `isRotated`) |
| `GET` | `/api/apps/:appId/entries` | Returns merged parsed entries newest-first across matching files (`page`, `pageSize`, `level`, `from`, `to`, `logger`, `q`, `technologies`, `includeGz`) |
| `GET` | `/api/apps/:appId/summary` | Returns exact level counts across matching files (`All`, `Info`, `Errors`, `Warnings`) |
| `GET` | `/api/apps/:appId/clusters` | Returns deduplicated `ERROR`/`WARN` incident clusters across merged files |
| `GET` | `/api/apps/:appId/files/:fileName/entries` | Returns parsed entries newest-first for one file (`page`, `pageSize`, `level`, `from`, `to`, `logger`, `q`, `technologies`) |
| `GET` | `/api/apps/:appId/files/:fileName/summary` | Returns exact level counts and recent error highlights for one file |
| `GET` | `/api/apps/:appId/files/:fileName/clusters` | Returns deduplicated incident clusters for one file |
| `GET` | `/api/apps/:appId/files/:fileName/tail` | Returns newly appended entries since `afterOffset` |
| `GET` | `/api/apps/:appId/files/:fileName/stream` | Server-Sent Events (SSE) stream for automatic Live Tail |
| `GET` | `/api/apps/:appId/files/:fileName/download` | Streams raw file download (`Content-Disposition: attachment`) |
| `GET` | `/api/ai/status` | Checks open-source LLM availability and active model |
| `POST` | `/api/ai/explain` | Analyzes a single PII-redacted log entry via local open-source LLM |
| `POST` | `/api/ai/summarize-clusters` | Summarizes deduplicated incident clusters via local open-source LLM |
| `GET` | `/api/uploads` | Lists uploaded application log files and their summary counts |
| `POST` | `/api/uploads` | Uploads any log file (raw stream or JSON) with format auto-detection |
| `GET` | `/api/uploads/:id/entries` | Returns filtered/paged entries from an uploaded log file |
| `GET` | `/api/uploads/:id/summary` | Returns level counts and recent error highlights for an uploaded log file |
| `GET` | `/api/uploads/:id/download` | Downloads an uploaded log file |
| `DELETE` | `/api/uploads/:id` | Deletes an uploaded log file |

### Log Agent REST API (`/api/*`)

Requires `Authorization: Bearer <apiToken>` (or `X-API-Key: <apiToken>`) and accepts `GET` requests only:

- `GET /api/apps`
- `GET /api/apps/:appId/files`
- `GET /api/apps/:appId/entries?page=1&pageSize=100&level=&from=&to=&logger=&q=&technologies=&includeGz=`
- `GET /api/apps/:appId/summary?from=&to=&logger=&q=&technologies=&includeGz=`
- `GET /api/apps/:appId/files/:fileName/entries?page=1&pageSize=100&level=&from=&to=&logger=&q=&technologies=`
- `GET /api/apps/:appId/files/:fileName/summary?from=&to=&logger=&q=&technologies=`
- `GET /api/apps/:appId/files/:fileName/tail?afterOffset=`
- `GET /api/apps/:appId/files/:fileName/download`

---

## Running Tests

```bash
npm test
```
