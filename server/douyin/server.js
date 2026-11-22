'use strict';
// 抖音私信自动回复服务入口（零第三方依赖）
//   node server.js
// 路由：
//   POST /webhook/douyin  回调（验签 → 5 秒内应答 → 异步排队处理）
//   GET  /health          健康检查
//   GET  /stats           会话统计
//
// 再次强调边界：只处理用户主动私信的回复，不主动给任何人发第一条消息。

var fs = require('fs');
var http = require('http');
var path = require('path');

var C = require('./config.js');
var verify = require('./verify.js');
var storeLib = require('./session-store.js');
var intentScore = require('../../utils/intent-score.js');
var replyEngine = require('./reply-engine.js');
var matching = require('./matching.js');
var api = require('./douyin-api.js');
var atomic = require('../atomic-state.js');
var ops = require('../ops');

var cfg = C.load();
var store = storeLib.createStore(cfg);
var catalog = matching.loadCatalog(cfg.catalogPath);

// 结构化日志：保留 log(tag, obj) 调用形态，输出改为一行 JSON（含脱敏）+ 按天文件。
var logger = ops.logger('douyin');
function log(tag, obj) { logger.tag(tag, obj); }

function appendJsonl(file, row) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
}

// 跨进程原子去重：替代原进程内存 map（多实例/LB 后各实例各自为政，同一 MsgId 会重复处理）。
var dedupeStore = atomic.createClaimStore(cfg.dataDir, 48 * 3600 * 1000, 'dedupe');
// 已发送账本：发送前认领、成功保留、失败释放；消除"发送成功→写 done"崩溃重放导致重复私信。
var sentLedger = atomic.createClaimStore(cfg.dataDir, 7 * 24 * 3600 * 1000, 'sent');
function isProcessed(id) { return dedupeStore.claim(id); }
var queue = [];
var draining = false;
var queueFile = path.join(cfg.dataDir, 'queue.jsonl');
var queueDoneFile = path.join(cfg.dataDir, 'queue-done.jsonl');

function appendLine(file, row) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
}
function readJsonl(file) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(function (line) {
      try { return JSON.parse(line); } catch (e) { return null; }
    }).filter(Boolean);
  } catch (e) { return []; }
}
// 启动时重放：queue.jsonl 里未在 queue-done.jsonl 中标记完成的 job 重新入队（崩溃恢复）
function replayQueue() {
  var done = {};
  readJsonl(queueDoneFile).forEach(function (r) { if (r && r.msgId) done[r.msgId] = true; });
  var pending = readJsonl(queueFile).filter(function (j) { return j && j.msgId && !done[j.msgId]; });
  // 同一 msgId 只重放最后一次（避免重复）
  var byId = {};
  pending.forEach(function (j) { byId[j.msgId] = j; });
  return Object.keys(byId).map(function (k) { return byId[k]; });
}

function enqueue(job) {
  appendLine(queueFile, { at: Date.now(), msgId: job.msgId, conversationId: job.conversationId, text: job.text });
  queue.push(job);
  if (!draining) setImmediate(drain);
}

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function drain() {
  draining = true;
  while (queue.length) {
    var job = queue.shift();
    var ok = false;
    try { await handleJob(job); ok = true; }
    catch (e) { log('HANDLE_ERROR', { msgId: job.msgId, error: String(e && e.message || e) }); }
    if (ok && job.msgId) appendLine(queueDoneFile, { msgId: job.msgId, at: Date.now() });
    if (queue.length) await wait(C.QUEUE_INTERVAL_MS);
  }
  draining = false;
}

