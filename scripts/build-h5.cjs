#!/usr/bin/env node
'use strict';
// 把小程序里的纯逻辑内核（数据表 + 规则 + 文案引擎）打成浏览器可直接 <script> 的单文件。
// 单一数据源：H5 与小程序共用 data/*.js、utils/local-copy.js、utils/listing-policy.js 等，
// 改规则只改一处，两边同时生效。
//
//   node scripts/build-h5.cjs
//   产物：h5/public/hd-core.js（勿手改，改源文件后重跑）

var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');
var outFile = path.join(root, 'h5/public/hd-core.js');

// 入口：文案引擎 / 需求解析 / 意向打分 / 房源策略 / 房源表结构
var ENTRIES = [
  'utils/local-copy.js',
  'utils/local-requirement.js',
  'utils/intent-score.js',
  'utils/listing-policy.js',
  'utils/image-fingerprint.js',
  'data/listing-schema.js',
  'data/places.js',
  'data/ip-topics.js',
  'utils/script-pack.js',
  'utils/publish-check.js',
  'utils/script-plan.js'
];

var EXPORTS = [
  ['copy', 'utils/local-copy.js'],
  ['requirement', 'utils/local-requirement.js'],
  ['intent', 'utils/intent-score.js'],
  ['policy', 'utils/listing-policy.js'],
  ['fingerprint', 'utils/image-fingerprint.js'],
  ['schema', 'data/listing-schema.js'],
  ['cities', 'data/cities.js'],
  ['places', 'data/places.js'],
  ['templates', 'data/copy-templates.js'],
  ['ip', 'data/ip-topics.js'],
  ['compliance', 'utils/compliance.js'],
  ['audit', 'utils/copy-audit.js'],
  ['platformRules', 'data/platform-rules.js'],
  ['scriptPack', 'utils/script-pack.js'],
  ['scriptSpec', 'data/script-spec.js'],
  ['scriptPlan', 'utils/script-plan.js'],
  ['publishCheck', 'utils/publish-check.js'],
  ['publishSpec', 'data/publish-spec.js']
];

function resolveRel(base, spec) {
  var dir = base.split('/').slice(0, -1);
  var parts = dir.concat(spec.split('/'));
  var out = [];
  parts.forEach(function (p) {
    if (!p || p === '.') return;
    if (p === '..') out.pop();
    else out.push(p);
  });
  return out.join('/');
}

var seen = {};
var order = [];

function collect(rel) {
  if (seen[rel]) return;
  seen[rel] = true;
  var abs = path.join(root, rel);
  var code;
  try {
    code = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    throw new Error('读取失败：' + rel);
  }
  var re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  var m;
  while ((m = re.exec(code))) {
    if (m[1].charAt(0) !== '.') throw new Error(rel + ' 引用了非相对模块：' + m[1]);
    collect(resolveRel(rel, m[1]));
  }
  order.push({ rel: rel, code: code });
}

ENTRIES.forEach(collect);

var parts = [];
parts.push('/* 自动生成，勿手改。源：data/*.js + utils/{local-copy,local-requirement,intent-score,listing-policy,compliance}.js');
parts.push('   构建：node scripts/build-h5.cjs */');
parts.push('(function (global) {');
parts.push('  var __defs = {};');
parts.push('  var __cache = {};');
parts.push('  function __norm(base, spec) {');
parts.push('    var dir = base.split("/").slice(0, -1);');
parts.push('    var parts = dir.concat(String(spec).split("/"));');
parts.push('    var out = [];');
parts.push('    parts.forEach(function (p) {');
parts.push('      if (!p || p === ".") return;');
parts.push('      if (p === "..") out.pop(); else out.push(p);');
parts.push('    });');
parts.push('    return out.join("/");');
parts.push('  }');
parts.push('  function __require(id) {');
parts.push('    if (__cache[id]) return __cache[id].exports;');
parts.push('    var def = __defs[id];');
parts.push('    if (!def) throw new Error("模块缺失: " + id);');
parts.push('    var mod = { exports: {} };');
parts.push('    __cache[id] = mod;');
parts.push('    def.call(mod.exports, mod, mod.exports, function (spec) { return __require(__norm(id, spec)); });');
parts.push('    return mod.exports;');
parts.push('  }');

