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
var atomic = require('../atomic-state.js');
var intentScore = require('../../utils/intent-score.js');
var replyEngine = require('../douyin/reply-engine.js');
var matching = require('../douyin/matching.js');
var demandUtil = require('../douyin/demand.js');
var ops = require('../ops');

var ADAPTER_PATH = {
  'wechat-kf': './adapters/wechat-kf.js',
  'kuaishou': './adapters/kuaishou.js',
  'xiaohongshu': './adapters/xiaohongshu.js',
};

var logger = ops.logger('social');
function log(tag, obj) {
  logger.tag(tag, obj);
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
  // 跨进程原子去重：替代原来的进程内内存 map（多实例下各判各的会重复处理同一条消息）。
  var dedupe = atomic.createClaimStore(cfg.dataDir, 48 * 3600 * 1000, 'dedupe');
  // 已发送账本：发送前认领、成功后保留、失败后释放。
  // 消除"发送成功 → 写 done"之间崩溃导致重启重放、重复私信骚扰用户的窗口。
  var sentLedger = atomic.createClaimStore(cfg.dataDir, 7 * 24 * 3600 * 1000, 'sent');
  function isProcessed(id) { return dedupe.claim(id); }
  CTX[platform] = {
    cfg: cfg, store: store, catalog: catalog,
    isProcessed: isProcessed, dedupe: dedupe, sentLedger: sentLedger,
    adapter: require(ADAPTER_PATH[platform]),
  };
  return CTX[platform];
}
// 预热三个平台
Object.keys(ADAPTER_PATH).forEach(contextOf);

var queue = [];
var draining = false;
// 队列目录可覆盖：自测/多实例部署时避免读写同一份 queue.jsonl
var QUEUE_DIR = process.env.SOCIAL_QUEUE_DIR ? path.resolve(process.env.SOCIAL_QUEUE_DIR) : path.join(__dirname, 'data');
var queueFile = path.join(QUEUE_DIR, 'queue.jsonl');
var queueDoneFile = path.join(QUEUE_DIR, 'queue-done.jsonl');
function jobKey(job) { return job.platform + ':' + job.msgId; }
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
function replayQueue() {
  var done = {};
  readJsonl(queueDoneFile).forEach(function (r) { if (r && r.key) done[r.key] = true; });
  var byKey = {};
  readJsonl(queueFile).forEach(function (j) {
    if (!j || !j.platform || !j.msgId) return;
    var k = jobKey(j);
    if (!done[k]) byKey[k] = j;
  });
  return Object.keys(byKey).map(function (k) { return byKey[k]; });
}

function enqueue(job) {
  appendLine(queueFile, Object.assign({ at: Date.now() }, job));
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
    catch (e) { log('HANDLE_ERROR', { platform: job.platform, msgId: job.msgId, error: String(e && e.message || e) }); }
    if (ok) appendLine(queueDoneFile, { key: jobKey(job), at: Date.now() });
    if (queue.length) await wait(600);
  }
  draining = false;
}

