import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilters, compileFormat, detectLogFormat, matchesFilters, parseLines } from '../agent/parser.js';

test('parses regex log lines into Time, Level, Thread, Logger, Message', () => {
  const compiled = compileFormat({
    type: 'regex',
    pattern:
      '^(?<time>\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}\\.\\d{3})\\s+(?<level>[A-Z]+)\\s+\\[(?<thread>[^\\]]+)\\]\\s+(?<logger>[\\w.$]+)\\s+-\\s+(?<message>.*)$',
  });

  const entries = parseLines(
    [
      '2026-12-16 10:00:01.123 INFO  [main] com.acme.App - Server started on port 8080',
      '2026-12-16 10:00:02.456 WARN  [worker-1] com.acme.Cache - Cache near capacity',
    ],
    compiled
  );

  assert.equal(entries.length, 2);
  assert.deepEqual(
    {
      time: entries[0].time,
      level: entries[0].level,
      thread: entries[0].thread,
      logger: entries[0].logger,
      message: entries[0].message,
      raw: entries[0].raw,
    },
    {
      time: '2026-12-16 10:00:01.123',
      level: 'INFO',
      thread: 'main',
      logger: 'com.acme.App',
      message: 'Server started on port 8080',
      raw: false,
    }
  );
  assert.equal(entries[1].level, 'WARN');
});

test('joins multi-line stack traces to parent entry and preserves unmatched lines as raw text', () => {
  const compiled = compileFormat({ type: 'regex' });

  const lines = [
    '=== Application Banner ===',
    '2026-12-16 10:01:00.000 ERROR [http-1] com.acme.OrderService - Failed to save order',
    'java.lang.IllegalStateException: Missing customer',
    '    at com.acme.OrderService.save(OrderService.java:42)',
    'Caused by: java.lang.NullPointerException: id is null',
    '    at com.acme.Customer.getId(Customer.java:10)',
    '... 8 more',
    'Unformatted stdout diagnostic line',
    '2026-12-16 10:01:05.000 DEBUG [http-1] com.acme.OrderService - Cleanup complete',
  ];

  const entries = parseLines(lines, compiled);
  assert.equal(entries.length, 4);

  assert.equal(entries[0].raw, true);
  assert.equal(entries[0].level, 'RAW');
  assert.equal(entries[0].message, '=== Application Banner ===');

  assert.equal(entries[1].raw, false);
  assert.equal(entries[1].level, 'ERROR');
  assert.equal(entries[1].message, 'Failed to save order');
  assert.ok(entries[1].stackTrace.includes('java.lang.IllegalStateException'));
  assert.ok(entries[1].stackTrace.includes('Caused by: java.lang.NullPointerException'));
  assert.ok(entries[1].stackTrace.includes('... 8 more'));

  assert.equal(entries[2].raw, true);
  assert.equal(entries[2].message, 'Unformatted stdout diagnostic line');

  assert.equal(entries[3].raw, false);
  assert.equal(entries[3].level, 'DEBUG');
});

test('parses JSON log lines and falls back to raw text on non-JSON lines', () => {
  const compiled = compileFormat({ type: 'json' });

  const lines = [
    JSON.stringify({
      timestamp: '2026-12-16T10:05:00.123Z',
      level: 'warning',
      thread: 'auth-1',
      logger: 'auth.RateLimiter',
      message: 'Rate limit approaching',
      userId: 'u-42',
    }),
    'not valid json output',
  ];

  const entries = parseLines(lines, compiled);
  assert.equal(entries.length, 2);

  assert.equal(entries[0].raw, false);
  assert.equal(entries[0].level, 'WARN');
  assert.equal(entries[0].thread, 'auth-1');
  assert.equal(entries[0].logger, 'auth.RateLimiter');
  assert.equal(entries[0].message, 'Rate limit approaching');
  assert.deepEqual(entries[0].extra, { userId: 'u-42' });

  assert.equal(entries[1].raw, true);
  assert.equal(entries[1].level, 'RAW');
  assert.equal(entries[1].message, 'not valid json output');
});