order.forEach(function (f) {
  parts.push('');
  parts.push('  /* ---- ' + f.rel + ' ---- */');
  parts.push('  __defs["' + f.rel + '"] = function (module, exports, require) {');
  parts.push(f.code.replace(/\r\n/g, '\n'));
  parts.push('  };');
});

parts.push('');
parts.push('  global.HD = {');
EXPORTS.forEach(function (pair, i) {
  var comma = i === EXPORTS.length - 1 ? '' : ',';
  parts.push('    ' + pair[0] + ': __require("' + pair[1] + '")' + comma);
});
parts.push('  };');
parts.push('  global.HDCopyCore = global.HD; // 兼容旧引用');
parts.push('})(typeof window !== "undefined" ? window : globalThis);');
parts.push('');

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, parts.join('\n'), 'utf8');

var kb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log('已生成 h5/public/hd-core.js：' + kb + 'KB，' + order.length + ' 个模块');
console.log(order.map(function (f) { return ' · ' + f.rel; }).join('\n'));

// 公开配置同样只存一份：从 public-config.js 生成浏览器可直接 <script> 的版本，
// 避免 H5 里再抄一遍 endpoint / publishableKey 导致漂移。
var pub = require(path.join(root, 'public-config.js'));
var cfgFile = path.join(root, 'h5/public/hd-config.js');
// 视频令牌与小程序的 video-service.config.js 同源，避免两处各写一份
var videoCfg = {};
try { videoCfg = require(path.join(root, 'video-service.config.js')) || {}; } catch (e) { videoCfg = {}; }
var cfgLines = [
  '/* 自动生成，勿手改。源：public-config.js（构建：node scripts/build-h5.cjs） */',
  'window.HD_CONFIG = ' + JSON.stringify({
    endpoint: pub.endpoint,
    // 浏览器侧一律走「自己域名 + /.cloud/**」由 h5/server.js 同源代理（2026-12-06）。
    // 云服务按 Origin 精确匹配发布域名，换个发布域名浏览器直连就 403；
    // 代理后服务端请求不带 Origin，域名怎么变都不影响登录与房源数据。
    browserEndpoint: '/api/cloud',
    publishableKey: pub.publishableKey,
    oauthRelayBaseUrl: pub.oauthRelayBaseUrl,
    adminPhone: pub.adminPhone,
    reviewMode: !!pub.reviewMode,
    video: {
      apiToken: videoCfg.apiToken || '',
      shareCode: videoCfg.shareCode || ''
    }
  }, null, 2) + ';',
  ''
];
fs.writeFileSync(cfgFile, cfgLines.join('\n'), 'utf8');
console.log('已生成 h5/public/hd-config.js（来自 public-config.js）');

// 视频服务：deploy-video 是唯一源码，这里同步一份进 h5，让「一个服务」同时提供
// 找房页面、文案接口和视频接口（发布沙箱只开一个端口，不能起第二个服务）。
var vSrc = path.join(root, 'deploy-video');
var vDst = path.join(root, 'h5/video-service');
function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  fs.readdirSync(from, { withFileTypes: true }).forEach(function (ent) {
    if (ent.name === 'node_modules' || ent.name === '.runtime' || ent.name === '.git') return;
    var s = path.join(from, ent.name);
    var d = path.join(to, ent.name);
    if (ent.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  });
}
if (fs.existsSync(vSrc)) {
  // 不再先 rmSync：某些环境的安全策略会拦「递归删除目录」，导致构建在最后一步失败
  // （hd-core.js 其实已经写好了，却报错）。copyTree 会覆盖同名文件，源里删掉的文件
  // 在本目录留一份陈旧副本也不影响运行，下次全量替换时自然清掉。
  copyTree(vSrc, vDst);
  console.log('已同步视频服务到 h5/video-service（源：deploy-video）');
} else {
  console.log('警告：deploy-video 不存在，跳过视频服务同步');
}
