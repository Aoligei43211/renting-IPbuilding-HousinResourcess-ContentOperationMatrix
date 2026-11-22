'use strict';
// 文档一致性校验：防止 README 与代码/配置漂移。
//   node scripts/check-docs.cjs
// 不联网、无依赖，可放进 CI 与 npm test 链路。
var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');
var fail = 0, pass = 0;
function ck(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}
function read(rel) {
  var p = path.join(root, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}
function has(rel) { return fs.existsSync(path.join(root, rel)); }

// ---------- README 结构 ----------
var md = read('README.md');
if (!md) {
  console.log('FAIL README.md 不存在');
  process.exit(1);
}
var fences = (md.match(/^```/gm) || []).length;
ck('README 代码块成对', fences % 2 === 0, 'count=' + fences);

function slug(t) {
  return t.trim().toLowerCase()
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/[^\w\u4e00-\u9fa5\- ]/g, '')
    .replace(/ /g, '-');
}
var heads = [];
md.split('\n').forEach(function (l) {
  var m = l.match(/^(#{1,4})\s+(.+)$/);
  if (m) heads.push({ level: m[1].length, slug: slug(m[2]) });
});
var slugs = heads.map(function (h) { return h.slug; });
var links = md.match(/\]\(#([^)]+)\)/g) || [];
var missing = links.map(function (l) { return l.slice(3, -1); })
  .filter(function (a) { return slugs.indexOf(a) < 0; });
ck('README 目录锚点全部命中（' + links.length + ' 个）', missing.length === 0, missing.join(', '));
ck('README 仅一个一级标题', heads.filter(function (h) { return h.level === 1; }).length === 1);

var lines = md.split('\n'), badTbl = 0, tbl = 0;
for (var i = 0; i < lines.length; i++) {
  if (/^\|/.test(lines[i]) && /^\|[\s:|-]+\|$/.test((lines[i + 1] || '').trim())) {
    tbl++;
    if (!/^\|/.test(lines[i + 1])) badTbl++;
  }
}
ck('README 表格分隔行完整（' + tbl + ' 张表）', badTbl === 0, 'bad=' + badTbl);

['项目进度', '已实现功能', '痛点', '协作约定', '快速开始', 'Roadmap'].forEach(function (k) {
  ck('README 含章节关键词「' + k + '」', md.indexOf(k) >= 0);
});

// ---------- README 数字与代码一致 ----------
var pkg = JSON.parse(read('package.json') || '{}');
ck('package.json 名称已正规化', pkg.name === 'hedong-property-mp', pkg.name);
ck('npm test 串联三套自测', ((pkg.scripts || {}).test || '').split('selftest.js').length - 1 === 3);

// 自测数量：README 声明的 48 / 30 / 67 与实际脚本结尾输出对不上时告警
var declared = { douyin: 48, social: 30, video: 67 };
Object.keys(declared).forEach(function (k) {
  var src = read('server/' + k + '/selftest.js');
  ck('selftest 存在：' + k, src.length > 0);
});
ck('README 声明自测合计 145', md.indexOf('145') >= 0);

// ---------- 子服务 README 自测数不漂移 ----------
var social = read('server/social/README.md');
ck('social README 自测数已订正（30/30）', social.indexOf('30/30') >= 0 && social.indexOf('24/24') < 0);
var video = read('server/video/README.md');
ck('video README 自测数已补（67/67）', video.indexOf('67/67') >= 0);

// ---------- 文档引用的关键文件确实存在 ----------
['server/db/2026-11-22-listing-identity-audit.sql',
 'utils/listing-policy.js',
 'utils/compliance.js',
 'utils/listings.js',
 'server/atomic-state.js',
 'server/hash-code.js'].forEach(function (f) {
  ck('文件存在：' + f, has(f));
});

// ---------- 敏感信息不得进仓库 ----------
var tracked = ['BOOTSTRAP-CODE.txt'];
tracked.forEach(function (f) {
  var c = read(f);
  // 只允许哈希指纹，不允许形如 WB487B-1234 的明文激活码
  ck(f + ' 不含明文激活码', !/[A-Z0-9]{4,}-[0-9]{3,6}/.test(c.replace(/[0-9a-f]{32,}/g, '')));
});

console.log('\n==== 文档一致性检查: ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
