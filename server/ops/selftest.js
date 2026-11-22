'use strict';
// 运维层自测（离线、无第三方依赖）
//   node server/ops/selftest.js
// 覆盖：日志脱敏/分级/落盘/降级、健康检查语义、优雅退出、三个运维脚本。

var fs = require('fs');
var os = require('os');
var path = require('path');
var http = require('http');
var cp = require('child_process');

var root = path.resolve(__dirname, '..', '..');
var loggerLib = require('./logger.js');
var healthLib = require('./health.js');
var ops = require('./index.js');

var pass = 0, fail = 0;
var tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }
function ok(cond, msg) { if (!cond) throw new Error(msg || '断言失败'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '不相等') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

var tmpRoot = path.join(os.tmpdir(), 'hedong-ops-selftest-' + process.pid);

// ---------- 日志：脱敏 ----------
test('日志脱敏：凭证字段整值替换', function () {
  var r = loggerLib.redactValue('', { token: 'abc123', apiKey: 'k', cookie: 'c', Authorization: 'Bearer x' }, 0);
  eq(r.token, '***');
  eq(r.apiKey, '***');
  eq(r.cookie, '***');
  eq(r.Authorization, '***');
});
test('日志脱敏：嵌套对象与手机号', function () {
  var r = loggerLib.redactValue('', { user: { phone: '13800138000', name: '张三' }, list: [{ mobile: '13900139000' }] }, 0);
  eq(r.user.phone, '***');
  eq(r.user.name, '张三');
  eq(r.list[0].mobile, '***');
});
test('日志脱敏：Error 实例转 name+message，不带栈', function () {
  var r = loggerLib.redactValue('', { error: new Error('boom') }, 0);
  eq(r.error.name, 'Error');
  eq(r.error.message, 'boom');
  ok(!('stack' in r.error), '不应输出 stack');
});
test('日志脱敏：超长字符串截断并标注原长', function () {
  var long = 'x'.repeat(2500);
  var r = loggerLib.redactValue('', { text: long }, 0);
  ok(r.text.length < long.length, '应被截断');
  ok(r.text.indexOf('2500') > 0, '应标注原长度');
});

// ---------- 日志：分级与落盘 ----------
test('日志分级：低于阈值不输出', function () {
  var lg = loggerLib.createLogger({ service: 't1', level: 'error', stdout: false, dir: path.join(tmpRoot, 'a') });
  eq(lg.info('SHOULD_SKIP', { a: 1 }), null);
  ok(lg.error('SHOULD_WRITE', { a: 1 }) !== null);
  eq(lg.counters().total, 1);
});
test('日志分级：旧 tag 自动映射等级', function () {
  eq(loggerLib.levelOfTag('SKIP_LIMIT'), 'warn');
  eq(loggerLib.levelOfTag('REJECT_SIGNATURE'), 'warn');
  eq(loggerLib.levelOfTag('HANDLE_ERROR'), 'error');
  eq(loggerLib.levelOfTag('SEND_FAILED'), 'error');
  eq(loggerLib.levelOfTag('FATAL'), 'fatal');
  eq(loggerLib.levelOfTag('STARTED'), 'info');
});
test('日志落盘：JSONL 可解析且已脱敏', function () {
  var dir = path.join(tmpRoot, 'b');
  var lg = loggerLib.createLogger({ service: 't2', stdout: false, dir: dir });
  lg.info('REPLY', { conversationId: 'c1', token: 'secret-value', phone: '13800138000', nested: { mobile: '13700137000' } });
  var files = fs.readdirSync(dir).filter(function (f) { return /\.jsonl$/.test(f); });
  eq(files.length, 1, '应生成一个日志文件');
  var raw = fs.readFileSync(path.join(dir, files[0]), 'utf8').trim();
  ok(raw.indexOf('secret-value') < 0, '明文 token 不得落盘');
  ok(raw.indexOf('13800138000') < 0, '明文手机号不得落盘');
  var rec = JSON.parse(raw);
  eq(rec.svc, 't2');
  eq(rec.event, 'REPLY');
  eq(rec.token, '***');
});
test('日志降级：目录不可写不抛异常，只计数', function () {
  var fileAsDir = path.join(tmpRoot, 'not-a-dir');
  fs.mkdirSync(tmpRoot, { recursive: true });
  fs.writeFileSync(fileAsDir, 'x');
  var lg = loggerLib.createLogger({ service: 't3', stdout: false, dir: fileAsDir });
  var rec = lg.info('WRITE_FAIL', { ok: 1 });
  ok(rec !== null, '仍应返回记录');
  ok(lg.counters().sinkErrors > 0, '应记录写盘失败次数');
});
test('日志计数与环形缓冲', function () {
  var lg = loggerLib.createLogger({ service: 't4', stdout: false, dir: path.join(tmpRoot, 'c'), bufferSize: 3 });
  lg.info('A'); lg.warn('B'); lg.tag('HANDLE_ERROR', { x: 1 }); lg.info('C');
  var c = lg.counters();
  eq(c.total, 4);
  eq(c.byLevel.warn, 1);
  eq(c.byLevel.error, 1);
  eq(c.byEvent.A, 1);
  eq(lg.recent(10).length, 3, '环形缓冲应只留 3 条');
});

// ---------- 健康检查 ----------
var goodChecks = [
  { name: 'ok1', run: function () { return { ok: true, detail: 'fine' }; } },
  { name: 'ok2', critical: false, run: function () { return true; } },
];
test('健康检查：liveness 字段完整', function () {
  var h = healthLib.createHealth({ service: 'svc', version: '1.2.3', checks: goodChecks });
  var p = h.live();
  eq(p.status, 'ok');
  eq(p.service, 'svc');
  eq(p.version, '1.2.3');
  ok(typeof p.uptimeSec === 'number');
  ok(typeof p.memoryMB.rss === 'number');
});
test('健康检查：全部通过时 ready 为 ok', function () {
  var h = healthLib.createHealth({ service: 'svc', checks: goodChecks });
  var r = h.ready();
  eq(r.ok, true);
  eq(r.status, 'ok');
  eq(r.checks.length, 2);
});
test('健康检查：检查项抛错视为失败且不抛出', function () {
  var h = healthLib.createHealth({
    service: 'svc',
    checks: [{ name: 'boom', run: function () { throw new Error('disk gone'); } }],
  });
  var r = h.ready();
  eq(r.ok, false);
  eq(r.status, 'degraded');
  eq(r.checks[0].ok, false);
  ok(r.checks[0].detail.indexOf('disk gone') >= 0);
});
test('健康检查：非关键项失败不影响 ready', function () {
  var h = healthLib.createHealth({
    service: 'svc',
    checks: [{ name: 'optional', critical: false, run: function () { return { ok: false, detail: 'ffmpeg 缺失' }; } }],
  });
  eq(h.ready().ok, true);
});

function fakeRes() {
  return {
    code: 0, headers: null, body: '',
    writeHead: function (c, h) { this.code = c; this.headers = h; },
    end: function (b) { this.body = b || ''; },
  };
}
test('健康路由：/healthz 200 JSON', function () {
  var h = healthLib.createHealth({ service: 'svc', checks: goodChecks });
  var res = fakeRes();
  eq(h.handle({ method: 'GET', url: '/healthz?x=1' }, res), true);
  eq(res.code, 200);
  eq(JSON.parse(res.body).service, 'svc');
});
test('健康路由：/readyz 失败返回 503', function () {
  var h = healthLib.createHealth({ service: 'svc', checks: [{ name: 'x', run: function () { return { ok: false }; } }] });
  var res = fakeRes();
  eq(h.handle({ method: 'GET', url: '/readyz' }, res), true);
  eq(res.code, 503);
  eq(JSON.parse(res.body).status, 'degraded');
});
test('健康路由：/metrics 输出文本指标', function () {
  var h = healthLib.createHealth({ service: 'svc', checks: [] });
  var res = fakeRes();
  eq(h.handle({ method: 'GET', url: '/metrics' }, res, { total: 3, byLevel: { info: 3 }, byEvent: { STARTED: 1 } }), true);
  ok(res.body.indexOf('hedong_uptime_seconds{service="svc"}') >= 0);
  ok(res.body.indexOf('hedong_log_total{service="svc"} 3') >= 0);
});
test('健康路由：未知路径交回业务路由', function () {
  var h = healthLib.createHealth({ service: 'svc', checks: [] });
  eq(h.handle({ method: 'GET', url: '/webhook/douyin' }, fakeRes()), false);
  eq(h.handle({ method: 'POST', url: '/healthz' }, fakeRes()), false);
});

// ---------- 优雅退出（子进程验证真实退出码） ----------
// 注：Windows 上 process.kill(pid,'SIGTERM') 会直接终止进程、不触发监听器，
// 因此这里直接调 shutdown()，仍完整覆盖"停止收新连接 → drain → 退出 0"路径；
// 同时断言 SIGTERM/SIGINT 监听器确实已注册（Linux 生产环境走的就是这条）。
test('优雅退出：shutdown 触发 drain 并以 0 退出', function () {
  var script = [
    'var ops = require(' + JSON.stringify(path.join(root, 'server', 'ops', 'index.js')) + ');',
    'var lg = ops.createLogger({ service: "lifecycle-test", stdout: true, dir: ' + JSON.stringify(path.join(tmpRoot, 'd')) + ' });',
    'var fakeServer = { close: function (cb) { setTimeout(cb, 10); } };',
    'var lc = ops.installLifecycle({ name: "t", server: fakeServer, logger: lg, drain: function (done) { setTimeout(done, 30); } });',
    'console.log("SIGNAL_HANDLERS=" + (process.listenerCount("SIGTERM") + process.listenerCount("SIGINT")));',
    'setTimeout(function () { lc.shutdown("TEST"); }, 60);',
  ].join('\n');
  var r = cp.spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 8000 });
  eq(r.status, 0, '退出码应为 0，stderr=' + (r.stderr || '').slice(0, 300));
  ok((r.stdout || '').indexOf('SIGNAL_HANDLERS=2') >= 0, '应注册 SIGTERM+SIGINT 监听器');
  ok((r.stdout || '').indexOf('SHUTDOWN_START') >= 0, '应记录 SHUTDOWN_START');
  ok((r.stdout || '').indexOf('SHUTDOWN_DONE') >= 0, '应记录 SHUTDOWN_DONE');
});