test('filters entries by level, date/time range, and text search', () => {
  const compiled = compileFormat({ type: 'regex' });
  const entries = parseLines(
    [
      '2026-12-16 10:00:00.000 INFO  [main] com.acme.App - Booting',
      '2026-12-16 10:05:00.000 ERROR [w-1] com.acme.Payment - Card declined',
      'java.lang.RuntimeException: Gateway timeout',
      '    at com.acme.Payment.charge(Payment.java:99)',
      '2026-12-16 10:10:00.000 ERROR [w-2] com.acme.Inventory - Out of stock',
    ],
    compiled
  );

  const f1 = buildFilters({
    level: 'ERROR',
    from: '2026-12-16T10:01:00',
    to: '2026-12-16T10:08:00',
    logger: 'Payment',
    q: 'gateway timeout',
  });

  const matched = entries.filter((e) => matchesFilters(e, f1));
  assert.equal(matched.length, 1);
  assert.equal(matched[0].logger, 'com.acme.Payment');

  const f2 = buildFilters({ logger: 'Inventory' });
  const matched2 = entries.filter((e) => matchesFilters(e, f2));
  assert.equal(matched2.length, 1);
  assert.equal(matched2[0].logger, 'com.acme.Inventory');
});

test('parses .NET Serilog text and JSON logs with .NET inner exception stack traces', () => {
  const dotnetRegex = compileFormat({
    type: 'regex',
    pattern:
      '^(?<time>\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}\\.\\d{3}(?: [+-]\\d{2}:\\d{2})?)\\s+\\[(?<level>[A-Za-z]+)\\]\\s+(?:\\((?<thread>[^)]+)\\)\\s+)?(?<logger>[\\w.$]+):\\s+(?<message>.*)$',
  });

  const textEntries = parseLines(
    [
      '2026-12-16 10:15:01.100 [INF] (12) MyApp.Orders.OrderHandler: Processing order',
      '2026-12-16 10:15:02.250 [ERR] (12) MyApp.Orders.OrderHandler: Order failed',
      'System.InvalidOperationException: Payment declined',
      '---> System.TimeoutException: Upstream timed out',
      '   at MyApp.Orders.Gateway.ChargeAsync() in C:\\src\\Gateway.cs:line 48',
      '--- End of inner exception stack trace ---',
      '   at MyApp.Orders.OrderHandler.HandleAsync() in C:\\src\\OrderHandler.cs:line 91',
    ],
    dotnetRegex
  );

  assert.equal(textEntries.length, 2);
  assert.equal(textEntries[0].level, 'INFO');
  assert.equal(textEntries[1].level, 'ERROR');
  assert.ok(textEntries[1].stackTrace.includes('---> System.TimeoutException'));
  assert.ok(textEntries[1].stackTrace.includes('--- End of inner exception stack trace ---'));

  // Regression test: .NET timestamps with space before timezone offset must parse for date filters
  const dotnetWithTz = parseLines(
    ['2026-12-16 10:00:01.015 +05:30 [INF] (1) App1.Startup: Ready'],
    dotnetRegex
  );
  assert.ok(dotnetWithTz[0].timeMs !== null);
  const rangeFilter = buildFilters({
    from: '2026-12-01T12:01:36',
    to: '2026-12-17T12:01:42',
  });
  assert.equal(matchesFilters(dotnetWithTz[0], rangeFilter), true);

  const serilogJson = compileFormat({ type: 'json' });
  const jsonEntries = parseLines(
    [
      JSON.stringify({
        '@t': '2026-12-16T10:15:05.000Z',
        '@l': 'Warning',
        SourceContext: 'MyApp.Auth.TokenService',
        ThreadId: 7,
        '@m': 'Token near expiry',
      }),
    ],
    serilogJson
  );

  assert.equal(jsonEntries.length, 1);
  assert.equal(jsonEntries[0].level, 'WARN');
  assert.equal(jsonEntries[0].logger, 'MyApp.Auth.TokenService');
  assert.equal(jsonEntries[0].thread, '7');
  assert.equal(jsonEntries[0].message, 'Token near expiry');
});

