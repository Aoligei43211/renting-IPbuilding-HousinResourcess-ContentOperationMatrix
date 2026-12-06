'use strict';
// 荷包找房文案台 · H5 服务（零第三方依赖，Node >= 18）
//   node h5/server.js            # 默认 http://localhost:8080
//
// 两种模式：
//   1. 零算力：浏览器本地跑 data/*.js 模板，不经过本服务，断网可用；
//   2. 云端增强：本服务做一次同源转发到 OpenAI 兼容接口，key 只在服务端环境变量里。
//      没配 key 时 /api/llm 返回 501，前端会提示切回零算力，功能不受影响。

var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var crypto = require('crypto');
var promptLib = require('./public/prompt.js');

// 服务端合规闸门：云端模型返回后，先在服务端按四平台规则审一遍再下发。
// 复用构建产物 hd-core.js（与浏览器/小程序同一份规则），避免服务端再抄一套词表。
var copyAudit = null;
try {
  require('./public/hd-core.js');
  copyAudit = (typeof global !== 'undefined' && global.HD && global.HD.audit) || null;
} catch (e) {
  copyAudit = null;
}

// ---------- 读 h5/.env（可选，只支持 KEY=VALUE 单行） ----------
(function loadEnv() {
  var file = path.join(__dirname, '.env');
  var text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return; }
  text.split(/\r?\n/).forEach(function (line) {
    var m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) return;
    if (process.env[m[1]]) return;
    process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  });
})();

