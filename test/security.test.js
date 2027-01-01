import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SecurityError,
  compileFilePattern,
  listSafeLogFiles,
  resolveSafeLogFile,
  verifyToken,
} from '../agent/security.js';

test('verifyToken performs constant-time validation', () => {
  assert.equal(verifyToken('secret-123', 'secret-123'), true);
  assert.equal(verifyToken('secret-124', 'secret-123'), false);
  assert.equal(verifyToken('', 'secret-123'), false);
  assert.equal(verifyToken(null, 'secret-123'), false);
});

test('resolveSafeLogFile blocks ../, slashes, encoded traversal, and non-matching files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-sec-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'app.log'), '2026-12-16 10:00:00.000 INFO [m] a - ok\n');
    fs.writeFileSync(path.join(tmpDir, '.env'), 'SECRET=123\n');

    const appConfig = { id: 'test', logDir: tmpDir, filePattern: '*.log*' };

    // Valid file succeeds
    const valid = resolveSafeLogFile(appConfig, 'app.log');
    assert.equal(path.basename(valid.resolvedPath), 'app.log');

    // Path traversal blocked
    for (const bad of ['../etc/passwd', '..\\app.log', '%2e%2e%2fapp.log', 'sub/app.log', 'app.log\0.txt']) {
      assert.throws(
        () => resolveSafeLogFile(appConfig, bad),
        (err) => err instanceof SecurityError && (err.code === 'PATH_TRAVERSAL_BLOCKED' || err.statusCode === 403)
      );
    }

    // Non-matching pattern (.env) blocked
    assert.throws(
      () => resolveSafeLogFile(appConfig, '.env'),
      (err) => err instanceof SecurityError && err.code === 'FILE_PATTERN_MISMATCH'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('symlinks inside logDir are blocked and excluded from listing', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-sym-'));
  const outsideFile = path.join(os.tmpdir(), `outside-${Date.now()}.log`);
  fs.writeFileSync(outsideFile, 'outside secret log\n');
  fs.writeFileSync(path.join(tmpDir, 'real.log'), 'real log\n');

  const symlinkPath = path.join(tmpDir, 'linked.log');
  let symlinkCreated = false;
  try {
    fs.symlinkSync(outsideFile, symlinkPath);
    symlinkCreated = true;
  } catch {
    // On Windows without Developer Mode/admin privilege, file symlink creation can throw EPERM
    symlinkCreated = false;
  }

  try {
    const appConfig = { id: 'test', logDir: tmpDir, filePattern: '*.log*' };

    if (!symlinkCreated) {
      t.skip('OS prevented creating symlink without elevated privileges');
      return;
    }

    const files = listSafeLogFiles(appConfig);
    assert.deepEqual(files.map((f) => f.name), ['real.log']);

    assert.throws(
      () => resolveSafeLogFile(appConfig, 'linked.log'),
      (err) => err instanceof SecurityError && err.code === 'SYMLINK_BLOCKED'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(outsideFile, { force: true });
  }
});

test('compileFilePattern supports comma-separated globs and today-dated files stay active', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-viewer-dated-'));
  try {
    const matcher = compileFilePattern('*.log*,*.txt*');
    assert.equal(matcher.test('catalina.2026-12-18.log'), true);
    assert.equal(matcher.test('app-errors.TXT'), true);
    assert.equal(matcher.test('notes.md'), false);

    const now = new Date();
    const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const yesterday = new Date(now.getTime() - 86400000);
    const yesterdayYmd = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

    fs.writeFileSync(path.join(tmpDir, `catalina.${todayYmd}.log`), 'today catalina\n');
    fs.writeFileSync(path.join(tmpDir, `localhost.${todayYmd}.txt`), 'today localhost\n');
    fs.writeFileSync(path.join(tmpDir, `catalina.${yesterdayYmd}.log`), 'yesterday catalina\n');
    fs.writeFileSync(path.join(tmpDir, 'app.log.1'), 'numeric rotated\n');

    const files = listSafeLogFiles({ id: 'test', logDir: tmpDir, filePattern: '*.log*,*.txt*' });
    const byName = Object.fromEntries(files.map((f) => [f.name, f]));

    assert.equal(byName[`catalina.${todayYmd}.log`].isRotated, false);
    assert.equal(byName[`catalina.${todayYmd}.log`].fileDate, todayYmd);
    assert.equal(byName[`localhost.${todayYmd}.txt`].isRotated, false);
    assert.equal(byName[`catalina.${yesterdayYmd}.log`].isRotated, true);
    assert.equal(byName['app.log.1'].isRotated, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