test('detectLogFormat auto-detects .NET, Java, JSON, and pipe-delimited logs', () => {
  const dotnet = detectLogFormat([
    '2026-12-16 10:00:01.123 +05:30 [INF] (1) App1.Startup: Booting',
    '2026-12-16 10:00:02.123 +05:30 [ERR] (2) App1.Billing: Failed',
  ]);
  assert.equal(dotnet.preset, 'dotnet');

  const java = detectLogFormat([
    '2026-12-16 10:00:01.123 INFO  [main] PaymentService - Ready',
    '2026-12-16 10:00:02.123 ERROR [Thread-1] PaymentService - Timeout',
  ]);
  assert.equal(java.preset, 'java');

  const json = detectLogFormat([
    '{"timestamp":"2026-12-16T10:00:00Z","level":"INFO","message":"ok"}',
  ]);
  assert.equal(json.preset, 'json');

  const pipe = detectLogFormat([
    '2026-12-16 10:00:01.123|ERROR|MyApp.Orders|Database unavailable',
  ]);
  assert.equal(pipe.preset, 'pipe');

  const catalinaLines = [
    '22-Jan-2024 10:15:32.123 INFO [main] org.apache.catalina.startup.Catalina.start Server startup in [1204] milliseconds',
    '22-Jan-2024 10:15:35.456 SEVERE [http-nio-8080-exec-1] org.apache.catalina.core.StandardWrapperValve.invoke Servlet.service() threw exception',
  ];
  const catalina = detectLogFormat(catalinaLines);
  assert.equal(catalina.preset, 'catalina');
  const parsedCatalina = parseLines(catalinaLines, compileFormat(catalina.format));
  assert.equal(parsedCatalina[0].level, 'INFO');
  assert.equal(parsedCatalina[1].level, 'ERROR');
  assert.equal(parsedCatalina[1].thread, 'http-nio-8080-exec-1');
  assert.ok(parsedCatalina[1].timeMs !== null);
});

test('parses and auto-detects Python, PHP/Laravel, Go logfmt, Nginx, HTTP Access, Node.js, and Syslog', () => {
  // Python + Traceback
  const pyLines = [
    '2026-12-17 10:02:30,512 - billing.stripe - ERROR - [Thread-2] Payment capture failed',
    'Traceback (most recent call last):',
    '  File "/app/billing/stripe.py", line 84, in capture',
    'TimeoutError: Request timed out',
  ];
  const pyDet = detectLogFormat(pyLines);
  assert.equal(pyDet.preset, 'python');
  const pyParsed = parseLines(pyLines, compileFormat(pyDet.format));
  assert.equal(pyParsed.length, 1);
  assert.equal(pyParsed[0].level, 'ERROR');
  assert.equal(pyParsed[0].logger, 'billing.stripe');
  assert.ok(pyParsed[0].stackTrace.includes('TimeoutError: Request timed out'));

  // PHP / Laravel Monolog
  const phpLines = [
    '[2026-12-17 10:07:22] production.ERROR: SQLSTATE[HY000] Connection refused',
  ];
  const phpDet = detectLogFormat(phpLines);
  assert.equal(phpDet.preset, 'php');
  const phpParsed = parseLines(phpLines, compileFormat(phpDet.format));
  assert.equal(phpParsed[0].level, 'ERROR');
  assert.equal(phpParsed[0].logger, 'production');

  // Go slog / logfmt
  const goLines = [
    'time=2026-12-17T10:10:05.900Z level=ERROR component=orders.repo goroutine=31 msg="Database query failed" err="deadlock"',
  ];
  const goDet = detectLogFormat(goLines);
  assert.equal(goDet.preset, 'logfmt');
  const goParsed = parseLines(goLines, compileFormat(goDet.format));
  assert.equal(goParsed[0].level, 'ERROR');
  assert.equal(goParsed[0].logger, 'orders.repo');
  assert.equal(goParsed[0].message, 'Database query failed');
  assert.equal(goParsed[0].stackTrace, 'deadlock');

  // Nginx Error
  const nginxLines = [
    '2026/12/17 10:13:44 [error] 1042#0: *92 upstream timed out',
  ];
  const nginxDet = detectLogFormat(nginxLines);
  assert.equal(nginxDet.preset, 'nginx');
  const nginxParsed = parseLines(nginxLines, compileFormat(nginxDet.format));
  assert.equal(nginxParsed[0].level, 'ERROR');
  assert.equal(nginxParsed[0].thread, '1042#0');

  // HTTP Access Log (5xx -> ERROR, 4xx -> WARN, 2xx -> INFO)
  const accessLines = [
    '192.168.5.20 - - [17/Dec/2026:10:14:01 +0530] "GET /health HTTP/1.1" 200 45 "-" "curl/8.4.0"',
    '192.168.5.44 - admin [17/Dec/2026:10:14:18 +0530] "GET /missing HTTP/1.1" 404 128 "-" "Mozilla/5.0"',
    '192.168.5.44 - admin [17/Dec/2026:10:14:45 +0530] "POST /checkout HTTP/1.1" 502 312 "-" "Mozilla/5.0"',
  ];
  const accessDet = detectLogFormat(accessLines);
  assert.equal(accessDet.preset, 'access');
  const accessParsed = parseLines(accessLines, compileFormat(accessDet.format));
  assert.equal(accessParsed[0].level, 'INFO');
  assert.equal(accessParsed[1].level, 'WARN');
  assert.equal(accessParsed[2].level, 'ERROR');
  assert.ok(accessParsed[2].timeMs !== null);

  // Node.js Winston / Console
  const nodeLines = [
    '2026-12-17T10:15:40.780Z [error] [auth-proxy]: Upstream JWT endpoint unreachable',
  ];
  const nodeDet = detectLogFormat(nodeLines);
  assert.equal(nodeDet.preset, 'nodejs');
  const nodeParsed = parseLines(nodeLines, compileFormat(nodeDet.format));
  assert.equal(nodeParsed[0].level, 'ERROR');
  assert.equal(nodeParsed[0].logger, 'auth-proxy');

  // Linux Syslog
  const sysLines = [
    'Dec 17 10:16:55 db-primary postgres[4521]: ERROR: deadlock detected',
  ];
  const sysDet = detectLogFormat(sysLines);
  assert.equal(sysDet.preset, 'syslog');
  const sysParsed = parseLines(sysLines, compileFormat(sysDet.format));
  assert.equal(sysParsed[0].level, 'ERROR');
  assert.equal(sysParsed[0].logger, 'postgres');
  assert.ok(sysParsed[0].timeMs !== null);
});