var PORT = Number(process.env.PORT || 8080);
var PUBLIC_DIR = path.join(__dirname, 'public');
// 2026-11-27：官方 base_url 是 https://api.deepseek.com；模型名已由 deepseek-chat 改为 deepseek-flash
// （deepseek-chat 于 2026-07-24 停用），思考模式默认打开且推理 token 按输出价计费，这里显式关闭以省钱。
var BASE_URL = (process.env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
var API_KEY = process.env.LLM_API_KEY || '';
var MODEL = process.env.LLM_MODEL || 'deepseek-flash';
var MAX_BODY = 256 * 1024;

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function send(res, code, type, body) {
  // HTML/JS/CSS 一律不缓存：改完直接刷新就能看到新版。
  // 之前 JS 缓 5 分钟，用户「刷新了还是老样子」，排查时分不清是代码没修好还是命中了缓存。
  var noStore = /text\/html|javascript|text\/css/.test(type);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': noStore ? 'no-store' : 'public, max-age=300' });
  res.end(body);
}

function sendJson(res, code, obj) {
  send(res, code, 'application/json; charset=utf-8', JSON.stringify(obj));
}

function serveStatic(pathname, res) {
  var rel = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  var abs = path.normalize(path.join(PUBLIC_DIR, rel));
  if (abs.indexOf(PUBLIC_DIR) !== 0) return send(res, 403, 'text/plain; charset=utf-8', 'Forbidden');
  fs.readFile(abs, function (err, buf) {
    if (err) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
    send(res, 200, MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream', buf);
  });
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var size = 0;
    var chunks = [];
    req.on('data', function (c) {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', function () {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

// ---------- 手机录的片子转存（给「保存到手机」用）----------
// 为什么要有这一段：手机上录出来的是内存里的 blob: 链接，安卓的下载管理器
// 拉 blob 会直接报「下载资源出错」（2026-11-29 用户截图），微信内置浏览器更是直接拦。
// 所以录完先把文件塞给本服务，换成一个真实的 https 链接再给人下载 ——
// 链接带 Content-Disposition，浏览器/系统下载器都认。
var CLIP_DIR = path.join(os.tmpdir(), 'hd-clips');
var MAX_CLIP = 80 * 1024 * 1024;   // 一条 12 秒竖版片约 3–5MB，80MB 足够且挡住乱传
var CLIP_TTL = 6 * 60 * 60 * 1000; // 6 小时后清掉，沙箱磁盘不留垃圾

function clipFile(name) {
  var m = /^([a-z0-9]{8,32})\.(mp4|webm)$/.exec(String(name || ''));
  return m ? path.join(CLIP_DIR, m[0]) : '';
}

function sweepClips() {
  var now = Date.now();
  fs.readdir(CLIP_DIR, function (err, files) {
    if (err) return;
    files.forEach(function (f) {
      var p = path.join(CLIP_DIR, f);
      fs.stat(p, function (e2, st) {
        if (e2) return;
        if (now - st.mtimeMs > CLIP_TTL) fs.unlink(p, function () {});
      });
    });
  });
}

function readRaw(req, limit) {
  return new Promise(function (resolve, reject) {
    var size = 0;
    var chunks = [];
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) {
        reject(new Error('文件太大，超过 ' + Math.round(limit / 1048576) + 'MB'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

async function handleClipUpload(req, res) {
  var ext = 'mp4';
  try {
    var q = new URL(req.url, 'http://localhost').searchParams.get('ext');
    if (q === 'webm') ext = 'webm';
  } catch (e) { /* 用默认 mp4 */ }

  var buf;
  try { buf = await readRaw(req, MAX_CLIP); }
  catch (e) { return sendJson(res, 413, { error: e.message }); }
  if (!buf || buf.length < 20000) return sendJson(res, 400, { error: '文件异常小，可能没录上，请重录' });

  try {
    fs.mkdirSync(CLIP_DIR, { recursive: true });
    var name = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(path.join(CLIP_DIR, name + '.' + ext), buf);
    sweepClips();
    return sendJson(res, 200, { ok: true, url: '/clip/' + name + '.' + ext, size: buf.length });
  } catch (e) {
    return sendJson(res, 500, { error: '转存失败：' + ((e && e.message) || '磁盘不可写') });
  }
}

function serveClip(req, res, pathname) {
  var name = decodeURIComponent(pathname.slice('/clip/'.length));
  var file = clipFile(name);
  if (!file || !fs.existsSync(file)) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');

  var st = fs.statSync(file);
  var type = /\.webm$/.test(file) ? 'video/webm' : 'video/mp4';
  var download = /[?&]dl=1/.test(req.url || '');
  var headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Content-Disposition': (download ? 'attachment' : 'inline') + '; filename="' + name + '"'
  };

  // 分段读：iOS / 安卓播放器都要 Range，否则拖动进度条会直接黑屏
  var m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (m && st.size) {
    var start = m[1] ? parseInt(m[1], 10) : 0;
    var end = m[2] ? Math.min(parseInt(m[2], 10), st.size - 1) : st.size - 1;
    if (isNaN(start) || start >= st.size) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + st.size });
      return res.end();
    }
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
    headers['Content-Length'] = end - start + 1;
    res.writeHead(206, headers);
    return fs.createReadStream(file, { start: start, end: end }).pipe(res);
  }

  headers['Content-Length'] = st.size;
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

// ---------- 云端身份复核（/api/llm 的前置闸门）----------
// 前端门禁改 HTML 就能绕过，而这个接口花的是项目的 token，必须在服务端再判一次。
// 不自己验签 JWT（没有密钥），而是拿调用方的 accessToken 去问云库的 public.app_role()。
function loadCloudCfg() {
  try {
    var txt = fs.readFileSync(path.join(PUBLIC_DIR, 'hd-config.js'), 'utf8');
    var ep = /"endpoint"\s*:\s*"([^"]+)"/.exec(txt);
    var pk = /"publishableKey"\s*:\s*"([^"]+)"/.exec(txt);
    if (ep && pk) return { endpoint: ep[1].replace(/\/+$/, ''), key: pk[1] };
  } catch (e) { /* 构建产物没生成时下面会返回 501 */ }
  return null;
}
var CLOUD = loadCloudCfg();
// 2026-11-26 收紧：文案台（零算力 + 云端增强）只给主管理员。
// 城市管理员也不再放行 —— 零算力模板本身是生产资产，不进公共分发范围。
var ADMIN_ROLES = ['owner'];

// ---------- 同源代理 /.cloud/* → 云服务 ----------
// 为什么要代理（2026-12-06）：云服务的 publishableKey 绑定了「应用预留域名」，
// 服务端按 Origin 精确匹配（换个发布域名就 403 origin is not allowed）。
// 浏览器直连云端点 = 把站点焊死在某个域名上，一换域名登录/房源全废。
// 改为页面只请求「自己域名 + /.cloud/**」，由本进程带 x-wb-webapp-access-key 转发，
// 服务端请求不带 Origin，不受域名白名单影响 —— 以后换几次发布域名都不用改代码。
// 注意：**不要**转发 req.headers.authorization —— 发布平台网关会给每个请求塞一个
// 站点会话令牌（Bearer sit_...），云服务回 invalid_grant「issued for another client」，
// 把真正的用户令牌挤掉。页面改为把令牌放在 x-hd-token 里，这里再还原成 Authorization。
var CLOUD_PROXY_HEADERS = ['content-type', 'accept', 'prefer', 'range', 'x-client-info', 'x-upsert'];

function collectBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    req.on('data', function (c) { chunks.push(c); });
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

async function proxyCloud(req, res, rawUrl) {
  if (!CLOUD) return sendJson(res, 501, { error: '服务端缺少云端配置（hd-config.js）' });
  var target = CLOUD.endpoint + rawUrl;
  var headers = { 'x-wb-webapp-access-key': CLOUD.key };
  CLOUD_PROXY_HEADERS.forEach(function (h) {
    if (req.headers[h]) headers[h] = req.headers[h];
  });
  var userTok = String(req.headers['x-hd-token'] || '').replace(/^Bearer\s+/i, '').trim();
  if (userTok) headers.authorization = 'Bearer ' + userTok;
  var opt = { method: req.method, headers: headers, redirect: 'manual' };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try { opt.body = await collectBody(req); } catch (e) { return sendJson(res, 400, { error: '请求体读取失败' }); }
    // fetch 对 Buffer 会自动补 content-length，这里保留原始 content-type 即可
  }
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, 20000);
  opt.signal = ctrl.signal;
  var r;
  try {
    r = await fetch(target, opt);
  } catch (e) {
    clearTimeout(timer);
    return sendJson(res, 502, { error: '云端请求失败：' + ((e && e.message) || '网络异常') });
  }
  clearTimeout(timer);
  var buf = Buffer.from(await r.arrayBuffer());
  var out = {};
  ['content-type', 'content-range', 'accept-ranges', 'cache-control', 'etag', 'last-modified', 'location'].forEach(function (h) {
    var v = r.headers.get(h);
    if (v) out[h] = v;
  });
  out['content-length'] = buf.length;
  res.writeHead(r.status, out);
  res.end(buf);
}

async function verifyAdminToken(req) {
  // 发布平台网关会给每个请求塞自己的 Authorization（Bearer sit_...），把用户令牌挤掉，
  // 所以页面把令牌放在 x-hd-token；本地直连时退回 Authorization（两边都支持）。
  var token = String(req.headers['x-hd-token'] || req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '').trim();
  if (!token) return { ok: false, code: 401, error: '需要登录：文案工作台只对主管理员开放，请先登录。' };
  if (!CLOUD) return { ok: false, code: 501, error: '服务端缺少云端配置（hd-config.js），暂时无法校验身份。' };

  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, 8000);
  try {
    var r = await fetch(CLOUD.endpoint + '/.cloud/database/rest/rpc/app_role', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-wb-webapp-access-key': CLOUD.key,
        'Authorization': 'Bearer ' + token
      },
      body: '{}'
    });
    if (!r.ok) {
      var detail = (await r.text()).slice(0, 140);
      return { ok: false, code: r.status === 401 ? 401 : 403, error: '身份校验失败（HTTP ' + r.status + '）：' + detail };
    }
    var raw = await r.json();
    var role = typeof raw === 'string' ? raw : (raw && (raw.app_role || raw.role)) || '';
    if (ADMIN_ROLES.indexOf(role) >= 0) return { ok: true, role: role };
    return { ok: false, code: 403, error: '当前账号是「' + (role || '未登录') + '」，文案工作台只对主管理员开放。' };
  } catch (e) {
    return { ok: false, code: 403, error: '身份校验超时或不可用，请稍后重试。' };
  } finally {
    clearTimeout(timer);
  }
}

