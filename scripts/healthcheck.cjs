#!/usr/bin/env node
'use strict';
// 健康巡检：给三个服务做存活/就绪探测，适合放进 crontab、CI 后置步骤或监控拨测。
//   node scripts/healthcheck.cjs                    # 探活三个默认端口
//   node scripts/healthcheck.cjs --ready             # 同时检查 /readyz（依赖可用）
//   node scripts/healthcheck.cjs --wait 20000        # 启动后等待就绪
//   node scripts/healthcheck.cjs --target douyin=http://127.0.0.1:8787
//   node scripts/healthcheck.cjs --json
// 退出码：0 全部健康；1 有任一失败；2 参数错误。

var http = require('http');
var https = require('https');
var URL = require('url').URL;

var argv = process.argv.slice(2);
var JSON_OUT = argv.indexOf('--json') >= 0;
var READY = argv.indexOf('--ready') >= 0;
var TIMEOUT = 3000;
var WAIT = 0;
var targets = [];

for (var i = 0; i < argv.length; i++) {
  if (argv[i] === '--timeout') TIMEOUT = Number(argv[++i]) || TIMEOUT;
  else if (argv[i] === '--wait') WAIT = Number(argv[++i]) || 0;
  else if (argv[i] === '--target') {
    var t = String(argv[++i] || '');
    var ix = t.indexOf('=');
    if (ix > 0) targets.push({ name: t.slice(0, ix), url: t.slice(ix + 1) });
  } else if (argv[i] === '--help' || argv[i] === '-h') {
    console.log('用法: node scripts/healthcheck.cjs [--ready] [--json] [--timeout ms] [--wait ms] [--target name=url]');
    process.exit(0);
  }
}

if (!targets.length) {
  var envT = process.env.HEALTH_TARGETS || '';
  if (envT.trim()) {
    envT.split(',').forEach(function (s) {
      var t2 = s.trim(); var ix2 = t2.indexOf('=');
      if (ix2 > 0) targets.push({ name: t2.slice(0, ix2), url: t2.slice(ix2 + 1) });
    });
  }
}
if (!targets.length) {
  targets = [
    { name: 'douyin', url: 'http://127.0.0.1:8787' },
    { name: 'social', url: 'http://127.0.0.1:8790' },
    { name: 'video', url: 'http://127.0.0.1:8795' },
  ];
}
targets.forEach(function (t) {
  if (!/^https?:\/\//i.test(t.url)) t.url = 'http://' + t.url;
});

function probeOne(t) {
  return new Promise(function (resolve) {
    var path = READY ? '/readyz' : '/healthz';
    var started = Date.now();
    var u;
    try { u = new URL(t.url.replace(/\/+$/, '') + path); }
    catch (e) { return resolve({ name: t.name, ok: false, error: 'URL 非法: ' + t.url, ms: 0 }); }
    var mod = u.protocol === 'https:' ? https : http;
    var req = mod.request({
      protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.pathname + u.search,
      method: 'GET', timeout: TIMEOUT, agent: false,
      headers: { Accept: 'application/json', 'User-Agent': 'hedong-healthcheck/1' },
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var body = Buffer.concat(chunks).toString('utf8');
        var json = null;
        try { json = JSON.parse(body); } catch (e) {}
        var ok = res.statusCode >= 200 && res.statusCode < 300 && (!json || json.ok !== false);
        resolve({
          name: t.name, ok: ok, status: res.statusCode, ms: Date.now() - started,
          service: json && json.service, version: json && json.version,
          uptimeSec: json && json.uptimeSec,
          error: ok ? '' : (json && json.error) || (json && json.status) || ('HTTP ' + res.statusCode),
          checks: json && json.checks,
        });
      });
    });
    req.on('timeout', function () { req.destroy(new Error('timeout ' + TIMEOUT + 'ms')); });
    req.on('error', function (e) {
      resolve({ name: t.name, ok: false, ms: Date.now() - started, error: String(e && e.message || e) });
    });
    req.end();
  });
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

(async function () {
  var deadline = Date.now() + WAIT;
  var rows = [];
  for (;;) {
    rows = [];
    for (var k = 0; k < targets.length; k++) rows.push(await probeOne(targets[k]));
    var allOk = rows.every(function (r) { return r.ok; });
    if (allOk || Date.now() >= deadline) break;
    await sleep(500);
  }
  var bad = rows.filter(function (r) { return !r.ok; });

  if (JSON_OUT) {
    console.log(JSON.stringify({ ok: bad.length === 0, ready: READY, targets: rows }, null, 2));
  } else {
    rows.forEach(function (r) {
      if (r.ok) {
        console.log('PASS ' + r.name + ' ' + (r.status || 200) + ' ' + r.ms + 'ms' +
          (r.version ? ' v' + r.version : '') + (r.uptimeSec != null ? ' uptime=' + r.uptimeSec + 's' : ''));
        (r.checks || []).forEach(function (c) {
          if (!c.ok) console.log('  ' + (c.critical ? 'FAIL' : 'WARN') + ' 检查项 ' + c.name + (c.detail ? ' :: ' + c.detail : ''));
        });
      } else {
        console.log('FAIL ' + r.name + ' ' + (r.ms || 0) + 'ms :: ' + r.error);
      }
    });
    console.log('\n==== healthcheck: ' + (rows.length - bad.length) + '/' + rows.length + ' 健康 ====');
  }
  process.exit(bad.length ? 1 : 0);
})();