test('multi technology mode parses mixed-technology lines together', () => {
  const compiled = compileFormat({ type: 'multi', presets: ['dotnet', 'php', 'java'] });
  const entries = parseLines(
    [
      '2026-12-17 10:00:01.000 +05:30 [ERR] (5) App1.Billing: Dotnet failed',
      '[2026-12-17 10:01:02] production.ERROR: PHP failed',
      '2026-12-17 10:02:03.000 ERROR [Thread-1] PaymentService - Java failed',
    ],
    compiled
  );
  assert.equal(entries.length, 3);
  assert.equal(entries[0].logger, 'App1.Billing');
  assert.equal(entries[1].logger, 'production');
  assert.equal(entries[2].logger, 'PaymentService');
});

test('detects and parses bracketed Log4j EVAMS logs with date-only filters', () => {
  const lines = [
    '[2026-12-16 11:47:49,099] [ERROR] [org.hibernate.util.JDBCExceptionReporter] logExceptions - Pool failed',
    '\tat org.apache.tomcat.dbcp.dbcp2.BasicDataSource.getConnection(BasicDataSource.java:1532)',
    '[2026-12-17 16:14:31,474] [INFO] [com.tssil.evams.common.mail.StoreManagementScheduler] perform - OK',
  ];
  const det = detectLogFormat(lines);
  assert.equal(det.preset, 'log4j_bracketed');
  const parsed = parseLines(lines, compileFormat(det.format));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].level, 'ERROR');
  assert.equal(parsed[0].logger, 'org.hibernate.util.JDBCExceptionReporter');
  assert.ok(parsed[0].timeMs !== null);
  assert.ok(parsed[0].stackTrace.includes('BasicDataSource.java:1532'));

  const dayOnly = buildFilters({ from: '2026-12-16', to: '2026-12-16' });
  const dec16 = parsed.filter((e) => matchesFilters(e, dayOnly));
  assert.equal(dec16.length, 1);
  assert.equal(dec16[0].level, 'ERROR');
});

