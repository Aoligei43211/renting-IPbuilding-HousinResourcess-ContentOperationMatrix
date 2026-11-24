'use strict';
// 文档一致性校验：防止 README 与代码/配置漂移。
//   node scripts/check-docs.cjs
// 会真跑四套自测并核对 README 里的数字，因此能拦住"改了测试忘了改文档"。
// 不联网、无第三方依赖，可放进 CI 与 npm test 链路。

var fs = require('fs');
var path = require('path');
var cp = require('child_process');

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
var inFence = false;
md.split('\n').forEach(function (l) {
  if (/^```/.test(l)) { inFence = !inFence; return; }
  if (inFence) return; // 代码块里的 # 不是标题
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

['项目进度', '已实现功能', '痛点', '协作约定', '快速开始', 'Roadmap', '上线测试路径'].forEach(function (k) {
  ck('README 含章节关键词「' + k + '」', md.indexOf(k) >= 0);
});

// ---------- package.json ----------
var pkg = JSON.parse(read('package.json') || '{}');
ck('package.json 名称已正规化', pkg.name === 'hedong-property-mp', pkg.name);
ck('npm test 串联四套自测', ((pkg.scripts || {}).test || '').split('selftest.js').length - 1 === 4);
ck('npm test 含 SQL 台账校验', ((pkg.scripts || {}).test || '').indexOf('sql-manifest.cjs') >= 0);
['doctor', 'health', 'dev', 'start:all'].forEach(function (s) {
  ck('npm 脚本存在：' + s, !!(pkg.scripts || {})[s]);
});
ck('engines.node >= 18', />=18|\^18|>= 18/.test(String((pkg.engines || {}).node || '')));

// ---------- 自测真跑：数字必须与 README 一致 ----------
var suites = [
  { key: 'douyin', label: '抖音', file: 'server/douyin/selftest.js' },
  { key: 'social', label: '多平台', file: 'server/social/selftest.js' },
  { key: 'video', label: '视频', file: 'server/video/selftest.js' },
  { key: 'ops', label: '运维', file: 'server/ops/selftest.js' },
  { key: 'routes', label: '路由', file: 'scripts/check-routes.cjs' },
];
var counts = {}, total = 0;
suites.forEach(function (s) {
  if (!has(s.file)) { ck('自测文件存在：' + s.label, false, s.file); return; }
  var r = cp.spawnSync(process.execPath, [path.join(root, s.file)], { encoding: 'utf8', timeout: 180000 });
  var out = String(r.stdout || '');
  var m = out.match(/PASS=(\d+)\s+FAIL=(\d+)/);
  if (!m) { ck('自测产出结果行：' + s.label, false, out.slice(-160)); return; }
  var p = Number(m[1]), f = Number(m[2]);
  ck('自测全绿：' + s.label + '（' + p + '/' + (p + f) + '）', f === 0 && r.status === 0, 'FAIL=' + f);
  counts[s.key] = p;
  total += p;
});
if (counts.douyin && counts.social && counts.video && counts.ops && counts.routes) {
  ck('README 声明自测合计 ' + total + ' 项', md.indexOf('共 ' + total + ' 项全绿') >= 0, 'README 未同步合计');
  suites.forEach(function (s) {
    var n = counts[s.key];
    ck('README 含 ' + s.label + ' 自测数 ' + n + '/' + n, n !== undefined && md.indexOf(n + '/' + n) >= 0);
  });
}

// ---------- 子服务 README 自测数不漂移 ----------
var social = read('server/social/README.md');
ck('social README 自测数与实际一致', counts.social !== undefined && social.indexOf(counts.social + '/' + counts.social) >= 0 && social.indexOf('24/24') < 0);
var video = read('server/video/README.md');
ck('video README 自测数与实际一致', counts.video !== undefined && video.indexOf(counts.video + '/' + counts.video) >= 0);

// ---------- 文档引用的关键文件确实存在 ----------
[
  'server/db/2026-11-22-listing-identity-audit.sql',
  'server/db/2026-11-22-bootstrap-code-hash.sql',
  'server/db/2026-11-23-commerce-reserve.sql',
  'server/db/2026-11-24-evidence-images.sql',
  'server/db/2026-11-24-trigger-evidence-images.sql',
  'server/db/2026-11-24-owner-login-bind.sql',
  'server/db/2026-11-24-city-admin-invite-only.sql',
  'server/db/2026-11-24-approved-truth-check.sql',
  'server/db/2026-11-24-share-referral-points.sql',
  'server/db/README.md',
  'utils/listing-policy.js',
  'utils/compliance.js',
  'utils/listings.js',
  'utils/llm-stream.js',
  'utils/local-copy.js',
  'utils/usage.js',
  'utils/growth.js',
  'pages/growth/growth.js',
  'pages/growth/growth.wxml',
  'scripts/cost-report.cjs',
  'data/copy-templates.js',
  'server/atomic-state.js',
  'server/hash-code.js',
  'server/ops/logger.js',
  'server/ops/health.js',
  'server/ops/lifecycle.js',
  'server/ops/selftest.js',
  'scripts/doctor.cjs',
  'scripts/healthcheck.cjs',
  'scripts/dev-all.cjs',
  'scripts/sql-manifest.cjs',
  'scripts/ci.sh',
  '.workflow/ci.yml',
  '.github/workflows/ci.yml',
  'docs/LAUNCH.md',
  'docs/CI.md',
  'docs/DEVICE-TEST.md',
  'scripts/check-routes.cjs',
].forEach(function (f) {
  ck('文件存在：' + f, has(f));
});

// ---------- README 引用的文档必须真实存在 ----------
// 防止重命名 docs/*.md 后 README 里留下死链
var docRefs = [];
(md.match(/docs\/[A-Za-z0-9_.-]+\.md/g) || []).forEach(function (p) {
  if (docRefs.indexOf(p) < 0) docRefs.push(p);
});
ck('README 引用了文档', docRefs.length > 0, 'count=' + docRefs.length);
var deadRefs = docRefs.filter(function (p) { return !has(p); });
ck('README 引用的文档都存在', deadRefs.length === 0, deadRefs.join(', '));

// docs/ 下每份文档都应在 README 里被引用（避免写了没人看）
var docsDir = path.join(root, 'docs');
var allDocs = fs.existsSync(docsDir)
  ? fs.readdirSync(docsDir).filter(function (f) { return /\.md$/.test(f); }).map(function (f) { return 'docs/' + f; })
  : [];
var unrefDocs = allDocs.filter(function (p) { return docRefs.indexOf(p) < 0; });
ck('docs/ 下文档均被 README 引用', unrefDocs.length === 0, unrefDocs.join(', '));

// ---------- 敏感信息与产物不得进仓库 ----------
['BOOTSTRAP-CODE.txt'].forEach(function (f) {
  var c = read(f);
  // 只允许哈希指纹，不允许形如 WB487B-1234 的明文激活码
  ck(f + ' 不含明文激活码', !/[A-Z0-9]{4,}-[0-9]{3,6}/.test(c.replace(/[0-9a-f]{32,}/g, '')));
});
var gitignore = read('.gitignore');
ck('.gitignore 忽略日志目录', gitignore.indexOf('server/logs/') >= 0);
ck('README 未写入真实手机号', !/1[3-9]\d{9}/.test(md));

console.log('\n==== 文档一致性检查: ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
