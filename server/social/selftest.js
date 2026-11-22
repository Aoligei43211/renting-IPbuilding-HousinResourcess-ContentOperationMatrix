'use strict';
// 多平台服务自测：验签/AES解密、事件解析、频控、差异化、合规兜底、小红书不发私信
// 运行：node server/social/selftest.js

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var core = require('./core.js');
var C = require('./config.js');
var wx = require('./adapters/wechat-kf.js');
var ks = require('./adapters/kuaishou.js');
var xhs = require('./adapters/xiaohongshu.js');
var replyEngine = require('../douyin/reply-engine.js');
var matching = require('../douyin/matching.js');
var intentScore = require('../../utils/intent-score.js');

var passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? ' -> ' + JSON.stringify(detail) : '')); }
}
var tmp = path.join(__dirname, 'data-selftest');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

function cfgFor(platform) {
  var c = C.load(platform);
  c.dataDir = path.join(tmp, platform);
  c.catalogPath = path.join(__dirname, 'catalog.example.json');
  c.verifyStrict = true;
  c.dryRun = true;
  return c;
}

console.log('\n=== 1. 配置与能力矩阵 ===');
check('三平台均可加载', C.SUPPORTED.length === 3, C.SUPPORTED);
check('视频号窗口=48h/5条', cfgFor('wechat-kf').limit.windowMs === 48 * 3600000 && cfgFor('wechat-kf').limit.maxReplies === 5);
check('小红书 autoSend=false', xhs.autoSend === false);
check('快手未披露账号时拒绝自动发送', (function () {
  var c = cfgFor('kuaishou'); c.dryRun = false;
  return ks.assertDisclosure(c).ok === false;
})());

console.log('\n=== 2. 微信客服：签名 + AES 解密 + 事件解析 ===');
var aesKey = crypto.randomBytes(32).toString('base64').slice(0, 43);
var token = 'testtoken';
var innerXml = '<xml><ToUserName><![CDATA[kf_acct_1]]></ToUserName>' +
  '<FromUserName><![CDATA[ext_user_001]]></FromUserName>' +
  '<CreateTime>1700000000</CreateTime><MsgType><![CDATA[text]]></MsgType>' +
  '<MsgId>123456789</MsgId><Content><![CDATA[想在国贸租个两室，3000以内]]></Content></xml>';
function aesEncrypt(xml, key) {
  var k = key; if (k.length === 43) k += '=';
  var keyBuf = Buffer.from(k, 'base64');
  var cipher = crypto.createCipheriv('aes-256-cbc', keyBuf, keyBuf.slice(0, 16));
  var content = Buffer.from(xml, 'utf8');
  var len = Buffer.alloc(4); len.writeUInt32BE(content.length, 0);
  var plain = Buffer.concat([crypto.randomBytes(16), len, content, Buffer.from('corpid')]);
  return Buffer.concat([cipher.update(plain), cipher.final()]).toString('base64');
}
var encrypt = aesEncrypt(innerXml, aesKey);
var ts = '1700000001', nonce = 'abc123';
var sig = crypto.createHash('sha1').update([token, ts, nonce, encrypt].sort().join('')).digest('hex');
var wcfg = cfgFor('wechat-kf');
wcfg.wxToken = token; wcfg.wxEncodingAesKey = aesKey;
var rawXml = '<xml><Encrypt><![CDATA[' + encrypt + ']]></Encrypt></xml>';
check('微信客服验签通过', wx.signatureValid(rawXml, { __query: { msg_signature: sig, timestamp: ts, nonce: nonce } }, wcfg));
check('错误签名被拒', !wx.signatureValid(rawXml, { __query: { msg_signature: 'bad', timestamp: ts, nonce: nonce } }, wcfg));
var wxEvent = wx.parseEvent(rawXml, {}, wcfg);
check('AES 解密得到用户文本', /国贸租个两室/.test(wxEvent.Content), wxEvent);
var wxMsg = wx.extractUserMessage(wxEvent, wcfg);
check('只提取用户上行文本', wxMsg.ok && wxMsg.text.indexOf('3000以内') >= 0, wxMsg);
check('会话主键=客户external_userid', wxMsg.conversationId === 'ext_user_001', wxMsg.conversationId);
var wxEventMsg = Object.assign({}, wxEvent, { Event: 'enter' });
check('进入会话事件被忽略', wx.extractUserMessage(wxEventMsg, wcfg).ok === false);

console.log('\n=== 3. 快手事件解析 + 披露 + 一键关闭 ===');
var kcfg = cfgFor('kuaishou');
var kraw = JSON.stringify({ message: {
  type: 1002, messageId: 'kmsg1', timestamp: '1700000000',
  content: '二手房总价300万以内，看房',
  fromUser: { open_user_id: 'ks_user_1', role: 0 },
  toUser: { open_user_id: 'shop_acct', role: 1 },
} });
var kmsg = ks.extractUserMessage(ks.parseEvent(kraw, {}, kcfg), kcfg);
check('快手用户文本私信可解析', kmsg.ok && /二手房/.test(kmsg.text), kmsg);
check('快手会话主键=用户open_user_id', kmsg.conversationId === 'ks_user_1', kmsg.conversationId);
var kCard = JSON.stringify({ message: { type: 2001, content: '订单卡片', fromUser: { open_user_id: 'u' } } });
check('快手非文本消息被忽略', ks.extractUserMessage(ks.parseEvent(kCard, {}, kcfg), kcfg).ok === false);
process.env.KUAISHOU_ENABLED = 'false';
check('快手一键关闭生效', ks.enabled(kcfg) === false);
delete process.env.KUAISHOU_ENABLED;

