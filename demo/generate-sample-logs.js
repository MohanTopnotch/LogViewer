import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app1Dir = path.join(__dirname, 'logs', 'app1-dotnet');
const app2Dir = path.join(__dirname, 'logs', 'app2-java');
const app2JsonDir = path.join(__dirname, 'logs', 'app2-json');
const app3MultiDir = path.join(__dirname, 'logs', 'app3-multitech');

// Remove legacy demo folders if present
fs.rmSync(path.join(__dirname, 'logs', 'app1-orders'), { recursive: true, force: true });
fs.rmSync(path.join(__dirname, 'logs', 'app2-auth'), { recursive: true, force: true });

fs.mkdirSync(app1Dir, { recursive: true });
fs.mkdirSync(app2Dir, { recursive: true });
fs.mkdirSync(app2JsonDir, { recursive: true });
fs.mkdirSync(app3MultiDir, { recursive: true });

function pad(n, width = 2) {
  return String(n).padStart(width, '0');
}

function fmtTime(baseMs, offsetSec, ms = 120) {
  const d = new Date(baseMs + offsetSec * 1000 + ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

const baseTime = new Date('2026-12-16T10:00:00.000').getTime();

// =========================================================================
// APP 1: .NET Application (application.log, error.log, debug.log, .gz)
// =========================================================================
const dotnetMainLines = [
  '=== .NET 8 Billing & Orders Host Starting (Environment: Production) ===',
  `${fmtTime(baseTime, 1, 15)} +05:30 [INF] (1) Microsoft.Hosting.Lifetime: Application started. Press Ctrl+C to shut down.`,
  `${fmtTime(baseTime, 2, 40)} +05:30 [DBG] (4) App1.Data.SqlConnectionPool: Initialized connection pool (MaxPoolSize=50)`,
];
const dotnetErrorLines = [];
const dotnetDebugLines = [
  `${fmtTime(baseTime, 2, 40)} +05:30 [DBG] (4) App1.Data.SqlConnectionPool: Initialized connection pool (MaxPoolSize=50)`,
];

for (let i = 1; i <= 130; i++) {
  const off = 4 + i * 3;
  const threadId = (i % 12) + 5;
  if (i % 22 === 0) {
    const errBlock = [
      `${fmtTime(baseTime, off, 310)} +05:30 [ERR] (${threadId}) App1.Billing.PaymentGatewayClient: Payment authorization failed for invoice INV-${2000 + i}`,
      `System.InvalidOperationException: Payment gateway returned HTTP 502 BadGateway`,
      `---> System.TimeoutException: The operation has timed out after 3000ms.`,
      `   at App1.Billing.HttpClientWrapper.SendAsync(HttpRequestMessage req) in C:\\src\\App1\\Billing\\HttpClientWrapper.cs:line 78`,
      `--- End of inner exception stack trace ---`,
      `   at App1.Billing.PaymentGatewayClient.AuthorizeAsync(PaymentRequest req) in C:\\src\\App1\\Billing\\PaymentGatewayClient.cs:line 114`,
      `   at App1.Controllers.CheckoutController.Pay(CheckoutDto dto) in C:\\src\\App1\\Controllers\\CheckoutController.cs:line 52`,
    ];
    dotnetMainLines.push(...errBlock);
    dotnetErrorLines.push(...errBlock);
  } else if (i % 10 === 0) {
    dotnetMainLines.push(
      `${fmtTime(baseTime, off, 512)} +05:30 [WRN] (${threadId}) App1.Cache.RedisCacheProvider: Redis latency spike detected (duration=240ms)`
    );
  } else if (i % 3 === 0) {
    const dbgLine = `${fmtTime(baseTime, off, 95)} +05:30 [DBG] (${threadId}) App1.Services.OrderValidator: Validated ${(i % 5) + 1} line items for request req-${i}`;
    dotnetMainLines.push(dbgLine);
    dotnetDebugLines.push(dbgLine);
  } else {
    dotnetMainLines.push(
      `${fmtTime(baseTime, off, 205)} +05:30 [INF] (${threadId}) App1.Controllers.OrdersController: Processed order ORD-${5000 + i} in ${14 + (i % 30)}ms`
    );
  }
}

dotnetMainLines.push(
  'Raw GC diagnostic output: Gen0=12 Gen1=2 Gen2=0 (unstructured stdout)',
  `${fmtTime(baseTime, 415, 700)} +05:30 [ERR] (19) App1.Controllers.InvoiceController: Failed to generate PDF invoice`,
  `System.NullReferenceException: Object reference not set to an instance of an object.`,
  `   at App1.Pdf.InvoiceRenderer.Render(InvoiceModel model) in C:\\src\\App1\\Pdf\\InvoiceRenderer.cs:line 41`
);
dotnetErrorLines.push(
  `${fmtTime(baseTime, 415, 700)} +05:30 [ERR] (19) App1.Controllers.InvoiceController: Failed to generate PDF invoice`,
  `System.NullReferenceException: Object reference not set to an instance of an object.`,
  `   at App1.Pdf.InvoiceRenderer.Render(InvoiceModel model) in C:\\src\\App1\\Pdf\\InvoiceRenderer.cs:line 41`
);

fs.writeFileSync(path.join(app1Dir, 'application.log'), dotnetMainLines.join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(app1Dir, 'error.log'), dotnetErrorLines.join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(app1Dir, 'debug.log'), dotnetDebugLines.join('\n') + '\n', 'utf8');

const dotnetGz = [
  `${fmtTime(baseTime - 3600000, 10, 100)} +05:30 [INF] (1) App1.Startup: Archived rotated .NET log application.log.1.gz`,
  `${fmtTime(baseTime - 3600000, 45, 320)} +05:30 [WRN] (6) App1.Config.FeatureFlags: Fallback value used for EnableFastCheckout`,
].join('\n') + '\n';
fs.writeFileSync(path.join(app1Dir, 'application.log.1.gz'), zlib.gzipSync(Buffer.from(dotnetGz, 'utf8')));

// =========================================================================
// APP 2: Java Application (app.log, server.log, application-error.log, .gz)
// =========================================================================
const javaAppLines = [
  '=== Apache Tomcat / Spring Boot App 2 Starting ===',
  `${fmtTime(baseTime, 1, 20)} INFO  [main] com.acme.app2.Application - Starting Java App 2 on port 8080`,
  `${fmtTime(baseTime, 2, 80)} DEBUG [main] com.acme.app2.HikariPool - HikariPool-1 - Starting...`,
];
const javaServerLines = [
  `${fmtTime(baseTime, 1, 20)} INFO  [main] org.apache.catalina.core.StandardService - Starting service [Tomcat]`,
  `${fmtTime(baseTime, 2, 15)} INFO  [main] org.springframework.web.servlet.DispatcherServlet - Completed initialization in 412 ms`,
  `${fmtTime(baseTime, 120, 400)} WARN  [Catalina-utility-1] org.apache.tomcat.util.net.NioEndpoint - Approaching maxConnections (180/200)`,
];
const javaErrorLines = [];

for (let i = 1; i <= 130; i++) {
  const off = 5 + i * 3;
  const thread = `Thread-${(i % 8) + 1}`;
  if (i % 20 === 0) {
    const errBlock = [
      `${fmtTime(baseTime, off, 400)} ERROR [${thread}] PaymentService - Payment failed for txn TX-${9000 + i}`,
      `java.lang.RuntimeException: Connection timeout`,
      `    at PaymentService.process(PaymentService.java:45)`,
      `    at PaymentController.pay(PaymentController.java:20)`,
      `Caused by: java.net.SocketTimeoutException: Read timed out`,
      `    at java.base/java.net.SocketInputStream.read(SocketInputStream.java:186)`,
      `... 11 more`,
    ];
    javaAppLines.push(...errBlock);
    javaErrorLines.push(...errBlock);
  } else if (i % 9 === 0) {
    javaAppLines.push(
      `${fmtTime(baseTime, off, 250)} WARN  [${thread}] InventoryService - Stock low for product SKU-${100 + (i % 10)}`
    );
  } else if (i % 4 === 0) {
    javaAppLines.push(
      `${fmtTime(baseTime, off, 110)} DEBUG [${thread}] CacheService - Cache hit for key user:${i % 25}`
    );
  } else {
    javaAppLines.push(
      `${fmtTime(baseTime, off, 180)} INFO  [${thread}] UserService - User login successful (user_${i % 25})`
    );
  }
}

javaAppLines.push(
  'Unformatted JVM stdout line: [GC (Allocation Failure) 128M->42M(512M), 0.0112 secs]',
  `${fmtTime(baseTime, 420, 500)} ERROR [Thread-1] PaymentService - Payment failed`,
  `java.lang.RuntimeException: Connection timeout`,
  `    at PaymentService.process(PaymentService.java:45)`,
  `    at PaymentController.pay(PaymentController.java:20)`,
  `${fmtTime(baseTime, 425, 100)} INFO  [Thread-2] UserService - User login successful`
);
javaErrorLines.push(
  `${fmtTime(baseTime, 420, 500)} ERROR [Thread-1] PaymentService - Payment failed`,
  `java.lang.RuntimeException: Connection timeout`,
  `    at PaymentService.process(PaymentService.java:45)`,
  `    at PaymentController.pay(PaymentController.java:20)`
);

fs.writeFileSync(path.join(app2Dir, 'app.log'), javaAppLines.join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(app2Dir, 'server.log'), javaServerLines.join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(app2Dir, 'application-error.log'), javaErrorLines.join('\n') + '\n', 'utf8');

const javaGz = [
  `${fmtTime(baseTime - 7200000, 10, 50)} INFO  [main] com.acme.app2.Archive - Compressed rotated Java archive app.log.1.gz`,
  `${fmtTime(baseTime - 7200000, 35, 220)} ERROR [Thread-4] PaymentService - Historical payment gateway timeout`,
].join('\n') + '\n';
fs.writeFileSync(path.join(app2Dir, 'app.log.1.gz'), zlib.gzipSync(Buffer.from(javaGz, 'utf8')));

// =========================================================================
// APP 2 JSON: Structured JSON logs on Agent 2
// =========================================================================
const jsonLines = [
  'RAW_STDOUT: JSON service startup banner (unparsed line)',
];
for (let i = 1; i <= 35; i++) {
  const ts = new Date(baseTime + i * 8000).toISOString();
  if (i % 10 === 0) {
    jsonLines.push(
      JSON.stringify({
        timestamp: ts,
        level: 'ERROR',
        thread: `http-nio-${i % 4}`,
        logger: 'PaymentService',
        message: `JSON payment failure on attempt #${i}`,
        stackTrace: 'java.lang.RuntimeException: Connection timeout\n    at PaymentService.process(PaymentService.java:45)',
        orderId: `ORD-${i}`,
      })
    );
  } else {
    jsonLines.push(
      JSON.stringify({
        timestamp: ts,
        level: i % 5 === 0 ? 'WARN' : i % 3 === 0 ? 'DEBUG' : 'INFO',
        thread: `http-nio-${i % 4}`,
        logger: 'UserService',
        message: `Structured event #${i} processed`,
        latencyMs: 10 + (i % 20),
      })
    );
  }
}
fs.writeFileSync(path.join(app2JsonDir, 'app-json.log'), jsonLines.join('\n') + '\n', 'utf8');

// =========================================================================
// APP 3: Multi-Technology Logs (Python, PHP/Laravel, Go, Nginx, Node, Syslog)
// =========================================================================
const pythonLines = [
  '2026-12-17 10:00:01,100 - worker.celery - INFO - [MainThread] Worker started with concurrency=4',
  '2026-12-17 10:01:12,240 - billing.stripe - WARNING - [Thread-2] Retry #1 for invoice inv_9921',
  '2026-12-17 10:02:30,512 - billing.stripe - ERROR - [Thread-2] Failed to capture payment for order ORD-771',
  'Traceback (most recent call last):',
  '  File "/app/billing/stripe.py", line 84, in capture_payment',
  '    resp = client.post("/v1/charges", timeout=3.0)',
  'TimeoutError: Request timed out after 3000ms',
  '2026-12-17 10:03:00,005 - worker.health - DEBUG - [MainThread] Heartbeat OK',
];
fs.writeFileSync(path.join(app3MultiDir, 'python-worker.log'), pythonLines.join('\n') + '\n', 'utf8');

const phpLines = [
  '[2026-12-17 10:05:01] production.INFO: Laravel scheduler tick completed',
  '[2026-12-17 10:06:14] production.WARNING: Queue depth exceeded 500 jobs on default queue',
  '[2026-12-17 10:07:22] production.ERROR: SQLSTATE[HY000] [2002] Connection refused in /var/www/app/Database.php:42',
  '   at App\\Database\\Connection.connect(/var/www/app/Database.php:42)',
];
fs.writeFileSync(path.join(app3MultiDir, 'laravel-php.log'), phpLines.join('\n') + '\n', 'utf8');

const goLogfmtLines = [
  'time=2026-12-17T10:08:00.120Z level=INFO component=api.router goroutine=12 msg="HTTP server listening on :8085"',
  'time=2026-12-17T10:09:11.400Z level=WARN component=cache.redis goroutine=28 msg="High latency on Redis GET" latencyMs=185',
  'time=2026-12-17T10:10:05.900Z level=ERROR component=orders.repo goroutine=31 msg="Database query failed" err="pq: deadlock detected on table orders"',
];
fs.writeFileSync(path.join(app3MultiDir, 'go-gateway.log'), goLogfmtLines.join('\n') + '\n', 'utf8');

const nginxErrorLines = [
  '2026/12/17 10:11:01 [notice] 1042#0: using the "epoll" event method',
  '2026/12/17 10:12:15 [warn] 1042#0: *89 an upstream response is buffered to a temporary file /var/cache/nginx/proxy_temp/1',
  '2026/12/17 10:13:44 [error] 1042#0: *92 upstream timed out (110: Connection timed out) while reading response header from upstream, client: 192.168.5.44, server: api.local, request: "POST /api/pay HTTP/1.1"',
];
fs.writeFileSync(path.join(app3MultiDir, 'nginx-error.log'), nginxErrorLines.join('\n') + '\n', 'utf8');

const nginxAccessLines = [
  '192.168.5.20 - - [17/Dec/2026:10:14:01 +0530] "GET /health HTTP/1.1" 200 45 "-" "curl/8.4.0"',
  '192.168.5.44 - admin [17/Dec/2026:10:14:18 +0530] "GET /api/missing-item HTTP/1.1" 404 128 "-" "Mozilla/5.0"',
  '192.168.5.44 - admin [17/Dec/2026:10:14:45 +0530] "POST /api/checkout HTTP/1.1" 502 312 "https://portal.local" "Mozilla/5.0"',
];
fs.writeFileSync(path.join(app3MultiDir, 'nginx-access.log'), nginxAccessLines.join('\n') + '\n', 'utf8');

const nodeLines = [
  '2026-12-17T10:15:01.100Z [info] [gateway-api]: Express server started on port 3000',
  '2026-12-17T10:15:25.250Z [warn] [rate-limiter]: Client 192.168.5.44 exceeded 80% quota',
  '2026-12-17T10:15:40.780Z [error] [auth-proxy]: Upstream JWT endpoint unreachable',
  'Error: connect ECONNREFUSED 10.0.1.12:8080',
  '    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1595:16)',
];
fs.writeFileSync(path.join(app3MultiDir, 'nodejs-api.log'), nodeLines.join('\n') + '\n', 'utf8');

const syslogLines = [
  'Dec 17 10:16:01 db-primary postgres[4521]: INFO: checkpoint complete: wrote 128 buffers',
  'Dec 17 10:16:30 db-primary postgres[4521]: WARNING: replication lag exceeded 250ms on replica-2',
  'Dec 17 10:16:55 db-primary postgres[4521]: ERROR: deadlock detected while updating row in table invoices',
];
fs.writeFileSync(path.join(app3MultiDir, 'syslog-db.log'), syslogLines.join('\n') + '\n', 'utf8');

console.log('Generated .NET (App 1), Java (App 2), and Multi-Tech pilot log files.');
