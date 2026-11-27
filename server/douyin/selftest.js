'use strict';
// 本地模拟测试：不联网、不消耗算力、不真的发私信。
//   node selftest.js
// 验证：高意向推荐 / 中意向追问 / 风险转人工 / 话术差异化 / 指纹去重 / 频控 / 事件过滤

var path = require('path');
var fs = require('fs');

var config = require('./config.js');
var verify = require('./verify.js');
var storeLib = require('./session-store.js');
var intentScore = require('../../utils/intent-score.js');
var replyEngine = require('./reply-engine.js');
var matching = require('./matching.js');
var compliance = require('../../utils/compliance.js');

var cfg = config.load();
cfg.dryRun = true;
cfg.verifyStrict = true;
cfg.dataDir = path.join(__dirname, 'data-selftest');
cfg.catalogPath = path.join(__dirname, 'catalog.example.json');
fs.rmSync(cfg.dataDir, { recursive: true, force: true });
fs.mkdirSync(cfg.dataDir, { recursive: true });

var store = storeLib.createStore(cfg);
var catalog = matching.loadCatalog(cfg.catalogPath);
var passed = 0;
var failed = 0;

function check(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? '  → ' + detail : '')); }
}

function simulate(id, text) {
  var session = store.getOrCreate('selftest-' + id);
  var score = intentScore.scoreText(text, { vertical: cfg.vertical, source: 'douyin' });
  store.onUserMessage(session, text, score);
  var result = replyEngine.compose({ cfg: cfg, session: session, text: text, score: score, catalog: catalog });
  console.log('\n[' + id + '] ' + text);
  console.log('  stage=' + result.stage + ' level=' + result.level + ' score=' + result.score + ' compliance=' + result.compliance);
  console.log('  reply: ' + result.text);
  return { session: session, score: score, result: result };
}

console.log('=== 1. 三类意向的话术策略 ===');
var a = simulate('A', '国贸附近两室一厅，租金3000以内，明天能看房吗？');
var b = simulate('B', '想租房');
var c = simulate('C', '加微信私下聊，给你返点');

check('含看房词优先走邀约', a.result.stage === 'tour', a.result.stage);
var a2 = simulate('A2', '国贸两室一厅，租金3000以内，面积60平，首套刚需');
check('高意向走真实房源推荐', a2.result.stage === 'recommend' && a2.result.matchedCount > 0, a2.result.stage);
check('推荐话术只含已核实字段', !/学区|升值|保证|返点/.test(a.result.text), a.result.text);
check('中/低意向走简短引导或追问', ['greet', 'qualify'].indexOf(b.result.stage) >= 0, b.result.stage);
check('导流风险转人工', c.result.handoff === true && c.result.stage === 'handoff');
check('风险话术不含联系方式', !/微信|加V|二维码|转账/.test(c.result.text), c.result.text);
check('所有话术通过合规扫描', [a, b, c].every(function (x) { return x.result.compliance !== 'blocked_and_replaced'; }));

console.log('\n=== 2. 不同用户差异化 ===');
var d = simulate('D', '望京一居2500，本周想看房');
check('不同用户话术不同', a.result.text !== d.result.text);

console.log('\n=== 3. 同一用户多轮话术不重复 ===');
var sessionE = store.getOrCreate('selftest-E');
var texts = [];
['想租房', '预算3000以内', '国贸附近'].forEach(function (t, i) {
  var r = replyEngine.compose({ cfg: cfg, session: sessionE, text: t, catalog: catalog });
  texts.push(r.text);
  store.onAutoReply(sessionE, r.text, r.fingerprint);
});
check('三轮话术指纹不重复', new Set(texts).size === 3, JSON.stringify(texts));

console.log('\n=== 4. 频控：24 小时最多 6 条 ===');
var sessionF = store.getOrCreate('selftest-F');
for (var i = 0; i < 6; i++) store.onAutoReply(sessionF, '第' + i + '条', 'fp' + i);
check('第 7 条被拦截', store.canReply(sessionF) === false, 'sentCount=' + sessionF.sentCount);

console.log('\n=== 5. 事件过滤：只接用户主动私信文本 ===');
var base = {
  event: 'im_message_receive',
  content: {
    server_message_id: 'server-msg-001',
    conversation_short_id: 'conv-001',
    from_user_id: 'user-001',
    text: '两室一厅多少钱',
  },
};
var okMsg = verify.extractUserMessage(base, cfg);
check('正常私信被接受', okMsg.ok === true, okMsg.reason);
var enterEvent = JSON.parse(JSON.stringify(base));
enterEvent.event = 'im_enter_direct_msg';
check('进入会话页事件被拒绝', verify.extractUserMessage(enterEvent, cfg).ok === false);
var b2bEvent = JSON.parse(JSON.stringify(base));
b2bEvent.event = 'im_b2b_direct_message';
check('B2B 事件被拒绝', verify.extractUserMessage(b2bEvent, cfg).ok === false);
var imageEvent = JSON.parse(JSON.stringify(base));
imageEvent.content.msg_type = 'image';
check('非文本消息不自动回复', verify.extractUserMessage(imageEvent, cfg).ok === false);
var noId = JSON.parse(JSON.stringify(base));
delete noId.content.server_message_id;
delete noId.content.msg_id;
check('缺少 msg_id 被拒绝', verify.extractUserMessage(noId, cfg).ok === false);