// ---------- 运维脚本 ----------
test('doctor --ci --json：无 FAIL 且检查项充足', function () {
  var r = cp.spawnSync(process.execPath, [path.join(root, 'scripts', 'doctor.cjs'), '--ci', '--json'], { encoding: 'utf8', timeout: 30000 });
  var j = null;
  try { j = JSON.parse(r.stdout); } catch (e) { throw new Error('doctor 输出不是合法 JSON: ' + (r.stdout || '').slice(0, 200)); }
  eq(j.fail, 0);
  eq(j.ok, true);
  ok(j.pass >= 15, '通过项应 >= 15，实际 ' + j.pass);
});
test('dev-all --dry-run：三个服务启动计划', function () {
  var r = cp.spawnSync(process.execPath, [path.join(root, 'scripts', 'dev-all.cjs'), '--dry-run'], { encoding: 'utf8', timeout: 15000 });
  eq(r.status, 0);
  var plans = (r.stdout.match(/^PLAN /gm) || []).length;
  eq(plans, 3);
  ok(r.stdout.indexOf('douyin') > 0 && r.stdout.indexOf('video') > 0);
});
test('sql-manifest：台账与脚本头一致', function () {
  var r = cp.spawnSync(process.execPath, [path.join(root, 'scripts', 'sql-manifest.cjs')], { encoding: 'utf8', timeout: 15000 });
  eq(r.status, 0, (r.stdout || '').slice(-300));
  ok(r.stdout.indexOf('0 failed') >= 0);
});

