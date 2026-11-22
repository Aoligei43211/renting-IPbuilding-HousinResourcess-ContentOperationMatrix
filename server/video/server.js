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
var ops = require('../ops');

var cfg = C.load();
var compliance = null;
var complianceError = null;
try { compliance = require(cfg.compliancePath); } catch (e) { compliance = null; complianceError = String(e && e.message || e); }
// 合规模块加载失败必须 fail-closed：不允许在合规能力缺失时产出任何视频文案。
if (!compliance) {
  console.error('[FATAL] 合规模块加载失败，视频产线拒绝以降级模式运行：' + cfg.compliancePath + ' :: ' + complianceError);
}
var crypto = require('crypto');
function newJobId() { return crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + crypto.randomBytes(16).toString('hex')); }

var logger = ops.logger('video');
var health = ops.createHealth('video', {
  checks: [
    {
      name: 'complianceLoaded', critical: true, run: function () {
        return { ok: !!compliance, detail: compliance ? '' : String(complianceError || '') };
      },
    },
    { name: 'outDirWritable', critical: true, run: function () { return ops.writable(cfg.outDir); } },
    { name: 'dataDirWritable', critical: true, run: function () { return ops.writable(cfg.dataDir); } },
    {
      name: 'authConfigured', critical: true, run: function () {
        var loopbackHost = cfg.host === '127.0.0.1' || cfg.host === 'localhost';
        var ok = !!cfg.apiToken || loopbackHost;
        return { ok: ok, detail: ok ? '' : '绑定 ' + cfg.host + ' 但未设 VIDEO_API_TOKEN' };
      },
    },
    {
      name: 'providerConfigured', critical: false, run: function () {
        if (cfg.provider === 'tokenhub') return { ok: C.tokenhubReady(cfg), detail: 'tokenhub 凭证不全会自动降级 free' };
        if (cfg.provider === 'lowcost') return { ok: lowcost.ready(cfg), detail: 'lowcost 端点/凭证不全会降级' };
        return { ok: true, detail: 'free 档无需凭证' };
      },
    },
  ],
  extra: function () { return { provider: cfg.provider, dryRun: cfg.dryRun, compliance: !!compliance, auth: !!cfg.apiToken, bind: cfg.host }; },
});

