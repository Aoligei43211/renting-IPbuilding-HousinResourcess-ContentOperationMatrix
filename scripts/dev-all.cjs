#!/usr/bin/env node
'use strict';
// 一键启动三个服务（本地联调 / 单机部署演示）
//   node scripts/dev-all.cjs                     # 全部启动并等待就绪
//   node scripts/dev-all.cjs --only douyin,video # 只起部分
//   node scripts/dev-all.cjs --no-wait           # 不等待健康检查
//   node scripts/dev-all.cjs --dry-run           # 只打印启动计划（CI/自测用）
//
// 设计取舍：
//   - 不引入 PM2 等依赖，单机够用；生产多机仍建议容器编排。
//   - 子进程输出统一加 [服务名] 前缀，避免三份日志交织后无法归因。
//   - Ctrl+C / SIGTERM 时先发 SIGTERM 让服务优雅退出（服务内有 8s drain），3s 后仍在则强杀。

var cp = require('child_process');
var path = require('path');
var http = require('http');

var root = path.resolve(__dirname, '..');
var argv = process.argv.slice(2);
var DRY = argv.indexOf('--dry-run') >= 0;
var NO_WAIT = argv.indexOf('--no-wait') >= 0;
var ONLY = null;
for (var i = 0; i < argv.length; i++) {
  if (argv[i] === '--only') ONLY = String(argv[++i] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (argv[i] === '--help' || argv[i] === '-h') {
    console.log('用法: node scripts/dev-all.cjs [--only douyin,social,video] [--no-wait] [--dry-run]');
    process.exit(0);
  }
}

var SERVICES = [
  { name: 'douyin', dir: 'server/douyin', port: 8787, color: '\u001b[36m' },
  { name: 'social', dir: 'server/social', port: 8790, color: '\u001b[35m' },
  { name: 'video', dir: 'server/video', port: 8795, color: '\u001b[33m' },
];
var chosen = SERVICES.filter(function (s) { return !ONLY || ONLY.indexOf(s.name) >= 0; });
if (!chosen.length) {
  console.error('没有匹配的服务，可选：' + SERVICES.map(function (s) { return s.name; }).join(','));
  process.exit(2);
}
var TTY = !!process.stdout.isTTY;
var RESET = '\u001b[0m';

if (DRY) {
  chosen.forEach(function (s) {
    console.log('PLAN ' + s.name + ' -> node ' + s.dir + '/server.js (port ' + s.port + ')');
  });
  console.log('==== dev-all dry-run: ' + chosen.length + ' 个服务 ====');
  process.exit(0);
}

var children = [];
var stopping = false;

function prefix(svc, text) {
  var tag = '[' + svc.name + '] ';
  var pad = ' '.repeat(tag.length);
  return text.split('\n').map(function (line, idx) {
    if (!line) return '';
    var head = idx === 0 ? (TTY ? svc.color + tag + RESET : tag) : pad;
    return head + line;
  }).filter(Boolean).join('\n');
}

function pipe(svc, stream, isErr) {
  var buf = '';
  stream.setEncoding('utf8');
  stream.on('data', function (chunk) {
    buf += chunk;
    var parts = buf.split('\n');
    buf = parts.pop();
    parts.forEach(function (line) {
      var out = prefix(svc, line);
      if (out) (isErr ? process.stderr : process.stdout).write(out + '\n');
    });
  });
}

function start(svc) {
  var child = cp.spawn(process.execPath, [path.join(svc.dir, 'server.js')], {
    cwd: root,
    env: Object.assign({}, process.env),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.__svc = svc;
  pipe(svc, child.stdout, false);
  pipe(svc, child.stderr, true);
  child.on('exit', function (code, signal) {
    console.log(prefix(svc, 'EXIT code=' + code + ' signal=' + signal));
    if (!stopping) {
      // 任一服务意外退出：其余服务失去协作对象，一起停，避免"半套服务"假活。
      console.log('检测到 ' + svc.name + ' 异常退出，停止全部服务');
      shutdown(1);
    }
  });
  child.on('error', function (e) {
    console.error(prefix(svc, 'SPAWN_ERROR ' + String(e && e.message || e)));
    shutdown(1);
  });
  children.push(child);
  return child;
}

function probe(port) {
  return new Promise(function (resolve) {
    var req = http.get({ host: '127.0.0.1', port: port, path: '/healthz', timeout: 1500, agent: false }, function (res) {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', function () { req.destroy(); resolve(false); });
    req.on('error', function () { resolve(false); });
  });
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function waitReady(timeoutMs) {
  var deadline = Date.now() + timeoutMs;
  var pending = chosen.slice();
  while (pending.length && Date.now() < deadline) {
    for (var i = pending.length - 1; i >= 0; i--) {
      if (await probe(pending[i].port)) {
        console.log('READY ' + pending[i].name + ' :' + pending[i].port + ' /healthz');
        pending.splice(i, 1);
      }
    }
    if (pending.length) await sleep(400);
  }
  return pending;
}

function shutdown(code) {
  if (stopping) return;
  stopping = true;
  if (!children.length) return process.exit(code);
  console.log('正在停止 ' + children.length + ' 个服务…');
  children.forEach(function (c) { try { c.kill('SIGTERM'); } catch (e) {} });
  var force = setTimeout(function () {
    children.forEach(function (c) { try { c.kill('SIGKILL'); } catch (e) {} });
  }, 3000);
  if (force.unref) force.unref();
  var left = children.length;
  var done = function () {
    left--;
    if (left <= 0) {
      console.log('全部服务已停止');
      process.exit(code);
    }
  };
  children.forEach(function (c) { c.on('exit', done); });
}

process.on('SIGINT', function () { shutdown(0); });
process.on('SIGTERM', function () { shutdown(0); });

(async function () {
  console.log('启动 ' + chosen.map(function (s) { return s.name + ':' + s.port; }).join(', ') + '（Ctrl+C 停止）');
  chosen.forEach(start);
  if (!NO_WAIT) {
    var pending = await waitReady(25000);
    if (pending.length) {
      console.error('以下服务 25s 内未就绪：' + pending.map(function (s) { return s.name; }).join(', '));
      return shutdown(1);
    }
    console.log('==== 全部就绪：douyin :8787 / social :8790 / video :8795 ====');
  }
})();
