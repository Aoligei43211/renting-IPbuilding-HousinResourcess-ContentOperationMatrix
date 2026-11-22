#!/usr/bin/env node
'use strict';
// 上线前自检（doctor）：一条命令找出"能跑但一上线就炸"的配置问题。
//   node scripts/doctor.cjs            # 人读
//   node scripts/doctor.cjs --json     # 机器读（CI 存档）
//   node scripts/doctor.cjs --ci       # CI 模式：环境类告警降级为提示，不影响退出码
//   node scripts/doctor.cjs --strict   # 告警即失败（上线前推荐）
//
// 不联网、不改文件，只读本地配置与端口占用。

var fs = require('fs');
var path = require('path');
var net = require('net');
var cp = require('child_process');

var root = path.resolve(__dirname, '..');
var argv = process.argv.slice(2);
var JSON_OUT = argv.indexOf('--json') >= 0;
var STRICT = argv.indexOf('--strict') >= 0;
var CI = argv.indexOf('--ci') >= 0;

if (argv.indexOf('--help') >= 0 || argv.indexOf('-h') >= 0) {
  console.log('用法: node scripts/doctor.cjs [--json] [--ci] [--strict]');
  process.exit(0);
}

var results = [];
function add(level, name, detail) {
  results.push({ level: level, name: name, detail: detail || '' });
}
function pass(name, detail) { add('pass', name, detail); }
function warn(name, detail) { add(CI ? 'info' : 'warn', name, detail); }
function fail(name, detail) { add('fail', name, detail); }
function info(name, detail) { add('info', name, detail); }

function read(rel) {
  try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch (e) { return ''; }
}
function exists(rel) { return fs.existsSync(path.join(root, rel)); }
function list(rel, ext) {
  try {
    return fs.readdirSync(path.join(root, rel)).filter(function (f) { return !ext || f.slice(-ext.length) === ext; });
  } catch (e) { return []; }
}

// ---------- 1. 运行时 ----------
var major = Number(String(process.version).replace('v', '').split('.')[0]);
if (major >= 18) pass('Node 版本 ' + process.version);
else fail('Node 版本过低', '需要 >= 18，当前 ' + process.version);

// ---------- 2. 包与脚本 ----------
var pkg = {};
try { pkg = JSON.parse(read('package.json') || '{}'); } catch (e) { pkg = {}; }
if (pkg.name === 'hedong-property-mp') pass('package.json 名称正规');
else fail('package.json 名称异常', String(pkg.name));
var wantScripts = ['test', 'test:douyin', 'test:social', 'test:video', 'check:docs', 'start:douyin', 'start:social', 'start:video'];
var missScripts = wantScripts.filter(function (s) { return !(pkg.scripts || {})[s]; });
if (!missScripts.length) pass('npm 脚本齐全（' + wantScripts.length + ' 个）');
else fail('npm 脚本缺失', missScripts.join(', '));

// ---------- 3. 小程序结构 ----------
['app.js', 'app.json', 'app.wxss', 'sitemap.json', 'public-config.js'].forEach(function (f) {
  if (exists(f)) pass('存在 ' + f);
  else fail('缺少 ' + f);
});

var appJson = {};
try { appJson = JSON.parse(read('app.json') || '{}'); } catch (e) { appJson = {}; }
var pages = Array.isArray(appJson.pages) ? appJson.pages : [];
var badPages = [];
pages.forEach(function (p) {
  if (!exists(p + '.js') || !exists(p + '.wxml')) badPages.push(p);
});
if (pages.length && !badPages.length) pass('页面文件完整（' + pages.length + ' 页，js+wxml）');
else fail('页面缺少 js/wxml', badPages.join(', ') || 'app.json 未声明页面');
if (pages.length && pages[0] === 'pages/index/index') pass('首页位于 pages[0]');
else warn('首页不在 pages[0]', '小程序启动页会变成页面栈第一项');

