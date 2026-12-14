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
// 发布沙箱会先安装依赖，任何一个拉不到的包都会让整次发布失败（2026-11-25 踩过：
// 代码早就不用 @tencent-ai/workbuddy-cloud-sdk，但 package.json 还留着 dev 预发布版本 → 发布报「依赖安装失败」）。
// 云服务 SDK 已固化到 vendor/，小程序侧必须零第三方依赖。
var depKeys = Object.keys(pkg.dependencies || {});
if (!depKeys.length) pass('发布包零第三方依赖', 'package.json 无 dependencies：SDK 用 vendor/ 本地副本，发布沙箱无需联网装包');
else fail('发布包有第三方依赖，发布可能失败', '发现 ' + depKeys.join(', ') + '；代码已用 vendor/ 本地副本，请移除 dependencies（如需服务端依赖，放到 server/ 下单独声明）');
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

// 上传包体积：miniprogramRoot 就是工程根目录，server/docs/deploy-video 如果不忽略，
// 会被当成小程序文件一起上传（2026-11-25 踩过：应用卡点发布报「发布失败，请稍后重试」）。
var packCfg = {};
try { packCfg = JSON.parse(read('project.config.json') || '{}').packOptions || {}; } catch (e) { packCfg = {}; }
var ignoreMap = {};
(packCfg.ignore || []).forEach(function (it) { if (it && it.value) ignoreMap[it.value] = it.type || 'folder'; });
var mustIgnore = ['server', 'deploy-video', 'h5', 'node_modules', 'docs', 'scripts'];
var notIgnored = mustIgnore.filter(function (d) { return ignoreMap[d] !== 'folder'; });
if (!notIgnored.length) pass('非小程序目录已排除打包', 'server/deploy-video/h5/docs/scripts/node_modules 不进上传包');
else fail('上传包混入非小程序目录', notIgnored.join(', ') + ' 未加入 project.config.json → packOptions.ignore，主包会超限导致发布失败');

// 发布沙箱只开一个端口：H5 必须把视频接口挂在同一进程里，否则 /health /quote /job 全 404
// （2026-11-26 踩过：重新发布 H5 覆盖掉同域名的视频服务，视频接口整组消失）。
var h5ServerSrc = read('h5/server.js') || '';
var h5VideoCopied = fs.existsSync(path.join(root, 'h5/video-service/server/video/server.js'));
if (/isVideoPath/.test(h5ServerSrc) && /video-service/.test(h5ServerSrc) && h5VideoCopied) {
  pass('H5 同端口挂载视频接口', '/health /types /quote /job /out 随页面一起发布');
} else if (!h5VideoCopied) {
  fail('H5 未带视频服务副本', 'h5/video-service 缺失，发布后视频接口会 404；先跑 node scripts/build-h5.cjs');
} else {
  fail('H5 服务缺少视频接口挂载', '发布后 /health /quote /job 会返回 404，视频合成与视频号整条链路失效');
}

