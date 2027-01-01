import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildFilters } from '../agent/parser.js';
import { readLogEntries, readMergedLogEntries, readPlainFileReverse, tailLogFile } from '../agent/reader.js';

test('readPlainFileReverse preserves multi-line stack traces across small chunk boundaries and pages newest-first', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-rev-'));
  const filePath = path.join(tmpDir, 'app.log');
  try {
    const lines = [];
    for (let i = 1; i <= 30; i++) {
      const sec = String(i).padStart(2, '0');
      lines.push(`2026-12-16 10:00:${sec}.000 ERROR [w-1] com.acme.Test - Failure #${i}`);
      lines.push(`java.lang.RuntimeException: Boom ${i}`);
      lines.push(`    at com.acme.Test.run(Test.java:${100 + i})`);
      lines.push(`    at com.acme.Main.main(Main.java:10)`);
    }
    fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');

    // Tiny chunkSize (200 bytes) forces chunk splits right in the middle of stack traces
    const page1 = await readPlainFileReverse(
      filePath,
      { type: 'regex' },
      buildFilters(),
      { page: 1, pageSize: 10, chunkSize: 200 }
    );

    assert.equal(page1.entries.length, 10);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.entries[0].message, 'Failure #30');
    assert.ok(page1.entries[0].stackTrace.includes('Boom 30'));
    assert.ok(page1.entries[0].stackTrace.includes('Main.java:10'));
    assert.equal(page1.entries[9].message, 'Failure #21');
    assert.ok(page1.entries[9].stackTrace.includes('Boom 21'));

    const page2 = await readPlainFileReverse(
      filePath,
      { type: 'regex' },
      buildFilters(),
      { page: 2, pageSize: 10, chunkSize: 200 }
    );
    assert.equal(page2.entries.length, 10);
    assert.equal(page2.hasMore, true);
    assert.equal(page2.entries[0].message, 'Failure #20');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readPlainFileReverse reads large files from the end without scanning the entire file', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-big-'));
  const filePath = path.join(tmpDir, 'large.log');
  try {
    const line = '2026-12-16 10:00:00.000 INFO  [worker-1] com.acme.Big - Processing large payload item number ';
    const chunks = [];
    for (let i = 1; i <= 20000; i++) {
      chunks.push(`${line}${i}\n`);
    }
    fs.writeFileSync(filePath, chunks.join(''), 'utf8');
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1_500_000);

    const res = await readPlainFileReverse(
      filePath,
      { type: 'regex' },
      buildFilters(),
      { page: 1, pageSize: 25 }
    );

    assert.equal(res.entries.length, 25);
    assert.equal(res.entries[0].message, 'Processing large payload item number 20000');
    assert.equal(res.hasMore, true);
    // Should only scan ~64KB from the end, nowhere near 1.5MB
    assert.ok(res.bytesScanned <= 131072, `Expected <= 128KB scanned, got ${res.bytesScanned}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readLogEntries reads rotated .gz files newest-first with filters', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-gz-'));
  const gzPath = path.join(tmpDir, 'app.log.1.gz');
  try {
    const raw = [
      '2026-12-16 09:00:01.000 INFO  [main] com.acme.Gz - First line',
      '2026-12-16 09:00:02.000 ERROR [main] com.acme.Gz - Second line failed',
      '    at com.acme.Gz.fail(Gz.java:12)',
      '2026-12-16 09:00:03.000 WARN  [main] com.acme.Gz - Third line warning',
    ].join('\n') + '\n';
    fs.writeFileSync(gzPath, zlib.gzipSync(Buffer.from(raw, 'utf8')));

    const all = await readLogEntries(gzPath, { type: 'regex' }, buildFilters(), { page: 1, pageSize: 10 });
    assert.equal(all.entries.length, 3);
    assert.equal(all.entries[0].level, 'WARN');
    assert.equal(all.entries[1].level, 'ERROR');
    assert.ok(all.entries[1].stackTrace.includes('Gz.java:12'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('tailLogFile reads newly appended lines and handles file truncation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-tail-'));
  const filePath = path.join(tmpDir, 'live.log');
  try {
    fs.writeFileSync(filePath, '2026-12-16 10:00:01.000 INFO [m] a - initial\n', 'utf8');

    const init = await tailLogFile(filePath, { type: 'regex' }, null);
    assert.equal(init.entries.length, 0);
    assert.ok(init.offset > 0);

    fs.appendFileSync(filePath, '2026-12-16 10:00:02.000 WARN [m] a - appended line\n', 'utf8');
    const step1 = await tailLogFile(filePath, { type: 'regex' }, init.offset);
    assert.equal(step1.reset, false);
    assert.equal(step1.entries.length, 1);
    assert.equal(step1.entries[0].message, 'appended line');

    // Simulate file truncation/rotation
    fs.writeFileSync(filePath, '2026-12-16 10:01:00.000 INFO [m] a - rotated\n', 'utf8');
    const step2 = await tailLogFile(filePath, { type: 'regex' }, step1.offset);
    assert.equal(step2.reset, true);
    assert.equal(step2.entries.length, 1);
    assert.equal(step2.entries[0].message, 'rotated');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readLogEntries supports format.type="auto" for non-Java/non-.NET logs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-auto-'));
  const filePath = path.join(tmpDir, 'php.log');
  try {
    fs.writeFileSync(
      filePath,
      [
        '[2026-12-17 10:05:01] production.INFO: Scheduler OK',
        '[2026-12-17 10:07:22] production.ERROR: Database unreachable',
      ].join('\n') + '\n',
      'utf8'
    );
    const res = await readLogEntries(filePath, { type: 'auto' }, buildFilters(), { page: 1, pageSize: 10 });
    assert.equal(res.entries.length, 2);
    assert.equal(res.entries[0].level, 'ERROR');
    assert.equal(res.entries[0].logger, 'production');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readMergedLogEntries narrows dated files by from/to date range beyond maxFiles cap', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-merged-range-'));
  try {
    const oldFile = path.join(tmpDir, 'catalina.2026-09-02.log');
    const new1 = path.join(tmpDir, 'catalina.2026-12-16.log');
    const new2 = path.join(tmpDir, 'catalina.2026-12-17.log');

    fs.writeFileSync(
      oldFile,
      '02-Sep-2026 11:20:00.100 INFO [main] org.acme.Old Target September entry\n',
      'utf8'
    );
    fs.writeFileSync(
      new1,
      '16-Dec-2026 10:00:00.100 INFO [main] org.acme.New1 December 16 entry\n',
      'utf8'
    );
    fs.writeFileSync(
      new2,
      '17-Dec-2026 10:00:00.100 INFO [main] org.acme.New2 December 17 entry\n',
      'utf8'
    );

    const files = [
      { name: 'catalina.2026-12-17.log', path: new2, size: 100, lastModified: '2026-12-17T12:00:00.000Z', isGzip: false, fileDate: '2026-12-17' },
      { name: 'catalina.2026-12-16.log', path: new1, size: 100, lastModified: '2026-12-16T12:00:00.000Z', isGzip: false, fileDate: '2026-12-16' },
      { name: 'catalina.2026-09-02.log', path: oldFile, size: 100, lastModified: '2026-09-02T12:00:00.000Z', isGzip: false, fileDate: '2026-09-02' },
    ];

    const filters = buildFilters({ from: '2026-09-02', to: '2026-09-02' });
    const res = await readMergedLogEntries(files, { type: 'auto' }, filters, { page: 1, pageSize: 10, maxFiles: 1 });
    assert.equal(res.filesScanned, 1);
    assert.equal(res.entries.length, 1);
    assert.equal(res.entries[0].sourceFile, 'catalina.2026-09-02.log');
    assert.equal(res.entries[0].message, 'Target September entry');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

