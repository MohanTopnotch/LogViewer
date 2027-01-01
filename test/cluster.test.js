import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterEntries, normalizeTemplateText } from '../viewer/ai/cluster.js';

test('normalizeTemplateText replaces variable IDs, timestamps, IPs, emails, and numbers', () => {
  const s = normalizeTemplateText(
    '2026-12-16 11:47:49 User 46 (a.b@test.com) req_159d65e2b5c512be failed from 192.168.5.194:8080 punch #333'
  );
  assert.equal(
    s,
    '<TIME> User <NUM> (<EMAIL>) <REQ_ID> failed from <IP> punch #<NUM>'
  );
});

test('clusterEntries groups 240 identical DB pool failures into 1 incident and surfaces secondary NullPointerException', () => {
  const entries = [];
  for (let i = 0; i < 240; i++) {
    const min = 47 + Math.floor(i / 15); // spans 11:47 .. 12:02
    const hh = min >= 60 ? 12 : 11;
    const mm = String(min % 60).padStart(2, '0');
    const ss = String((i % 15) * 3).padStart(2, '0');
    const time = `2026-12-16 ${String(hh).padStart(2, '0')}:${mm}:${ss},100`;
    entries.push({
      lineNumber: i + 1,
      time,
      timeMs: Date.parse(`2026-12-16T${String(hh).padStart(2, '0')}:${mm}:${ss}.100Z`),
      level: 'ERROR',
      logger: 'org.hibernate.util.JDBCExceptionReporter',
      message: `logExceptions - Cannot create PoolableConnectionFactory (Communications link failure, attempt ${i + 1})`,
      stackTrace: 'java.sql.SQLException: Cannot create PoolableConnectionFactory',
      sourceFile: 'evams_Error_log.log',
    });
  }

  entries.push({
    lineNumber: 999,
    time: '2026-12-16 12:01:10,500',
    timeMs: Date.parse('2026-12-16T12:01:10.500Z'),
    level: 'ERROR',
    logger: 'com.tssil.evams.visitor.VisitorController',
    message: 'Request failed for visitor 8842',
    stackTrace: 'java.lang.NullPointerException: visitor name is null\n\tat VisitorController.java:102',
    sourceFile: 'evams_Error_log.log',
  });

  const result = clusterEntries(entries);
  assert.equal(result.scannedEntries, 241);
  assert.equal(result.clusterCount, 2);

  assert.equal(result.clusters[0].title, 'DB Pool Failure (Cannot create PoolableConnectionFactory)');
  assert.equal(result.clusters[0].count, 240);
  assert.ok(result.clusters[0].firstSeen.includes('11:47'));
  assert.ok(result.clusters[0].latestSeen.includes('12:02'));

  assert.equal(result.clusters[1].title, 'Java NullPointerException');
  assert.equal(result.clusters[1].count, 1);
  assert.equal(result.clusters[1].logger, 'com.tssil.evams.visitor.VisitorController');
});
