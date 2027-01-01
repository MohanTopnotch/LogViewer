import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  OpenSourceLlmError,
  assertOpenSourceLocalUrl,
  checkOpenSourceLlmStatus,
  explainEntryWithOpenSourceLlm,
  summarizeClustersWithOpenSourceLlm,
} from '../viewer/ai/openSourceLlm.js';
import { redactSensitiveText } from '../viewer/ai/redact.js';

test('redactSensitiveText masks tokens, passwords, JDBC credentials, and emails', () => {
  const raw =
    'Authorization: Bearer abcdef123456789 password=SuperSecret123 jdbc:mysql://user:MyDbPass@127.0.0.1:3306/db user=john.doe@acme.com';
  const clean = redactSensitiveText(raw);
  assert.ok(!clean.includes('abcdef123456789'));
  assert.ok(!clean.includes('SuperSecret123'));
  assert.ok(!clean.includes('MyDbPass'));
  assert.ok(!clean.includes('john.doe@acme.com'));
  assert.ok(clean.includes('[REDACTED_TOKEN]'));
  assert.ok(clean.includes('[REDACTED_EMAIL]'));
});

test('assertOpenSourceLocalUrl allows local/LAN hosts and blocks external cloud SaaS APIs', () => {
  assert.doesNotThrow(() => assertOpenSourceLocalUrl('http://127.0.0.1:11434'));
  assert.doesNotThrow(() => assertOpenSourceLocalUrl('http://192.168.5.194:11434'));

  for (const cloudUrl of [
    'https://api.openai.com/v1',
    'https://generativelanguage.googleapis.com',
    'https://api.anthropic.com',
    'https://myorg.openai.azure.com',
  ]) {
    assert.throws(
      () => assertOpenSourceLocalUrl(cloudUrl),
      (err) => err instanceof OpenSourceLlmError && err.code === 'CLOUD_LLM_BLOCKED'
    );
  }
});

test('openSourceLlm communicates with local Ollama-compatible server, redacts PII, and caches results', async () => {
  let chatCalls = 0;
  let lastReceivedPrompt = '';

  const mockOllama = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'qwen2.5-coder:7b' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
      chatCalls++;
      let body = '';
      req.on('data', (c) => {
        body += c.toString();
      });
      req.on('end', () => {
        const parsed = JSON.parse(body);
        lastReceivedPrompt = parsed.messages?.[1]?.content || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            message: {
              content: JSON.stringify({
                summary: 'Database pool failed to reach MySQL.',
                rootCause: 'Communications link failure on port 3306.',
                suggestedChecks: ['Verify MySQL service is running', 'Check firewall on port 3306'],
              }),
            },
          })
        );
      });
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => mockOllama.listen(0, '127.0.0.1', resolve));
  const { port } = mockOllama.address();
  const aiConfig = {
    enabled: true,
    provider: 'ollama',
    baseUrl: `http://127.0.0.1:${port}`,
    model: 'qwen2.5-coder:7b',
    timeoutMs: 5000,
    redactPii: true,
    cacheTtlSeconds: 60,
  };

  try {
    const status = await checkOpenSourceLlmStatus(aiConfig);
    assert.equal(status.reachable, true);
    assert.deepEqual(status.models, ['qwen2.5-coder:7b']);

    const entry = {
      level: 'ERROR',
      logger: 'JDBCExceptionReporter',
      message: 'Cannot create PoolableConnectionFactory for admin@company.com token=SecretXYZ',
      stackTrace: 'java.sql.SQLException: Communications link failure',
    };

    const first = await explainEntryWithOpenSourceLlm(entry, aiConfig);
    assert.equal(first.cached, false);
    assert.equal(first.model, 'qwen2.5-coder:7b');
    assert.ok(first.summary.includes('MySQL'));
    assert.equal(first.suggestedChecks.length, 2);
    assert.ok(!lastReceivedPrompt.includes('admin@company.com'));
    assert.ok(!lastReceivedPrompt.includes('SecretXYZ'));

    // Second identical call returns cached response without hitting Ollama again
    const second = await explainEntryWithOpenSourceLlm(entry, aiConfig);
    assert.equal(second.cached, true);
    assert.equal(chatCalls, 1);

    const clusterSummary = await summarizeClustersWithOpenSourceLlm(
      {
        scannedEntries: 120,
        clusterCount: 1,
        clusters: [
          {
            level: 'ERROR',
            title: 'DB Pool Failure',
            count: 120,
            firstSeen: '11:47:00',
            latestSeen: '12:02:00',
            logger: 'JDBCExceptionReporter',
            template: 'Cannot create PoolableConnectionFactory',
          },
        ],
      },
      aiConfig
    );
    assert.ok(clusterSummary.overview.length > 0);
  } finally {
    mockOllama.close();
  }
});