test('joins PHP/Laravel Monolog [stacktrace], #N frames, and closing brace to ERROR entry', () => {
  const lines = [
    '[2026-11-18 05:07:20] local.ERROR: Maximum execution time exceeded {"exception":"[object] (Symfony\\\\Component\\\\ErrorHandler\\\\Error\\\\FatalError)"}',
    '[stacktrace]',
    '#0 C:\\xampp\\htdocs\\app\\public\\index.php(23): Illuminate\\Foundation\\Application->handle()',
    '#1 {main}',
    '"} ',
  ];
  const det = detectLogFormat(lines);
  assert.equal(det.preset, 'php');
  const parsed = parseLines(lines, compileFormat(det.format));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].raw, false);
  assert.equal(parsed[0].level, 'ERROR');
  assert.ok(parsed[0].stackTrace.includes('[stacktrace]'));
  assert.ok(parsed[0].stackTrace.includes('#1 {main}'));
});

test('keeps multi-line SMTP/Laravel exception messages and #N stack frames attached to parent ERROR', () => {
  const lines = [
    '[2026-11-02 12:47:44] local.ERROR: Failed email: Expected 250, got "550-The mail server rejected',
    '550-The account or domain may not exist',
    '550 the proper dns entries.". {"exception":"[object] (Symfony\\\\Component\\\\Mailer\\\\Exception\\\\UnexpectedResponseException(code: 550): msg at SmtpTransport.php:335)',
    '[stacktrace]',
    '#0 SmtpTransport.php(191): assertResponseCode()',
    '#85 Pipeline.php(219): handle()',
    '#98 {main}',
    '"} ',
    '[2026-11-02 12:47:48] local.INFO: Email sent',
  ];
  const det = detectLogFormat(lines);
  assert.equal(det.preset, 'php');
  const parsed = parseLines(lines, compileFormat(det.format));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].raw, false);
  assert.equal(parsed[0].level, 'ERROR');
  assert.ok(parsed[0].stackTrace.includes('550-The account or domain may not exist'));
  assert.ok(parsed[0].stackTrace.includes('#85 Pipeline.php(219)'));
  assert.ok(parsed[0].stackTrace.includes('#98 {main}'));
  assert.equal(parsed[1].level, 'INFO');
});

test('joins MySQL Connector/J BEGIN/END NESTED EXCEPTION blocks to EVAMS ERROR entry', () => {
  const lines = [
    '[2026-12-08 11:46:50,218] [ERROR] [org.hibernate.util.JDBCExceptionReporter] logExceptions - Communications link failure due to underlying exception:',
    '** BEGIN NESTED EXCEPTION ** ',
    'java.net.SocketTimeoutException',
    'MESSAGE: Read timed out',
    'STACKTRACE:',
    'java.net.SocketTimeoutException: Read timed out',
    '\tat java.net.SocketInputStream.socketRead0(Native Method)',
    '** END NESTED EXCEPTION **',
    'Last packet sent to the server was 30004 ms ago.',
    '\tat org.springframework.web.servlet.FrameworkServlet.doGet(FrameworkServlet.java:430)',
    '[2026-12-08 16:29:35,410] [WARN] [com.tssil.evams.common.mail.SendMailTask] checkAndNotifyOverstayVisitors - Mail Schedular is disabled .',
  ];
  const det = detectLogFormat(lines);
  assert.equal(det.preset, 'log4j_bracketed');
  const parsed = parseLines(lines, compileFormat(det.format));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].raw, false);
  assert.equal(parsed[0].level, 'ERROR');
  assert.ok(parsed[0].stackTrace.includes('** BEGIN NESTED EXCEPTION **'));
  assert.ok(parsed[0].stackTrace.includes('MESSAGE: Read timed out'));
  assert.ok(parsed[0].stackTrace.includes('Last packet sent to the server was 30004 ms ago.'));
  assert.ok(parsed[0].stackTrace.includes('FrameworkServlet.doGet'));
  assert.equal(parsed[1].level, 'WARN');
});