// 事件绑定 → 方法定义：README §10 承诺"CI 会拦"，这里落地。
var bindMiss = [];
pages.forEach(function (p) {
  var wxml = read(p + '.wxml');
  var js = read(p + '.js');
  if (!wxml || !js) return;
  var re = /\b(?:bind|catch|capture-bind|capture-catch)[:]?([a-zA-Z]+)\s*=\s*"([^"{}]+)"/g;
  var m;
  while ((m = re.exec(wxml))) {
    var fn = m[2].trim();
    if (!/^[A-Za-z_$][\w$]*$/.test(fn)) continue; // 表达式/模板变量跳过
    var defined = new RegExp('(^|[^\\w$])' + fn + '\\s*[:(]', 'm').test(js);
    if (!defined) bindMiss.push(p + ' → ' + fn);
  }
});
if (!bindMiss.length) pass('WXML 事件绑定均有同名方法');
else fail('WXML 绑定缺方法定义（' + bindMiss.length + '）', bindMiss.slice(0, 6).join('; '));

// ---------- 4. 服务与配置 ----------
var services = [
  { name: 'douyin', port: 8787, env: 'server/douyin/.env', dir: 'server/douyin' },
  { name: 'social', port: 8790, env: 'server/social/.env', dir: 'server/social' },
  { name: 'video', port: 8795, env: 'server/video/.env', dir: 'server/video' },
];
services.forEach(function (s) {
  if (exists(s.dir + '/server.js')) pass(s.name + ' 服务入口存在');
  else fail(s.name + ' 缺少 server.js');
  if (exists(s.env)) {
    var envText = read(s.env);
    var placeholders = envText.match(/(CHANGE_ME|changeme|<your|your[_-]|TODO|请填写|xxxx)/gi) || [];
    if (placeholders.length) warn(s.name + ' .env 含占位值', placeholders.slice(0, 4).join(',') + ' 等 ' + placeholders.length + ' 处');
    else pass(s.name + ' .env 已配置（未检出占位值）');
  } else if (exists(s.env + '.example')) {
    warn(s.name + ' 缺 .env', 'cp ' + s.env + '.example ' + s.env);
  } else {
    warn(s.name + ' 缺 .env 且无示例', '仅影响真实发送，dry-run 可直接跑');
  }
});

// 视频服务前端配置：空 baseUrl 不会崩，但工作台不可用
var vcfg = read('video-service.config.js');
if (/baseUrl:\s*'[^']+'/.test(vcfg)) pass('video-service.config.js 已填 baseUrl');
else warn('video-service.config.js 未填 baseUrl', '视频工作台会提示未配置（不影响其它功能）');
if (/apiToken:\s*'[^']+'/.test(vcfg)) pass('video-service.config.js 已填 apiToken');
else info('video-service.config.js apiToken 为空', '本地调试可留空；局域网/公网必须与服务端一致');

// ---------- 5. 端口 ----------
function portState(port) {
  return new Promise(function (resolve) {
    var sock = net.connect({ port: port, host: '127.0.0.1' });
    var done = false;
    function end(state) { if (done) return; done = true; try { sock.destroy(); } catch (e) {} resolve(state); }
    sock.setTimeout(600, function () { end('timeout'); });
    sock.on('connect', function () { end('busy'); });
    sock.on('error', function (e) { end(e && e.code === 'ECONNREFUSED' ? 'free' : 'error'); });
  });
}

// ---------- 6. 数据与云端 ----------
var dbFiles = list('server/db', '.sql');
if (dbFiles.length) pass('SQL 迁移脚本 ' + dbFiles.length + ' 个');
else fail('server/db 无 SQL 脚本', '表结构/RLS 无法重建');
if (exists('server/db/README.md')) pass('SQL 版本台账存在（server/db/README.md）');
else warn('SQL 版本台账缺失', '建议在 server/db/README.md 记录执行顺序与执行记录');

var dbs = ['server/douyin/data', 'server/social/data', 'server/video/data', 'server/video/out'];
var notWritable = [];
dbs.forEach(function (d) {
  var abs = path.join(root, d);
  try {
    fs.mkdirSync(abs, { recursive: true }); // 运行时会自动建，这里提前建好并验证可写
    fs.accessSync(abs, fs.constants.W_OK);
  } catch (e) { notWritable.push(d); }
});
if (!notWritable.length) pass('运行数据目录可写（' + dbs.length + ' 个）');
else fail('数据目录不可写', notWritable.join(', '));