// 共享令牌鉴权：常量时间比对；未配置令牌时仅允许本机回环访问。
function authOk(req, u) {
  if (!cfg.apiToken) {
    var remote = req.socket && req.socket.remoteAddress || '';
    var loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    return loopback;
  }
  var supplied = req.headers['x-video-token'] || u.searchParams.get('token') || '';
  var a = Buffer.from(String(supplied));
  var b = Buffer.from(String(cfg.apiToken));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function log(tag, obj) {
  logger.tag(tag, obj);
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

// 合规闸门：命中硬红线的文案不进入任何视频产物。
// 加载失败时 fail-closed（不再放行）。extraTexts 覆盖 title/subtitle/roles 等所有用户可控文本。
function gate(text, vertical, extraTexts) {
  if (!compliance) {
    return { passed: false, summary: '合规模块未加载，出于安全默认拒绝生成。请检查 VIDEO_COMPLIANCE_PATH 配置。', safeText: '' };
  }
  var all = [text].concat(extraTexts || []).filter(function (x) { return x != null && String(x).trim(); }).map(String).join('\n');
  var scan = compliance.scanText(all, { vertical: vertical });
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
  // title/subtitle/roles 也是用户可控文本，必须一并过闸门，防止夹带违禁词绕过
  var extras = [input.title, input.subtitle].concat(Array.isArray(input.roles) ? input.roles : []);
  var g = gate(text, vertical, extras);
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

// 简易速率限制：每 IP/令牌每分钟最多 N 次写请求，防止无限提交打满磁盘或刷付费档
var RATE_WINDOW_MS = 60 * 1000;
var rateBucket = Object.create(null);
function rateOk(key) {
  var now = Date.now();
  var rec = rateBucket[key];
  if (!rec || now - rec.start > RATE_WINDOW_MS) { rateBucket[key] = { start: now, count: 1 }; return true; }
  rec.count++;
  return rec.count <= 30;
}
function clientKey(req, u) {
  return (req.headers['x-video-token'] || u.searchParams.get('token') || req.socket.remoteAddress || 'unknown');
}

var server = http.createServer(function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  var p = u.pathname;

  // 健康与指标端点公开且免鉴权（探针不该带业务令牌）
  if (health.handle(req, res, logger.counters())) return;

  // /health 与 /types 供探测与菜单展示，保持公开；其余接口全部鉴权。
  if (p !== '/health' && p !== '/types' && !authOk(req, u)) {
    return json(res, 401, { error: '未授权：请配置 X-Video-Token，或从本机访问' });
  }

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
    // 与 /job 同口径的 type 白名单（自有属性），未知 type 一律拒绝，不报免费价
    var validType = function (t) { return C.hasOwn(C.JOB_TYPES, t); };
    if (req.method === 'POST') {
      return readBody(req).then(function (raw) {
        var body = {};
        try { body = JSON.parse(raw || '{}'); } catch (e) { body = {}; }
        var t = body.type || 'talking';
        if (!validType(t)) throw new Error('生成方式无效，可选：' + Object.keys(C.JOB_TYPES).join('/'));
        var vertical = body.vertical === 'property' ? 'property' : 'rental';
        var text = String(body.text || '').slice(0, 6000);
        // 预览=实付：报价前同样过合规闸门，违禁文案不给报价（与 runJob 拦截一致）
        if (text) {
          var g = gate(text, vertical, [body.title, body.subtitle].concat(Array.isArray(body.roles) ? body.roles : []));
          if (!g.passed) throw new Error('文案含违禁表述，不予报价：' + g.summary);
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
      var gt = u.searchParams.get('type') || 'talking';
      if (!validType(gt)) return json(res, 400, { error: '生成方式无效' });
      return finishQuote(u.searchParams.get('seconds') || 60, gt, 'param');
    }
  }
  // 产物静态读取：/out/<jobId>/<file>，仅允许 out 目录内文件，防目录穿越
  if (p.indexOf('/out/') === 0 && req.method === 'GET') {
    var rel = p.slice('/out/'.length);
    var full = path.resolve(cfg.outDir, rel);
    var root = path.resolve(cfg.outDir);
    if (full !== root && full.indexOf(root + path.sep) !== 0) return json(res, 403, { error: 'forbidden' });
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
    if (!rateOk(clientKey(req, u))) return json(res, 429, { error: '请求过于频繁，请稍后再试' });
    readBody(req).then(function (raw) {
      var body;
      try { body = JSON.parse(raw); } catch (e) { throw new Error('请求不是合法 JSON'); }
      if (!C.hasOwn(C.JOB_TYPES, body.type)) throw new Error('生成方式无效，可选：' + Object.keys(C.JOB_TYPES).join('/'));
      if (!body.text || !String(body.text).trim()) throw new Error('请提供文案内容');
      if (String(body.text).length > 6000) throw new Error('文案过长（上限 6000 字）');
      var id = newJobId();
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
  var m = p.match(/^\/job\/([A-Za-z0-9_-]+)$/);
  if (m && req.method === 'GET') {
    var job = loadJob(m[1]);
    if (!job) return json(res, 404, { error: '任务不存在' });
    return json(res, 200, job);
  }
  json(res, 404, { error: 'not found' });
});

if (require.main === module) {
  if (!compliance) {
    log('FATAL', { text: '合规模块不可用，拒绝启动（fail-closed）', path: cfg.compliancePath, error: complianceError });
    process.exit(1);
  }
  server.listen(cfg.port, cfg.host, function () {
    log('STARTED', { host: cfg.host, port: cfg.port, provider: cfg.provider, dryRun: cfg.dryRun, outDir: cfg.outDir, auth: !!cfg.apiToken });
    if (!cfg.apiToken && cfg.host !== '127.0.0.1' && cfg.host !== 'localhost') {
      log('WARN', { text: '已绑定到非本机地址但未设置 VIDEO_API_TOKEN，仅建议内网可信环境使用' });
    }
    if (cfg.provider === 'tokenhub' && !C.tokenhubReady(cfg)) {
      log('WARN', { text: '已选 tokenhub 但凭证不全，将自动降级为零成本档' });
    }
    if (cfg.provider === 'tokenhub' && !cfg.dryRun) {
      log('WARN', { text: '付费档实发模式已开启，请确保已配置鉴权与预算上限 VIDEO_API_TOKEN / VIDEO_MAX_YUAN' });
    }
  });
  // 优雅退出：视频任务多为秒级同步完成，这里只需停止接新请求并给在途任务 8s 收尾。
  ops.installLifecycle({ name: 'video', server: server, logger: logger, timeoutMs: 8000 });
}

module.exports = { server: server, runJob: runJob, gate: gate, authOk: authOk, rateOk: rateOk, newJobId: newJobId, cfg: cfg, complianceReady: !!compliance, health: health, logger: logger };
