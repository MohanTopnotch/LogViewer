import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createAgentServer } from '../agent/server.js';
import { createViewerServer } from '../viewer/server.js';

async function listenEphemeral(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return `http://127.0.0.1:${addr.port}`;
}

test('end-to-end Log Agent + Log Viewer REST API integration', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-e2e-'));
  const app1Dir = path.join(tmpDir, 'app1');
  const app2Dir = path.join(tmpDir, 'app2');
  fs.mkdirSync(app1Dir, { recursive: true });
  fs.mkdirSync(app2Dir, { recursive: true });

  // Populate Pilot App 1 logs (regex + stack trace + raw + .gz)
  fs.writeFileSync(
    path.join(app1Dir, 'orders.log'),
    [
      'RAW BANNER LINE',
      '2026-12-16 10:00:01.000 INFO  [main] com.acme.Order - Started',
      '2026-12-16 10:00:02.000 ERROR [http-1] com.acme.Order - Order failed',
      'java.lang.IllegalArgumentException: Invalid SKU',
      '    at com.acme.Order.validate(Order.java:33)',
    ].join('\n') + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(app1Dir, 'orders.log.1.gz'),
    zlib.gzipSync(
      Buffer.from('2026-12-16 09:00:00.000 WARN  [main] com.acme.Order - Old warning\n', 'utf8')
    )
  );

  // Populate Pilot App 2 logs (JSON)
  fs.writeFileSync(
    path.join(app2Dir, 'auth.log'),
    [
      JSON.stringify({
        timestamp: '2026-12-16T10:05:00.000Z',
        level: 'INFO',
        thread: 'auth-1',
        logger: 'auth.Login',
        message: 'Login OK',
      }),
      JSON.stringify({
        timestamp: '2026-12-16T10:06:00.000Z',
        level: 'ERROR',
        thread: 'auth-2',
        logger: 'auth.Jwt',
        message: 'Token invalid',
        stackTrace: 'Error: bad sig\n    at verify(jwt.js:12)',
      }),
    ].join('\n') + '\n',
    'utf8'
  );

  const agent1CfgPath = path.join(tmpDir, 'agent1.json');
  const agent2CfgPath = path.join(tmpDir, 'agent2.json');
  const viewerCfgPath = path.join(tmpDir, 'viewer.json');

  fs.writeFileSync(
    agent1CfgPath,
    JSON.stringify({
      host: '127.0.0.1',
      port: 0,
      apiToken: 'token-a1',
      apps: [
        {
          id: 'order-service',
          name: 'Order Service',
          logDir: app1Dir,
          filePattern: 'orders.log*',
          format: { type: 'regex' },
        },
      ],
    })
  );

  fs.writeFileSync(
    agent2CfgPath,
    JSON.stringify({
      host: '127.0.0.1',
      port: 0,
      apiToken: 'token-a2',
      apps: [
        {
          id: 'auth-service',
          name: 'Auth Service',
          logDir: app2Dir,
          filePattern: 'auth.log*',
          format: { type: 'json' },
        },
      ],
    })
  );

  const agent1 = createAgentServer(agent1CfgPath);
  const agent2 = createAgentServer(agent2CfgPath);
  const agent1Url = await listenEphemeral(agent1);
  const agent2Url = await listenEphemeral(agent2);

  fs.writeFileSync(
    viewerCfgPath,
    JSON.stringify({
      host: '127.0.0.1',
      port: 0,
      agentTimeoutMs: 2000,
      sessionSecret: 'test-secret',
      users: [{ username: 'admin', displayName: 'Admin', role: 'admin', password: 'pw' }],
      applications: [
        {
          id: 'order-service',
          name: 'Order Service',
          agentUrl: agent1Url,
          agentAppId: 'order-service',
          apiToken: 'token-a1',
          agentConfigPath: agent1CfgPath,
        },
        {
          id: 'auth-service',
          name: 'Auth Service',
          agentUrl: agent2Url,
          agentAppId: 'auth-service',
          apiToken: 'token-a2',
        },
        {
          id: 'unreachable-app',
          name: 'Offline App',
          agentUrl: 'http://127.0.0.1:59999',
          agentAppId: 'offline',
          apiToken: 'unused',
        },
      ],
    })
  );

  const viewer = createViewerServer(viewerCfgPath);
  const viewerUrl = await listenEphemeral(viewer);

  try {
    // 1. Agent security: requires token & strictly read-only
    const unauthAgent = await fetch(`${agent1Url}/api/apps`);
    assert.equal(unauthAgent.status, 401);

    const postAgent = await fetch(`${agent1Url}/api/apps`, {
      method: 'POST',
      headers: { Authorization: 'Bearer token-a1' },
    });
    assert.equal(postAgent.status, 405);

    const travAgent = await fetch(`${agent1Url}/api/apps/order-service/files/..%2Forders.log/entries`, {
      headers: { Authorization: 'Bearer token-a1' },
    });
    assert.equal(travAgent.status, 403);

    // 2. Viewer auth required
    const unauthViewer = await fetch(`${viewerUrl}/api/apps`);
    assert.equal(unauthViewer.status, 401);

    // Bad login fails
    const badLogin = await fetch(`${viewerUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    // Good login sets session cookie
    const goodLogin = await fetch(`${viewerUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'pw' }),
    });
    assert.equal(goodLogin.status, 200);
    const cookie = goodLogin.headers.get('set-cookie').split(';')[0];

    // 3. List apps (must not expose agent apiToken)
    const appsRes = await fetch(`${viewerUrl}/api/apps`, { headers: { Cookie: cookie } });
    assert.equal(appsRes.status, 200);
    const appsBody = await appsRes.json();
    assert.equal(appsBody.applications.length, 3);
    assert.equal(appsBody.applications[0].apiToken, undefined);

    // 4. List & read App 1 regex logs (newest first, stack trace joined, raw line preserved)
    const files1 = await (await fetch(`${viewerUrl}/api/apps/order-service/files`, { headers: { Cookie: cookie } })).json();
    assert.equal(files1.files.length, 2);
    assert.ok(files1.logDir && files1.logDir.includes('app1'));
    assert.ok(files1.files[0].path && files1.files[0].path.endsWith('orders.log'));

    const entries1 = await (
      await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log/entries`, {
        headers: { Cookie: cookie },
      })
    ).json();
    assert.ok(entries1.filePath && entries1.filePath.endsWith('orders.log'));
    assert.equal(entries1.entries.length, 3);
    assert.equal(entries1.entries[0].level, 'ERROR');
    assert.ok(entries1.entries[0].stackTrace.includes('Order.java:33'));
    assert.equal(entries1.entries[2].level, 'RAW');
    assert.equal(entries1.entries[2].message, 'RAW BANNER LINE');

    // ?technologies= override works with multiple selected presets
    const multiTechEntries = await (
      await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log/entries?technologies=dotnet,java`, {
        headers: { Cookie: cookie },
      })
    ).json();
    assert.equal(multiTechEntries.entries.length, 3);
    assert.equal(multiTechEntries.entries[0].level, 'ERROR');

    // Read .gz file via Viewer REST API
    const gzEntries = await (
      await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log.1.gz/entries`, {
        headers: { Cookie: cookie },
      })
    ).json();
    assert.equal(gzEntries.entries.length, 1);
    assert.equal(gzEntries.entries[0].level, 'WARN');

    // 5. Read App 2 JSON logs via Viewer REST API
    const entries2 = await (
      await fetch(`${viewerUrl}/api/apps/auth-service/files/auth.log/entries?level=ERROR`, {
        headers: { Cookie: cookie },
      })
    ).json();
    assert.equal(entries2.entries.length, 1);
    assert.equal(entries2.entries[0].logger, 'auth.Jwt');

    // 6. Download log file via Viewer REST API
    const dlRes = await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log/download`, {
      headers: { Cookie: cookie },
    });
    assert.equal(dlRes.status, 200);
    assert.ok(dlRes.headers.get('content-disposition').includes('orders.log'));
    const dlText = await dlRes.text();
    assert.ok(dlText.includes('RAW BANNER LINE'));

    // 7. Tail endpoint detects newly appended log line
    const tailInit = await (
      await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log/tail`, {
        headers: { Cookie: cookie },
      })
    ).json();
    fs.appendFileSync(
      path.join(app1Dir, 'orders.log'),
      '2026-12-16 10:09:00.000 INFO [live] com.acme.Order - Live appended\n'
    );
    const tailNext = await (
      await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log/tail?afterOffset=${tailInit.offset}`, {
        headers: { Cookie: cookie },
      })
    ).json();
    assert.equal(tailNext.entries.length, 1);
    assert.equal(tailNext.entries[0].message, 'Live appended');

    // 8. Clear error message when agent is unreachable
    const offlineRes = await fetch(`${viewerUrl}/api/apps/unreachable-app/files`, {
      headers: { Cookie: cookie },
    });
    assert.equal(offlineRes.status, 502);
    const offlineBody = await offlineRes.json();
    assert.ok(offlineBody.message.includes('Unable to reach Log Agent for "Offline App"'));

    // 9. SSE Live Tail /stream delivers newly appended log lines
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log/stream`, {
      headers: { Cookie: cookie },
      signal: sseAbort.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.ok(sseRes.headers.get('content-type').includes('text/event-stream'));

    const sseReader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    // Read initial heartbeat event
    const firstChunk = await sseReader.read();
    const firstText = decoder.decode(firstChunk.value || new Uint8Array());
    assert.ok(firstText.includes('event: heartbeat'));

    // Append a live line and read the pushed SSE entries event
    fs.appendFileSync(
      path.join(app1Dir, 'orders.log'),
      '2026-12-16 10:10:00.000 ERROR [sse] com.acme.Order - SSE live error\n'
    );
    let sseAccum = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      const nextChunk = await sseReader.read();
      if (nextChunk.done) break;
      sseAccum += decoder.decode(nextChunk.value);
      if (sseAccum.includes('SSE live error')) break;
    }
    sseAbort.abort();
    assert.ok(sseAccum.includes('event: entries'));
    assert.ok(sseAccum.includes('SSE live error'));

    // 10. Config-only addition of a new application without restarting viewer
    const updatedCfg = JSON.parse(fs.readFileSync(viewerCfgPath, 'utf8'));
    updatedCfg.applications.push({
      id: 'orders-copy',
      name: 'Orders Alias (Config-Only)',
      agentUrl: agent1Url,
      agentAppId: 'order-service',
      apiToken: 'token-a1',
    });
    // Ensure mtime changes reliably
    const futureTime = new Date(Date.now() + 2000);
    fs.writeFileSync(viewerCfgPath, JSON.stringify(updatedCfg));
    fs.utimesSync(viewerCfgPath, futureTime, futureTime);

    const refreshedApps = await (await fetch(`${viewerUrl}/api/apps`, { headers: { Cookie: cookie } })).json();
    assert.equal(refreshedApps.applications.length, 4);
    assert.ok(refreshedApps.applications.some((a) => a.id === 'orders-copy'));

    // 10b. Changing logDir on agent config immediately fetches from the new folder without restart
    const altDir = path.join(tmpDir, 'app1-alt');
    fs.mkdirSync(altDir, { recursive: true });
    fs.writeFileSync(
      path.join(altDir, 'orders.log'),
      '2026-12-16 12:00:00.000 ERROR [main] com.acme.Alt - Switched folder error\n',
      'utf8'
    );
    const updatedAgentCfg = JSON.parse(fs.readFileSync(agent1CfgPath, 'utf8'));
    updatedAgentCfg.apps[0].logDir = altDir;
    const futureAgentTime = new Date(Date.now() + 2500);
    fs.writeFileSync(agent1CfgPath, JSON.stringify(updatedAgentCfg));
    fs.utimesSync(agent1CfgPath, futureAgentTime, futureAgentTime);

    const switchedEntries = await (
      await fetch(`${viewerUrl}/api/apps/order-service/files/orders.log/entries`, {
        headers: { Cookie: cookie },
      })
    ).json();
    assert.ok(switchedEntries.logDir.includes('app1-alt'));
    assert.equal(switchedEntries.entries[0].message, 'Switched folder error');

    // 10c. Admin UI REST API: GET / PUT /api/apps/:appId/config changes logDir or switches to another server
    const getCfgRes = await (
      await fetch(`${viewerUrl}/api/apps/order-service/config`, { headers: { Cookie: cookie } })
    ).json();
    assert.equal(getCfgRes.canEditLogDir, true);
    assert.ok(getCfgRes.logDir.includes('app1-alt'));

    // Invalid logDir fails cleanly and keeps previous working config
    const badCfgRes = await fetch(`${viewerUrl}/api/apps/order-service/config`, {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ logDir: path.join(tmpDir, 'non-existent-folder') }),
    });
    assert.equal(badCfgRes.status, 400);

    // Valid new logDir updates agent config & fetches files immediately
    const altDir2 = path.join(tmpDir, 'app1-ui-dir');
    fs.mkdirSync(altDir2, { recursive: true });
    fs.writeFileSync(
      path.join(altDir2, 'orders-ui.log'),
      '2026-12-16 12:30:00.000 WARN [ui] com.acme.Ui - Loaded from UI-configured path\n',
      'utf8'
    );
    await new Promise((r) => setTimeout(r, 25));
    const putDirRes = await fetch(`${viewerUrl}/api/apps/order-service/config`, {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ logDir: altDir2, filePattern: '*.log*' }),
    });
    assert.equal(putDirRes.status, 200);
    const putDirBody = await putDirRes.json();
    assert.ok(putDirBody.files.some((f) => f.name === 'orders-ui.log'));

    // Switching agentUrl to a different server (agent2Url) fetches from that remote server immediately
    await new Promise((r) => setTimeout(r, 25));
    const putRemoteRes = await fetch(`${viewerUrl}/api/apps/order-service/config`, {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentUrl: agent2Url,
        agentAppId: 'auth-service',
        apiToken: 'token-a2',
      }),
    });
    assert.equal(putRemoteRes.status, 200);
    const putRemoteBody = await putRemoteRes.json();
    assert.ok(putRemoteBody.files.some((f) => f.name === 'auth.log'));

    // 11. Upload any application log file -> auto-detect format, compute error summary, query & delete
    const sampleDotnetLog = [
      '2026-12-16 11:00:01.100 +05:30 [INF] (1) App1.Startup: Service ready',
      '2026-12-16 11:00:02.200 +05:30 [WRN] (3) App1.Cache: Cache miss spike',
      '2026-12-16 11:00:03.300 +05:30 [ERR] (5) App1.Payment: Payment gateway failed',
      'System.InvalidOperationException: Bad gateway 502',
      '---> System.TimeoutException: Timed out after 3s',
      '   at App1.Payment.Charge() in C:\\src\\Payment.cs:line 44',
      '--- End of inner exception stack trace ---',
    ].join('\n') + '\n';

    const upRes = await fetch(`${viewerUrl}/api/uploads?fileName=custom-dotnet.log&format=auto`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream' },
      body: sampleDotnetLog,
    });
    assert.equal(upRes.status, 201);
    const upBody = await upRes.json();
    assert.equal(upBody.upload.formatPreset, 'dotnet');
    assert.equal(upBody.upload.summary.errorCount, 1);
    assert.equal(upBody.upload.summary.warnCount, 1);
    assert.equal(upBody.upload.recentErrors.length, 1);
    assert.ok(upBody.upload.recentErrors[0].exceptionHeadline.includes('System.InvalidOperationException'));

    const uploadId = upBody.upload.id;

    // List uploads
    const listUp = await (await fetch(`${viewerUrl}/api/uploads`, { headers: { Cookie: cookie } })).json();
    assert.equal(listUp.uploads.length, 1);

    // Fetch summary & filtered entries from uploaded log
    const sumUp = await (
      await fetch(`${viewerUrl}/api/uploads/${uploadId}/summary`, { headers: { Cookie: cookie } })
    ).json();
    assert.equal(sumUp.summary.errorCount, 1);

    const errEntriesUp = await (
      await fetch(`${viewerUrl}/api/uploads/${uploadId}/entries?level=ERROR&logger=Payment`, {
        headers: { Cookie: cookie },
      })
    ).json();
    assert.equal(errEntriesUp.entries.length, 1);
    assert.ok(errEntriesUp.entries[0].stackTrace.includes('Payment.cs:line 44'));

    // Download uploaded log
    const dlUp = await fetch(`${viewerUrl}/api/uploads/${uploadId}/download`, { headers: { Cookie: cookie } });
    assert.equal(dlUp.status, 200);
    assert.ok((await dlUp.text()).includes('Payment gateway failed'));

    // Delete uploaded log
    const delUp = await fetch(`${viewerUrl}/api/uploads/${uploadId}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(delUp.status, 200);

    // 12. Merged All Files (/api/apps/:appId/entries) merges multiple files newest-first with sourceFile
    fs.writeFileSync(
      path.join(altDir2, 'orders-ui-2.log'),
      [
        '2026-12-16 12:25:00.000 INFO  [main] com.acme.Web - Early extra log init',
        '2026-12-16 12:35:00.000 ERROR [http-2] com.acme.Web - Late extra log error',
      ].join('\n') + '\n',
      'utf8'
    );
    const mergedRes = await fetch(`${viewerUrl}/api/apps/orders-copy/entries?pageSize=10`, {
      headers: { Cookie: cookie },
    });
    assert.equal(mergedRes.status, 200);
    const mergedBody = await mergedRes.json();
    assert.equal(mergedBody.fileName, 'All Files (Merged)');
    assert.equal(mergedBody.filesScanned, 2);
    assert.equal(mergedBody.entries[0].sourceFile, 'orders-ui-2.log');
    assert.equal(mergedBody.entries[0].level, 'ERROR');
    assert.equal(mergedBody.entries[1].sourceFile, 'orders-ui.log');
    assert.equal(mergedBody.entries[1].level, 'WARN');
    assert.ok(mergedBody.entries.some((e) => e.sourceFile === 'orders-ui-2.log' && e.message.includes('Early extra log init')));

    // 13. Exact count /summary endpoints (single file and merged)
    const fileSumRes = await fetch(`${viewerUrl}/api/apps/orders-copy/files/orders-ui-2.log/summary`, {
      headers: { Cookie: cookie },
    });
    assert.equal(fileSumRes.status, 200);
    const fileSum = await fileSumRes.json();
    assert.equal(fileSum.exact, true);
    assert.equal(fileSum.total, 2);
    assert.equal(fileSum.info, 1);
    assert.equal(fileSum.error, 1);
    assert.equal(fileSum.warn, 0);

    const mergedSumRes = await fetch(`${viewerUrl}/api/apps/orders-copy/summary`, {
      headers: { Cookie: cookie },
    });
    assert.equal(mergedSumRes.status, 200);
    const mergedSum = await mergedSumRes.json();
    assert.equal(mergedSum.exact, true);
    assert.equal(mergedSum.total, 3);
    assert.equal(mergedSum.info, 1);
    assert.equal(mergedSum.error, 1);
    assert.equal(mergedSum.warn, 1);

    // 14. Error Clustering & Deduplication /clusters endpoints
    const clusterRes = await fetch(`${viewerUrl}/api/apps/orders-copy/clusters`, {
      headers: { Cookie: cookie },
    });
    assert.equal(clusterRes.status, 200);
    const clusterBody = await clusterRes.json();
    assert.equal(clusterBody.clusterCount, 2);
    assert.equal(clusterBody.scannedEntries, 2);
    assert.equal(clusterBody.clusters[0].count, 1);
    assert.ok(clusterBody.clusters.some((c) => c.level === 'ERROR'));
    assert.ok(clusterBody.clusters.some((c) => c.level === 'WARN'));
  } finally {
    viewer.close();
    agent1.close();
    agent2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