async function handleJob(job) {
  var ctx = contextOf(job.platform);
  var cfg = ctx.cfg;
  var key = jobKey(job);
  // 幂等发送（原子认领）：同一 msgId 只有一个实例能认领成功。
  // - 已发送成功 / 正在被其他实例处理 / 崩溃重放进入 → claim 失败 → 跳过，避免重复私信骚扰用户；
  // - 认领成功 → 本实例负责发送；发送失败会释放认领，留待重启重放重试。
  // 用 claim（SETNX）而非 has，才能同时防住"两个实例并发处理同一条"。
  if (!ctx.sentLedger.claim(key)) {
    log('SKIP_ALREADY_CLAIMED', { platform: job.platform, msgId: job.msgId });
    return;
  }
  // 生产保护：dryRun=false 但验签关闭时拒绝该平台发送，防止公网伪造私信刷回复
  if (!cfg.dryRun && !cfg.verifyStrict) {
    log('UNSAFE_CONFIG', { platform: job.platform, reason: 'DRY_RUN=false 且 VERIFY_STRICT=false，拒绝自动回复' });
    ctx.sentLedger.release(key);
    return;
  }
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

  var sent = null;
  for (var attempt = 0; attempt < 3; attempt++) {
    try {
      sent = await ctx.adapter.sendReply(cfg, {
        scene: 'reply_only',
        msgId: job.msgId,
        conversationId: job.conversationId,
        replyMeta: job.replyMeta,
        reply: result.text,
        userText: job.text,
        stage: result.stage,
        compliance: result.compliance,
      });
      if (sent && sent.ok) break;
    } catch (e) {
      log('SEND_ATTEMPT_ERROR', { platform: job.platform, msgId: job.msgId, attempt: attempt + 1, error: String(e && e.message || e) });
    }
    if (attempt < 2) await wait(500 * Math.pow(2, attempt));
  }
  if (!sent || !sent.ok) {
    ctx.store.markHandoff(session, '发送失败，已转人工');
    appendJsonl(path.join(cfg.dataDir, 'dead-letter.jsonl'), {
      at: new Date().toISOString(), platform: job.platform, msgId: job.msgId,
      reason: 'send_failed', text: result.text, response: sent && sent.response,
    });
    log('SEND_FAILED', { platform: job.platform, msgId: job.msgId });
    ctx.sentLedger.release(key); // 释放认领，留待重启重放重试
    return; // 不记 done
  }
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

var health = ops.createHealth('social', {
  checks: [
    {
      name: 'dataDirsWritable', run: function () {
        var bad = [];
        Object.keys(CTX).forEach(function (p) {
          var r = ops.writable(CTX[p].cfg.dataDir);
          if (!r.ok) bad.push(p);
        });
        return { ok: bad.length === 0, detail: bad.length ? '不可写: ' + bad.join(',') : '3 个平台数据目录可写' };
      },
    },
    {
      name: 'configSafe', run: function () {
        // 任一平台开了真实发送却关验签 → 未就绪（公网可伪造回调刷回复）
        var bad = Object.keys(CTX).filter(function (p) {
          return !CTX[p].cfg.dryRun && !CTX[p].cfg.verifyStrict;
        });
        return { ok: bad.length === 0, detail: bad.length ? '危险配置: ' + bad.join(',') : '' };
      },
    },
    {
      name: 'catalogLoaded', critical: false, run: function () {
        var empty = Object.keys(CTX).filter(function (p) { return !CTX[p].catalog.length; });
        return { ok: empty.length === 0, detail: empty.length ? '无房源目录: ' + empty.join(',') : '' };
      },
    },
  ],
  extra: function () {
    var p = {};
    Object.keys(CTX).forEach(function (k) {
      p[k] = { dryRun: CTX[k].cfg.dryRun, autoSend: CTX[k].adapter.autoSend !== false, queue: queue.length };
    });
    return { platforms: p };
  },
});

var server = http.createServer(function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  var route = u.pathname;

  if (health.handle(req, res, logger.counters())) return;

  if (route === '/health' && req.method === 'GET') {
    // 注意：变量名不要与上面的 health 实例同名（var 提升会让整段函数都取到局部 undefined）
    var legacy = { ok: true, platforms: {} };
    Object.keys(CTX).forEach(function (p) {
      legacy.platforms[p] = {
        limit: CTX[p].cfg.limit.label,
        windowHours: CTX[p].cfg.limit.windowMs / 3600000,
        maxReplies: CTX[p].cfg.limit.maxReplies,
        dryRun: CTX[p].cfg.dryRun,
        catalog: CTX[p].catalog.length,
        autoSend: CTX[p].adapter.autoSend !== false,
      };
    });
    return json(res, 200, legacy);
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
      // 先同步解析再应答：修复"假 ACK"——AES key 配错/密文损坏时不再静默吞消息。
      var msg = null;
      var parseError = null;
      try {
        var event = adapter.parseEvent(raw, headers, ctx.cfg);
        msg = adapter.extractUserMessage(event, ctx.cfg);
      } catch (e) {
        parseError = String(e && e.message || e);
      }
      if (parseError) {
        appendJsonl(path.join(ctx.cfg.dataDir, 'dead-letter.jsonl'), {
          at: new Date().toISOString(), platform: platform, reason: 'parse_error', error: parseError,
        });
        log('PARSE_FAILED', { platform: platform, error: parseError });
      } else if (!msg.ok) {
        log('IGNORE_EVENT', { platform: platform, reason: msg.reason });
      } else {
        var dedupeId = platform + ':' + msg.msgId;
        if (ctx.isProcessed(dedupeId)) {
          enqueue({
            platform: platform, msgId: msg.msgId, conversationId: msg.conversationId,
            userId: msg.userId, text: msg.text, replyMeta: msg.replyMeta,
          });
          log('ACCEPTED', { platform: platform, msgId: msg.msgId, queue: queue.length });
        } else {
          log('DUPLICATE', { platform: platform, msgId: msg.msgId, action: 'skip' });
        }
      }
      // 解析成功后才 ACK（微信客服 ackBody 为约定的空响应）
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(adapter.ackBody());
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
  var replay = replayQueue();
  replay.forEach(function (job) { queue.push(job); });
  if (replay.length) { log('QUEUE_REPLAY', { count: replay.length }); setImmediate(drain); }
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

module.exports = { server: server, handleJob: handleJob, contextOf: contextOf, health: health };

// 优雅退出：多平台共用一个队列，退出时把在途回复处理完，避免重复/半截私信。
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
ops.installLifecycle({ name: 'social', server: server, logger: logger, drain: drainAll });