// ---------- healthcheck 真实拨测 ----------
function startServer() {
  return new Promise(function (resolve) {
    var srv = http.createServer(function (req, res) {
      if (req.url === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: 'fake', version: '9.9.9' }));
      } else if (req.url === '/readyz') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, status: 'ok', checks: [] }));
      } else {
        res.writeHead(404); res.end('{}');
      }
    });
    srv.listen(0, '127.0.0.1', function () { resolve(srv); });
  });
}

(async function run() {
  var srv = await startServer();
  var port = srv.address().port;

  await new Promise(function (resolve) {
    var r = cp.spawn(process.execPath, [
      path.join(root, 'scripts', 'healthcheck.cjs'), '--json',
      '--target', 'fake=http://127.0.0.1:' + port,
    ], { encoding: 'utf8' });
    var out = '';
    r.stdout.on('data', function (c) { out += c; });
    r.on('close', function (code) {
      try {
        var j = JSON.parse(out);
        ok(j.ok === true, '应判定健康');
        eq(j.targets[0].service, 'fake');
        eq(code, 0);
        pass++; console.log('PASS healthcheck：健康目标退出码 0');
      } catch (e) {
        fail++; console.log('FAIL healthcheck：健康目标退出码 0 :: ' + String(e && e.message || e) + ' out=' + out.slice(0, 200));
      }
      resolve();
    });
  });

  await new Promise(function (resolve) {
    var r = cp.spawn(process.execPath, [
      path.join(root, 'scripts', 'healthcheck.cjs'), '--json', '--timeout', '800',
      '--target', 'dead=http://127.0.0.1:1',
    ], { encoding: 'utf8' });
    var out = '';
    r.stdout.on('data', function (c) { out += c; });
    r.on('close', function (code) {
      try {
        eq(code, 1, '不健康应退出码 1');
        eq(JSON.parse(out).ok, false);
        pass++; console.log('PASS healthcheck：不可达目标退出码 1');
      } catch (e) {
        fail++; console.log('FAIL healthcheck：不可达目标退出码 1 :: ' + String(e && e.message || e));
      }
      resolve();
    });
  });

  srv.close();

// ---------- 真实启动冒烟：三个服务能否listen并通过健康检查 ----------
// 这一组专治"单元测试全绿但服务起不来"（例如局部变量与模块级实例重名被 var 提升覆盖）。
var net = require('net');

function freePort() {
  return new Promise(function (resolve, reject) {
    var s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', function () {
      var p = s.address().port;
      s.close(function () { resolve(p); });
    });
  });
}

