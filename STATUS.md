# Project Status: Done vs Pending

## What Is Done

### Log Agent (`agent/`)
- [x] Config-driven multi-application support (`logDir`, `filePattern`, per-app `format`) with automatic config hot-reload
- [x] Configurable regex parser extracting `Time`, `Level`, `Thread`, `Logger`, `Message`
- [x] JSON log format parser (with configurable field mappings and extra structured fields)
- [x] Multi-line stack trace joining onto parent log entries (Java `Exception`/`Caused by:`/`... N more`, Node/Python tracebacks, custom `stackTracePattern`)
- [x] Unmatched non-stack lines preserved as `RAW` entries (never dropped)
- [x] Reverse chunk reader (64 KB chunks from EOF) so large files load newest entries quickly without scanning the whole file
- [x] Read rotated log files (`.log.1`, dated rotations) and compressed `.gz` archives
- [x] Live tail incremental offset reader (`/tail`) with truncation/rotation detection
- [x] REST API endpoints: list applications, list log files (`name`, `size`, `lastModified`), get parsed entries (newest first, paging, filters: `level`, `from`/`to`, `q`), tail, and download
- [x] Security hardening: strictly `GET`-only (read-only), constant-time API token authentication on every request, `../` and separator blocking, `filePattern` enforcement, and symlink rejection

### Log Viewer (`viewer/`)
- [x] Config-driven application & agent registry (`name`, `agentUrl`, `apiToken`) with hot-reload (add new apps via config only)
- [x] Simple login against configured users (`POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`) with signed `HttpOnly` session cookies (`scrypt` hash or plaintext config support)
- [x] Full Web Application REST API mirroring all capabilities (apps, files, paged/filtered entries, tail, SSE `/stream`, download) without exposing agent tokens to the browser
- [x] Web UI:
  - Login screen & logout
  - Application selector and Log File selector
  - Log table (`Time`, `Level`, `Logger`, `Message`)
  - Colour coding by level (`ERROR` red, `WARN` amber, `INFO` normal, `DEBUG` grey, `RAW` distinct muted)
  - Clickable rows opening a detail modal with full message, full stack trace, thread, logger, and copy actions
  - Filters: level chips, date/time range (`From`/`To`), and text search
  - Paging (`Load Older Entries` + optional auto-load on scroll)
  - Clear error banner when an agent is unreachable or returns an auth/file error
  - Live Tail toggle using Server-Sent Events (SSE)
  - File download button
  - Upload any application log file (`.log`, `.txt`, `.json`, `.gz`) with format auto-detection (`.NET`, `Java`, `NLog`, `JSON`, custom regex), level summary counts, and user-friendly Error Highlight cards

### Pilot Demo, Docs & Tests
- [x] Working local demo (`npm run start:demo`) with 2 pilot apps (`order-service` regex + rotated + `.gz`, `auth-service` JSON + `.gz`) and an offline demo app for unreachable-agent testing
- [x] Unit and integration test suite (`test/*.test.js`)
- [x] `README.md` covering installation, adding new apps via config, and REST API reference

---

## What Is Pending

- [ ] **Point pilot configs at actual production/staging `[server]` and `[path]`**: Replace the placeholder `[App 1]`, `[App 2]`, `[path]`, and `[server]` values in `demo/agent1.config.json`, `demo/agent2.config.json`, and `demo/viewer.config.json` (or create production configs) with your real server hostnames/IPs, log folder paths, regex patterns, and strong random API tokens.
- [ ] **TLS / HTTPS termination**: Deploy Log Agent and Log Viewer behind Nginx/Caddy/IIS or add native HTTPS certificates so API tokens and user credentials are encrypted in transit across servers.
- [ ] **Service manager / OS installation**: Register Log Agent as a `systemd` unit (Linux) or Windows Service (NSSM/Task Scheduler) under a dedicated read-only service account on each application server.
- [ ] **Password hashing for production users**: Replace demo plaintext passwords in `viewer.config.json` with `scrypt:...` hashes (supported by `viewer/auth.js` via `hashPassword`).
- [ ] **Symlink test verification on Linux / elevated Windows**: Run `npm test` on target Linux host (or Developer Mode Windows) so the OS symlink-creation test executes instead of skipping due to Windows unprivileged symlink permissions.