async function handleLLM(req, res) {
  var gate = await verifyAdminToken(req);
  if (!gate.ok) return sendJson(res, gate.code, { error: gate.error });

  if (!API_KEY) {
    return sendJson(res, 501, {
      error: '云端未配置：服务端没有 LLM_API_KEY。先用零算力模式即可，或填写环境变量后重启服务。'
    });
  }

  var body;
  try {
    body = await readBody(req);
  } catch (e) {
    return sendJson(res, 400, { error: e.message });
  }

  var userPrompt;
  try {
    userPrompt = promptLib.build({
      mode: body.mode === 'remix' ? 'remix' : 'topic',
      vertical: body.vertical,
      topic: body.topic,
      sourceText: body.sourceText,
      platforms: body.platforms,
      style: body.style,
      persona: body.persona || null
    });
  } catch (e) {
    return sendJson(res, 400, { error: '参数不完整：' + e.message });
  }

  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, 60000);

  try {
    var upstream = await fetch(BASE_URL + '/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + API_KEY
      },
      body: JSON.stringify({
        model: MODEL,
        thinking: { type: 'disabled' }, // 非思考模式性价比更高；其他厂商的兼容接口会忽略该字段
        temperature: 0.8,
        messages: [
          { role: 'system', content: '你是房产/租房行业的短视频文案编辑，只输出 JSON。' },
          { role: 'user', content: userPrompt }
        ]
      })
    });
    clearTimeout(timer);

    var raw = await upstream.text();
    if (!upstream.ok) {
      var hint = upstream.status === 401 ? '（API Key 无效）' : upstream.status === 402 ? '（额度不足）' : '';
      return sendJson(res, 502, { error: '上游模型返回 ' + upstream.status + hint + '：' + raw.slice(0, 200) });
    }

    var payload;
    try { payload = JSON.parse(raw); } catch (e) { return sendJson(res, 502, { error: '上游返回不是 JSON' }); }
    var content = payload && payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content;
    if (!content) return sendJson(res, 502, { error: '模型没有返回内容，请重试' });

    var results;
    try { results = promptLib.parse(content); } catch (e) { return sendJson(res, 502, { error: e.message }); }

    // 云端出稿也不能把违禁词直接吐给前端：服务端先自动审核/改写，前端再做一次幂等复扫。
    if (copyAudit && copyAudit.fixResult) {
      results = results.map(function (r) {
        return copyAudit.fixResult(r, { vertical: body.vertical });
      });
    }

    var usage = payload.usage || {};
    sendJson(res, 200, {
      results: results,
      usage: { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0, total: usage.total_tokens || 0 },
      model: MODEL
    });
  } catch (e) {
    clearTimeout(timer);
    var msg = e && e.name === 'AbortError' ? '上游超时（60s），请重试或切回零算力' : ('请求失败：' + (e && e.message));
    sendJson(res, 502, { error: msg });
  }
}

