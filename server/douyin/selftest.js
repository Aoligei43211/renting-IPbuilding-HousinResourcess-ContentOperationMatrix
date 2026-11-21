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
