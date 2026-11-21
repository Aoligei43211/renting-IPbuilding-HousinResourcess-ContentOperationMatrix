'use strict';
// 多平台私信被动回复统一服务入口（零第三方依赖，Node>=18）
//
// 路由：
//   POST /webhook/wechat-kf   视频号·微信客服回调（验签→5s内应答→异步排队）
//   POST /webhook/kuaishou    快手·电商客服回调
//   POST /webhook/xiaohongshu 小红书·半自动话术（运营粘贴，不自动发）
//   GET  /health             健康检查
//   GET  /stats              会话统计（按平台）
//   GET  /outbox             小红书待发队列（人工复制用）
//
// 边界（写死）：只处理用户主动私信的回复。任何主动触达/批量群发/评论区截流都不实现。
// 三个平台共用同一套内核：意向打分 → 需求抽取 → 真实房源匹配 → 差异化话术 → 合规后置层。

var fs = require('fs');
var http = require('http');
var path = require('path');
var URL = require('url').URL;

var C = require('./config.js');
var core = require('./core.js');
var intentScore = require('../../utils/intent-score.js');
var replyEngine = require('../douyin/reply-engine.js');
var matching = require('../douyin/matching.js');
var demandUtil = require('../douyin/demand.js');

var ADAPTER_PATH = {
  'wechat-kf': './adapters/wechat-kf.js',
  'kuaishou': './adapters/kuaishou.js',
  'xiaohongshu': './adapters/xiaohongshu.js',
};

function log(tag, obj) {
  console.log('[' + new Date().toISOString() + '] ' + tag, obj === undefined ? '' : JSON.stringify(obj));
}
function appendJsonl(file, row) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
}

// 每个平台独立的运行时上下文（配置/会话/去重/目录/房源）
var CTX = {};
function contextOf(platform) {
  if (CTX[platform]) return CTX[platform];
  var cfg = C.load(platform);
  var store = core.createStore(cfg);
  var catalog = matching.loadCatalog(cfg.catalogPath);
  var idsFile = path.join(cfg.dataDir, 'processed-ids.json');
  var ids = {};
  try { ids = JSON.parse(fs.readFileSync(idsFile, 'utf8')) || {}; } catch (e) { ids = {}; }
  function isProcessed(id) {
    if (!id || ids[id]) return false;
    ids[id] = Date.now();
    var keys = Object.keys(ids);
    if (keys.length > 10000) {
      keys.forEach(function (k) { if (Date.now() - ids[k] > 48 * 3600 * 1000) delete ids[k]; });
    }
    fs.writeFileSync(idsFile, JSON.stringify(ids));
    return true;
  }
  CTX[platform] = { cfg: cfg, store: store, catalog: catalog, isProcessed: isProcessed, adapter: require(ADAPTER_PATH[platform]) };
  return CTX[platform];
}
// 预热三个平台
Object.keys(ADAPTER_PATH).forEach(contextOf);

var queue = [];
var draining = false;
function enqueue(job) { queue.push(job); if (!draining) setImmediate(drain); }
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function drain() {
  draining = true;
  while (queue.length) {
    var job = queue.shift();
    try { await handleJob(job); }
    catch (e) { log('HANDLE_ERROR', { platform: job.platform, msgId: job.msgId, error: String(e && e.message || e) }); }
    if (queue.length) await wait(600);
  }
  draining = false;
}

