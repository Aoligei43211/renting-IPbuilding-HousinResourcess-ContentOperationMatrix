'use strict';
// 结构化日志（零第三方依赖）
//
// 目标（对应 README §8 P2-9）：
//   1. 一条日志一行 JSON，机器可解析，不再靠人肉 grep 自由文本；
//   2. 敏感字段（token / 签名 / 手机号 / cookie）自动脱敏，避免日志本身成为泄漏源；
//   3. 按天切文件，写盘失败自动降级为只打 stdout，绝不让日志把服务拖死；
//   4. 内置计数器，供 /metrics 与健康检查读取。
//
// 用法：
//   var logger = require('./ops').logger('douyin');
//   logger.info('STARTED', { port: 8787 });
//   logger.tag('SKIP_LIMIT', { conversationId: 'x' });   // 兼容旧的 log(tag, obj) 调用

var fs = require('fs');
var path = require('path');

var LEVELS = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50 };

// 命中即整值替换为 '***'。大小写不敏感，覆盖常见凭证字段。
var SENSITIVE_KEY = /^(authorization|cookie|set-cookie|x-video-token|token|access_?token|refresh_?token|api_?key|app_?secret|secret|secret_?id|secret_?key|password|passwd|signature|msg_?signature|msgsignature|encoding_?aes_?key|aes_?key|encrypt|phone|mobile|tel|id_?card)$/i;

var MAX_STRING = 2000;

function redactValue(key, val, depth) {
  if (key && SENSITIVE_KEY.test(key)) return '***';
  if (val == null) return val;
  if (typeof val === 'string') return val.length > MAX_STRING ? val.slice(0, MAX_STRING) + '…(' + val.length + ')' : val;
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (val instanceof Error) return { name: val.name, message: val.message };
  if (depth >= 4) return '[depth]';
  if (Array.isArray(val)) return val.slice(0, 20).map(function (v) { return redactValue('', v, depth + 1); });
  if (typeof val === 'object') {
    var out = {};
    Object.keys(val).slice(0, 40).forEach(function (k) { out[k] = redactValue(k, val[k], depth + 1); });
    return out;
  }
  return String(val);
}

// 把旧代码里的 tag 映射成日志等级，避免改动上百处 log() 调用点。
function levelOfTag(tag) {
  var t = String(tag || '').toUpperCase();
  if (t.indexOf('FATAL') === 0) return 'fatal';
  if (/_ERROR$/.test(t) || /_FAILED$/.test(t) || t === 'ERROR') return 'error';
  if (/^REJECT_/.test(t) || /^WARN/.test(t) || /^NOTICE/.test(t)) return 'warn';
  if (/^SKIP_/.test(t) || t === 'DUPLICATE' || /^BUDGET_/.test(t) || /^UNSAFE_/.test(t)) return 'warn';
  return 'info';
}

function today() {
  var d = new Date();
  function p(n) { return n < 10 ? '0' + n : String(n); }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function createLogger(opts) {
  opts = opts || {};
  var service = opts.service || 'app';
  var minLevel = LEVELS[String(opts.level || process.env.LOG_LEVEL || 'info').toLowerCase()] || LEVELS.info;
  var dir = opts.dir || process.env.LOG_DIR || path.resolve(__dirname, '..', 'logs');
  var useStdout = opts.stdout !== false;
  var counters = { total: 0, byLevel: {}, byEvent: {} };
  var ring = [];
  var ringMax = opts.bufferSize || 200;
  var sinkErrors = 0;
  var day = today();

  function file() { return path.join(dir, service + '-' + today() + '.jsonl'); }

  function write(level, event, fields) {
    if ((LEVELS[level] || LEVELS.info) < minLevel) return null;
    counters.total++;
    counters.byLevel[level] = (counters.byLevel[level] || 0) + 1;
    var ev = String(event || 'EVENT').slice(0, 64);
    counters.byEvent[ev] = (counters.byEvent[ev] || 0) + 1;
    var rec = { ts: new Date().toISOString(), level: level, svc: service, event: ev };
    var f = redactValue('', fields || {}, 0);
    if (f && typeof f === 'object' && !Array.isArray(f)) {
      Object.keys(f).forEach(function (k) { if (!(k in rec)) rec[k] = f[k]; });
    } else if (f !== undefined) {
      rec.detail = f;
    }
    var line = JSON.stringify(rec);
    if (useStdout) {
      // 保留原有控制台可读性：ISO 时间 + 事件 + JSON 字段
      var tail = Object.keys(rec).length > 4 ? ' ' + JSON.stringify(f) : '';
      console.log('[' + rec.ts + '] ' + ev + tail);
    }
    try {
      if (today() !== day) day = today();
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(file(), line + '\n');
    } catch (e) {
      sinkErrors++;
    }
    if (ring.length >= ringMax) ring.shift();
    ring.push(rec);
    return rec;
  }

  var api = {
    debug: function (e, f) { return write('debug', e, f); },
    info: function (e, f) { return write('info', e, f); },
    warn: function (e, f) { return write('warn', e, f); },
    error: function (e, f) { return write('error', e, f); },
    fatal: function (e, f) { return write('fatal', e, f); },
    // 兼容旧调用：log('SKIP_LIMIT', {...})
    tag: function (tag, f) { return write(levelOfTag(tag), tag, f); },
    child: function (bindings) {
      var base = bindings || {};
      var wrap = {};
      ['debug', 'info', 'warn', 'error', 'fatal', 'tag'].forEach(function (m) {
        wrap[m] = function (a, b) {
          var merged = {};
          Object.keys(base).forEach(function (k) { merged[k] = base[k]; });
          if (b && typeof b === 'object') Object.keys(b).forEach(function (k) { merged[k] = b[k]; });
          return api[m](a, merged);
        };
      });
      wrap.child = api.child;
      return wrap;
    },
    counters: function () {
      return {
        total: counters.total,
        byLevel: Object.assign({}, counters.byLevel),
        byEvent: Object.assign({}, counters.byEvent),
        sinkErrors: sinkErrors,
      };
    },
    recent: function (n) { return ring.slice(-(n || 20)); },
    file: file,
    dir: dir,
  };
  return api;
}

module.exports = {
  createLogger: createLogger,
  levelOfTag: levelOfTag,
  redactValue: redactValue,
  SENSITIVE_KEY: SENSITIVE_KEY,
};