test('detects and parses PHP payroll block error logs (php_block) without RAW dividers', () => {
  const lines = [
    '================================================================================',
    '[2026-12-27 08:33:13] [req_159d65e2b5c512be] [CRITICAL]',
    'Request:   POST command-line | IP: 127.0.0.1',
    'Context:   User ID: 999999 | Company ID: 1 | Customer ID: - | Controller: -',
    "Message:   SQLSTATE[42S22]: Column not found: 1054 Unknown column 'company_id'",
    'Exception: PDOException (Code: 42S22)',
    'Location:  C:\\src\\test_face_upgrade.php:246',
    'Stack Trace:',
    '#0 C:\\src\\test_face_upgrade.php(246): PDO->exec()',
    '#1 {main}',
    'Extra:     {"correlation_id":"req_159d65e2b5c512be"}',
    '--------------------------------------------------------------------------------',
    '================================================================================',
    '[2026-12-28 12:11:47] [req_74fac8bfff67b98d] [WARNING]',
    'Request:   GET /toppayroll_dev/biometric | IP: ::1',
    'Context:   User ID: 1 | Company ID: 1 | Customer ID: - | Controller: app\\controllers\\BiometricController@biometric',
    'Message:   Undefined array key "punches_pulled"',
    'Extra:     {"file":"D:\\\\xampp\\\\htdocs\\\\toppayroll_dev\\\\views\\\\attendance\\\\biometric.php","line":217,"type":"PHP Warning"}',
    '--------------------------------------------------------------------------------',
  ];

  const det = detectLogFormat(lines);
  assert.equal(det.preset, 'php_block');
  const parsed = parseLines(lines, compileFormat(det.format));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].raw, false);
  assert.equal(parsed[0].level, 'FATAL');
  assert.equal(parsed[0].thread, 'req_159d65e2b5c512be');
  assert.equal(parsed[0].logger, 'test_face_upgrade.php:246');
  assert.ok(parsed[0].message.includes('SQLSTATE[42S22]'));
  assert.ok(parsed[0].stackTrace.includes('PDOException'));
  assert.ok(parsed[0].stackTrace.includes('#1 {main}'));
  assert.equal(parsed[0].extra.correlation_id, 'req_159d65e2b5c512be');

  assert.equal(parsed[1].level, 'WARN');
  assert.equal(parsed[1].logger, 'app\\controllers\\BiometricController@biometric');
  assert.equal(parsed[1].message, 'Undefined array key "punches_pulled"');

  // Filtering level=ERROR includes CRITICAL/FATAL entries
  const errFilter = buildFilters({ level: 'ERROR' });
  assert.equal(matchesFilters(parsed[0], errFilter), true);
  assert.equal(matchesFilters(parsed[1], errFilter), false);
});

test('parses diagnostic JSON logs without level/message keys (face_diagnostics format)', () => {
  const lines = [
    '{"ts":"2026-12-27 09:55:31","category":"ATTENDANCE_VALIDATION","data":{"company_id":1,"employee_id":105228,"shift_name":"General Day Shift","requested_type":"OUT","decision":"REJECT","reason":"NO_ACTIVE_PUNCH_IN"}}',
    '{"ts":"2026-12-27 09:55:31","category":"ATTENDANCE_VALIDATION","data":{"company_id":1,"employee_id":105228,"shift_name":"General Day Shift","requested_type":"AUTO","decision":"ALLOW_IN","reason":"OK"}}',
    '{"ts":"2026-12-27 10:25:34","category":"FACE_DETECTION","data":{"company_id":1,"mode":"AUTOMATIC","confidence":0.5681,"camera_status":"ACTIVE","decision":"REJECT","reason":"UNKNOWN_FACE"}}',
  ];

  const det = detectLogFormat(lines);
  assert.equal(det.preset, 'json');
  const parsed = parseLines(lines, compileFormat(det.format));
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].level, 'WARN');
  assert.equal(parsed[0].logger, 'ATTENDANCE_VALIDATION');
  assert.ok(parsed[0].message.includes('REJECT (NO_ACTIVE_PUNCH_IN)'));
  assert.ok(parsed[0].message.includes('employee_id=105228'));
  assert.equal(parsed[1].level, 'INFO');
  assert.ok(parsed[1].message.includes('ALLOW_IN (OK)'));
  assert.equal(parsed[2].level, 'WARN');
  assert.equal(parsed[2].logger, 'FACE_DETECTION');
  assert.ok(parsed[2].message.includes('REJECT (UNKNOWN_FACE)'));
  assert.ok(parsed[2].extra && parsed[2].extra.data);
});