console.log('\n=== 6. 合规后置层独立验证 ===');
var bad = compliance.scanText('学区房对口名校，保证升值，加微信领返点', { vertical: 'property' });
check('违禁文本被拦截', bad.passed === false);
// 归一化绕过防护：emoji 插入 / 繁体 / 零宽不再躲过规则匹配
check('emoji 插入被归一化拦截', compliance.scanText('学😀区房', { vertical: 'rental' }).passed === false);
check('繁体+emoji 被拦截', compliance.scanText('學😀區房', { vertical: 'property' }).passed === false);
check('零宽字符被拦截', compliance.scanText('学\u200b区房', { vertical: 'rental' }).passed === false);
// 字段错配回归：发布落库用 area_type，必载检查必须认这个字段
var listingOK = {
  title: '两室一厅', description: '精装好房', area: 60, area_type: '建筑面积',
  price_valid_until: '2026-12-31', source_type: 'landlord', vertical: 'rental',
};
check('area_type 房源必载校验通过', compliance.scanListing(listingOK).passed === true);
var listingNoArea = Object.assign({}, listingOK); delete listingNoArea.area_type;
check('面积口径真正缺失仍被拦截', compliance.scanListing(listingNoArea).missing.some(function (m) { return m.key === 'areaType'; }));

console.log('\n=== 6b. 房源身份/真实性/联系分流策略 ===');
var lp = require('../../utils/listing-policy.js');
var LS = require('../../data/listing-schema.js');
function L(pub, city, owner) {
  return { publisher_type: pub, city: city, owner_id: owner, status: 'published', audit_status: 'approved' };
}
check('个人房东→管理员受理码', lp.contactOwnerCode(L('landlord', '北京', 'wx_u1')) === 'ADMIN::北京');
check('个人房源 route=admin', lp.contactRoute(L('owner', '上海', 'wx_u2')) === 'admin');
check('中介→联系本人', lp.contactOwnerCode(L('agent', '北京', 'wx_a1')) === 'wx_a1');
check('二房东→联系本人', lp.contactOwnerCode(L('subletter', '广州', 'wx_s1')) === 'wx_s1');
check('托管→联系本人', lp.contactOwnerCode(L('operator', '深圳', 'wx_o1')) === 'wx_o1');
check('装修代卖→联系本人', lp.contactOwnerCode(L('renovation', '杭州', 'wx_r1')) === 'wx_r1');
check('法拍→联系本人', lp.contactOwnerCode(L('auction', '南京', 'wx_f1')) === 'wx_f1');
check('机构 route=publisher', lp.contactRoute(L('agent', '北京', 'wx_a1')) === 'publisher');
// 2026-11-27 口径：出售 = 中介 / 装修代卖 / 资产法拍 / 开发商（房东直售留给个人业主）。
// asset_auction 是旧数据 key，已 hidden，不再出现在选项里，但名称要还能显示。
check('售房四类扩展齐全', ['renovation', 'auction', 'developer', 'agent', 'owner'].every(function (k) {
  return LS.publisherTypesFor('property').some(function (x) { return x.key === k; });
}));
check('旧身份 asset_auction 不再出现在选项里', !LS.publisherTypesFor('property').some(function (x) { return x.key === 'asset_auction'; }));
check('旧身份 asset_auction 仍能显示名称', LS.publisherName('asset_auction') === '资产法拍');
check('出租四类齐全', ['agent', 'subletter', 'operator', 'landlord'].every(function (k) {
  return LS.publisherTypesFor('rental').some(function (x) { return x.key === k; });
}));
check('未核验房源不公开', !lp.isPubliclyVisible({ status: 'published', audit_status: 'pending' }));
check('已核验在架才公开', lp.isPubliclyVisible(L('agent', '北京', 'wx_a1')));
check('真实性缺项被拦截', !lp.truthCheck({ truth_pledged: true }).passed);
check('真实性齐全通过', lp.truthCheck({ truth_pledged: true, evidence_type: 'verify_code', evidence_no: '京2026-001', price_valid_until: '30天内' }).passed);
// 2026-11-24：凭证编号不再强制，图片凭证可替代
check('凭证编号可留空但需凭证图片', lp.truthCheck({ truth_pledged: true, evidence_type: 'verify_code', evidence_no: '', evidence_images: [], price_valid_until: '30天内' }).passed === false);
check('仅凭证图片即可通过（编号留空）', lp.truthCheck({ truth_pledged: true, evidence_type: 'verify_code', evidence_no: '', evidence_images: ['shared/a/evidence.jpg'], price_valid_until: '30天内' }).passed);
check('户型含合租分隔类型', ['主卧独卫', '次卧', '厅卧'].every(function (r) { return LS.LISTING_FIELDS.rooms.indexOf(r) >= 0; }));
check('户型已移除开间', LS.LISTING_FIELDS.rooms.indexOf('开间') < 0);