// ---------- 视频服务（与页面同一端口） ----------
// 发布沙箱只开一个端口，所以视频接口必须挂在同一个服务里，否则 /health /quote /job 全部 404。
// 源码在 deploy-video/，由 scripts/build-h5.cjs 同步到 h5/video-service/，这里只负责挂载。
var videoRequest = null;
var videoTried = false;
var VIDEO_PATHS = ['/health', '/types', '/quote', '/job', '/out/'];

function videoHandler() {
  if (videoTried) return videoRequest;
  videoTried = true;
  try {
    var base = path.join(__dirname, 'video-service');
    if (!fs.existsSync(path.join(base, 'server/video/server.js'))) {
      throw new Error('未找到 video-service，先跑 node scripts/build-h5.cjs');
    }
    process.env.VIDEO_BIND = '0.0.0.0';
    process.env.VIDEO_PORT = process.env.VIDEO_PORT || '8795';
    process.env.VIDEO_API_TOKEN = process.env.VIDEO_API_TOKEN || 'jYZiFGD9q2xLGzq-WfbFLHo3xc3dL6kC';
    process.env.VIDEO_COMPLIANCE_PATH = path.join(base, 'compliance.js');
    process.env.VIDEO_DATA_DIR = process.env.VIDEO_DATA_DIR || path.join(base, '.runtime/data');
    process.env.VIDEO_OUT_DIR = process.env.VIDEO_OUT_DIR || path.join(base, '.runtime/out');

    var mod = require(path.join(base, 'server/video/server.js'));
    if (!mod.complianceReady) throw new Error('合规模块不可用（fail-closed）');
    videoRequest = mod.server.listeners('request')[0];
    console.log('视频接口已挂载：/health /types /quote /job /out/*');
  } catch (e) {
    videoRequest = null;
    console.error('视频接口不可用：' + (e && e.message));
  }
  return videoRequest;
}

function isVideoPath(p) {
  for (var i = 0; i < VIDEO_PATHS.length; i++) {
    var k = VIDEO_PATHS[i];
    if (k.charAt(k.length - 1) === '/') {
      if (p.indexOf(k) === 0) return true;
    } else if (p === k) {
      return true;
    }
  }
  return false;
}

var server = http.createServer(function (req, res) {
  var pathname = '/';
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch (e) {
    return send(res, 400, 'text/plain; charset=utf-8', 'Bad request');
  }

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, cloud: !!API_KEY, model: MODEL, proxy: !!CLOUD });
  }
  if (pathname === '/api/llm') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: '只支持 POST' });
    return handleLLM(req, res);
  }
  if (pathname === '/api/clip') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: '只支持 POST' });
    return handleClipUpload(req, res);
  }
  if (pathname.indexOf('/api/cloud/') === 0) {
    // 发布平台网关会截走 /.cloud/**（退回它自己的凭证，本项目的 key 反而被判无效），
    // 所以代理挂在 /api/cloud/** 下：去掉前缀后原样转给真云端点。
    return proxyCloud(req, res, String(req.url || '').replace(/^\/api\/cloud/, ''));
  }
  if (pathname.indexOf('/clip/') === 0) return serveClip(req, res, pathname);
  if (isVideoPath(pathname)) {
    var vh = videoHandler();
    if (vh) return vh(req, res);
    return sendJson(res, 503, { error: '视频服务不可用，请稍后重试' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
  }
  serveStatic(pathname, res);
});

server.listen(PORT, '0.0.0.0', function () {
  console.log('文案台已启动：http://localhost:' + PORT);
  console.log('云端增强：' + (API_KEY ? '已配置（' + MODEL + ' @ ' + BASE_URL + '）' : '未配置 LLM_API_KEY，仅零算力模式'));
});