async function handleJob(job) {
  var key = 'douyin:' + job.msgId;
  // 幂等发送（原子认领）：同一 MsgId 只有一个实例发送；崩溃重放/并发到达均跳过，避免重复私信。
  // 发送失败会释放认领，留待重启重放重试。
  if (!sentLedger.claim(key)) {
    log('SKIP_ALREADY_CLAIMED', { msgId: job.msgId });
    return;
  }
  var session = store.getOrCreate(job.conversationId);
  var score = intentScore.scoreText(job.text, { vertical: cfg.vertical, source: 'douyin' });

  // 用户刚发了新消息 → 按平台规则重新计时
  store.onUserMessage(session, job.text, score);
  if (!store.canReply(session)) {
    log('SKIP_LIMIT', { conversationId: job.conversationId, sentCount: session.sentCount });
    sentLedger.release(key);
    return;
  }

  var result = replyEngine.compose({
    cfg: cfg,
    session: session,
    text: job.text,
    score: score,
    catalog: catalog,
  });

  if (result.handoff) store.markHandoff(session, result.explanation);

  // 发送失败重试：最多 3 次，指数退避；仍失败则转人工并落死信，绝不静默丢弃。
  var sent = null;
  for (var attempt = 0; attempt < 3; attempt++) {
    try {
      sent = await api.sendReply(cfg, {
        scene: 'im_reply_msg',
        msgId: job.msgId,
        conversationId: job.conversationId,
        text: result.text,
        stage: result.stage,
      });
      if (sent && sent.ok) break;
    } catch (e) {
      log('SEND_ATTEMPT_ERROR', { msgId: job.msgId, attempt: attempt + 1, error: String(e && e.message || e) });
    }
    if (attempt < 2) await wait(500 * Math.pow(2, attempt));
  }
  if (!sent || !sent.ok) {
    store.markHandoff(session, '发送失败，已转人工');
    appendJsonl(path.join(cfg.dataDir, 'dead-letter.jsonl'), {
      at: new Date().toISOString(), msgId: job.msgId, reason: 'send_failed',
      text: result.text, response: sent && sent.response,
    });
    log('SEND_FAILED', { msgId: job.msgId });
    sentLedger.release(key); // 释放认领，留待重启重放重试
    return; // 不记 done
  }

  if (sent.ok) store.onAutoReply(session, result.text, result.fingerprint);

  appendJsonl(path.join(cfg.dataDir, 'replies.jsonl'), {
    at: new Date().toISOString(),
    msgId: job.msgId,
    conversationId: job.conversationId,
    userText: job.text,
    stage: result.stage,
    level: result.level,
    score: result.score,
    compliance: result.compliance,
    stageReason: result.explanation,
    reply: result.text,
    sent: !!sent.ok,
    dryRun: !!sent.dryRun,
  });

  log('REPLY', {
    msgId: job.msgId,
    stage: result.stage,
    level: result.level,
    compliance: result.compliance,
    sent: !!sent.ok,
    dryRun: !!sent.dryRun,
  });
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

// 健康检查：/healthz（活着）、/readyz（依赖可用）、/metrics（文本指标）
var health = ops.createHealth('douyin', {
  checks: [
    { name: 'dataDirWritable', run: function () { return ops.writable(cfg.dataDir); } },
    { name: 'catalogLoaded', run: function () { return { ok: catalog.length > 0, detail: catalog.length + ' 条房源' }; } },
    {
      name: 'configSafe', critical: true, run: function () {
        // 真实发送却关了验签 = 公网可伪造私信刷回复，视为未就绪
        var ok = cfg.dryRun || cfg.verifyStrict;
        return { ok: ok, detail: ok ? '' : 'DRY_RUN=false 但 VERIFY_STRICT=false' };
      },
    },
  ],
  extra: function () { return { dryRun: cfg.dryRun, vertical: cfg.vertical, catalog: catalog.length, queue: queue.length }; },
});

var server = http.createServer(function (req, res) {
  var url = (req.url || '').split('?')[0];

  if (health.handle(req, res, logger.counters())) return;

  if (url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, dryRun: cfg.dryRun, vertical: cfg.vertical, catalog: catalog.length }));
    return;
  }

  if (url === '/stats' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(store.stats()));
    return;
  }

  if (url === '/webhook/douyin' && req.method === 'POST') {
    readBody(req).then(function (raw) {
      // 1) 验签（很快，同步完成）。严格模式下失败直接拒绝，绝不应答 200 后放行。
      var valid = verify.signatureValid(raw, req.headers, cfg);
      if (!valid && cfg.verifyStrict) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end('{"errcode":1,"errmsg":"signature invalid"}');
        log('REJECT_SIGNATURE', {});
        return;
      }
      if (!valid) log('WARN_SIGNATURE', { reason: '验签未通过但 DOUYIN_VERIFY_STRICT=false，仅本地调试可用' });

      // 2) 解析与抽取同样同步完成，确认是可处理的用户文本私信后才应答成功。
      //    修复"假 ACK"：绝不在解析前 res.end(200)——否则 AES key 配错/密文损坏时
      //    平台永远收到 200，消息被静默吞掉，用户等不到回复且无任何告警。
      var msg = null;
      var parseError = null;
      try {
        var event = verify.parseEvent(raw, cfg);
        msg = verify.extractUserMessage(event, cfg);
      } catch (e) {
        parseError = String(e && e.message || e);
      }

      if (parseError) {
        // 死信留痕：不进正常回复队列，但绝不静默丢失，便于排查配置错误。
        appendJsonl(path.join(cfg.dataDir, 'dead-letter.jsonl'), {
          at: new Date().toISOString(), platform: 'douyin', reason: 'parse_error', error: parseError,
        });
        log('PARSE_FAILED', { error: parseError });
        res.writeHead(200, { 'Content-Type': 'application/json' }); // 避免平台无限重试轰炸
        res.end('{"errcode":0}');
        return;
      }
      if (!msg.ok) {
        log('IGNORE_EVENT', { reason: msg.reason });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"errcode":0}');
        return;
      }

      // 3) 去重后入队，最后应答成功（此时消息已被可靠接收）
      //    claim 成功 = 首次收到，才入队；失败 = 重复投递，直接 ACK 不重复回复。
      var dedupeId = (req.headers['msg-id'] || msg.msgId);
      if (isProcessed(dedupeId)) {
        enqueue(msg);
        log('ACCEPTED', { msgId: msg.msgId, queue: queue.length });
      } else {
        log('DUPLICATE', { msgId: msg.msgId, action: 'skip' });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"errcode":0}');
    }).catch(function (e) {
      log('WEBHOOK_ERROR', { error: String(e && e.message || e) });
      if (!res.headersSent) { res.writeHead(400); res.end('bad request'); }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end('{"error":"not found"}');
});

