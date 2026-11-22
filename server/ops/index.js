'use strict';
// 运维公共层入口：日志 / 健康检查 / 生命周期
// 三个服务统一从这里取，避免各写一套（改一处，三处生效）。

var path = require('path');
var loggerLib = require('./logger.js');
var healthLib = require('./health.js');
var lifecycle = require('./lifecycle.js');

var VERSION = '0.0.0';
try { VERSION = require(path.resolve(__dirname, '..', '..', 'package.json')).version || VERSION; } catch (e) {}

var startedAt = Date.now();

function logger(service, opts) {
  opts = opts || {};
  return loggerLib.createLogger({
    service: service,
    level: opts.level || process.env.LOG_LEVEL || 'info',
    dir: opts.dir || process.env.LOG_DIR || path.resolve(__dirname, '..', 'logs'),
    stdout: opts.stdout !== false,
  });
}

function createHealth(service, opts) {
  opts = opts || {};
  return healthLib.createHealth({
    service: service,
    version: opts.version || VERSION,
    startedAt: opts.startedAt || startedAt,
    checks: opts.checks || [],
    extra: opts.extra,
  });
}

// 写权限探测：不写垃圾文件，只在已有目录上做 access 校验。
function writable(dir) {
  var fs = require('fs');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return { ok: true, detail: dir };
  } catch (e) {
    return { ok: false, detail: dir + ' :: ' + String(e && e.message || e) };
  }
}

module.exports = {
  VERSION: VERSION,
  logger: logger,
  createLogger: loggerLib.createLogger,
  createHealth: createHealth,
  writable: writable,
  installLifecycle: lifecycle.install,
  startedAt: startedAt,
};
