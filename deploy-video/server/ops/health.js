'use strict';
// 健康检查与运行指标（零第三方依赖）
//
// 语义区分（上线排障靠这个，别混用）：
//   /healthz  liveness  —— 进程活着就 200；用于"挂了就重启"
//   /readyz   readiness —— 依赖可用才 200；用于"能不能接流量"，失败返回 503 但不重启
//   /metrics  纯文本指标 —— 供外部采集（uptime / 计数 / 内存）
//
// 检查项统一形状：{ name, ok, critical, detail }。
// 检查函数抛错视作该检查失败，绝不让健康检查自己把服务打挂。

function memoryMB() {
  var m = process.memoryUsage();
  return {
    rss: Math.round(m.rss / 1048576),
    heapUsed: Math.round(m.heapUsed / 1048576),
  };
}

function createHealth(opts) {
  opts = opts || {};
  var service = opts.service || 'app';
  var version = opts.version || '0.0.0';
  var startedAt = opts.startedAt || Date.now();
  var checks = opts.checks || [];
  var extra = opts.extra || function () { return {}; };

  function runChecks() {
    return checks.map(function (c) {
      var out;
      try {
        out = typeof c.run === 'function' ? c.run() : { ok: true };
      } catch (e) {
        out = { ok: false, detail: String(e && e.message || e) };
      }
      if (out == null) out = { ok: true };
      if (typeof out === 'boolean') out = { ok: out };
      return {
        name: c.name,
        ok: !!out.ok,
        critical: c.critical !== false,
        detail: out.detail === undefined ? '' : String(out.detail),
      };
    });
  }

  function live() {
    var payload = {
      status: 'ok',
      ok: true,
      service: service,
      version: version,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      pid: process.pid,
      node: process.version,
      memoryMB: memoryMB(),
      startedAt: new Date(startedAt).toISOString(),
    };
    var e = extra();
    if (e && typeof e === 'object') Object.keys(e).forEach(function (k) { payload[k] = e[k]; });
    return payload;
  }

  function ready() {
    var list = runChecks();
    var failed = list.filter(function (c) { return !c.ok && c.critical; });
    return {
      status: failed.length ? 'degraded' : 'ok',
      ok: failed.length === 0,
      service: service,
      version: version,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      checks: list,
    };
  }

  function metrics(counters) {
    var c = counters || { total: 0, byLevel: {}, byEvent: {} };
    var lines = [
      '# HELP hedong_uptime_seconds 进程运行秒数',
      '# TYPE hedong_uptime_seconds gauge',
      'hedong_uptime_seconds{service="' + service + '"} ' + Math.round((Date.now() - startedAt) / 1000),
      '# HELP hedong_memory_rss_mb 常驻内存 MB',
      '# TYPE hedong_memory_rss_mb gauge',
      'hedong_memory_rss_mb{service="' + service + '"} ' + memoryMB().rss,
      '# HELP hedong_log_total 日志条数',
      '# TYPE hedong_log_total counter',
      'hedong_log_total{service="' + service + '"} ' + (c.total || 0),
    ];
    Object.keys(c.byLevel || {}).forEach(function (lv) {
      lines.push('hedong_log_level_total{service="' + service + '",level="' + lv + '"} ' + c.byLevel[lv]);
    });
    Object.keys(c.byEvent || {}).forEach(function (ev) {
      lines.push('hedong_log_event_total{service="' + service + '",event="' + ev + '"} ' + c.byEvent[ev]);
    });
    return lines.join('\n') + '\n';
  }

  // 返回 true 表示已处理，调用方直接 return。
  function handle(req, res, counters) {
    var p = String(req.url || '').split('?')[0];
    if (req.method !== 'GET') return false;
    var body = null;
    var code = 200;
    if (p === '/healthz') body = live();
    else if (p === '/readyz') { body = ready(); code = body.ok ? 200 : 503; }
    else if (p === '/metrics') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(metrics(counters));
      return true;
    } else return false;
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
    return true;
  }

  return { live: live, ready: ready, metrics: metrics, handle: handle, checks: checks };
}

module.exports = { createHealth: createHealth, memoryMB: memoryMB };