console.log('\n=== 4. 小红书：半自动 + 入队不联网 ===');
var xcfg = cfgFor('xiaohongshu');
var xmsg = xhs.extractUserMessage(xhs.parseEvent(JSON.stringify({ text: '想租国贸一居，2000左右' }), {}, xcfg), xcfg);
check('小红书用户原话可解析', xmsg.ok && /国贸/.test(xmsg.text), xmsg);
var score = intentScore.scoreText(xmsg.text, { vertical: 'rental', source: 'xiaohongshu' });
check('小红书打分可用', score.score > 0 && score.level, score);

console.log('\n=== 5. 统一内核：差异化 + 合规兜底 + 频控 ===');
var store = core.createStore(cfgFor('wechat-kf'));
var s1 = store.getOrCreate('u1'), s2 = store.getOrCreate('u2');
var catalog = matching.loadCatalog(path.join(__dirname, 'catalog.example.json'));
function compose(session, text, platform) {
  var sc = intentScore.scoreText(text, { vertical: 'rental', source: platform });
  return replyEngine.compose({
    cfg: cfgFor(platform), session: session, text: text, score: sc,
    catalog: catalog, source: platform, seed: session.conversationId,
  });
}
var r1 = compose(s1, '国贸两室一厅3000以内，明天看房', 'wechat-kf');
var r2 = compose(s2, '国贸两室一厅3000以内，明天看房', 'wechat-kf');
check('高意向进入推荐/看房策略', r1.stage === 'tour' || r1.stage === 'recommend', r1.stage);
check('不同用户同需求话术不同（差异化）', r1.text !== r2.text, { r1: r1.text, r2: r2.text });
var risk = score = intentScore.scoreText('加微信私下聊，给你返点', { vertical: 'rental', source: 'wechat-kf' });
var r3 = replyEngine.compose({ cfg: cfgFor('wechat-kf'), session: store.getOrCreate('u3'), text: '加微信私下聊，给你返点', score: risk, catalog: catalog, source: 'wechat-kf' });
check('导流风险转人工', r3.handoff === true, r3.stage);
check('话术过合规扫描', r1.compliance === 'pass' && r3.compliance !== undefined, { r1: r1.compliance, r3: r3.compliance });

// 频控：视频号最多 5 条
var s4 = store.getOrCreate('u4');
var sscore = intentScore.scoreText('国贸租房', { vertical: 'rental', source: 'wechat-kf' });
store.onUserMessage(s4, '国贸租房', sscore);
var allowed = 0;
for (var i = 0; i < 10; i++) { if (store.canReply(s4)) { store.onAutoReply(s4, '回复' + i, 'fp' + i); allowed++; } }
check('视频号窗口最多回5条', allowed === 5, allowed);

console.log('\n=== 6. 跨进程原子状态：去重与幂等发送 ===');
var atomic = require('../atomic-state.js');
var atomDir = path.join(tmp, 'atomic');
var ledgerA = atomic.createClaimStore(atomDir, 60000, 'sent');
var ledgerB = atomic.createClaimStore(atomDir, 60000, 'sent'); // 模拟第二个实例指向同一目录
check('同一消息首次认领成功', ledgerA.claim('plat:msg-1001') === true);
check('并发实例重复认领被拒（去重）', ledgerB.claim('plat:msg-1001') === false);
check('未过期认领 has=true', ledgerA.has('plat:msg-1001') === true);
check('未认领消息 has=false', ledgerA.has('plat:msg-9999') === false);
ledgerA.release('plat:msg-1001');
check('释放后可重新认领（失败重试）', ledgerB.claim('plat:msg-1001') === true);
check('不同消息互不干扰', ledgerA.claim('plat:msg-1002') === true && ledgerA.claim('plat:msg-1003') === true);

console.log('\n=== 7. 发送客户端：dry-run 不联网 ===');
(async function () {
  var wxSend = await wx.sendReply(cfgFor('wechat-kf'), {
    replyMeta: { touser: 'ext_user_001', open_kfid: 'kf_acct_1' },
    conversationId: 'ext_user_001', reply: '您好，条件记下了',
  });
  check('微信客服 dry-run 返回成功且不联网', wxSend.ok && wxSend.dryRun === true, wxSend);
  var ksSend = await ks.sendReply(cfgFor('kuaishou'), {
    replyMeta: { toUserId: 'ks_user_1', fromUserId: 'shop_acct' },
    conversationId: 'ks_user_1', reply: '您好',
  });
  check('快手 dry-run 返回成功且不联网', ksSend.ok && ksSend.dryRun === true, ksSend);
  var xhsSend = await xhs.sendReply(xcfg, {
    conversationId: xmsg.conversationId, reply: '您好，条件记下了', userText: xmsg.text, stage: r1.stage,
  });
  check('小红书只入队不自动发', xhsSend.ok && xhsSend.autoSend === false && fs.existsSync(xhsSend.outbox), xhsSend);

  console.log('\n=== 结果 ===');
  console.log('PASS=' + passed + '  FAIL=' + failed);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exitCode = failed ? 1 : 0;
})().catch(function (e) {
  console.error('SELFTEST_ERROR', e);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exitCode = 1;
});