console.log('\n=== 6c. 公开读列白名单（楼栋/电话/凭证隐藏） ===');
// 云 SDK 需要 wx 全局，Node 自测环境给个空桩即可（只取常量，不发请求）。
if (!global.wx) global.wx = {};
var listingsLib = require('../../utils/listings.js');
var pubCols = String(listingsLib.PUBLIC_COLUMNS).split(',');
var SENSITIVE = ['building', 'business_phone', 'evidence_no', 'evidence_type', 'truth_pledged',
  'audit_note', 'audited_by', 'audited_at', 'show_phone', 'owner_name', 'owner_type'];
check('公开读默认表名=listings', listingsLib.PUBLIC_TABLE === 'listings');
check('白名单不含楼栋号 building', pubCols.indexOf('building') < 0);
check('白名单不含电话 business_phone', pubCols.indexOf('business_phone') < 0);
check('白名单不含凭证编号 evidence_no', pubCols.indexOf('evidence_no') < 0);
check('11 个敏感列全部排除', SENSITIVE.every(function (c) { return pubCols.indexOf(c) < 0; }),
  '泄漏=' + SENSITIVE.filter(function (c) { return pubCols.indexOf(c) >= 0; }).join(','));
check('白名单保留合规必载列', ['verify_code', 'license_no', 'agency_name', 'agent_name',
  'compliance_passed', 'price_valid_until'].every(function (c) { return pubCols.indexOf(c) >= 0; }));
check('白名单保留分流所需列', ['owner_id', 'publisher_type', 'publisher_kind', 'status',
  'audit_status', 'city'].every(function (c) { return pubCols.indexOf(c) >= 0; }));
// 前端白名单必须与云端 listings_public 视图列严格一致（否则切换视图会缺列）
var sqlSrc = fs.readFileSync(path.join(__dirname, '..', 'db', '2026-11-22-listing-identity-audit.sql'), 'utf8');
var vm = sqlSrc.match(/CREATE VIEW listings_public[\s\S]*?AS\s+SELECT([\s\S]*?)\bFROM listings/);
var viewCols = vm ? vm[1].split('\n')
  .map(function (l) { return l.replace(/--.*$/, '').trim(); }).join(' ')
  .split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];
check('云端视图列解析成功', viewCols.length > 0, 'cols=' + viewCols.length);
check('前端白名单与云端视图列完全一致', viewCols.length === pubCols.length &&
  viewCols.every(function (c, i) { return c === pubCols[i]; }),
  '前端=' + pubCols.length + ' 视图=' + viewCols.length);
// 源码级：公开读不得退回 select('*')，管理端仍可读全列用于后台核验
var listingsSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'utils', 'listings.js'), 'utf8');
check('listListings 走白名单', /from\(PUBLIC_TABLE\)\.select\(PUBLIC_COLUMNS\)\.eq\('status'/.test(listingsSrc));
check('getListing 走白名单', /getListing[\s\S]{0,220}from\(PUBLIC_TABLE\)\.select\(PUBLIC_COLUMNS\)/.test(listingsSrc));
check('管理端 listManaged 仍读全列', /listManaged[\s\S]{0,400}from\('listings'\)\.select\('\*'\)/.test(listingsSrc));

console.log('\n=== 7. dry-run 不调用真实接口 ===');
var api = require('./douyin-api.js');
api.sendReply(cfg, {
  scene: 'im_reply_msg',
  msgId: 'server-msg-001',
  conversationId: 'conv-001',
  text: '您好，需求已记下。',
}).then(function (r) {
  check('dry-run 返回成功且未联网', r.ok === true && r.dryRun === true);
  return api.sendReply(cfg, { scene: 'im_authorize_message', msgId: 'x', conversationId: 'y', text: 'z' }).then(
    function () { check('主动触达场景被硬拒绝', false, '竟然成功了'); },
    function (e) { check('主动触达场景被硬拒绝', /白名单/.test(e.message), e.message); }
  );
}).then(function () {
  console.log('\n=== 结果 ===');
  console.log('PASS=' + passed + '  FAIL=' + failed);
  process.exitCode = failed ? 1 : 0;
}).catch(function (e) {
  console.error('SELFTEST_ERROR', e);
  process.exitCode = 1;
});