async function handleJob(job) {
  var ctx = contextOf(job.platform);
  var cfg = ctx.cfg;
  var session = ctx.store.getOrCreate(job.conversationId);
  var score = intentScore.scoreText(job.text, { vertical: cfg.vertical, source: job.platform });
  ctx.store.onUserMessage(session, job.text, score);
  if (!ctx.store.canReply(session)) {
    log('SKIP_LIMIT', { platform: job.platform, conversationId: job.conversationId, sentCount: session.sentCount });
    return;
  }

  // 复用抖音回复引擎：统一内核（score/demand/matching/templates/compliance 全共用）
  var result = replyEngine.compose({
    cfg: cfg, session: session, text: job.text, score: score,
    catalog: ctx.catalog, source: job.platform, seed: job.conversationId,
  });
  if (result.handoff) ctx.store.markHandoff(session, result.explanation);

  var sent = await ctx.adapter.sendReply(cfg, {
    scene: 'reply_only',
    msgId: job.msgId,
    conversationId: job.conversationId,
    replyMeta: job.replyMeta,
    reply: result.text,
    userText: job.text,
    stage: result.stage,
    compliance: result.compliance,
  });
  if (sent.ok) ctx.store.onAutoReply(session, result.text, result.fingerprint);

  appendJsonl(path.join(cfg.dataDir, 'replies.jsonl'), {
    at: new Date().toISOString(),
    platform: job.platform,
    msgId: job.msgId,
    conversationId: job.conversationId,
    userText: job.text,
    stage: result.stage, level: result.level, score: result.score,
    compliance: result.compliance, stageReason: result.explanation,
    reply: result.text,
    sent: !!sent.ok, dryRun: !!sent.dryRun, autoSend: sent.autoSend !== false,
  });
  log('REPLY', {
    platform: job.platform, stage: result.stage, level: result.level,
    compliance: result.compliance, sent: !!sent.ok, dryRun: !!sent.dryRun,
  });
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [], size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

var server = http.createServer(function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  var route = u.pathname;

  if (route === '/health' && req.method === 'GET') {
    var health = { ok: true, platforms: {} };
    Object.keys(CTX).forEach(function (p) {
      health.platforms[p] = {
        limit: CTX[p].cfg.limit.label,
        windowHours: CTX[p].cfg.limit.windowMs / 3600000,
        maxReplies: CTX[p].cfg.limit.maxReplies,
        dryRun: CTX[p].cfg.dryRun,
        catalog: CTX[p].catalog.length,
        autoSend: CTX[p].adapter.autoSend !== false,
      };
    });
    return json(res, 200, health);
  }

  if (route === '/stats' && req.method === 'GET') {
    var stats = {};
    Object.keys(CTX).forEach(function (p) { stats[p] = CTX[p].store.stats(); });
    return json(res, 200, stats);
  }

  if (route === '/outbox' && req.method === 'GET') {
    var file = path.join(contextOf('xiaohongshu').cfg.dataDir, 'outbox.jsonl');
    var rows = [];
    try { rows = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(function (l) { return JSON.parse(l); }); }
    catch (e) { rows = []; }
    return json(res, 200, { platform: 'xiaohongshu', autoSend: false, count: rows.length, items: rows.slice(-50) });
  }

  var m = route.match(/^\/webhook\/(wechat-kf|kuaishou|xiaohongshu)$/);
  if (m && req.method === 'POST') {
    var platform = m[1];
    var ctx = contextOf(platform);
    var adapter = ctx.adapter;
    readBody(req).then(function (raw) {
      var headers = Object.assign({}, req.headers);
      headers.__query = Object.fromEntries(u.searchParams.entries()); // 微信客服签名在 query
      var valid = adapter.signatureValid(raw, headers, ctx.cfg);
      if (!ctx.cfg.verifyStrict && !valid) {
        log('WARN_SIGNATURE', { platform: platform, reason: '验签未通过但 VERIFY_STRICT=false，仅本地调试可用' });
      }
      if (!valid && ctx.cfg.verifyStrict) {
        log('REJECT_SIGNATURE', { platform: platform });
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('forbidden');
        return;
      }
      // 5 秒内先应答，再做重活
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(adapter.ackBody());

      var event = adapter.parseEvent(raw, headers, ctx.cfg);
      var msg = adapter.extractUserMessage(event, ctx.cfg);
      if (!msg.ok) { log('IGNORE_EVENT', { platform: platform, reason: msg.reason }); return; }
      var dedupeId = platform + ':' + msg.msgId;
      if (!ctx.isProcessed(dedupeId)) { log('DUPLICATE', { platform: platform, msgId: msg.msgId }); return; }
      enqueue({
        platform: platform, msgId: msg.msgId, conversationId: msg.conversationId,
        userId: msg.userId, text: msg.text, replyMeta: msg.replyMeta,
      });
      log('ACCEPTED', { platform: platform, msgId: msg.msgId, queue: queue.length });
    }).catch(function (e) {
      log('WEBHOOK_ERROR', { platform: platform, error: String(e && e.message || e) });
      if (!res.headersSent) json(res, 400, { error: 'bad request' });
    });
    return;
  }

  json(res, 404, { error: 'not found' });
});

var PORT = Number(process.env.PORT || '8790') || 8790;
server.listen(PORT, function () {
  log('STARTED', {
    port: PORT,
    platforms: Object.keys(CTX),
    notice: '只做用户主动私信的被动回复；视频号需视频号小店+微信客服，快手需电商资质，小红书半自动不发',
  });
  var anyDebug = Object.keys(CTX).some(function (p) { return !CTX[p].cfg.verifyStrict || CTX[p].cfg.dryRun; });
  if (anyDebug) {
    log('NOTICE', { text: '当前含调试配置（VERIFY_STRICT=false 或 DRY_RUN=true），上线前改为 true/false' });
  }
});

module.exports = { server: server, handleJob: handleJob, contextOf: contextOf };
