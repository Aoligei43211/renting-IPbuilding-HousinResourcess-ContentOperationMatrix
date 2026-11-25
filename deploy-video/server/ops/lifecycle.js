'use strict';
// 进程生命周期：优雅退出 + 未捕获异常兜底（零第三方依赖）
//
// 为什么需要（README §8 P0-3）：
//   - 直接 kill 会丢正在处理的私信任务，导致"用户收到了上半句、下半句没了"；
//   - 未捕获异常若只打印堆栈就退出，日志里没有上下文，线上无法定位；
//   - 容器编排（docker/k8s/PM2）依赖 SIGTERM + 退出码判断健康，裸起服务等于裸奔。
//
// 行为：
//   第一次 SIGTERM/SIGINT → 停止接新连接 → 等待在途任务（默认 9s）→ 退出 0
//   第二次信号           → 立即退出 1（运维强杀场景不再等待）
//   uncaughtException    → 记 fatal 并退出 1（状态已不可信，不能带病运行）
//   unhandledRejection    → 记 error，不退出（Node 默认也不退出，避免掩盖真问题）

var DEFAULTS = { timeoutMs: 9000, forceExitAfterMs: 12000 };

function install(opts) {
  opts = opts || {};
  var logger = opts.logger || console;
  var name = opts.name || 'service';
  var server = opts.server || null;
  var drain = opts.drain || null;
  var timeoutMs = Number(opts.timeoutMs || DEFAULTS.timeoutMs);
  var stopping = false;
  var exited = false;

  function safeExit(code) {
    if (exited) return;
    exited = true;
    process.exit(code);
  }

  function finish(code, reason) {
    logger.info('SHUTDOWN_DONE', { reason: reason, code: code });
    safeExit(code);
  }

  function shutdown(signal) {
    if (stopping) {
      logger.warn('SHUTDOWN_FORCE', { signal: signal, reason: '二次信号，立即退出' });
      safeExit(1);
      return;
    }
    stopping = true;
    logger.info('SHUTDOWN_START', { signal: signal, timeoutMs: timeoutMs });

    // 兜底：无论 drain 是否卡死，都不能让进程永远吊着
    var hardTimer = setTimeout(function () {
      logger.error('SHUTDOWN_TIMEOUT', { timeoutMs: timeoutMs });
      finish(1, 'timeout');
    }, timeoutMs);
    if (hardTimer.unref) hardTimer.unref();

    function closeServer(cb) {
      if (!server || typeof server.close !== 'function') return cb();
      try {
        server.close(function () { cb(); });
        // Node 18+：主动断开 keep-alive 空闲连接，否则 close 要等到超时
        if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
      } catch (e) {
        logger.warn('SHUTDOWN_CLOSE_ERROR', { error: String(e && e.message || e) });
        cb();
      }
    }

    closeServer(function () {
      if (typeof drain !== 'function') return finish(0, 'closed');
      var called = false;
      var done = function () {
        if (called) return;
        called = true;
        clearTimeout(hardTimer);
        finish(0, 'drained');
      };
      try {
        var r = drain(done);
        if (r && typeof r.then === 'function') r.then(done).catch(function (e) {
          logger.error('SHUTDOWN_DRAIN_ERROR', { error: String(e && e.message || e) });
          done();
        });
      } catch (e) {
        logger.error('SHUTDOWN_DRAIN_ERROR', { error: String(e && e.message || e) });
        done();
      }
    });
  }

  process.on('SIGTERM', function () { shutdown('SIGTERM'); });
  process.on('SIGINT', function () { shutdown('SIGINT'); });

  process.on('unhandledRejection', function (reason) {
    logger.error('UNHANDLED_REJECTION', { error: String(reason && reason.message || reason) });
  });
  process.on('uncaughtException', function (err) {
    logger.fatal('UNCAUGHT_EXCEPTION', { error: err, name: name });
    // 给日志落盘一点时间，但绝不长时间挂起
    setTimeout(function () { safeExit(1); }, 50).unref();
  });

  return { shutdown: shutdown, isStopping: function () { return stopping; } };
}

module.exports = { install: install };
