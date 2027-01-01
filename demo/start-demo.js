import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAgentServer } from '../agent/server.js';
import { createViewerServer } from '../viewer/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const agent1ConfigPath = path.join(__dirname, 'agent1.config.json');
const agent2ConfigPath = path.join(__dirname, 'agent2.config.json');
const viewerConfigPath = path.join(__dirname, 'viewer.config.json');

const agent1 = createAgentServer(agent1ConfigPath);
const agent2 = createAgentServer(agent2ConfigPath);
const viewer = createViewerServer(viewerConfigPath);

const cfg1 = agent1.getConfig();
const cfg2 = agent2.getConfig();
const cfgV = viewer.getConfig();

await new Promise((resolve) => agent1.listen(cfg1.port, cfg1.host, resolve));
console.log(`[Demo] Agent 1 (App 1 - .NET) listening on http://${cfg1.host}:${cfg1.port}`);

await new Promise((resolve) => agent2.listen(cfg2.port, cfg2.host, resolve));
console.log(`[Demo] Agent 2 (App 2 - Java) listening on http://${cfg2.host}:${cfg2.port}`);

await new Promise((resolve) => viewer.listen(cfgV.port, cfgV.host, resolve));
console.log(`[Demo] Log Viewer Web UI & API listening on http://${cfgV.host}:${cfgV.port}`);
console.log('[Demo] Demo users: admin / admin123  or  operator / ops123');

// Optional --live flag appends sample entries every 3 seconds to demonstrate Live Tail
if (process.argv.includes('--live')) {
  const dotnetLogPath = path.join(__dirname, 'logs', 'app1-dotnet', 'application.log');
  const javaLogPath = path.join(__dirname, 'logs', 'app2-java', 'app.log');
  let counter = 1;
  console.log('[Demo] --live mode active: appending new .NET and Java log lines every 3s.');
  setInterval(() => {
    const now = new Date();
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    const ts = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}`;

    const dotnetLvl = counter % 5 === 0 ? 'ERR' : counter % 3 === 0 ? 'WRN' : 'INF';
    const dotnetLine = `${ts} +05:30 [${dotnetLvl}] (12) App1.LiveMonitor: Live .NET heartbeat event #${counter}\n`;
    fs.appendFileSync(dotnetLogPath, dotnetLine, 'utf8');

    const javaLvl = counter % 5 === 0 ? 'ERROR' : counter % 3 === 0 ? 'WARN' : 'INFO';
    const javaLine = `${ts} ${javaLvl.padEnd(5)} [Thread-1] PaymentService - Live Java event #${counter}\n`;
    fs.appendFileSync(javaLogPath, javaLine, 'utf8');
    counter++;
  }, 3000);
}

function shutdown() {
  console.log('\n[Demo] Shutting down servers...');
  viewer.close();
  agent1.close();
  agent2.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
