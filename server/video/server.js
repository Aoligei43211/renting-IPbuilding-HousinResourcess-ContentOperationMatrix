'use strict';
// 视频产线服务入口（零第三方依赖，Node>=18）
//   POST /job        提交生成任务
//   GET  /job/:id    查询任务与产物
//   GET  /types      生成方式与形象来源菜单
//   GET  /health     健康检查
// 边界：所有产物强制过房产合规后置层 + AI 显式标识；付费档无凭证不联网。

var http = require('http');
var fs = require('fs');
var path = require('path');
var C = require('./config.js');
var budget = require('./budget.js');
var lowcost = require('./lowcost.js');
var storyboard = require('./providers/storyboard.js');
var cover = require('./providers/cover.js');
var talking = require('./providers/talking.js');
var drama = require('./providers/drama.js');

var cfg = C.load();
var compliance = null;
try { compliance = require(cfg.compliancePath); } catch (e) { compliance = null; }

function log(tag, obj) {
  console.log('[' + new Date().toISOString() + '] ' + tag, obj === undefined ? '' : JSON.stringify(obj));
}
function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > 2 * 1024 * 1024) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}
function jobFile(id) { return path.join(cfg.dataDir, 'job-' + id + '.json'); }
function saveJob(job) {
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  var f = jobFile(job.id);
  var tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(job, null, 2));
  fs.renameSync(tmp, f);
}
function loadJob(id) {
  try { return JSON.parse(fs.readFileSync(jobFile(id), 'utf8')); } catch (e) { return null; }
}
function writeArtifact(id, name, content) {
  var dir = path.join(cfg.outDir, id);
  fs.mkdirSync(dir, { recursive: true });
  var file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

// 合规闸门：命中硬红线的文案不进入任何视频产物
function gate(text, vertical) {
  if (!compliance) return { passed: true, note: '合规模块未加载（降级），请检查部署路径' };
  var scan = compliance.scanText(text, { vertical: vertical });
  return {
    passed: scan.passed,
    summary: compliance.summarize(scan),
    safeText: scan.passed ? text : compliance.safeFallback({ vertical: vertical }),
  };
}

async function runJob(job) {
  var input = job.input || {};
  var vertical = input.vertical === 'property' ? 'property' : 'rental';
  var text = String(input.text || '');
  var g = gate(text, vertical);
  if (!g.passed) {
    job.status = 'blocked';
    job.error = '文案含违禁表述，已拦截：\n' + g.summary;
    saveJob(job);
    return;
  }
  var safeText = g.safeText;
  var board = storyboard.buildStoryboard({ text: safeText, cfg: cfg, vertical: vertical });

  // 成本预算护栏：先算清这一条要花多少钱，再决定是否执行。
  // 封面/分镜永远 free；口播/剧情按档位估算。dry-run 只告警不拦截，真实发送超上限才拦截。
  var provider = budget.providerFor(job.type, cfg);
  var quote = budget.estimate(job.type, board.totalDurationSec, provider, { includeTTS: true });
  var cap = cfg.maxYuanPerVideo || 0;
  var gateCost = budget.guard(quote, cap);
  job.quote = quote;
  job.budget = gateCost;
  if (!gateCost.ok && !cfg.dryRun && provider !== 'free') {
    job.status = 'blocked';
    job.error = '成本超预算，已拦截：\n' + budget.explain(quote, gateCost);
    saveJob(job);
    log('BUDGET_BLOCK', { id: job.id, type: job.type, total: quote.total, cap: cap });
    return;
  }
  if (!gateCost.ok) log('BUDGET_WARN', { id: job.id, total: quote.total, cap: cap, dryRun: cfg.dryRun });

  var result = null;

  switch (job.type) {
    case 'script':
      result = {
        type: 'script', provider: 'free', storyboard: board,
        srt: storyboard.toSRT(board), aiLabel: cfg.aiLabel,
        meta: { generatedBy: 'AI', label: cfg.aiLabel, createdAt: new Date().toISOString() },
        createdAt: new Date().toISOString(),
      };
      break;
    case 'cover':
      result = cover.buildCover({ text: safeText, vertical: vertical, cfg: cfg, title: input.title, subtitle: input.subtitle });
      break;
    case 'talking':
      result = await talking.buildTalking({
        text: safeText, vertical: vertical, cfg: cfg, storyboard: board,
        avatarSource: input.avatarSource || 'public', auth: input.auth, audioUrl: input.audioUrl,
      });
      break;
    case 'drama':
      result = await drama.buildDrama({
        text: safeText, vertical: vertical, cfg: cfg, storyboard: board,
        roles: input.roles || ['角色A', '角色B'],
      });
      break;
    default:
      throw new Error('不支持的生成方式：' + job.type);
  }

  job.result = result;
  var artifacts = {};
  if (result.svg) artifacts.cover = writeArtifact(job.id, 'cover.svg', result.svg);
  if (result.reelHTML) artifacts.reel = writeArtifact(job.id, 'reel.html', result.reelHTML);
  if (result.srt) artifacts.srt = writeArtifact(job.id, 'subtitle.srt', result.srt);
  artifacts.json = writeArtifact(job.id, 'result.json', JSON.stringify(result, null, 2));
  job.artifacts = artifacts;
  job.status = 'done';
  saveJob(job);
}

var server = http.createServer(function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  var p = u.pathname;

  if (p === '/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, provider: cfg.provider, dryRun: cfg.dryRun, compliance: !!compliance });
  }
  if (p === '/types' && req.method === 'GET') {
    return json(res, 200, {
      types: C.JOB_TYPES, avatarSources: C.AVATAR_SOURCES, aiLabel: cfg.aiLabel,
      provider: cfg.provider,
      providers: [
        { key: 'free', label: '零成本分镜骨架', yuanPerMin: budget.PRICES.free.yuanPerMin },
        { key: 'lowcost', label: '图片数字人口播', yuanPerMin: budget.PRICES.lowcost.yuanPerMin },
        { key: 'tokenhub', label: '逐帧人像驱动（剧情/精品）', yuanPerMin: budget.PRICES.tokenhub.yuanPerMin },
      ],
      maxYuanPerVideo: cfg.maxYuanPerVideo,
      configured: { tokenhub: !!cfg.tokenhubEndpoint, lowcost: lowcost.ready(cfg) },
    });
  }
  // 成本预估算式：提交前给前端算一条多少钱（不落库、不联网）
  // POST {text,type,vertical}：按分镜真实时长报价，与 runJob 完全同口径（预览=实付）；
  // GET ?seconds=&type=：保留兼容，供脚本快速试算。
  if (p === '/quote') {
    var finishQuote = function (seconds, t, from) {
      var sec = Math.max(1, Math.min(600, Number(seconds) || 60));
      var pr = budget.providerFor(t, cfg);
      var q = budget.estimate(t, sec, pr, { includeTTS: true });
      var gd = budget.guard(q, cfg.maxYuanPerVideo);
      return json(res, 200, {
        quote: q, guard: gd, explain: budget.explain(q, gd), durationFrom: from,
      });
    };
    if (req.method === 'POST') {
      return readBody(req).then(function (raw) {
        var body = {};
        try { body = JSON.parse(raw || '{}'); } catch (e) { body = {}; }
        var t = body.type || 'talking';
        var vertical = body.vertical === 'property' ? 'property' : 'rental';
        var text = String(body.text || '').slice(0, 6000);
        if (text) {
          // 与 runJob 一致：用同一分镜器算时长（纯规则，不联网、不落库）
          var board = storyboard.buildStoryboard({ text: text, cfg: cfg, vertical: vertical });
          return finishQuote(board.totalDurationSec, t, 'storyboard');
        }
        return finishQuote(body.seconds || 60, t, 'param');
      }).catch(function (e) {
        return json(res, 400, { error: '报价失败：' + (e && e.message || e) });
      });
    }
    if (req.method === 'GET') {
      return finishQuote(u.searchParams.get('seconds') || 60, u.searchParams.get('type') || 'talking', 'param');
    }
  }
  // 产物静态读取：/out/<jobId>/<file>，仅允许 out 目录内文件，防目录穿越
  if (p.indexOf('/out/') === 0 && req.method === 'GET') {
    var rel = p.slice('/out/'.length);
    var full = path.resolve(cfg.outDir, rel);
    if (full.indexOf(path.resolve(cfg.outDir)) !== 0) return json(res, 403, { error: 'forbidden' });
    try {
      var buf = fs.readFileSync(full);
      var ext = path.extname(full).toLowerCase();
      var mime = ext === '.svg' ? 'image/svg+xml' : ext === '.html' ? 'text/html' : ext === '.srt' ? 'text/plain' : 'application/json';
      res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' });
      res.end(buf);
    } catch (e) { json(res, 404, { error: '产物不存在' }); }
    return;
  }
  if (p === '/job' && req.method === 'POST') {
    readBody(req).then(function (raw) {
      var body;
      try { body = JSON.parse(raw); } catch (e) { throw new Error('请求不是合法 JSON'); }
      if (!C.JOB_TYPES[body.type]) throw new Error('生成方式无效，可选：' + Object.keys(C.JOB_TYPES).join('/'));
      if (!body.text || !String(body.text).trim()) throw new Error('请提供文案内容');
      if (String(body.text).length > 6000) throw new Error('文案过长（上限 6000 字）');
      var id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var job = { id: id, type: body.type, status: 'running', input: body, createdAt: new Date().toISOString() };
      saveJob(job);
      return runJob(job).then(function () {
        log('JOB_DONE', { id: id, type: job.type, status: job.status });
        // 带上实际计费口径，前端提交后可用服务端账单校正预览（预览=实付闭环）
        json(res, 200, {
          id: id, status: job.status, result: job.result, error: job.error,
          artifacts: job.artifacts, quote: job.quote, budget: job.budget,
        });
      }).catch(function (e) {
        job.status = 'failed'; job.error = String(e && e.message || e); saveJob(job);
        log('JOB_FAILED', { id: id, error: job.error });
        json(res, 200, { id: id, status: job.status, error: job.error, quote: job.quote, budget: job.budget });
      });
    }).catch(function (e) { json(res, 400, { error: String(e && e.message || e) }); });
    return;
  }
  var m = p.match(/^\/job\/([A-Za-z0-9]+)$/);
  if (m && req.method === 'GET') {
    var job = loadJob(m[1]);
    if (!job) return json(res, 404, { error: '任务不存在' });
    return json(res, 200, job);
  }
  json(res, 404, { error: 'not found' });
});

if (require.main === module) {
  server.listen(cfg.port, function () {
    log('STARTED', { port: cfg.port, provider: cfg.provider, dryRun: cfg.dryRun, outDir: cfg.outDir });
    if (cfg.provider === 'tokenhub' && !C.tokenhubReady(cfg)) {
      log('WARN', { text: '已选 tokenhub 但凭证不全，将自动降级为零成本档' });
    }
  });
}

module.exports = { server: server, runJob: runJob, gate: gate, cfg: cfg };