server.listen(cfg.port, function () {
  var replay = replayQueue();
  replay.forEach(function (job) { queue.push(job); });
  if (replay.length) { log('QUEUE_REPLAY', { count: replay.length }); setImmediate(drain); }
  log('STARTED', {
    port: cfg.port,
    dryRun: cfg.dryRun,
    verifyStrict: cfg.verifyStrict,
    vertical: cfg.vertical,
    city: cfg.city || '(未限定)',
    catalog: catalog.length,
  });
  // 生产保护：真实发送时若关闭验签，等于把回复接口裸奔公网，直接拒绝启动。
  if (!cfg.dryRun && !cfg.verifyStrict) {
    log('FATAL', { text: 'DOUYIN_DRY_RUN=false 时 DOUYIN_VERIFY_STRICT 必须为 true，拒绝以不安全配置启动' });
    process.exit(1);
  }
  if (!cfg.verifyStrict || cfg.dryRun) {
    log('NOTICE', { text: '当前为调试配置：上线前请把 DOUYIN_VERIFY_STRICT=true、DOUYIN_DRY_RUN=false' });
  }
});

// 优雅退出：收到 SIGTERM 先停止接新请求，把队列里正在处理的私信处理完再退出，
// 避免"回复发到一半进程被杀"导致用户只收到半句话。
function drainAll() {
  return new Promise(function (resolve) {
    var deadline = Date.now() + 8000;
    (function tick() {
      if (!draining && queue.length === 0) return resolve();
      if (Date.now() > deadline) { log('SHUTDOWN_DRAIN_TIMEOUT', { left: queue.length }); return resolve(); }
      setTimeout(tick, 100);
    })();
  });
}
ops.installLifecycle({ name: 'douyin', server: server, logger: logger, drain: drainAll });

module.exports = { server: server, health: health, log: log };
