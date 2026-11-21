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

var cfg = C.load();
var store = storeLib.createStore(cfg);
var catalog = matching.loadCatalog(cfg.catalogPath);

function log(tag, obj) {
  console.log('[' + new Date().toISOString() + '] ' + tag, obj === undefined ? '' : JSON.stringify(obj));
}

function appendJsonl(file, row) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
}

function createDedupe() {
  var file = path.join(cfg.dataDir, 'processed-ids.json');
  var ids = {};
  try { ids = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { ids = {}; }
  return function check(id) {
    if (!id || ids[id]) return false;
    ids[id] = Date.now();
    var keys = Object.keys(ids);
    if (keys.length > 10000) {
      keys.forEach(function (k) { if (Date.now() - ids[k] > 48 * 3600 * 1000) delete ids[k]; });
    }
    fs.writeFileSync(file, JSON.stringify(ids));
    return true;
  };
}

var isProcessed = createDedupe();
var queue = [];
var draining = false;

function enqueue(job) { queue.push(job); if (!draining) setImmediate(drain); }

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function drain() {
  draining = true;
  while (queue.length) {
    var job = queue.shift();
    try {
      await handleJob(job);
    } catch (e) {
      log('HANDLE_ERROR', { msgId: job.msgId, error: String(e && e.message || e) });
    }
    if (queue.length) await wait(C.QUEUE_INTERVAL_MS);
  }
  draining = false;
}

async function handleJob(job) {
  var session = store.getOrCreate(job.conversationId);
  var score = intentScore.scoreText(job.text, { vertical: cfg.vertical, source: 'douyin' });

  // 用户刚发了新消息 → 按平台规则重新计时
  store.onUserMessage(session, job.text, score);
  if (!store.canReply(session)) {
    log('SKIP_LIMIT', { conversationId: job.conversationId, sentCount: session.sentCount });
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

  var sent = await api.sendReply(cfg, {
    scene: 'im_reply_msg',
    msgId: job.msgId,
    conversationId: job.conversationId,
    text: result.text,
    stage: result.stage,
  });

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

var server = http.createServer(function (req, res) {
  var url = (req.url || '').split('?')[0];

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
      var valid = verify.signatureValid(raw, req.headers, cfg);
      if (!cfg.verifyStrict && !valid) {
        log('WARN_SIGNATURE', { reason: '验签未通过但 DOUYIN_VERIFY_STRICT=false，仅本地调试可用' });
      }

      // 先应答，再做重活；回调必须在 5 秒内返回
      res.writeHead(valid || !cfg.verifyStrict ? 200 : 403, { 'Content-Type': 'application/json' });
      res.end('{"errcode":0}');

      if (!valid && cfg.verifyStrict) {
        log('REJECT_SIGNATURE', {});
        return;
      }

      var event = verify.parseEvent(raw, cfg);
      var msg = verify.extractUserMessage(event, cfg);
      if (!msg.ok) { log('IGNORE_EVENT', { reason: msg.reason }); return; }

      var dedupeId = (req.headers['msg-id'] || msg.msgId);
      if (!isProcessed(dedupeId)) { log('DUPLICATE', { msgId: msg.msgId }); return; }

      enqueue(msg);
      log('ACCEPTED', { msgId: msg.msgId, stageQueue: queue.length });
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
  log('STARTED', {
    port: cfg.port,
    dryRun: cfg.dryRun,
    verifyStrict: cfg.verifyStrict,
    vertical: cfg.vertical,
    city: cfg.city || '(未限定)',
    catalog: catalog.length,
  });
  if (!cfg.verifyStrict || cfg.dryRun) {
    log('NOTICE', { text: '当前为调试配置：上线前请把 DOUYIN_VERIFY_STRICT=true、DOUYIN_DRY_RUN=false' });
  }
});