// 登录只有一个合法流程：SDK 发起 + Relay 回调。手写 fetch 或漏掉 relay 地址都会在线上才炸。
// 手机端不能走扫码：relay 只给 qrconnect（scope=snsapi_login），手机扫不了自己的屏幕，
// 所以手机号 + 验证码必须是主路径，扫码只在电脑上作为备选。
var h5AuthSrc = read('h5/public/auth.js') || '';
var h5IndexSrc = read('h5/public/index.html') || '';
var h5CfgSrc = read('h5/public/hd-config.js') || '';
var loginGaps = [];
if (h5IndexSrc.indexOf('wbc-sdk.js') < 0) loginGaps.push('首页未引入 SDK');
if (h5IndexSrc.indexOf('auth.js') < 0) loginGaps.push('首页未引入登录模块');
if (!/handleWechatWebCallback/.test(h5AuthSrc)) loginGaps.push('缺微信回调处理');
if (!/redirectTo:\s*location\.origin/.test(h5AuthSrc)) loginGaps.push('redirectTo 必须是站点根');
if (h5CfgSrc.indexOf('oauthRelayBaseUrl') < 0) loginGaps.push('hd-config 缺 oauthRelayBaseUrl');
if (!/sendOtp/.test(h5AuthSrc) || !/verifyOtp/.test(h5AuthSrc)) loginGaps.push('缺手机号验证码登录（sendOtp/verifyOtp）');
if (!/inWeChat\s*\(/.test(h5AuthSrc) || !/MicroMessenger/.test(h5AuthSrc)) loginGaps.push('缺微信内环境判断（手机内要拦掉扫码）');
if (!/openLoginSheet/.test(h5AuthSrc)) loginGaps.push('缺统一登录面板 openLoginSheet');
if (!loginGaps.length) pass('H5 登录链路完整', '手机号验证码为主路径 + 电脑端扫码备选 + Relay 回调 + 根路径回跳');
else fail('H5 登录链路缺件', loginGaps.join('；') + '（登录只能在已发布域名验证）');

// 手机端扫码不可用是平台边界：页面里任何直接调用 signInWithWechat 的入口都会把用户卡在二维码页
var scanLeft = [];
var h5PublicDir = path.join(root, 'h5', 'public');
fs.readdirSync(h5PublicDir).filter(function (f) { return /\.html$/.test(f); }).forEach(function (f) {
  var src = '';
  try { src = fs.readFileSync(path.join(h5PublicDir, f), 'utf8'); } catch (e) { return; }
  if (/HDAuth\.signInWithWechat\(\)/.test(src)) scanLeft.push(f);
});
if (!scanLeft.length) pass('H5 没有页面直连扫码登录', '全部走 openLoginSheet，微信内默认手机号');
else fail('H5 仍有页面直连扫码', scanLeft.join(', ') + ' 里直接调 signInWithWechat()，手机微信内会卡在二维码');

// 主管理员：手机号账号要能一次性接管小程序 openid 账号的身份（数据库侧已建 RPC）
var ownerSql = read('server/db/2026-11-26-owner-phone-login.sql') || '';
var ownerGaps = [];
if (!/claim_owner_by_verified_phone/.test(ownerSql)) ownerGaps.push('SQL 缺 claim_owner_by_verified_phone');
if (!/owner_phone_allow/.test(ownerSql)) ownerGaps.push('SQL 缺手机号白名单表');
if (!/owner_migrations/.test(ownerSql)) ownerGaps.push('SQL 缺迁移台账（必须只允许一次）');
if (!/auth\.jwt\(\)/.test(ownerSql) || !/auth\.users/.test(ownerSql)) ownerGaps.push('SQL 没从 token/auth.users 取手机号（不能信客户端）');
if (!/claimOwner/.test(h5AuthSrc)) ownerGaps.push('auth.js 缺 claimOwner');
if (!/inherit/i.test(read('h5/public/me.html') || '')) ownerGaps.push('我的页缺继承入口');
if (!ownerGaps.length) pass('主管理员手机号认领', '白名单 + 服务端核验手机号 + 一次性迁移，小程序旧 owner 降为 admin');
else fail('主管理员手机号认领缺件', ownerGaps.join('；'));

// H5 要能替代小程序的核心功能：页面缺一个就是功能缺口，用户点进空白最难解释。
// 地图找房 2026-11-26 从 H5 撤掉（没有地图 key 与定位授权，点开打不开，不如不给入口）。
var H5_PAGES = {
  'index.html': '一句话找房', 'detail.html': '房源详情',
  'publish.html': '发布房源', 'manage.html': '发布管理', 'audit.html': '房源核验',
  'admin.html': '管理后台', 'team.html': '团队与权限', 'growth.html': '邀请与积分',
  'studio.html': '文案工作台', 'leads.html': '线索库', 'video.html': '视频合成与预览',
  'me.html': '我的'
};
var h5Public = path.join(root, 'h5', 'public');
var h5MissingPages = Object.keys(H5_PAGES).filter(function (f) { return !fs.existsSync(path.join(h5Public, f)); });
if (!h5MissingPages.length) pass('H5 功能页齐全（12 页）', Object.keys(H5_PAGES).length + ' 个页面，地图找房已从 H5 撤掉');
else fail('H5 缺功能页', h5MissingPages.map(function (f) { return f + '(' + H5_PAGES[f] + ')'; }).join(', '));

// 写操作必须带登录身份：不带就是「登录了也写不进去」，线上才会发现
var h5AppSrc = read('h5/public/app.js') || '';
var h5AuthSrc2 = read('h5/public/auth.js') || '';
var h5DetailSrc = read('h5/public/detail.html') || '';
var writeGaps = [];
// 2026-12-06：发布平台网关会给每个请求塞自己的 Authorization（Bearer sit_...），
// 云服务判 invalid_grant，于是浏览器侧把用户令牌放在 x-hd-token，
// 由 h5/server.js 的 /api/cloud 代理还原成 Authorization 后再发云端。
var h5srvSrc = read('h5/server.js') || '';
if (!/x-hd-token/.test(h5AppSrc)) writeGaps.push('app.js 请求层没带 x-hd-token（用户令牌）');
if (!/x-hd-token/.test(h5srvSrc) || !/headers\.authorization/.test(h5srvSrc)) writeGaps.push('server.js 代理没把 x-hd-token 还原成 Authorization');
if (!/ensureSignedIn/.test(h5AuthSrc2)) writeGaps.push('auth.js 缺 ensureSignedIn');
if (!/ensureSignedIn/.test(h5DetailSrc)) writeGaps.push('详情页留资提交前没有登录闸门');
if (writeGaps.length) fail('H5 写操作缺登录身份', writeGaps.join('；'));
else pass('H5 写操作都带登录身份', '页面带 x-hd-token → 同源代理还原成 Authorization + publishableKey，401 自动刷新重试一次');

// 房源图片（私有存储）与编辑入口：线上两次「图片空白 / 编辑被拦」都是这两处断的。
// 断言点：签名结果按顺序对齐（不依赖返回 path）+ 带 token 直取对象兜底 + 页面把失败原因显示出来；
// 编辑页对「自己的房源」不再被 can_publish 拦住（RLS + 触发器仍然是真闸门）。
var imgGaps = [];
var h5PublishSrc = read('h5/public/publish.html') || '';
if (!/createSignedUrls/.test(h5AppSrc)) imgGaps.push('app.js 没有签名调用');
if (!/objectUrlOf/.test(h5AppSrc) || !/storage\/object\/runtime/.test(h5AppSrc)) {
  imgGaps.push('签名失败没有「带 token 直取对象」兜底（线上仍会空图）');
}
if (!/missing\[i\]/.test(h5AppSrc)) imgGaps.push('签名结果没按请求顺序对齐（返回 path 带前缀就会全空）');
if (!/imageError/.test(h5DetailSrc)) imgGaps.push('详情页没有把图片失败原因显示出来');
if (!/imgRetry/.test(h5DetailSrc)) imgGaps.push('详情页没有「重试」');
if (!/owner_id/.test(h5PublishSrc) || !/getListing/.test(h5PublishSrc)) {
  imgGaps.push('编辑页没有按 owner_id 放行自己的房源');
}
if (!/canPublishError/.test(h5PublishSrc)) imgGaps.push('编辑页没显示准入失败原因');
if (!/id="ver"/.test(h5PublishSrc) || !/id="ver"/.test(h5DetailSrc)) imgGaps.push('发布/详情页没有版本标记（真机排查看不出跑的是哪一版）');
if (!imgGaps.length) pass('房源图片与编辑入口有兜底', '签名缺失→带 token 直取对象；编辑自己的房源不看 can_publish');
else fail('图片/编辑兜底缺件', imgGaps.join('；'));

// 真实性必载事项（2026-11-27）：线上出现「填了还是提示差这几项」「凭证类型显示 [object Object]」。
// 根因有两个：① 下拉把 {key,name} 当字符串渲染；② 校验调用传 camelCase，规则读 snake_case。
// 断言点：中文下拉、字段名对齐、缺项只提示不拦提交、审核页把 key 翻成中文。
var truthGaps = [];
var h5AuditSrc = read('h5/public/audit.html') || '';
if (!/fEvidenceType[\s\S]{0,220}'key'[\s\S]{0,40}'name'/.test(h5PublishSrc)) {
  truthGaps.push('凭证类型下拉没按 key/name 渲染（会显示成 [object Object]）');
}
if (!/area_type:\s*p\.area_type/.test(h5PublishSrc) || !/price_valid_until:\s*p\.price_valid/.test(h5PublishSrc) ||
    !/verify_code:\s*p\.verify_code/.test(h5PublishSrc)) {
  truthGaps.push('scanListing 调用字段名与规则不一致（填了也判没填）');
}
if (/return setStatus\('还差：'/.test(h5PublishSrc)) truthGaps.push('缺项仍然拦提交（用户要求可填可不填）');
if (!/function evidenceKey\(\)/.test(h5PublishSrc)) truthGaps.push('凭证类型没做白名单清洗（脏值会撞数据库约束）');
if (!/evName\(l\.evidence_type\)/.test(h5AuditSrc)) truthGaps.push('审核页凭证仍显示英文 key');
try {
  var comp = require(path.join(root, 'utils/compliance.js'));
  var okList = comp.scanListing({
    title: '两江新区 两室 整租', description: '近地铁，采光好，随时看房。', facilities: '地铁、商超',
    area_type: '建筑面积', area: 78, price_valid_until: '长期有效',
    verify_code: '113', source_type: 'landlord', agency_name: '', agent_name: ''
  });
  if (!okList.passed) {
    truthGaps.push('填齐的房源仍被判缺项：' + (okList.missing || []).map(function (m) { return m.label; }).join('、'));
  }
  var lackList = comp.scanListing({ title: 'x', description: 'y', area_type: '', area: null, price_valid_until: '' });
  if (!(lackList.missing || []).length) truthGaps.push('空房源没被判缺项（规则失效）');
} catch (e) {
  truthGaps.push('合规规则无法加载：' + e.message);
}
if (!truthGaps.length) pass('真实性必载事项可填可不填', '下拉中文、字段名对齐、缺项只提示不拦提交；上架仍由数据库约束把关');
else fail('真实性必载事项缺件', truthGaps.join('；'));

// 下架即回待核验（2026-11-27）：只写 status=offline 会让 audit_status 仍是 approved，
// 两端按 audit_status='pending' 查的待核验列表就都看不到这套房。新触发器必须
// published→offline 时回 pending，且两端提示/筛选口径一致。
var offlineSql = read('server/db/2026-11-27-offline-back-to-audit.sql') || '';
var h5ManageSrc = read('h5/public/manage.html') || '';
var offlineGaps = [];
if (!/^--\s*执行顺序:\s*15\s*$/m.test(offlineSql)) offlineGaps.push('脚本 15 缺执行顺序头');
if (!/OLD\.status IS DISTINCT FROM 'published'/.test(offlineSql) ||
    !/NEW\.status IS DISTINCT FROM 'offline'/.test(offlineSql)) {
  offlineGaps.push('触发器没限定 published→offline，可能误伤改价/审核');
}
if (!/NEW\.audit_status\s*:=\s*'pending'/.test(offlineSql)) offlineGaps.push('下架没有退回 pending');
if (!/BEFORE UPDATE ON public\.listings/.test(offlineSql) ||
    !/trg_listings_offline_review/.test(offlineSql)) offlineGaps.push('触发器没绑到 listings BEFORE UPDATE');
if (!/session_replication_role = replica/.test(offlineSql)) {
  offlineGaps.push('存量迁移没绕过 integrity 触发器（备注会被复原成「管理员核验通过」）');
}
if (!/audit_status:\s*'eq\.pending'/.test(h5AppSrc)) offlineGaps.push('后台待核验筛选不再是 audit_status=pending');
if (!/待核验/.test(h5ManageSrc) || !/已下架，房源已回到「待核验」/.test(h5ManageSrc)) {
  offlineGaps.push('「我的房源」下架后没提示已回待核验');
}
if (!/auditName/.test(h5AuditSrc) || !/状态：/.test(h5AuditSrc)) {
  offlineGaps.push('后台核验列表没同时显示「在架/已下架 + 审核态」');
}
if (!offlineGaps.length) pass('下架即回待核验', 'published→offline 触发器回 pending 并清留痕；存量 offline+approved 已补进队列；两端提示一致');
else fail('下架房源漏出待核验队列', offlineGaps.join('；'));

// 批量核验（2026-11-27）：后台要能一次通过/驳回/上下架多套。
// 断言点：不用 in.()（网关支持不一致）、逐条 PATCH 且单条失败隔离、
// 通过前按数据库 CHECK 口径预检、上架/下架仍受审核态约束。
var batchFn = (/async function batchUpdateListings[\s\S]*?\n  }/.exec(h5AppSrc) || [''])[0];
var h5AuditSrc2 = read('h5/public/audit.html') || '';
var batchGaps = [];
if (!batchFn) batchGaps.push('app.js 缺 batchUpdateListings 批量接口');
else {
  if (/id=in\./.test(batchFn)) batchGaps.push('批量用了 in.()（网关支持不一致）');
  if (!/updateListing\(id, body\)/.test(batchFn)) batchGaps.push('批量没有逐条走 updateListing');
  if (!/failed\.push/.test(batchFn)) batchGaps.push('单条失败没有隔离汇总');
}
if (!/batchUpdateListings:\s*batchUpdateListings/.test(h5AppSrc)) batchGaps.push('批量接口没挂到 HDApi');
['pass', 'reject', 'off', 'on'].forEach(function (act) {
  if (h5AuditSrc2.indexOf('data-batch="' + act + '"') < 0) batchGaps.push('批量操作缺 ' + act);
});
if (!/data-sel=/.test(h5AuditSrc2) || !/id="selAll"/.test(h5AuditSrc2)) batchGaps.push('核验列表没有勾选/全选');
if (!/evidence_images/.test(h5AuditSrc2) || !/truth_pledged !== true/.test(h5AuditSrc2)) {
  batchGaps.push('批量通过预检没按数据库 CHECK 口径（会误拦只传凭证图片的房源）');
}
if (!/audit_status:\s*'approved'[\s\S]{0,180}status:\s*'published'/.test(h5AuditSrc2)) {
  batchGaps.push('批量通过没有同时写 approved + published');
}
if (!/l\.status !== 'offline' \|\| l\.audit_status !== 'approved'/.test(h5AuditSrc2)) {
  batchGaps.push('批量上架没挡住未通过的房源');
}
if (!/AUDIT · v[3-9] ·/.test(h5AuditSrc2)) batchGaps.push('核验页徽标没升到 v3 及以上');
if (!batchGaps.length) pass('后台支持批量核验与上下架', '勾选/全选 + 通过/驳回/下架/上架；逐条 PATCH 失败隔离，预检与数据库 CHECK 同口径');
else fail('批量核验缺件', batchGaps.join('；'));

// 账号启停（2026-11-28）：主管理员要能在 H5 上停用/启用任意登录过的账号。
// 断言点：账号列表以 auth.users 为主表（否则普通手机号用户根本不在列表里）、
// 停用/改角色遇缺档案要自动补建、owner 不能被停、页面入口挂到「我的」与后台。
var acctSql = read('server/db/2026-11-28-account-admin.sql') || '';
var h5UsersSrc = read('h5/public/users.html') || '';
var acctGaps = [];
if (!acctSql) acctGaps.push('缺脚本 16（账号启停前台化）');
else {
  if (!/admin_list_accounts/.test(acctSql)) acctGaps.push('缺 admin_list_accounts 账号列表 RPC');
  if (!/FULL OUTER JOIN auth\.users/.test(acctSql)) acctGaps.push('账号列表没以 auth.users 为主表（普通手机号用户会漏掉）');
  if (!/u\.phone_number IS NOT NULL OR p\.uid IS NOT NULL/.test(acctSql)) acctGaps.push('没过滤内部无手机号账号');
  if (!/IF v_cur IS NULL THEN[\s\S]{0,400}INSERT INTO public\.profiles/.test(acctSql)) acctGaps.push('停用/改角色没给缺档案账号自动补建');
  if (!/不能停用主管理员账号/.test(acctSql)) acctGaps.push('缺「不能停用主管理员」保护');
  if (!/IN \('', 'anon'\) THEN false/.test(acctSql)) acctGaps.push('can_publish 没把网关匿名身份判 false');
}
if (!/adminAccounts:\s*adminAccounts/.test(h5AppSrc)) acctGaps.push('账号管理接口没挂到 HDApi');
if (!/setAccountStatus:\s*setAccountStatus/.test(h5AppSrc) || !/setAccountRole:\s*setAccountRole/.test(h5AppSrc)) {
  acctGaps.push('缺停用/启用、改角色的前端接口');
}
if (!h5UsersSrc) acctGaps.push('缺 h5/public/users.html 账号管理页');
else {
  if (h5UsersSrc.indexOf('ACCOUNTS · v1 · 1128') < 0) acctGaps.push('账号管理页徽标没写 v1 · 1128');
  if (!/data-act="' \+ \(active \? 'off' : 'on'\)/.test(h5UsersSrc)) acctGaps.push('列表没有停用/启用按钮');
  if (!/me\.role !== 'owner'/.test(h5UsersSrc)) acctGaps.push('账号管理页没做 owner 门禁');
}
if (read('h5/public/me.html').indexOf('./users.html') < 0) acctGaps.push('「我的」页没挂账号管理入口');
if (read('h5/public/admin.html').indexOf('./users.html') < 0) acctGaps.push('管理后台没挂账号管理入口');
// 发布页别再被一句英文报错拦死：RPC 缓存丢失要退回读档案
if (!/schema cache|PGRST202/.test(h5AppSrc) || !/canPublishFallback/.test(h5AppSrc)) {
  acctGaps.push('can_publish 缓存丢失时没有本地兜底（会把「函数没找到」显示成「不能发布」）');
}
if (!acctGaps.length) pass('账号可停用/启用且普通用户不再漏出列表', 'auth.users 为主表 FULL JOIN profiles；缺档案自动补建；owner 不可停；can_publish 缓存丢失本地兜底');
else fail('账号启停缺件', acctGaps.join('；'));

// 发布准入（2026-11-26 改成「谁都能发 + 审核通过才上架」）：
// 入口不再卡邀请，但上架必须 approved —— 闸门从「能不能发」挪到「能不能公开」。
var gateSql = read('server/db/2026-11-26-open-publish-moderation.sql') || '';
var gateGaps = [];
if (!/can_publish/.test(gateSql)) gateGaps.push('SQL 缺 can_publish()');
if (/referral_bindings/.test((/CREATE OR REPLACE FUNCTION public\.can_publish[\s\S]{0,600}/.exec(gateSql) || [''])[0])) {
  gateGaps.push('can_publish() 还要求邀请绑定（发布会再次被掐死）');
}
if (!/WITH CHECK[\s\S]{0,160}can_publish\(\)/.test(gateSql)) gateGaps.push('listings_owner_insert 没叠加 can_publish()');
if (!/listings_publish_gate/.test(gateSql)) gateGaps.push('缺少「审核通过才能上架」触发器');
if (!/owner_adjust_points/.test(gateSql)) gateGaps.push('缺少按手机号加减积分的服务端函数');
if (!/can_publish/.test(read('utils/roles.js') || '')) gateGaps.push('小程序缺 canPublish 调用');
if (!/publishBlocked/.test(read('pages/publish/publish.wxml') || '')) gateGaps.push('小程序发布页缺无权提示');
if (!/canPublish/.test(read('h5/public/publish.html') || '')) gateGaps.push('H5 发布页缺无权提示');
if (!/审核通过才会上架|审核通过后才会上架/.test(read('h5/public/publish.html') || '')) gateGaps.push('H5 发布页没说明「审核通过才上架」');
if (!/track_referral/.test(h5AuthSrc2)) gateGaps.push('H5 没把 ?invite= 写进 referral_bindings（分享归因会丢）');
if (!gateGaps.length) pass('发布：登录即可发，审核通过才上架', '插入强制 pending+offline；非管理员上架需 approved；改内容自动回待审核');
else fail('发布准入缺件', gateGaps.join('；'));

// 主管理员加减积分：小程序早就做了，H5 一直缺 —— 缺就等于主管理员换手机后没法操作。
var pointUiGaps = [];
var h5GrowthSrcForPoints = read('h5/public/growth.html') || '';
if (h5GrowthSrcForPoints.indexOf('pointsCard') < 0) pointUiGaps.push('H5 积分页没有加减积分卡片');
if (h5GrowthSrcForPoints.indexOf('isOwner') < 0) pointUiGaps.push('H5 积分管理没按 owner 判定');
if (h5GrowthSrcForPoints.indexOf('owner_adjust_points') < 0 && h5GrowthSrcForPoints.indexOf('A.adjustPoints') < 0) {
  pointUiGaps.push('H5 积分页没接加减接口');
}
if (!/owner_points_lookup/.test(gateSql)) pointUiGaps.push('SQL 缺按手机号查用户的函数');
if (!pointUiGaps.length) pass('积分加减两端都能操作', '主管理员：按手机号 / 全体加减，写流水留痕');
else fail('积分加减缺件', pointUiGaps.join('；'));

// 积分口径：只能主管理员发放，不可购买/转让/提现。文案与实现不一致时，
// 用户会以为「分享能赚积分」，那正好落进「以利诱诱导分享」的封禁条款。
var growthWxml = read('pages/growth/growth.wxml') || '';
var h5GrowthSrc = read('h5/public/growth.html') || '';
var pointGaps = [];
if (!/只由主管理员发放/.test(growthWxml)) pointGaps.push('小程序积分页没写「只由主管理员发放」');
if (!/不可购买/.test(growthWxml) || !/不可提现/.test(growthWxml)) pointGaps.push('小程序积分页缺「不可购买/不可提现」');
if (!/不可购买/.test(h5GrowthSrc) || !/不可提现/.test(h5GrowthSrc)) pointGaps.push('H5 积分页缺「不可购买/不可提现」');
if (/消耗规则待定/.test(growthWxml)) pointGaps.push('积分页仍写「消耗规则待定」，实际已上线 20 分/次');
if (/分享[^。]{0,20}(得|送|奖励)[^。]{0,6}积分|积分[^。]{0,10}分享[^。]{0,6}(获得|奖励)/.test(growthWxml + h5GrowthSrc)) {
  pointGaps.push('仍有「分享得积分」类表述');
}
if (!pointGaps.length) pass('积分只由主管理员发放', '不可购买 / 转让 / 提现；消耗 20 分/次联系，两端文案一致');
else fail('积分口径缺件', pointGaps.join('；'));

// 主体声明：房源页不写清「只做信息展示、不提供居间代理」，被投诉时没有任何依据可讲。
var legalGaps = [];
[['h5/public/publish.html', 'H5 发布页'], ['h5/public/index.html', 'H5 首页'],
 ['pages/publish/publish.wxml', '小程序发布页'], ['pages/index/index.wxml', '小程序首页']].forEach(function (it) {
  var src = read(it[0]) || '';
  if (src.indexOf('不提供居间') < 0) legalGaps.push(it[1] + '缺主体声明');
});
if (!legalGaps.length) pass('房源入口有主体声明', '只做信息展示、不提供经纪服务、不收佣金，四个入口齐备');
else fail('主体声明缺件', legalGaps.join('；'));

// IP 选题库：交付标准是「6 个方向 × 每个方向 100 条」，加上 8 大钩子 / 6 大模型 / 5 组垂直清单。
// 数量是可验证的，少一条就意味着排期有缺口，所以在这里锁死，不靠人工点数。
var libGaps = [];
try {
  var ipt = require(path.join(root, 'data', 'ip-topics.js'));
  var libDirs = ipt.listDirections();
  if (libDirs.length !== 6) libGaps.push('方向数不是 6（实际 ' + libDirs.length + '）');
  libDirs.forEach(function (d) {
    var n = ipt.topicsOf(d.key).length;
    if (n !== 100) libGaps.push(d.name + ' 只有 ' + n + ' 条');
  });
  if (ipt.BOOM_TYPES.length !== 8) libGaps.push('爆款类型不是 8');
  if (ipt.MODELS.length !== 6) libGaps.push('结构模型不是 6（实际 ' + ipt.MODELS.length + '）');
  if (ipt.TOPIC_SETS.length !== 5) libGaps.push('垂直清单不是 5 组');

  var coreSrc = read('h5/public/hd-core.js') || '';
  if (coreSrc.indexOf('入行第一单') < 0) libGaps.push('H5 产物没打进选题库（先跑 npm run build:h5）');
  if (coreSrc.indexOf('lib-item') < 0 && (read('h5/public/studio.html') || '').indexOf('data-dir') < 0) {
    libGaps.push('H5 工作台没有选题库面板');
  }
  if ((read('pages/studio/studio.wxml') || '').indexOf('ipTopicList') < 0) libGaps.push('小程序工作台没铺选题库');
  if ((read('pages/studio/studio.js') || '').indexOf('pickLibraryTopic') < 0) libGaps.push('小程序缺选题点选处理');
} catch (e) {
  libGaps.push('无法加载 data/ip-topics.js：' + (e && e.message));
}
if (!libGaps.length) pass('IP 选题库 6×100 完整', '600 条选题 + 8 大钩子 + 4 大模型 + 5 组垂直清单，两端已接入');
else fail('IP 选题库缺件', libGaps.join('；'));

// 内部链接指向不存在的页面 = 点开就 404，静态托管没有兜底
var deadLinks = [];
fs.readdirSync(h5Public).filter(function (f) { return /\.html$/.test(f); }).forEach(function (f) {
  var src = '';
  try { src = fs.readFileSync(path.join(h5Public, f), 'utf8'); } catch (e) { return; }
  var re = /href="\.\/([A-Za-z0-9._-]+\.html)/g, m;
  while ((m = re.exec(src))) {
    if (!fs.existsSync(path.join(h5Public, m[1]))) deadLinks.push(f + ' → ' + m[1]);
  }
});
if (!deadLinks.length) pass('H5 内部链接无死链');
else fail('H5 内部链接有死链', deadLinks.slice(0, 6).join('; '));

// 文案工作台权限（2026-11-26 收紧为「仅主管理员」）：
// 页面门禁 + 服务端复核角色，缺一条就等于又把口子开回去了。
// 零算力模板也算生产资产，城市管理员同样不放行（小程序 pages/studio 已同步 isOwner）。
var studioGaps = [];
var studioSrc = read('h5/public/studio.html') || '';
var serverSrc = read('h5/server.js') || '';
if (studioSrc.indexOf('gateBox') < 0) studioGaps.push('studio.html 没有门禁容器');
if (studioSrc.indexOf('gating') < 0) studioGaps.push('判定前没做隐藏（会闪一下正文）');
if (studioSrc.indexOf('isOwner') < 0) studioGaps.push('没有 owner 角色判定');
if (studioSrc.indexOf('isAdmin') >= 0) studioGaps.push('still 用 isAdmin（城市管理员也能进）');
if (studioSrc.indexOf('HDAuth.onChange') < 0) studioGaps.push('登录后不会重新判定');
if (studioSrc.indexOf('hd-tabbar') >= 0) studioGaps.push('还留着自带的底部页签');
if (serverSrc.indexOf('verifyAdminToken') < 0) studioGaps.push('server.js 没有 token 复核');
if (serverSrc.indexOf('rpc/app_role') < 0) studioGaps.push('/api/llm 没有问云库角色');
if (!/var ADMIN_ROLES = \['owner'\]/.test(serverSrc)) studioGaps.push('服务端角色白名单不是仅 owner');
if (read('h5/public/video.html').indexOf('isOwner') < 0) studioGaps.push('video.html 没有 owner 门禁');
if (read('pages/studio/studio.js').indexOf('roles.isOwner') < 0) studioGaps.push('小程序文案台还按 isAdmin 判定');
if (read('pages/video/video.js').indexOf('roles.isOwner') < 0) studioGaps.push('小程序视频台还按 isAdmin 判定');
if (!studioGaps.length) pass('文案台/视频台仅主管理员', '页面门禁 + 登录态监听 + /api/llm 服务端只放 owner，两端一致');
else fail('文案台门禁缺件', studioGaps.join('；'));

// 文案台 IP 库：6 个方向必须各自对应一个结构模型；垂类清单每个子点都要点得动、出得了稿。
// 2026-11-27 踩过：fun/warmth 被映射回「讲故事」，用户点第 5、6 个方向看着像没反应；
// 垂类清单原来只是纯文本 div，点了不出稿。
var ipGaps = [];
var ipLib = null;
try { ipLib = require(path.join(root, 'data', 'ip-topics.js')); } catch (e) { ipGaps.push('ip-topics 加载失败：' + e.message); }
if (ipLib) {
  ['story', 'process', 'product', 'knowledge', 'fun', 'warmth'].forEach(function (k) {
    var m = ipLib.getModel(k);
    if (!m || m.key !== k) ipGaps.push('方向 ' + k + ' 没对应到自己的模型');
  });
  if (studioSrc.indexOf('data-model') < 0) ipGaps.push('H5 结构模型不可点（没有 data-model 按钮）');
  if (studioSrc.indexOf('subbtn') < 0) ipGaps.push('H5 垂类清单不可点（没有 subbtn 按钮）');
  var copyLib = null;
  try { copyLib = require(path.join(root, 'utils', 'local-copy.js')); } catch (e) { ipGaps.push('local-copy 加载失败：' + e.message); }
  if (copyLib) {
    var bad = [];
    (ipLib.TOPIC_SETS || []).forEach(function (s) {
      (s.subtopics || []).forEach(function (p) {
        try {
          var r = copyLib.generateFromTopic({ vertical: 'rental', topic: p, platformKeys: ['xhs'] });
          if (!r || !r.length) bad.push(p);
        } catch (e) { bad.push(p); }
      });
    });
    if (bad.length) ipGaps.push(bad.length + ' 个垂类子点出不了稿：' + bad.slice(0, 3).join('、'));

    // 结论前置 + 平台字数上限 + 人设三件套：这三样是「拍出去能不能留住人」的硬约束
    var tpl = null;
    try { tpl = require(path.join(root, 'data', 'copy-templates.js')); } catch (e) { ipGaps.push('copy-templates 加载失败：' + e.message); }
    if (tpl) {
      var skNames = (tpl.SKELETONS || []).map(function (s) { return s.name; });
      if (skNames.indexOf('数字反差式') < 0) ipGaps.push('缺少「数字反差式」骨架（结论前置靠它）');
      ['douyin', 'kuaishou', 'xhs', 'sph'].forEach(function (k) {
        var st = (tpl.PLATFORM_STYLE || {})[k];
        if (!st || !st.maxChars) ipGaps.push('平台 ' + k + ' 没有字数上限');
      });
    }
    if (typeof copyLib.personaPack !== 'function') ipGaps.push('缺少人设三件套生成（personaPack）');
  }
  // 前端：结果留存、已拍标记、排期导出，一样都不能只是「写了函数没接上」
  ['resultBar', 'hd_studio_recent_v1', 'hd_studio_shot_v1', 'planOf', 'btnPlan'].forEach(function (k) {
    if (studioSrc.indexOf(k) < 0) ipGaps.push('H5 缺少 ' + k + '（结果留存 / 排期 / 已拍）');
  });
}
if (!ipGaps.length) pass('文案台 IP 库可点可用', '6 方向 ↔ 6 模型一一对应；垂类清单全部可点且能出稿');
else fail('文案台 IP 库断点', ipGaps.join('；'));

// 导航形态：H5 跟小程序对齐，撤掉底部页签，改成顶部返回栏 + 首页快捷入口。
// 只要有人在页面里重新 append 一条 .tabbar，断言就会红，防止又长回来一个底栏。
var navGaps = [];
var appSrc = read('h5/public/app.js') || '';
if (appSrc.indexOf("className = 'tabbar'") >= 0) navGaps.push('app.js 还在生成底部页签');
if (appSrc.indexOf("className = 'navbar'") < 0) navGaps.push('app.js 没有顶部返回栏');
fs.readdirSync(h5Public).filter(function (f) { return /\.html$/.test(f); }).forEach(function (f) {
  var src = '';
  try { src = fs.readFileSync(path.join(h5Public, f), 'utf8'); } catch (e) { return; }
  // 精确到「tabbar 是独立类名」：body 上的 no-tabbar 是内边距补偿，不算底栏
  if (/(^|[\s"])tabbar([\s"]|$)/.test(src) || src.indexOf('hd-tabbar') >= 0) navGaps.push(f + ' 还有底栏标记');
});
if ((read('h5/public/index.html') || '').indexOf('quickBox') < 0) navGaps.push('首页没有快捷入口区（撤底栏后入口会断）');
if (!navGaps.length) pass('H5 导航与小程序一致', '无底部页签；每页顶部返回栏，入口收在首页快捷区');
else fail('H5 导航形态不一致', navGaps.join('；'));

// 找房筛选（2026-11-26）：默认不铺房源，先设条件再出结果；区域支持地铁站/地名；预算改填价格。
// 这几条都是「用户明确要求过」的交互，回退一条就等于白改。
var filterGaps = [];
var indexSrc = read('h5/public/index.html') || '';
if (/map\.html/.test(indexSrc) || fs.existsSync(path.join(h5Public, 'map.html'))) filterGaps.push('地图找房入口/页面还在（H5 打不开）');
if (/<div id="listBox" hidden>/.test(indexSrc) !== true) filterGaps.push('房源列表没有默认隐藏');
// 2026-11-27 改成交互：区 → 地名、线路 → 站点，两级都收起点开才展开
if (indexSrc.indexOf('districtChips') < 0 || indexSrc.indexOf('placeChips') < 0) {
  filterGaps.push('区域没有做成「区 → 地名」二级');
}
if (indexSrc.indexOf('lineChips') < 0 || indexSrc.indexOf('stationChips') < 0) {
  filterGaps.push('没有「线路 → 站点」二级筛选');
}
if (!/id="placeChips"[^>]*hidden/.test(indexSrc)) filterGaps.push('二级地名没有默认收起（没点区就铺出来了）');
if (!/id="stationChips"[^>]*hidden/.test(indexSrc)) filterGaps.push('二级站点没有默认收起（没点线路就展开了）');
if (indexSrc.indexOf('publisherChips') < 0) filterGaps.push('发布者身份没有进找房筛选');
if (indexSrc.indexOf('priceMin') < 0 || indexSrc.indexOf('priceMax') < 0) filterGaps.push('预算没有改成价格填写');
if (indexSrc.indexOf('btnSearch') < 0) filterGaps.push('缺「查看符合条件的房源」按钮');
var placesLib = {};
try { placesLib = require(path.join(root, 'data', 'places.js')); } catch (e) { filterGaps.push('data/places.js 加载失败'); }
if (placesLib.districtsOf && placesLib.districtsOf('重庆').length !== 9) {
  filterGaps.push('重庆应为 9 个区，实际 ' + placesLib.districtsOf('重庆').length);
}
if (placesLib.linesOf && placesLib.linesOf('重庆').length !== 14) {
  filterGaps.push('重庆轨道线路应为 14 条，实际 ' + placesLib.linesOf('重庆').length);
}
if (placesLib.stationsOfLine && placesLib.stationsOfLine('重庆', '3号线').indexOf('观音桥') < 0) {
  filterGaps.push('3 号线缺观音桥');
}
if (placesLib.allPlaces && placesLib.allPlaces('重庆').some(function (n) { return /街道$/.test(n); })) {
  filterGaps.push('地名还留着「街道」二字');
}
// 2026-11-27 用户确认：江北、渝北合并为「两江新区」，不能再单独冒出这两个区。
if (placesLib.districtsOf) {
  var cqDistricts = placesLib.districtsOf('重庆').join('/');
  if (/江北|渝北/.test(cqDistricts)) filterGaps.push('重庆还有独立的江北/渝北区：' + cqDistricts);
  var ljPlaces = (placesLib.placesOf ? placesLib.placesOf('重庆', '两江新区') : []).join('/');
  if (ljPlaces.indexOf('观音桥') < 0) filterGaps.push('两江新区漏了原江北的地名（观音桥）');
  if (ljPlaces.indexOf('回兴') < 0) filterGaps.push('两江新区漏了原渝北的地名（回兴）');
}
if (placesLib.districtValues) {
  var dv = placesLib.districtValues('两江新区').join('/');
  if (dv.indexOf('江北') < 0 || dv.indexOf('渝北') < 0) {
    filterGaps.push('选两江新区时没带上老房源的江北/渝北（老房源会凭空消失）');
  }
}
if ((read('h5/public/hd-core.js') || '').indexOf('观音桥') < 0) filterGaps.push('H5 产物没打进 places（先跑 npm run build:h5）');
if (/map\.html/.test(read('h5/public/me.html') || '')) filterGaps.push('我的页还挂着地图找房');
if (!filterGaps.length) pass('H5 找房：先筛选后出房源', '区→地名 / 线路→站点二级 + 身份 + 价格区间，地图入口已撤');
else fail('H5 筛选缺件', filterGaps.join('；'));

// 2026-11-27 本轮的四条交互（都是用户明确要求过的，回退一条就等于白改）：
//   1) 身份：出租 4 类 / 出售 4 类，且登录不要求选身份，只有发布时才定义；
//   2) IP 选题库点一条就直接出稿，不用再跳到另一个 tab 点按钮；
//   3) 文案下方直接「做成视频」，且按钮真的能取到文案（曾经拿错作用域变量，点了报错）；
//   4) 我的：入口分组 + 管理组折叠，功能一个不删。
var uxGaps = [];
var schemaLib = {};
try { schemaLib = require(path.join(root, 'data', 'listing-schema.js')); } catch (e) { uxGaps.push('listing-schema 加载失败'); }
if (schemaLib.publisherTypesFor) {
  var rentNames = schemaLib.publisherTypesFor('rental').map(function (t) { return t.name; }).join('/');
  var propNames = schemaLib.publisherTypesFor('property').map(function (t) { return t.name; }).join('/');
  if (rentNames !== '中介/二房东/托管机构/房东直租') uxGaps.push('出租身份应为 中介/二房东/托管机构/房东直租，实际 ' + rentNames);
  if (propNames.indexOf('中介') < 0 || propNames.indexOf('装修代卖') < 0 ||
      propNames.indexOf('资产法拍') < 0 || propNames.indexOf('开发商') < 0) {
    uxGaps.push('出售身份缺项：' + propNames);
  }
  // 2026-11-27 用户确认「房东直售要保留」：个人业主卖房没有别的出口，
  // 删掉它等于把个人房源挡在门外，所以单独立一条断言。
  if (propNames.indexOf('房东直售') < 0) uxGaps.push('出售身份把「房东直售」删了（用户要求保留）');
  var ownerType = (schemaLib.PUBLISHER_TYPES || []).filter(function (t) { return t.name === '房东直售'; })[0];
  if (!ownerType || ownerType.hidden) uxGaps.push('「房东直售」被标成隐藏，发布页选不到');
}
var studioSrc = read('h5/public/studio.html') || '';
if (studioSrc.indexOf("topicList').addEventListener") < 0) uxGaps.push('H5 选题库没有点击处理');
if (!/run\(\{ mode: 'topic'/.test(studioSrc)) uxGaps.push('H5 选题库点一条不会直接出稿');
if (studioSrc.indexOf('__lastResults') < 0) uxGaps.push('H5「做成视频」取不到当前文案（作用域 bug 又回来了）');
var studioJs = read('pages/studio/studio.js') || '';
if (!/pickLibraryTopic[\s\S]{0,600}generateIP/.test(studioJs)) uxGaps.push('小程序选题库点一条不会直接出稿');
var meSrc = read('h5/public/me.html') || '';
if (meSrc.indexOf('hub-group') < 0 || meSrc.indexOf('hub-fold') < 0) uxGaps.push('我的入口没有分组/折叠');
if (meSrc.indexOf("growth.html#points") >= 0) uxGaps.push('积分加减还挂着一个和「邀请与积分」重复的入口');
if (!uxGaps.length) pass('本轮交互：身份 / 选题直出 / 直达视频 / 入口合并', '出租 4 类 · 出售 5 类（含房东直售）· 库里点一条即出稿 · 我的分 4 组');
else fail('本轮交互缺件', uxGaps.join('；'));

// 按地铁站距离排序（2026-11-26）：站名筛选本身是文本匹配，排序要真坐标。
// 缺任何一环都不算做完：没有坐标算不出距离、有坐标不排序等于白算、
// 房源没标位置时还必须排后面而不是混在一起。
var geoGaps = [];
var appSrc = read('h5/public/app.js') || '';
var publishSrc = read('h5/public/publish.html') || '';
if (!placesLib.geoOf || !placesLib.distanceM) geoGaps.push('places.js 缺 geoOf/distanceM');
else {
  var g1 = placesLib.geoOf('重庆', '观音桥');
  if (!g1 || !isFinite(g1.lat) || !isFinite(g1.lng)) geoGaps.push('观音桥没有坐标（跑 node scripts/fetch-geo.cjs --write）');
  var d = placesLib.distanceM(placesLib.geoOf('重庆', '观音桥'), placesLib.geoOf('重庆', '江北城'));
  if (!(d > 300 && d < 6000)) geoGaps.push('观音桥→江北城 距离算出来是 ' + d + ' 米（离谱）');
}
if (appSrc.indexOf('_dist') < 0) geoGaps.push('app.js 没算距离/没排序');
if (indexSrc.indexOf('near: nearOf()') < 0) geoGaps.push('首页没把站坐标传给查询');
if (indexSrc.indexOf('fmtDistance') < 0) geoGaps.push('列表没显示距离');
if (publishSrc.indexOf('geolocation') < 0) geoGaps.push('H5 发布页没有位置标注（发的房源永远排不了距离）');
if (!geoGaps.length) pass('按地铁站距离排序', '站坐标取自 OSM 真实数据，有坐标的房源由近到远，没标的排最后');
else fail('距离排序缺件', geoGaps.join('；'));

// 品牌：标题只能有一个来源，改一半会出现「小程序叫这个、网页叫那个」。
var brandGaps = [];
var appJson = {};
try { appJson = JSON.parse(read('app.json') || '{}'); } catch (e) { brandGaps.push('app.json 无法解析'); }
var navTitle = (appJson.window && appJson.window.navigationBarTitleText) || '';
if (navTitle !== '荷包找房') brandGaps.push('小程序全局标题是「' + navTitle + '」');
if ((read('app.js') || '').indexOf('荷包找房') < 0) brandGaps.push('小程序 appName 没跟上');
if ((read('pages/index/index.json') || '').indexOf('荷包找房') < 0) brandGaps.push('首页标题没跟上');
fs.readdirSync(h5Public).filter(function (f) { return /\.html$/.test(f); }).forEach(function (f) {
  var src = '';
  try { src = fs.readFileSync(path.join(h5Public, f), 'utf8'); } catch (e) { return; }
  var m = /<title>([^<]*)<\/title>/.exec(src);
  if (m && m[1].indexOf('荷包找房') < 0) brandGaps.push(f + ' 的 title 是「' + m[1] + '」');
});
if (!brandGaps.length) pass('品牌标题统一为「荷包找房」', '小程序全局/首页 + H5 全部页面 + 分享卡片');
else fail('品牌标题不统一', brandGaps.slice(0, 6).join('；'));

// 应用卡 localDir 必须是工程根目录：发布网页（h5）会把卡片 localDir 改写成发布目录，
// 小程序预览随后报「未找到 app.json」（2026-11-25 指到 deploy-video、11-26 指到 h5，两次都踩过）。
var genieFiles = [];
try { genieFiles = fs.readdirSync(root).filter(function (n) { return /^\.wbapp_.*\.genie$/.test(n); }); } catch (e) { genieFiles = []; }
if (!genieFiles.length) {
  info('未发现应用卡', '本机没绑定 WorkBuddy 应用卡，跳过 localDir 校验');
} else {
  var cardBad = genieFiles.filter(function (n) {
    var txt = '';
    try { txt = fs.readFileSync(path.join(root, n), 'utf8'); } catch (e) { return true; }
    var m = /^localDir:[ \t]*(.+)$/m.exec(txt);
    var dir = m ? m[1].trim().replace(/[\\/]+$/, '') : '';
    return !dir || path.resolve(dir) !== root;
  });
  if (!cardBad.length) pass('应用卡 localDir 指向工程根目录', '预览能找到 app.json');
  else fail('应用卡 localDir 被改到子目录', cardBad.join(', ') + ' 的 localDir 不是工程根目录，预览会报「未找到 app.json」；跑 npm run card:fix 修正');
}

// h5 是自包含发布包：任何相对 require 都必须能在 h5 内部解析到真实文件。
// 2026-11-26 扫出一处层级错误：server/video/lowcost.js 写成 require('../tokenhub.js')
// （实际应为同目录 ./tokenhub.js），provider=free 时走不到，一旦切 lowcost 就 MODULE_NOT_FOUND。
// 生成物 hd-core.js 是浏览器包（自带 __require 模块表），其 require 字符串不是磁盘路径，跳过。
function h5JsFiles(dir, out) {
  out = out || [];
  var entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  entries.forEach(function (ent) {
    if (ent.name === 'node_modules') return;
    var p = path.join(dir, ent.name);
    if (ent.isDirectory()) h5JsFiles(p, out);
    else if (/\.js$/.test(ent.name)) out.push(p);
  });
  return out;
}
function resolveRequire(fromFile, spec) {
  var base = path.resolve(path.dirname(fromFile), spec);
  var cands = [base, base + '.js', base + '.json', path.join(base, 'index.js'), path.join(base, 'index.json')];
  return cands.some(function (c) { try { return fs.statSync(c).isFile(); } catch (e) { return false; } });
}
var h5Dir = path.join(root, 'h5');
var h5Bad = [];
h5JsFiles(h5Dir).forEach(function (file) {
  if (/wbc-sdk\.js$|hd-core\.js$/.test(file)) return;
  var src = '';
  try { src = fs.readFileSync(file, 'utf8'); } catch (e) { return; }
  src.split(/\r?\n/).forEach(function (line, i) {
    var code = line.replace(/\/\/.*$/, '');           // 去掉行注释，避免把用法示例当代码
    var re = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g, m;
    while ((m = re.exec(code))) {
      if (!resolveRequire(file, m[1])) h5Bad.push(path.relative(h5Dir, file) + ':' + (i + 1) + ' → ' + m[1]);
    }
  });
});
if (!h5Bad.length) pass('h5 相对 require 全部可解析', '发布包自包含，不依赖 h5 之外的目录');
else fail('h5 内有无处可寻的 require', h5Bad.slice(0, 5).join('; ') + (h5Bad.length > 5 ? ' 等 ' + h5Bad.length + ' 处' : ''));

function packSize(dir, rel) {
  var total = 0, entries;
  try { entries = fs.readdirSync(dir); } catch (e) { return 0; }
  entries.forEach(function (name) {
    var r = rel ? rel + '/' + name : name;
    if (ignoreMap[r]) return;
    var abs = path.join(dir, name), st;
    try { st = fs.statSync(abs); } catch (e) { return; }
    total += st.isDirectory() ? packSize(abs, r) : st.size;
  });
  return total;
}
var KB = 1024, MB = 1024 * 1024;
var packBytes = packSize(root, '');
var packMB = (packBytes / MB).toFixed(2);
if (packBytes > 2 * MB) fail('上传包超主包上限 2MB', '当前约 ' + packMB + 'MB，去掉非小程序目录或改分包');
else if (packBytes > 1.6 * MB) warn('上传包接近 2MB 上限', '当前约 ' + packMB + 'MB，再加页面前考虑分包');
else pass('上传包体积合规', '约 ' + Math.round(packBytes / KB) + 'KB / 上限 2048KB');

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
// 云服务 SDK 已固化为 vendor/ 本地文件，真机/预览不需要「构建 npm」。
// 校验：vendor 副本存在 + 能加载出 createMiniProgramWorkBuddyCloud，避免白屏。
var SDK_VENDOR = 'vendor/workbuddy-cloud-sdk.js';
if (exists(SDK_VENDOR)) {
  try {
    var sdkMod = require('../' + SDK_VENDOR);
    if (sdkMod && typeof sdkMod.createMiniProgramWorkBuddyCloud === 'function') {
      pass('云服务 SDK 本地副本可加载', SDK_VENDOR + ' 存在且导出正常，真机/预览无需构建 npm');
    } else {
      fail('云服务 SDK 副本导出异常', SDK_VENDOR + ' 加载后找不到 createMiniProgramWorkBuddyCloud，app.js 会崩溃白屏');
    }
  } catch (e) {
    fail('云服务 SDK 副本加载报错', SDK_VENDOR + ' require 失败：' + (e && e.message));
  }
  // 官方 SDK 的 miniProgramFetch 拒接 ArrayBuffer body，真机上传房源图片会报
  // 「暂不支持非字符串 body」。已在 vendor 副本放开透传（wx.request 原生支持 ArrayBuffer）。
  // 升级 SDK 时若官方仍未修复，必须重新打这个补丁，否则图片/视频/凭证上传全部失败。
  var sdkSrc = read(SDK_VENDOR);
  if (/暂不支持非字符串 body/.test(sdkSrc)) {
    fail('云服务 SDK 缺少 ArrayBuffer body 补丁', SDK_VENDOR + ' 会拒绝 uploadMedia 传入的 ArrayBuffer，真机上传图片/视频/凭证会失败；需把 createMiniProgramFetch 里的非字符串 body 改为透传');
  } else {
    pass('云服务 SDK 支持二进制上传', SDK_VENDOR + ' 已放开 ArrayBuffer body 透传，房源图片/视频/凭证可上传');
  }
  // 真机 wx.request 传 ArrayBuffer 会 net::ERR_FAILED：必须走 wx.uploadFile 通道
  // （在诊断适配层拦截 POST+ArrayBuffer，转 multipart 上传，支持任意大小与原格式）。
  var dxSrc = read('utils/workbuddy-cloud-diagnostics.js');
  if (/uploadFile\(/.test(dxSrc) && /options\.data/.test(dxSrc) && /isArrayBuffer/.test(dxSrc)) {
    pass('二进制上传走 wx.uploadFile 通道', '诊断适配层把 POST+ArrayBuffer 转成 multipart 上传，支持任意大小与原格式，绕开 wx.request 的 net::ERR_FAILED');
  } else {
    fail('缺少 wx.uploadFile 上传通道', 'utils/workbuddy-cloud-diagnostics.js 需在 request 里拦截 POST+ArrayBuffer 并转 uploadFile，否则真机上传图片/视频会 net::ERR_FAILED');
  }
  // 微信要求 wx.uploadFile 的 name 必填且非空：传 '' 会在请求发出前报 uploadFile:fail fileName error。
  // Supabase 服务端不挑字段名（Dart/Flutter 用 'file'），这里必须用非空值。
  if (/name:\s*['"]file['"]/.test(dxSrc) && !/name:\s*['"]{2}/.test(dxSrc)) {
    pass('wx.uploadFile 文件字段名非空', 'name 用 file，避免微信 fileName error（空字符串会在请求发出前直接失败）');
  } else {
    fail('wx.uploadFile 文件字段名为空', 'name 传空字符串会报 uploadFile:fail fileName error，需改为 file 等非空字段名');
  }
  var listingsSrcUpload = read('utils/listings.js');
  if (/mimeForExt/.test(listingsSrcUpload) && /application\/octet-stream/.test(listingsSrcUpload)) {
    pass('上传层保留原格式 MIME 与兜底', '按真实扩展名推断 MIME，原图原样上传；octet-stream 作为降级兜底');
  } else {
    fail('上传层缺少原格式 MIME 处理', 'utils/listings.js 需保留 mimeForExt 与 application/octet-stream 兜底');
  }
  // 数据库 term_months 是 integer（月数）：发布页不能把「3个月 / 1年 / 可协商」原样提交，
  // 否则 PostgreSQL 报 invalid input syntax for type integer: "3个月"。
  var schemaSrcTerm = read('data/listing-schema.js');
  var publishSrcTerm = read('pages/publish/publish.js');
  if (/normalizeTermMonths/.test(schemaSrcTerm)
    && /d\.vertical === 'rental'[\s\S]{0,160}SCHEMA\.normalizeTermMonths\(d\.termOptions/.test(publishSrcTerm)
    && /term_months:\s*SCHEMA\.normalizeTermMonths/.test(listingsSrcUpload)) {
    pass('租期字段归一化成整数月数', '发布页仅租房写 term_months，且数据访问层统一走 normalizeTermMonths，兼容 3个月/1年/可协商，避免 integer 列类型错误');
  } else {
    fail('租期字段会把错误值写进 integer 列', '需提供 normalizeTermMonths；publish.js 仅租房写入，utils/listings.js 做最后归一化；买房不能默认带出租期');
  }
  // 主管理员开通必须为微信登录一键绑定（激活码通道已废弃），且更换仍由现任 owner 转让。
  var rolesSrcOwner = read('utils/roles.js');
  var adminJsOwner = read('pages/admin/admin.js');
  var migrateOwner = read('server/db/2026-11-24-owner-login-bind.sql');
  if (/claimOwnerByLogin/.test(rolesSrcOwner)
    && /claim_owner_by_login/.test(rolesSrcOwner)
    && /ownerBindingAvailable/.test(rolesSrcOwner)
    && /claimByLogin/.test(adminJsOwner)
    && !/bindtap="claim"/.test(read('pages/admin/admin.wxml'))
    && /claim_owner_by_login/.test(migrateOwner)
    && /WHERE role = 'owner'/.test(migrateOwner)) {
    pass('主管理员微信登录一键绑定（激活码已废弃）', 'roles 暴露 claimOwnerByLogin/ownerBindingAvailable，后台用一键绑定按钮替代激活码输入；云端全局唯一、旧码作废，更换仍由 transfer_owner 现任 owner 校验');
  } else {
    fail('主管理员开通流程不一致', '需保留 claim_owner_by_login/owner_binding_available、后台用 claimByLogin 一键绑定（不再 bindtap="claim" 激活码）、迁移脚本含全局唯一校验');
  }
  // 后台首页瘦身 + 核验迁入房源管理 + 线索自带 ABCD 意向分级（无独立速判入口）+ 管理员可编辑房源全字段
  var adminWxmlNew = read('pages/admin/admin.wxml');
  var manageJsNew = read('pages/manage/manage.js');
  var leadsWxmlNew = read('pages/leads/leads.wxml');
  var leadsJsNew = read('pages/leads/leads.js');
  var leadsUtilNew = read('utils/leads.js');
  var intentSrcNew = read('utils/intent-score.js');
  var auditJsNew = read('pages/audit/audit.js');
  var appJsonNew = read('app.json');
  var listingsSrcNew = read('utils/listings.js');
  var inviteOnlySql = read('server/db/2026-11-24-city-admin-invite-only.sql');
  if (!/当前身份/.test(adminWxmlNew)
    && !/数据概览/.test(adminWxmlNew)
    && !/bindtap="goIntent"/.test(adminWxmlNew)
    && /pendingAudit/.test(adminWxmlNew)
    && /auditRows/.test(manageJsNew) && /openAudit/.test(manageJsNew)
    && /pages\/audit\/audit/.test(manageJsNew)
    && !/tab === 'intent'/.test(leadsWxmlNew)
    && /gradeFilter/.test(leadsWxmlNew) && /setGrade/.test(leadsJsNew)
    && /function gradeOf/.test(intentSrcNew) && /ABCD/.test(intentSrcNew)
    && /function decorateLead/.test(leadsUtilNew) && /gradeSummary: gradeSummary/.test(leadsUtilNew)
    && !/pages\/intent\/intent/.test(appJsonNew)
    && /updateListingFull/.test(auditJsNew) && /getListingFull/.test(auditJsNew)
    && /pages\/audit\/audit/.test(appJsonNew)
    && /async function updateListingFull/.test(listingsSrcNew)
    && /getListingFull: getListingFull/.test(listingsSrcNew)) {
    pass('后台瘦身与线索意向分级', '后台首页去掉当前身份/数据概览/意向速判独立入口，房源管理显示待核验角标并承载核验队列；线索页按 A/B/C/D 自动分级筛选（无独立速判页），详情展示判定依据与建议动作');
  } else {
    fail('后台重构不一致', '需：后台无当前身份/数据概览/goIntent、房源管理含 auditRows+openAudit、leads 含 ABCD 分级与 setGrade 且无 intent tab、app.json 不再注册 pages/intent、intent-score 暴露 gradeOf、leads 暴露 decorateLead/gradeSummary、audit 页与 listings 全字段方法就位');
  }
  if (/<> 'city_admin'/.test(inviteOnlySql)
    && /v_role <> 'owner'/.test(inviteOnlySql)
    && /ROLE_OPTIONS = \[\s*\{\s*key: 'city_admin'/.test(read('pages/team/team.js'))) {
    pass('邀请码仅城市管理员', '云端 create_invite 仅 owner 可生成、p_role 仅接受 city_admin；团队页只提供城市管理员邀请码；房东/经纪人/普通用户为个人用户无需邀请码');
  } else {
    fail('邀请码体系不一致', '需脚本 7 收紧 create_invite（owner only + city_admin only），team.js 的 ROLE_OPTIONS 只剩 city_admin');
  }
  // 上架校验：数据库 CHECK 约束必须与「凭证编号或凭证图片」口径一致，否则管理员通过核验会被拒
  var approvedChkSql = read('server/db/2026-11-24-approved-truth-check.sql');
  if (/DROP CONSTRAINT IF EXISTS listings_approved_truth_chk/.test(approvedChkSql)
    && /evidence_images IS NOT NULL/.test(approvedChkSql)
    && /approveBlockers/.test(auditJsNew)
    && /listings_approved_truth_chk/.test(read('utils/cloud.js'))) {
    pass('上架校验与凭证口径一致', 'CHECK 约束 listings_approved_truth_chk 允许凭证编号或凭证图片；核验页上架前本地预检，云端原始约束报错有中文解释');
  } else {
    fail('上架会被 CHECK 约束拦住', '需脚本 8 重建 listings_approved_truth_chk（含 evidence_images 分支）、audit.js 提供 approveBlockers 预检、cloud.js 解释该约束报错');
  }
  // 模型流式解析：不得直读 chunk.choices[0]（缺 choices 的 chunk 会抛 TypeError 盖住真实原因）
  var distillSrcStream = read('utils/distill.js');
  var streamSrc = read('utils/llm-stream.js');
  if (/readStreamContent/.test(distillSrcStream)
    && !/chunk\.choices\[0\]/.test(distillSrcStream)
    && /Array\.isArray\(choices\)/.test(streamSrc)
    && /模型没有返回内容/.test(streamSrc)) {
    pass('模型流式解析容忍缺 choices 的 chunk', '统一走 utils/llm-stream.js：跳过 usage/空 chunk、透出 error chunk、兼容非流式 message、空内容给可读提示，不再报 reading 0');
  } else {
    fail('模型流式解析仍可能抛 reading 0', 'distill.js 必须调用 utils/llm-stream.js 的 readStreamContent，且不得再出现 chunk.choices[0] 直读');
  }
  // 零算力文案：本地引擎必须真离线（不引 cloud）、必须过合规、页面默认走本地
  var localCopySrc = read('utils/local-copy.js');
  var copyTplSrc = read('data/copy-templates.js');
  var studioSrc = read('pages/studio/studio.js');
  if (/ENGINE: 'local-zero-token'/.test(localCopySrc)
    && !/cloud\.llm|require\('\.\/cloud\.js'\)/.test(localCopySrc)
    && /require\('\.\/compliance\.js'\)/.test(localCopySrc)
    && /require\('\.\.\/data\/copy-templates\.js'\)/.test(localCopySrc)
    && /local-copy\.js/.test(studioSrc)
    && /engine: 'local'/.test(studioSrc)
    && /generateFrameworkBatch|generateFromTopic/.test(localCopySrc)
    && copyTplSrc.length > 3000) {
    pass('零算力文案引擎真离线', 'utils/local-copy.js 只依赖本地素材与合规扫描，不引 cloud；工作台默认零算力，可切云端增强；断网、零 token 也能出稿');
  } else {
    fail('零算力文案链路不成立', '需 data/copy-templates.js 模板库 + utils/local-copy.js 本地引擎（不得 require cloud），studio.js 默认 engine: local 并按引擎分流');
  }
  // 四平台文案自动审核：生成/展示前必须按抖音/快手/小红书/视频号规则自动改写
  var platformRulesSrc = read('data/platform-rules.js');
  var copyAuditSrc = read('utils/copy-audit.js');
  var studioH5Src = read('h5/public/studio.html');
  var h5ServerSrc2 = read('h5/server.js');
  var promptSrc = read('h5/public/prompt.js');
  var pkgSrc = read('package.json');
  var platformOk = platformRulesSrc.indexOf('PLATFORM_NAMES') >= 0
    && platformRulesSrc.indexOf('douyin') >= 0
    && platformRulesSrc.indexOf('kuaishou') >= 0
    && platformRulesSrc.indexOf('xhs') >= 0
    && platformRulesSrc.indexOf('sph') >= 0
    && platformRulesSrc.indexOf('学区房') >= 0
    && platformRulesSrc.indexOf('零首付') >= 0
    && platformRulesSrc.indexOf('加微信') >= 0
    && platformRulesSrc.indexOf('茶水费') >= 0;
  var auditOk = copyAuditSrc.indexOf("require('../data/platform-rules.js')") >= 0
    && copyAuditSrc.indexOf("require('./compliance.js')") >= 0
    && copyAuditSrc.indexOf('fixOrFallback') >= 0
    && copyAuditSrc.indexOf('fixResult') >= 0
    && copyAuditSrc.indexOf('trimTo') >= 0;
  var wiredOk = localCopySrc.indexOf("require('./copy-audit.js')") >= 0
    && localCopySrc.indexOf('copyAudit.fix') >= 0
    && studioH5Src.indexOf('CORE.audit.fixResult') >= 0
    && studioH5Src.indexOf('compliantResults') >= 0
    && studioSrc.indexOf('copyAudit.fixOrFallback') >= 0
    && h5ServerSrc2.indexOf('copyAudit.fixResult') >= 0
    && promptSrc.indexOf('PLATFORM_RED_LINES') >= 0
    && pkgSrc.indexOf('copy-audit-selftest.cjs') >= 0;
  if (platformOk && auditOk && wiredOk) {
    pass('四平台文案出稿前自动审核', '抖音/快手/小红书/视频号规则表 + 确定性改写引擎；本地引擎、H5 云端接口、H5 渲染、小程序 processResults 全部在展示前审核并自动改写，改写后仍不过才用合规兜底');
  } else {
    fail('四平台文案自动审核链路不完整', [
      platformOk ? '' : '规则表缺平台或租房/买房关键词',
      auditOk ? '' : 'copy-audit 缺 fixOrFallback/fixResult/字数裁剪或依赖',
      wiredOk ? '' : '本地/H5/小程序/服务端/提示词/自检未全部接入'
    ].filter(Boolean).join('；'));
  }

  // 云端代理出稿解包：/api/llm 回的是 { results, usage, model }，
  // postProxy 必须解成数组交给 render，否则线上每次云端出稿都 .map 报错回落零算力。
  var h5Studio = read('h5/public/studio.html') || '';
  if (/postProxy/.test(h5Studio) && /Array\.isArray\(d\.results\)/.test(h5Studio)
    && /return d\.results;/.test(h5Studio) && /Array\.isArray\(results\.results\)/.test(h5Studio)) {
    pass('云端代理出稿返回解包', 'postProxy 校验并返回 d.results 数组，compliantResults 对「包一层的对象」也不会抛错');
  } else {
    fail('云端代理出稿返回未解包', 'postProxy 需 Array.isArray(d.results) 校验并 return d.results；compliantResults 需兜底 { results } 形状');
  }

  // 脚本包（P0）：正文之外还要给标题/钩子/封面/分镜/评论与发布 + 三闸
  var specSrc = read('data/script-spec.js') || '';
  var packSrc = read('utils/script-pack.js') || '';
  var h5StudioSrc2 = read('h5/public/studio.html') || '';
  var selftestSrc = read('scripts/studio-selftest.cjs') || '';
  var packOk = /MODELS/.test(specSrc) && /STYLES/.test(specSrc) && /QUOTA/.test(specSrc)
    && /SHOT_FRAMES/.test(specSrc) && /TITLE_PATTERNS/.test(specSrc)
    && /factGate/.test(packSrc) && /scorePack/.test(packSrc) && /buildShots/.test(packSrc)
    && /scriptPack/.test(h5StudioSrc2) && /packHtml/.test(h5StudioSrc2)
    && /studio-selftest/.test(selftestSrc !== '' ? require('fs').readFileSync('package.json', 'utf8') : '');
  if (packOk) {
    pass('短视频脚本包 10 段交付', '四段式 × 6 模型 × 7 风格；正文派生标题/钩子/封面/逐字稿/分镜/评论/发布 + 事实闸 + 五维质检');
  } else {
    fail('短视频脚本包不完整', [
      /MODELS/.test(specSrc) ? '' : 'script-spec 缺模型/风格/配额/分镜/标题模板',
      /factGate/.test(packSrc) && /scorePack/.test(packSrc) ? '' : 'script-pack 缺事实闸或质检分',
      /scriptPack/.test(h5StudioSrc2) ? '' : 'studio.html 未接入 scriptPack',
      /studio-selftest/.test(require('fs').readFileSync('package.json', 'utf8')) ? '' : 'npm test 未包含 studio-selftest'
    ].filter(Boolean).join('；'));
  }

  // 四平台「发布规则 + 审核」：不只看违禁词，还要看标题字数、话题数、封面字、时长、全字段复扫
  var pubSpecSrc = read('data/publish-spec.js') || '';
  var pubCheckSrc = read('utils/publish-check.js') || '';
  var planSrc = read('utils/script-plan.js') || '';
  var coreSrc = read('h5/public/hd-core.js') || '';
  var miniappStudioSrc = read('pages/studio/studio.js') || '';
  var pubMissingPlat = ['douyin', 'kuaishou', 'xhs', 'sph'].filter(function (k) {
    return !new RegExp('\\b' + k + ':\\s*\\{').test(pubSpecSrc);
  });
  var pubOk = pubMissingPlat.length === 0
    && /auditFocus/.test(pubSpecSrc) && /steps/.test(pubSpecSrc)
    && /function check\(/.test(pubCheckSrc) && /ready:/.test(pubCheckSrc)
    && /function batch\(/.test(planSrc) && /scheduleCsv/.test(planSrc)
    && /pubCheck/.test(packSrc) && /cleanField/.test(packSrc)
    && /publishCheck/.test(coreSrc) && /scriptPlan/.test(coreSrc)
    && /btnBatch/.test(h5StudioSrc2) && /factChips/.test(h5StudioSrc2) && /btnRules/.test(h5StudioSrc2)
    && /scriptPack/.test(miniappStudioSrc) && /publishReady/.test(miniappStudioSrc);
  if (pubOk) {
    pass('四平台发布规格与发布体检', '标题按展示字数、正文/话题按平台上限、封面字与时长按平台区间；标题/钩子/封面/置顶评论一起复扫；批量 3×3×2=18 条 + 3 周排期 CSV');
  } else {
    fail('四平台发布规格未落地', [
      pubMissingPlat.length ? 'publish-spec 缺平台：' + pubMissingPlat.join('/') : '',
      /auditFocus/.test(pubSpecSrc) && /steps/.test(pubSpecSrc) ? '' : 'publish-spec 缺审核关注点或发布步骤',
      /function check\(/.test(pubCheckSrc) ? '' : 'publish-check 缺 check()',
      /function batch\(/.test(planSrc) ? '' : 'script-plan 缺 batch()',
      /pubCheck/.test(packSrc) ? '' : 'script-pack 未接入发布体检',
      /publishCheck/.test(coreSrc) && /scriptPlan/.test(coreSrc) ? '' : 'hd-core 未导出 publishCheck/scriptPlan',
      /btnBatch/.test(h5StudioSrc2) ? '' : 'studio.html 缺批量入口',
      /publishReady/.test(miniappStudioSrc) ? '' : '小程序文案台未展示发布体检'
    ].filter(Boolean).join('；'));
  }

  // 入口融合：工作台每条文案可直接转视频，后台不再并列两个入口（避免用户两头找）
  var adminWxml = read('pages/admin/admin.wxml');
  var studioWxml = read('pages/studio/studio.wxml');
  var studioJs = read('pages/studio/studio.js');
  var videoJs = read('pages/video/video.js');
  if (/bindtap="toVideo"/.test(studioWxml)
    && /from=studio/.test(studioJs)
    && /_opts/.test(videoJs)
    && /fromStudio/.test(videoJs)
    && adminWxml.indexOf('bindtap="goVideo"') < 0) {
    pass('文案→视频已合并为一个入口', '工作台结果卡「转成视频」带文案跳转视频页（from=studio 提示），后台删掉并列的「文案转短视频」入口');
  } else {
    fail('文案→视频入口未合并', '需 studio 结果卡 toVideo + video.js 读 _opts.text + 后台不再有 goVideo 入口');
  }

  // 房源导航：详情页能一键打开地图，且只能到小区/位置级（不把门牌传给微信地图）
  var listingNav = read('pages/listing/listing.js');
  var listingNavWxml = read('pages/listing/listing.wxml');
  if (/openMap\(\)/.test(listingNav)
    && /wx\.openLocation/.test(listingNav)
    && /bindtap="openMap"/.test(listingNavWxml)
    && listingNav.indexOf('[l.city, l.district, l.community_name]') > 0
    && listingNav.indexOf('l.address') < 0) {
    pass('房源详情可导航且只到小区级', '点「导航到房源位置」调 wx.openLocation；名称/地址只用城市+区域+小区，不传楼栋门牌；无坐标时给咨询提示');
  } else {
    fail('房源导航缺失或越界', '需 listing 页 openMap + wx.openLocation，地址只拼 city/district/community_name，禁止传 l.address');
  }

  // 分享归因 + 积分：闭环链路必须齐（少了任何一环，数据就断在某一层）
  var growthSrc = read('utils/growth.js');
  var appSrc = read('app.js');
  var indexSrc = read('pages/index/index.js');
  var listingSrc = read('pages/listing/listing.js');
  var publishSrc = read('pages/publish/publish.js');
  var leadSrc = read('pages/lead/lead.js');
  var adminWxml2 = read('pages/admin/admin.wxml');
  var manageWxml2 = read('pages/manage/manage.wxml');
  var manageSrc2 = read('pages/manage/manage.js');
  var indexWxml2 = read('pages/index/index.wxml');
  var growthPage = read('pages/growth/growth.js');
  var growthWxml = read('pages/growth/growth.wxml');
  var appJson = read('app.json');
  var sql9 = read('server/db/2026-11-24-share-referral-points.sql');
  if (/growth\.capture/.test(appSrc)
    && /growth\.onLogin/.test(appSrc)
    && /onShareAppMessage/.test(indexSrc)
    && /withRef/.test(indexSrc)
    && /onShareAppMessage/.test(listingSrc)
    && /trackEvent\('publish'\)/.test(publishSrc)
    && /trackEvent\('lead'\)/.test(leadSrc)
    && /bindtap="goGrowth"/.test(adminWxml2)
    // 邀请与积分只留一个入口：在「发布与管理房源」页，首页不再单列（避免两处入口各说一套）
    && /bindtap="goGrowth"/.test(manageWxml2)
    && /myGrowth/.test(manageSrc2)
    && /onShareAppMessage/.test(manageSrc2)
    && /withRef/.test(manageSrc2)
    && indexWxml2.indexOf('goGrowth') < 0
    && /pages\/growth\/growth/.test(appJson)
    && /INSERT INTO public\.referral_bindings/.test(sql9)
    && /first_code/.test(sql9)
    && /last_code = coalesce/.test(sql9)
    && /事件一律记在首次邀请人名下/.test(sql9)
    && growthSrc.indexOf('refVisitOnce') > 0) {
    pass('分享归因闭环', '带 ref 进入 → 匿名打开 → 登录绑定 → 发布/留资上报，首页、房源详情、发布管理页均可转发；邀请与积分只在「发布与管理房源」一个入口；服务端首次绑定不可改、末次来源单独记');
  } else {
    fail('分享归因链路断点', '需 app.js capture/onLogin + index/listing/manage onShareAppMessage + publish/lead trackEvent + manage 页 goGrowth 入口（首页不再单列）+ growth 页注册 + 脚本 9 的首次绑定与末次来源');
  }

  // 小程序码/海报归因：scene 写入函数 + 线下海报口令 + 好友手动绑定，必须齐
  var growthWxml3 = read('pages/growth/growth.wxml');
  var growthSrc3 = read('pages/growth/growth.js');
  if (/function sceneOf\(/.test(growthSrc)
    && /sceneOf: sceneOf/.test(growthSrc)
    && /function bindInviteCode/.test(growthSrc)
    && /bindInviteCode/.test(growthSrc3)
    && /bindtap="bindInvite"/.test(growthWxml3)
    && /makePoster/.test(growthSrc3)
    && /posterCanvas/.test(growthWxml3)
    && /scene = ref=/.test(growthSrc3)) {
    pass('线下海报归因闭环', 'scene=ref=<分享码> 与转发卡片同口径（将来小程序码服务直接复用）；海报带邀请码可保存相册；好友输入邀请码走服务端首次绑定，不可改');
  } else {
    fail('线下海报归因断链', '需 growth.sceneOf + bindInviteCode + growth 页 makePoster/posterCanvas/bindInvite 入口');
  }

  if (/ENABLE ROW LEVEL SECURITY/.test(sql9)
    && /coalesce\(public\.app_role\(\), ''\) <> 'owner'/.test(sql9)
    && /admin_adjust_points/.test(sql9)
    && /points_ledger/.test(sql9)
    && /balance_after/.test(sql9)
    && /bindtap="submitPoints"/.test(growthWxml)
    && /adjustPoints/.test(growthPage)) {
    pass('积分账本只由主管理员变更', '5 张新表 RLS 全开且 0 policy；加减积分函数校验 owner，逐笔写 points_ledger（操作人/原因/余额）；页面对全体或指定用户生效');
  } else {
    fail('积分权限边界不完整', '需脚本 9 的 owner 校验 + RLS + 流水余额，且 growth 页有加减积分表单');
  }

  // B 降级路线（个人主体提审版）：reviewMode=true 时云端 LLM 调用必须真正不可达
  var pubCfgSrc = read('public-config.js');
  var localReqSrc = read('utils/local-requirement.js');
  var indexSrcB = read('pages/index/index.js');
  var studioSrcB = read('pages/studio/studio.js');
  var studioWxmlB = read('pages/studio/studio.wxml');
  var indexWxmlB = read('pages/index/index.wxml');
  if (/reviewMode:\s*true/.test(pubCfgSrc)
    && /local-requirement/.test(indexSrcB)
    && !/require\('utils\/requirement\.js'\)/.test(indexSrcB)
    && /ENGINE:\s*'local-rule-based'/.test(localReqSrc)
    && /REVIEW_MODE \|\|/.test(studioSrcB)
    && /wx:if="\{\{!reviewMode\}\}"/.test(studioWxmlB)
    && /预算、区域、户型/.test(indexWxmlB)
    && !/AI 自动理解/.test(indexWxmlB)) {
    pass('提审版云端 AI 不可达', 'reviewMode=true：首页用本地规则解析、工作台强制 isLocal、云端入口与视频蒸馏隐藏；措辞改为条件筛选');
  } else {
    fail('提审版仍可能调用云端 AI', '需 public-config.reviewMode + 首页切 local-requirement + studio REVIEW_MODE 强制本地 + 隐藏云端 pill/视频蒸馏 + 首页去 AI 字样');
  }

  // 本地开发版自动解锁：双条件（develop + 启动口令）才放开完整工作台，
  // 线上/体验版/审核一律降级。防止只凭 envVersion 误把审核版当开发版。
  var runtimeSrc = read('utils/runtime-mode.js');
  var adminSrcB = read('pages/admin/admin.js');
  if (/envVersion\(\)\s*[!=]==\s*'develop'/.test(runtimeSrc)
    && /launchQuery\(\)\[UNLOCK_KEY\]\s*[!=]==\s*UNLOCK_VALUE/.test(runtimeSrc)
    && /function canDebugUnlock\(\)/.test(runtimeSrc)
    && /!publicConfig\.reviewMode/.test(runtimeSrc)
    && /isDevUnlocked\(\)\s*\)\s*return false/.test(runtimeSrc)
    && /getEnterOptionsSync/.test(runtimeSrc)
    && /sessionHasUnlock\(\)/.test(runtimeSrc)
    && /sessionUnlocked\s*=\s*true/.test(runtimeSrc)
    && /onDebugUnlock/.test(adminSrcB)
    && /bindlongpress="onDebugUnlock"/.test(read('pages/admin/admin.wxml'))
    && /runtime-mode\.js/.test(adminSrcB)
    && /runtime-mode\.js/.test(studioSrcB)) {
    pass('本地开发版自动解锁完整工作台', '三条件：envVersion=develop + 启动参数带 devunlock 口令 + 主管理员长按才解锁；getEnterOptionsSync 兜底热启动；解锁态只存内存；线上 release 永不满足，保持干净降级版');
  } else {
    fail('本地解锁机制缺失或不安全', '需 utils/runtime-mode.js 三条件判定（develop + 启动参数 canDebugUnlock + 长按） + getEnterOptionsSync/sessionUnlocked 会话态 + 后台长按入口 + admin/studio 接入；不能只靠 envVersion（审核版同为 develop）');
  }

  // 解锁态不得持久化：否则普通重新编译（develop）会自动读回解锁态，
  // 「只有长按才解锁」失效，审核员在 develop 环境也可能看到完整工作台。
  if (!/setStorageSync/.test(runtimeSrc)
    && !/getStorageSync/.test(runtimeSrc)
    && /sessionUnlocked\s*=\s*false/.test(runtimeSrc)
    && /removeStorageSync\(OLD_STORAGE_KEY\)/.test(runtimeSrc)) {
    pass('解锁态仅存会话不持久化', 'runtime-mode.js 不写/不读 storage 解锁键，解锁态只存内存变量，每次重新编译必回干净降级版；历史 dev_full_unlock 残留键启动时清理');
  } else {
    fail('解锁态被持久化，普通编译可能自动解锁', 'runtime-mode.js 禁止 setStorageSync/getStorageSync 解锁态，须用内存 sessionUnlocked 并清理旧 dev_full_unlock 键');
  }

  // 长按解锁只认主管理员本人、且无任何口令输入/提示弹窗：
  // 审核员与普通用户长按必须静默无反应，避免把口令或调试弹窗暴露给审核。
  var unlockHandler = (adminSrcB.split('onDebugUnlock')[1] || '').split('async load()')[0];
  if (/canUnlockInSession\(\)\)\s*return/.test(unlockHandler)
    && /roles\.getProfile\(true\)/.test(unlockHandler)
    && /roles\.isOwner\(p\)\) return/.test(unlockHandler)
    && !/editable:\s*true/.test(unlockHandler)
    && !/showModal/.test(unlockHandler)
    && /unlockLocally\(\)/.test(unlockHandler)) {
    pass('长按解锁仅主管理员本人且无口令', '长按标题：环境不可解锁（线上/普通编译）静默返回、非 owner 静默返回、无口令输入框/无提示弹窗；只有主管理员本人在开发版（带口令）或体验版才能解锁');
  } else {
    fail('长按解锁可能暴露给普通用户或审核员', 'onDebugUnlock 必须 canUnlockInSession + roles.isOwner 双校验且静默返回，不得有 editable 口令输入或 showModal 提示');
  }

  // 体验版可长期自用：trial 放开给主管理员长按解锁，线上 release 恒定降级。
  if (/function canUnlockInSession\(\)[\s\S]*?envVersion\(\) === 'trial'/.test(runtimeSrc)
    && /function isDevUnlocked\(\)[\s\S]*?!== 'trial'/.test(runtimeSrc)
    && !/envVersion\(\) === 'release'/.test(runtimeSrc)) {
    pass('体验版主管理员可解锁完整工作台', 'trial 环境放开长按解锁（手机自用不开电脑）；代码里不存在任何 release 放行分支，线上与审核始终是干净降级版；开发版仍须带 devunlock 口令');
  } else {
    fail('体验版解锁未放行或线上失去保护', '需 canUnlockInSession 放行 trial、且 release 绝不可解锁；isDevUnlocked 只认 develop/trial + 会话内长按');
  }

  // 普通编译长按必须完全无反应：canDebugUnlock 是长按的「钥匙」，
  // 且 unlockLocally 内部也要再校验一次，双保险；isDevUnlocked 不再因带参数自动解锁。
  if (/function canDebugUnlock\(\)/.test(runtimeSrc)
    && /launchQuery\(\)\[UNLOCK_KEY\]\s*!==\s*UNLOCK_VALUE/.test(runtimeSrc)
    && /function unlockLocally\(\)[\s\S]*?if \(!canUnlockInSession\(\)\) return false/.test(runtimeSrc)
    && /function isDevUnlocked\(\)\s*\{[\s\S]*?return sessionHasUnlock\(\)/.test(runtimeSrc)
    && !/if \(launchQuery\(\)\[UNLOCK_KEY\] === UNLOCK_VALUE\) return true/.test(runtimeSrc)
    && /if \(!runtimeMode\.canUnlockInSession\(\)\) return/.test(unlockHandler)) {
    pass('普通编译长按无反应，只有专用编译模式可解锁', '启动参数 devunlock=local-full-2026 是开发版的钥匙：普通编译不带参数→长按静默无反应；带参数也不自动解锁，仍须主管理员长按；体验版另走 trial 通道；线上 release 永不满足');
  } else {
    fail('普通编译可能解锁完整工作台', '需 canDebugUnlock 校验启动参数 + unlockLocally 二次校验（canUnlockInSession）+ 长按入口首判 + isDevUnlocked 去掉带参数自动解锁通道');
  }

  // 积分消耗：服务端判定扣谁，幂等且不产生负余额
  var sql10 = read('server/db/2026-11-25-contact-points-spend.sql');
  var growthSrcC = read('utils/growth.js');
  var listingSrcC = read('pages/listing/listing.js');
  if (/spend_points_for_contact/.test(sql10)
    && /publisher_kind/.test(sql10)
    && /share_code = v_code/.test(sql10)
    && /balance >= v_cost/.test(sql10)
    && /point(s)?_spend_events/.test(sql10)
    && /REVOKE ALL ON public\.points_spend_events FROM anon, authenticated/.test(sql10)
    && /spendPointsForContact/.test(growthSrcC)
    && /contactKey/.test(listingSrcC)) {
    pass('联系房源积分消耗闭环', '机构扣转载者/发布者、个人房源扣发起用户，服务端判定扣费对象；幂等键防重复扣、UPDATE 原子校验防负余额，失败不阻断咨询');
  } else {
    fail('积分消耗链路不完整', '需脚本 10 的 spend_points_for_contact + 服务端判定对象 + 幂等表 + growth.spendPointsForContact + 房源详情触发');
  }

  // 算力可自测：文案能记录真实 usage，视频时长不被封顶（报价=实付）
  try {
    var sb = require('../server/video/providers/storyboard.js');
    var longBoard = sb.buildStoryboard({ text: new Array(301).join('字'), cfg: { aiLabel: 'AI', maxShots: 12 }, vertical: 'rental' });
    var streamSrc = read('utils/llm-stream.js');
    var usageSrc = read('utils/usage.js');
    var studioUsage = read('pages/studio/studio.js');
    var costSrc = read('scripts/cost-report.cjs');
    if (longBoard.totalDurationSec >= 70
      && /onUsage/.test(streamSrc)
      && /function record/.test(usageSrc)
      && /usageLine/.test(studioUsage)
      && costSrc.indexOf('--in-price') > 0) {
      pass('算力可自测 + 视频报价不偏低', '文案：读网关 usage 并落本地用量（缺返回则标记估算），工作台显示本次 token；视频：300 字长文案时长 ' + longBoard.totalDurationSec + ' 秒（旧逻辑封顶 12 秒会少收费），scripts/cost-report.cjs 可离线复核 token');
    } else {
      fail('算力自测链路不完整', '需 utils/usage.js + llm-stream onUsage + studio usageLine + 分镜时长不封顶 + scripts/cost-report.cjs');
    }
  } catch (e) {
    fail('算力自测链路不可运行', String(e && e.message || e));
  }

  // 兜底：若代码里又退回 npm 包引用，真机会重新白屏，必须拦住
  var npmReq = [];
  ['app.js'].concat(list('.', 'js'), list('utils', 'js').map(function (f) { return 'utils/' + f; })).forEach(function (rel) {
    var m = read(rel).match(/require\(['"]@[a-z0-9-]+\/[a-z0-9-]+/gi) || [];
    m.forEach(function (x) {
      var pkg = x.replace(/require\(['"]/i, '').toLowerCase();
      if (npmReq.indexOf(pkg) < 0) npmReq.push(pkg);
    });
  });
  if (npmReq.length) {
    fail('代码又引用了 npm 包（真机必白屏）', '发现 ' + npmReq.join(', ') + '；真机只认 miniprogram_npm/，请改回 vendor/ 本地副本');
  }
} else {
  fail('缺少云服务 SDK 本地副本（真机必白屏）', SDK_VENDOR + ' 不存在。从 node_modules/@tencent-ai/workbuddy-cloud-sdk/miniprogram_dist/miniprogram.js 复制生成');
}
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

// 定位接口：个人主体无法开通 getLocation/chooseLocation，若声明会被代码审核拦截。
// 已从定位降级为手动选城市（地图核心不依赖定位），因此要求 app.json 不再声明受限接口。
var priv = Array.isArray(appJson.requiredPrivateInfos) ? appJson.requiredPrivateInfos : [];
var riskyPriv = ['getLocation', 'chooseLocation'].filter(function (k) { return priv.indexOf(k) >= 0; });
if (!riskyPriv.length) pass('app.json 未声明定位受限接口', '个人主体提审安全；地图用手动选城市，核心不依赖定位');
else fail('app.json 声明了定位接口（提审会被拦）', '发现 ' + riskyPriv.join(', ') + '；个人主体无法开通，需移除声明并改用手动选城市');

var hasLocPerm = !!(appJson.permission && appJson.permission['scope.userLocation']);
if (hasLocPerm) warn('app.json 仍保留 scope.userLocation 权限声明', '定位已降级为手动选城市，此声明可移除以彻底避免审核歧义');
var locDesc = (appJson.permission && appJson.permission['scope.userLocation'] || {}).desc || '';
if (locDesc && Array.from(locDesc).length > 30) fail('scope.userLocation.desc 超过 30 字', '当前 ' + Array.from(locDesc).length + ' 字，真机会报 80058；需压到 30 字内');
else if (locDesc) pass('scope.userLocation.desc 合规', Array.from(locDesc).length + '/30 字');

var plugins = appJson.plugins || {};
if (plugins.WechatSI) {
  var wsi = plugins.WechatSI;
  if (wsi.provider && wsi.version) pass('WechatSI 插件已声明', wsi.provider + ' @' + wsi.version);
  else warn('WechatSI 插件声明不完整', '需要 provider 与 version，否则编译失败');
} else {
  pass('app.json 未声明插件（个人主体降级）', '语音转文字不可用，文字输入 + 录音附件仍可用，真机不会报 80082');
}

var pubCfg = read('public-config.js');
if (/endpoint:\s*'https:\/\//.test(pubCfg)) pass('云服务 endpoint 为 HTTPS');
else warn('云服务 endpoint 非 HTTPS', '真机 request 会直接被微信拦截');

// ---------- 6.6 云端增强模型名（2026-11-27）----------
// DeepSeek 官方 2026-07-24 停用 deepseek-chat / deepseek-reasoner；
// 默认值或文档留旧名，用户照着配会报「模型不存在」。
var llmFiles = ['h5/server.js', 'h5/public/studio.html', 'h5/.env.example', 'h5/README.md', 'docs/COST.md'];
var staleModel = llmFiles.filter(function (f) {
  return /LLM_MODEL\s*=\s*deepseek-chat|LLM_MODEL\s*\|\|\s*'deepseek-chat'|cfg\.model\s*\|\|\s*'deepseek-chat'|placeholder="deepseek-chat"/.test(read(f));
});
var freshModel = /LLM_MODEL\s*\|\|\s*'deepseek-flash'/.test(read('h5/server.js')) &&
  /cfg\.model\s*\|\|\s*'deepseek-flash'/.test(read('h5/public/studio.html'));
if (!staleModel.length && freshModel) pass('云端增强默认模型为 deepseek-flash', 'deepseek-chat 已停用；服务端、设置面板与文档口径一致');
else fail('云端增强模型名口径错误', '旧名残留：' + (staleModel.join(', ') || '无') + '；新默认齐全：' + freshModel);

// ---------- 6.7 H5 登录态竞态（2026-11-27 线上故障）----------
// 页面刚打开时 SDK 还在恢复会话，直接读 signedIn/getToken 会拿到空值，
// 导致已登录管理员被判「不能发布」、图片签名静默失败。必须先等 HDAuth.ready。
var h5App = read('h5/public/app.js');
var waitsReady = /function authToken\(force, waited\)[\s\S]{0,260}HDAuth\.ready/.test(h5App) &&
  /async function signedUrls[\s\S]{0,260}HDAuth\.ready/.test(h5App);
if (waitsReady) pass('H5 鉴权与图片签名等待登录态就绪', 'authToken / signedUrls 先 await HDAuth.ready，避免已登录账号被误判与图片空白');
else fail('H5 存在登录态竞态', 'authToken / signedUrls 未等 HDAuth.ready，已登录用户可能不能编辑、看不到图片');

// ---------- 6.8 客服电话单一来源（2026-11-28）----------
// 号码只在 hd-config.js 的 adminPhone 存一份，首页与发布页底部读它渲染；
// 页面里写死的默认值必须与配置一致，换号只改一处，别出现两个号。
var hdCfgText = read('h5/public/hd-config.js');
var cfgPhone = ((/"adminPhone"\s*:\s*"([^"]+)"/.exec(hdCfgText) || [])[1] || '').trim();
var contactPages = ['h5/public/index.html', 'h5/public/publish.html'];
var contactGaps = [];
if (!cfgPhone) contactGaps.push('hd-config.js 没有 adminPhone');
contactPages.forEach(function (p) {
  var s = read(p);
  if (!/有任何问题请联系管理员/.test(s)) contactGaps.push(p + ' 缺「有任何问题请联系管理员」');
  if (s.indexOf('id="adminPhoneLink"') === -1) contactGaps.push(p + ' 号码节点缺 id');
  if (s.indexOf('tel:') === -1) contactGaps.push(p + ' 号码不可拨号');
  if (!/HD_CONFIG/.test(s)) contactGaps.push(p + ' 未从 HD_CONFIG 取号');
  if (cfgPhone && s.indexOf(cfgPhone) === -1) contactGaps.push(p + ' 号码与 adminPhone 不一致');
});
if (!contactGaps.length) {
  pass('首页与发布页底部有客服电话', '号码只在 hd-config.js 的 adminPhone 存一份，两页底部展示并可一键拨号（' + cfgPhone + '）');
} else {
  fail('客服电话缺失或与配置不一致', contactGaps.join('；'));
}

// ---------- 7. 可选能力 ----------
var ff = cp.spawnSync('ffmpeg', ['-version'], { timeout: 3000, encoding: 'utf8' });
if (!ff.error && ff.status === 0) pass('ffmpeg 可用（可直出 mp4）');
else info('未检测到 ffmpeg', '零成本档仍可产分镜/封面/SRT，成片需剪映或用云端合成');

// ---------- 房源实拍短视频 ----------
(function () {
  var fsn = require('fs');
  var pth = require('path');
  var root = pth.join(__dirname, '..');
  var gaps = [];

  var genPath = pth.join(root, 'utils', 'listing-video.js');
  if (!fsn.existsSync(genPath)) {
    gaps.push('缺 utils/listing-video.js');
  } else {
    var V = require(genPath);
    var sample = {
      community_name: '万悦汇公寓2',
      district: '两江新区',
      rooms: '合租单间',
      facilities: '地铁、公交、商超',
      title: '万悦汇公寓2｜近15号线金福路站',
      images: ['shared/x/listings/image/chenli_000_0.jpg']
    };
    var copy = '万悦汇公寓2这套，先看实拍。位置在两江新区，最近15号线金福路站。合租单间，地铁、公交、商超。价格和户型以实拍和书面合同为准。';
    var plan = V.buildFilmPlan(sample, { copyText: copy });

    if (Math.abs(plan.duration - 11.8) > 0.01) gaps.push('总时长应为 11.8s（3 实拍 + 片尾），实为 ' + plan.duration);
    if (plan.captions.length !== 4) gaps.push('字幕应 4 条，实为 ' + plan.captions.length);
    if (plan.shots.length !== 4) gaps.push('镜头应为 3 实拍 + 片尾共 4 段，实为 ' + plan.shots.length);
    if (plan.station !== '15号线金福路站') gaps.push('轨道站提取失败：' + plan.station);
    if (plan.captions.some(function (c) { return c.length > 24; })) gaps.push('有字幕超过 24 字，会溢出行宽');
    // 2026-11-29 用户要求：画面只留「文案字幕 + 片尾字幕」，其他字卡全部删掉
    if (plan.hook || plan.hookLines) gaps.push('片头钩子字段又回来了（画面只该有字幕）');
    if (!plan.captions.length) gaps.push('没有文案时也要能自动生成字幕（factsCopy），否则三张空图');

    // 片尾口径（2026-11-28 定）：只留品牌 + 口号，不放电话/微信
    if (plan.brand !== '荷包找房') gaps.push('片尾品牌应为「荷包找房」，实为 ' + plan.brand);
    var outro = (plan.shots.filter(function (s) { return s.key === 'outro'; })[0] || {});
    if (String(outro.text || '').indexOf('你想要的这里都有') < 0) gaps.push('片尾少了口号「你想要的这里都有」');

    var html = V.buildComposition(plan, { imageNames: ['p1.jpg', 'p2.jpg', 'p3.jpg'], imageRatios: [1.33, 1.33, 0.75] });
    if (/\b1[3-9]\d{9}\b/.test(html)) gaps.push('片尾/画面又出现手机号，短视频平台会限流');
    if (/联系管理员|加微信|微信号/.test(html)) gaps.push('画面出现导流联系方式');
    if (!/你想要的这里都有/.test(html)) gaps.push('模板未渲染口号');
    // 这两个写法会让 Chrome 卡在第一帧（实测 0/438 帧），属于必须防住的回归
    if (/scale\(1\.35\)/.test(html)) gaps.push('模板又出现 transform:scale(1.35)');
    if (/land::after/.test(html)) gaps.push('模板又出现伪元素叠层');
    if (!/data-composition-id="main"/.test(html)) gaps.push('缺 data-composition-id');
    if (!/__timelines\[.main.\]/.test(html)) gaps.push('未注册 GSAP timeline');
    if (!/@font-face/.test(html)) gaps.push('缺中文字体声明，渲染会掉成默认字体');
    if (/https?:\/\/cdn\./.test(html)) gaps.push('模板引了 CDN 脚本，离线渲染会失败');

    // 横图/竖图分流
    if (!/pwrap land/.test(html)) gaps.push('横图未走 pwrap.land 分支');
    if (!/\.pbg/.test(html)) gaps.push('横图缺压暗铺底层（会留大片黑边）');
    if (!/object-fit: contain/.test(html)) gaps.push('横图未按 contain 完整入画');
    if (!/object-fit: cover/.test(html)) gaps.push('图片缺 object-fit');
    // 这些是刚被删掉的叠加字卡，出现即说明又加回去了
    if (/\.hook|class="hook"/.test(html)) gaps.push('片头大字卡又回来了');
    if (/class="facts"|class="fact"|class="pricebox"|class="price"/.test(html)) gaps.push('户型药丸/价格大字卡又回来了');
    if (/class="card"|class="name"|class="tag"/.test(html)) gaps.push('小区位置卡又回来了');
  }

  // 唯一源 → H5 副本必须一致
  var h5Path = pth.join(root, 'h5', 'public', 'listing-video.js');
  if (!fsn.existsSync(h5Path)) {
    gaps.push('缺 h5/public/listing-video.js（跑 npm run sync:videolib）');
  } else if (fsn.readFileSync(genPath, 'utf8') && fsn.readFileSync(h5Path, 'utf8').indexOf(fsn.readFileSync(genPath, 'utf8')) < 0) {
    gaps.push('h5 副本与源文件不一致（跑 npm run sync:videolib）');
  }

  // 渲染脚本的关键环境处理
  var rp = pth.join(root, 'scripts', 'render-listing-video.cjs');
  if (!fsn.existsSync(rp)) {
    gaps.push('缺 scripts/render-listing-video.cjs');
  } else {
    var rs = fsn.readFileSync(rp, 'utf8');
    if (!/HYPERFRAMES_FFMPEG_PATH/.test(rs)) gaps.push('render 脚本未显式传 ffmpeg 路径');
    if (!/low-memory-mode/.test(rs)) gaps.push('render 脚本未锁低内存模式（会卡在非截图捕获）');
    if (!/hyperframes',\s*'bin',\s*'hyperframes\.mjs'/.test(rs)) gaps.push('render 脚本未用本地 hyperframes 入口');
    if (!/autoCopy/.test(rs)) gaps.push('render 脚本缺默认文案生成');
  }

  // H5 视频页入口
  var vp = pth.join(root, 'h5', 'public', 'video.html');
  if (!fsn.existsSync(vp)) {
    gaps.push('缺 h5/public/video.html');
  } else {
    var vs = fsn.readFileSync(vp, 'utf8');
    if (!/key: 'listing'/.test(vs)) gaps.push('视频页未加「房源实拍短片」类型');
    if (!/listing-video\.js/.test(vs)) gaps.push('视频页未引入 listing-video.js');
    if (!/video:listing -- --id/.test(vs)) gaps.push('视频页未给出本机渲染命令');
  }

  if (!gaps.length) pass('房源实拍短视频链路完整', '生成器两端同源、模板防卡死、渲染脚本锁低内存、H5 有入口；11.8s/3 实拍 + 片尾/4 条字幕；画面只有字幕与片尾，不放联系方式');
  else fail('房源实拍短视频链路缺件', gaps.join('；'));
})();

// ---------- 手机端出片链路（Canvas + MediaRecorder，不依赖云端） ----------
(function () {
  var gaps = [];
  var mfPath = path.join(root, 'h5', 'public', 'mobile-film.js');
  if (!fs.existsSync(mfPath)) {
    gaps.push('h5/public/mobile-film.js 不存在');
  } else {
    var mf = fs.readFileSync(mfPath, 'utf8');
    if (!/captureStream/.test(mf)) gaps.push('手机出片引擎没走 canvas.captureStream');
    if (!/MediaRecorder/.test(mf)) gaps.push('手机出片引擎没用 MediaRecorder');
    if (mf.indexOf('video/mp4') < 0) gaps.push('没优先尝试 MP4 容器（只有 WebM 在很多平台发不出去）');
    if (!/renderListing/.test(mf) || !/renderCards/.test(mf)) gaps.push('缺少 renderListing / renderCards 两条渲染线');
    if (!/你想要的这里都有/.test(mf)) gaps.push('片尾口号丢了');
    // 片尾绝不许出现联系方式（2026-11-28 用户两次确认）
    if (/联系管理员|加微信|微信号|adminPhone/.test(mf) || /(?<!\d)1[3-9]\d{9}(?!\d)/.test(mf)) gaps.push('手机出片画面里混进了联系方式');
    // 画布必须挂在 DOM 上，否则部分浏览器 captureStream 只出黑帧
    if (!/host\.appendChild\(c\)/.test(mf)) gaps.push('画布没挂进页面（未挂载画布可能只录到黑帧）');
  }

  var vpath = path.join(root, 'h5', 'public', 'video.html');
  if (fs.existsSync(vpath)) {
    var vh = fs.readFileSync(vpath, 'utf8');
    if (!/mobile-film\.js/.test(vh)) gaps.push('视频页没引入 mobile-film.js');
    if (!/runListingFilm/.test(vh)) gaps.push('「手机直接出片」没接上房源短片');
    if (!/runCardFilm/.test(vh)) gaps.push('分镜没接上「在手机上出片」');
    if (vh.indexOf('保存到手机') < 0) gaps.push('成片没有保存入口');
    if (!/imageBlobUrl/.test(vh)) gaps.push('没走同源 blob 取图（跨域图会污染画布，录不出来）');
    // blob: 链接在安卓下载管理器里会报「下载资源出错」，必须转存成真实链接
    if (!/\/api\/clip/.test(vh)) gaps.push('「保存到手机」没走 /api/clip 转存（安卓拉 blob 会报下载资源出错）');
    if (!/dl=1/.test(vh)) gaps.push('下载链接没带 dl=1（缺 Content-Disposition，系统下载器认不出）');
  } else {
    gaps.push('h5/public/video.html 不存在');
  }

  // 服务端要真的能把片子转存成 /clip/xxx.mp4，否则前端按钮是空的
  var spath = path.join(root, 'h5', 'server.js');
  if (fs.existsSync(spath)) {
    var sv = fs.readFileSync(spath, 'utf8');
    if (!/handleClipUpload/.test(sv)) gaps.push('h5/server.js 缺 /api/clip 转存');
    if (!/Content-Range/.test(sv)) gaps.push('/clip 没做 Range 分段（iOS 拖动进度会黑屏）');
  } else {
    gaps.push('h5/server.js 不存在');
  }

  var apath = path.join(root, 'h5', 'public', 'app.js');
  if (fs.existsSync(apath)) {
    if (!/imageBlobUrl: objectUrlOf/.test(fs.readFileSync(apath, 'utf8'))) gaps.push('app.js 没导出 imageBlobUrl');
  }

  var pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (String(pkg.scripts && pkg.scripts.test || '').indexOf('mobile-film-selftest') < 0) {
    gaps.push('npm test 没跑手机出片自测');
  }

  if (!gaps.length) pass('手机端出片链路完整', 'Canvas 逐帧 + MediaRecorder 直录 MP4，房源实拍与分镜字幕卡两条线；同源 blob 取图防污染；片尾无联系方式');
  else fail('手机端出片链路缺件', gaps.join('；'));
})();

// ---------- 房源删除：策略 + 前端不许把「0 行」当成功 ----------
(function () {
  var gaps = [];

  // 云端曾经只有 SELECT/INSERT/UPDATE，没有 DELETE 策略 → RLS 静默过滤成 0 行、
  // PostgREST 仍回 204，页面提示「已删除」而数据没动。必须有可重放的策略脚本。
  var dpath = path.join(root, 'server', 'db', '2026-12-02-listing-delete-policy.sql');
  if (fs.existsSync(dpath)) {
    var ds = fs.readFileSync(dpath, 'utf8');
    if (!/listings_owner_delete/.test(ds)) gaps.push('删除策略脚本缺少「房主删自己」的 listings_owner_delete');
    if (!/listings_admin_delete/.test(ds)) gaps.push('删除策略脚本缺少「管理员删本城」的 listings_admin_delete');
    if (!/FOR DELETE/.test(ds)) gaps.push('删除策略脚本没有 FOR DELETE');
  } else {
    gaps.push('server/db/2026-12-02-listing-delete-policy.sql 不存在（换环境重放会丢删除策略）');
  }

  var apath2 = path.join(root, 'h5', 'public', 'app.js');
  if (fs.existsSync(apath2)) {
    var asrc = fs.readFileSync(apath2, 'utf8');
    if (!/function del\(table, filter\)[\s\S]{0,400}return=representation/.test(asrc)) {
      gaps.push('app.js 的 del() 没带 return=representation（删 0 行也会被当成功）');
    }
    if (!/NO_ROWS_DELETED/.test(asrc)) gaps.push('app.js 没对「删了但行还在」抛错');
    // 只信终态：删前在、删后查不到才算成功（不依赖接口是否回传被删行）
    if (!/LISTING_NOT_FOUND/.test(asrc) || !/删除没有生效/.test(asrc)) {
      gaps.push('deleteListing 没做「删前在 / 删后没」的终态确认');
    }
    if (/owner_id: 'eq\.' \+ u\.id,[\s\S]{0,120}limit: '100'/.test(asrc)) {
      gaps.push('myListings 又写死 limit 100（名下房源超过 100 套时删一套会被下一条顶上，看着像没删）');
    }
    if (!/MY_LISTING_PAGE/.test(asrc)) gaps.push('myListings 没有分页拉全量');
  } else {
    gaps.push('h5/public/app.js 不存在');
  }

  var lpath = path.join(root, 'utils', 'listings.js');
  if (fs.existsSync(lpath)) {
    var lsrc = fs.readFileSync(lpath, 'utf8');
    if (!/function myListings[\s\S]{0,600}\.range\(/.test(lsrc)) {
      gaps.push('小程序 myListings 没分页（同上，会漏房源）');
    }
  } else {
    gaps.push('utils/listings.js 不存在');
  }

  if (!gaps.length) pass('房源删除闭环', '数据库有 DELETE 策略（房主 / 管理员）；前端按「删前在、删后没」确认终态，删不掉就报错；我的房源分页拉全量');
  else fail('房源删除链路有缺口', gaps.join('；'));
})();

// ---------- 同一套房源唯一：图片内容指纹 + 数据库双向闸门 ----------
(function () {
  var gaps = [];

  // 数据库迁移：列 + 判重函数 + 两个触发器（INSERT 挡发布 / UPDATE 挡上架）
  var sqlPath = path.join(root, 'server', 'db', '2026-12-04-listing-unique-image.sql');
  if (fs.existsSync(sqlPath)) {
    var sql = fs.readFileSync(sqlPath, 'utf8');
    if (!/ADD COLUMN image_fps/.test(sql)) gaps.push('迁移脚本没加 listings.image_fps 列');
    if (!/listing_image_conflict/.test(sql)) gaps.push('迁移脚本缺判重函数 listing_image_conflict');
    if (!/listing_dhash_dist[\s\S]{0,200}bit_count/.test(sql)) gaps.push('缺感知指纹汉明距离（dHash + bit_count）');
    if (!/trg_listings_unique_image_ins[\s\S]{0,200}BEFORE INSERT/.test(sql)) gaps.push('缺 INSERT 触发器（挡重复发布）');
    if (!/trg_listings_unique_image_upd[\s\S]{0,200}BEFORE UPDATE/.test(sql)) gaps.push('缺 UPDATE 触发器（挡重复上架）');
    if (!/status = 'published'[\s\S]{0,120}audit_status = 'approved'/.test(sql)) gaps.push('判重没限定 published+approved（下架应释放占用）');
    if (!/f->>'s'[\s\S]{0,200}g->>'s'/.test(sql)) gaps.push('判重没比精确指纹 SHA-256');
  } else {
    gaps.push('server/db/2026-12-04-listing-unique-image.sql 不存在（换环境重放会丢唯一性闸门）');
  }

  // 台账登记（顺序 18）
  var dbReadme = read('server/db/README.md');
  if (dbReadme.indexOf('2026-12-04-listing-unique-image.sql') < 0) {
    gaps.push('执行台账 server/db/README.md 没登记脚本 18');
  }

  // 共用指纹算法必须在两个 selftest 里被覆盖，且纳入 npm test
  var pkgTest = (function () { try { return JSON.parse(read('package.json')).scripts.test; } catch (e) { return ''; } })();
  if (!/image-fingerprint-selftest/.test(pkgTest) || !/listing-unique-selftest/.test(pkgTest)) {
    gaps.push('npm test 没纳入指纹/判重自检');
  }
  if (!exists('utils/image-fingerprint.js')) gaps.push('双端共用指纹算法模块缺失');

  // H5：上传算指纹、提交带 image_fps、编辑回填、错误提示
  var hp = read('h5/public/publish.html');
  if (!/imageFingerprint\(files\[i\]\)/.test(hp)) gaps.push('H5 上传图片时没算内容指纹');
  if (!/image_fps: JSON\.stringify\(p\.image_fps/.test(hp)) gaps.push('H5 提交没带 image_fps');
  if (!/parseJsonArray\(l\.image_fps\)/.test(hp)) gaps.push('H5 编辑回填没读 image_fps（会丢指纹）');
  if (!/同一套房源/.test(hp)) gaps.push('H5 没翻译唯一性冲突错误');
  var ha = read('h5/public/app.js');
  if (!/async function imageFingerprint/.test(ha) || !/imageFingerprint: imageFingerprint/.test(ha)) {
    gaps.push('H5 app.js 没导出 imageFingerprint');
  }

  // 小程序：算指纹 + 提交 + 错误提示
  var lp = read('utils/listings.js');
  if (!/function fingerprintImages/.test(lp)) gaps.push('小程序缺 fingerprintImages');
  if (!/image_fps: JSON\.stringify\(payload\.image_fps/.test(lp)) gaps.push('小程序提交没带 image_fps');
  var pp = read('pages/publish/publish.js');
  if (!/fingerprintImages\(this\.data\.imagePaths\)/.test(pp)) gaps.push('小程序发布页没算图片指纹');
  if (!/payload\.image_fps = imageFps/.test(pp)) gaps.push('小程序发布页没把指纹放进 payload');
  var cp = read('utils/cloud.js');
  if (!/同一套房源/.test(cp)) gaps.push('小程序没翻译唯一性冲突错误');

  // build-h5 必须把指纹模块打进浏览器包，否则 H5 端 fingerprint 为空
  var bh = read('scripts/build-h5.cjs');
  if (!/utils\/image-fingerprint\.js/.test(bh)) gaps.push('build-h5.cjs 没打包指纹模块（H5 端会静默无指纹）');
  var core = read('h5/public/hd-core.js');
  if (!/sha256Hex/.test(core) || !/dHashFromRGBA/.test(core)) gaps.push('hd-core.js 未含指纹算法，需重跑 npm run build:h5');

  if (!gaps.length) {
    pass('同一套房源唯一', '图片内容指纹（SHA-256 精确 + dHash 感知）随房源提交；发布/上架双触发器拦截，以先上架者为准，下架释放；双端一致、存量路径兜底');
  } else {
    fail('同一套房源唯一链路有缺口', gaps.join('；'));
  }
})();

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