// ---------- 6.5 真机前置（本地联调不受影响，但真机/提审必踩） ----------
var projCfg = {};
try { projCfg = JSON.parse(read('project.config.json') || '{}'); } catch (e) { projCfg = {}; }
var appid = String(projCfg.appid || '');
if (!appid || appid === 'touristappid') {
  warn('project.config.json appid 仍是游客号',
    '真机预览/插件/云服务/业务域名全部不可用；需换成已注册小程序的 AppID 后重新打开项目');
} else if (!/^wx[0-9a-f]{16}$/i.test(appid)) {
  warn('project.config.json appid 格式可疑', '当前 ' + appid + '，正常应为 wx + 16 位十六进制');
} else {
  pass('project.config.json appid 已配置', appid.slice(0, 6) + '…');
}

var priv = Array.isArray(appJson.requiredPrivateInfos) ? appJson.requiredPrivateInfos : [];
var needPriv = ['getLocation', 'chooseLocation'];
var missPriv = needPriv.filter(function (k) { return priv.indexOf(k) < 0; });
if (!missPriv.length) pass('app.json 已声明受限接口', needPriv.join(', '));
else warn('app.json 缺少 requiredPrivateInfos', missPriv.join(', ') + ' 会在真机被拦截');

var plugins = appJson.plugins || {};
if (plugins.WechatSI) {
  var wsi = plugins.WechatSI;
  if (wsi.provider && wsi.version) pass('WechatSI 插件已声明', wsi.provider + ' @' + wsi.version);
  else warn('WechatSI 插件声明不完整', '需要 provider 与 version，否则编译失败');
} else {
  warn('app.json 未声明 WechatSI 插件', '语音输入会降级为文字输入（不影响主链路）');
}

var pubCfg = read('public-config.js');
if (/endpoint:\s*'https:\/\//.test(pubCfg)) pass('云服务 endpoint 为 HTTPS');
else warn('云服务 endpoint 非 HTTPS', '真机 request 会直接被微信拦截');

// ---------- 7. 可选能力 ----------
var ff = cp.spawnSync('ffmpeg', ['-version'], { timeout: 3000, encoding: 'utf8' });
if (!ff.error && ff.status === 0) pass('ffmpeg 可用（可直出 mp4）');
else info('未检测到 ffmpeg', '零成本档仍可产分镜/封面/SRT，成片需剪映或用云端合成');

// ---------- 输出 ----------
(async function () {
  for (var i = 0; i < services.length; i++) {
    var s = services[i];
    var st = await portState(s.port);
    if (st === 'free') pass(s.name + ' 端口 ' + s.port + ' 空闲');
    else if (st === 'busy') warn(s.name + ' 端口 ' + s.port + ' 已被占用', '可能服务已在运行；重复启动会 EADDRINUSE');
    else info(s.name + ' 端口 ' + s.port + ' 状态未知', st);
  }

  var failCount = results.filter(function (r) { return r.level === 'fail'; }).length;
  var warnCount = results.filter(function (r) { return r.level === 'warn'; }).length;
  var passCount = results.filter(function (r) { return r.level === 'pass'; }).length;
  var exitCode = failCount ? 1 : (STRICT && warnCount ? 1 : 0);

  if (JSON_OUT) {
    console.log(JSON.stringify({ ok: exitCode === 0, pass: passCount, warn: warnCount, fail: failCount, results: results }, null, 2));
  } else {
    var mark = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', info: ' ·  ' };
    results.forEach(function (r) {
      console.log(mark[r.level] + ' ' + r.name + (r.detail ? ' :: ' + r.detail : ''));
    });
    console.log('\n==== doctor: ' + passCount + ' passed, ' + warnCount + ' warned, ' + failCount + ' failed ====');
    if (exitCode) console.log('结论：先修 FAIL 再上线' + (STRICT && warnCount ? '（--strict 下 WARN 也算失败）' : ''));
    else console.log('结论：可以启动本地联调' + (warnCount ? '，WARN 项按提示逐条确认' : ''));
  }
  process.exit(exitCode);
})();
