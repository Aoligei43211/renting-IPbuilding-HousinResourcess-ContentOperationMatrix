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
  function save() {
    var tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(ids));
    fs.renameSync(tmp, file);
  }
  return function check(id) {
    if (!id || ids[id]) return false;
    ids[id] = Date.now();
    // 无论条数多少都按 48h TTL 淘汰，避免低流量下陈旧 id 永久堆积
    var keys = Object.keys(ids);
    keys.forEach(function (k) { if (Date.now() - ids[k] > 48 * 3600 * 1000) delete ids[k]; });
    if (Object.keys(ids).length > 20000) {
      // 极端流量下再按最旧裁到 1 万条
      var k2 = Object.keys(ids).sort(function (a, b) { return ids[a] - ids[b]; });
      k2.slice(0, k2.length - 10000).forEach(function (k) { delete ids[k]; });
    }
    save(); // 原子写入
    return true;
  };
}

var isProcessed = createDedupe();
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
    return; // 不记 done，留待下次重启重放重试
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
      var dedupeId = (req.headers['msg-id'] || msg.msgId);
      if (!isProcessed(dedupeId)) { log('DUPLICATE', { msgId: msg.msgId }); }
      else enqueue(msg);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"errcode":0}');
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