function httpGet(port, path, method, body) {
  return new Promise(function (resolve) {
    var req = http.request({
      host: '127.0.0.1', port: port, path: path, method: method || 'GET',
      timeout: 2000, agent: false, headers: { 'Content-Type': 'application/json' },
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () { resolve({ code: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }); });
    });
    req.on('timeout', function () { req.destroy(); resolve({ code: 0, body: 'timeout' }); });
    req.on('error', function (e) { resolve({ code: 0, body: String(e && e.message || e) }); });
    if (body) req.write(body);
    req.end();
  });
}

function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function bootService(opts) {
  return new Promise(function (resolve) {
    var child = cp.spawn(process.execPath, [path.join(root, opts.dir, 'server.js')], {
      cwd: root,
      env: Object.assign({}, process.env, opts.env, { LOG_DIR: path.join(tmpRoot, 'boot') }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    var out = '';
    child.stdout.on('data', function (c) { out += c; });
    child.stderr.on('data', function (c) { out += c; });
    var deadline = Date.now() + 10000;
    (async function poll() {
      while (Date.now() < deadline) {
        if (child.exitCode !== null) return resolve({ ok: false, detail: '进程提前退出: ' + out.slice(-300) });
        var r = await httpGet(opts.port, '/healthz');
        if (r.code === 200) return resolve({ ok: true, child: child, outText: function () { return out; } });
        await sleepMs(150);
      }
      resolve({ ok: false, detail: '10s 内未就绪: ' + out.slice(-300) });
    })();
  });
}

function stopChild(child) {
  return new Promise(function (resolve) {
    if (!child || child.exitCode !== null) return resolve();
    var done = false;
    child.on('exit', function () { if (!done) { done = true; resolve(); } });
    try { child.kill('SIGTERM'); } catch (e) {}
    setTimeout(function () {
      if (!done) { done = true; try { child.kill('SIGKILL'); } catch (e) {} resolve(); }
    }, 2000);
  });
}

var bootCases = [
  {
    name: 'douyin', dir: 'server/douyin', envKeys: { DOUYIN_DRY_RUN: 'true', DOUYIN_VERIFY_STRICT: 'false' },
    extraEnv: function () { return { DOUYIN_DATA_DIR: path.join(tmpRoot, 'data-douyin') }; },
    probe: function (port) {
      return httpGet(port, '/webhook/douyin', 'POST', JSON.stringify({
        event: 'im_message',
        content: { msg_type: 'text', text: '国贸两居多少钱', server_message_id: 'smoke-1', conversation_short_id: 'sc-1' },
      }));
    },
    expectBody: 'errcode',
    // 同一 server_message_id 再投递一次：必须只回一条（Webhook 层幂等，不只靠日志）
    dupCheck: { repliesFile: 'data-douyin/replies.jsonl' },
  },
  {
    name: 'social', dir: 'server/social',
    envKeys: { XIAOHONGSHU_VERIFY_STRICT: 'false', XIAOHONGSHU_DRY_RUN: 'true' },
    // 三个平台各自的数据目录都要指向临时目录，避免自测把话术写进真实 outbox / 会话库
    extraEnv: function () {
      return {
        WECHAT_KF_DATA_DIR: path.join(tmpRoot, 'data-wx'),
        KUAISHOU_DATA_DIR: path.join(tmpRoot, 'data-ks'),
        XIAOHONGSHU_DATA_DIR: path.join(tmpRoot, 'data-xhs'),
        SOCIAL_QUEUE_DIR: path.join(tmpRoot, 'queue-social'),
      };
    },
    probe: function (port) {
      return httpGet(port, '/webhook/xiaohongshu', 'POST', JSON.stringify({ text: '国贸两居预算八千', sessionId: 'smoke-hs' }));
    },
    expectBody: 'ok',
  },
  {
    name: 'video', dir: 'server/video', envKeys: { VIDEO_DRY_RUN: 'true', VIDEO_PROVIDER: 'free' },
    extraEnv: function () { return { VIDEO_DATA_DIR: path.join(tmpRoot, 'data-video'), VIDEO_OUT_DIR: path.join(tmpRoot, 'out-video') }; },
    probe: function (port) { return httpGet(port, '/types'); },
    expectBody: 'types',
  },
];

  await (async function bootTests() {
  for (var i = 0; i < bootCases.length; i++) {
    var c = bootCases[i];
    var label = '启动冒烟：' + c.name + ' 可 listen 且业务路由正常';
    var port = await freePort();
    var portKey = c.name === 'video' ? 'VIDEO_PORT' : 'PORT';
    var env = Object.assign({}, c.envKeys, c.extraEnv ? c.extraEnv() : {});
    env[portKey] = String(port);
    var boot = await bootService({ dir: c.dir, port: port, env: env });
    if (!boot.ok) {
      fail++; console.log('FAIL ' + label + ' :: ' + boot.detail);
      continue;
    }
    try {
      var r = await c.probe(port);
      ok(r.code === 200, '业务路由应 200，实际 ' + r.code + ' ' + String(r.body).slice(0, 120));
      ok(String(r.body).indexOf(c.expectBody) >= 0, '响应应含 ' + c.expectBody);
      var ready = await httpGet(port, '/readyz');
      ok(ready.code === 200 || ready.code === 503, '/readyz 应返回 200/503');

      if (c.dupCheck) {
        // 等第一条回复落盘
        var file = path.join(tmpRoot, c.dupCheck.repliesFile);
        var deadline2 = Date.now() + 6000;
        while (Date.now() < deadline2 && !fs.existsSync(file)) await sleepMs(150);
        ok(fs.existsSync(file), '首条回复应落盘');
        await c.probe(port); // 重复投递同一 msgId
        await sleepMs(1200); // 留出队列处理时间
        var lines = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
        eq(lines.length, 1, '重复投递不得产生第二条回复');
        ok(boot.outText().indexOf('DUPLICATE') >= 0, '应记录 DUPLICATE（跳过而非重发）');
      }

      pass++; console.log('PASS ' + label);
    } catch (e) {
      fail++; console.log('FAIL ' + label + ' :: ' + String(e && e.message || e));
    } finally {
      await stopChild(boot.child);
    }
  }

  // 其余同步用例
  tests.forEach(function (t) {
    try { t.fn(); pass++; console.log('PASS ' + t.name); }
    catch (e) { fail++; console.log('FAIL ' + t.name + ' :: ' + String(e && e.message || e)); }
  });

  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) {}
  console.log('\n=== 结果 ===\nPASS=' + pass + '  FAIL=' + fail);
  process.exit(fail ? 1 : 0);
  })();
})();
