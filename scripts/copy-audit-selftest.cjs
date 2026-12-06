#!/usr/bin/env node
'use strict';
// 四平台文案自动审核/改写自检
// 目标：确保「生成/展示前一定先过审」，违禁词不会原样出现在结果里。

var assert = require('assert');
var audit = require('../utils/copy-audit.js');
var localCopy = require('../utils/local-copy.js');
var prompt = require('../h5/public/prompt.js');

var pass = 0;
function ok(name) { pass++; console.log('PASS ' + name); }

// ---------- 平台与字数上限 ----------
['xhs', 'douyin', 'sph', 'kuaishou', 'all'].forEach(function (k) {
  assert.ok(audit.platformName(k), '平台名缺失: ' + k);
  assert.ok(audit.rulesFor(k).length > 0, '规则缺失: ' + k);
});
assert.strictEqual(audit.platformMaxChars('douyin'), 220);
assert.strictEqual(audit.platformMaxChars('kuaishou'), 200);
assert.ok(audit.rulesFor('all').length > audit.rulesFor('douyin').length, '四平台合并规则应更多');
ok('四平台规则齐全，字数上限与模板库一致');

// ---------- 抖音：联系方式 / 学区 / 零首付 / 最低价 ----------
var dy = '这套学区房保证入学，全网最低价，加微信 abc12345，加V：hn12345，首付3成，零首付也能操作，100%靠谱';
var dyRes = audit.fix(dy, { platform: 'douyin', vertical: 'rental' });
assert.strictEqual(dyRes.passed, true, '抖音样例应能自动改写过审');
assert.ok(!/学区房|保证入学|零首付|加微信|加V|100%|最低价/.test(dyRes.text), '抖音仍残留违禁词：' + dyRes.text);
assert.ok(dyRes.changed && dyRes.changeCount >= 6, '抖音改写计数不对');
assert.ok(dyRes.summary.indexOf('抖音') >= 0, '摘要应带平台名');
ok('抖音：联系方式/学区/零首付/最低价自动改写');

// ---------- 快手：低价促销 / 加V ----------
var ks = '老铁福利9块9，秒杀最后10套，手慢无，加V：abc12345，保证能租到';
var ksRes = audit.fix(ks, { platform: 'kuaishou' });
assert.strictEqual(ksRes.passed, true);
assert.ok(!/9块9|秒杀|最后10套|手慢无|加V|保证能/.test(ksRes.text), '快手仍残留：' + ksRes.text);
ok('快手：低价逼单/加V自动改写');

// ---------- 小红书：夸张种草 / 导流 ----------
var xhs = '绝绝子！yyds！天花板小区，闭眼入，必买，宝藏房源，戳我主页店铺，私信发你';
var xhsRes = audit.fix(xhs, { platform: 'xhs' });
assert.strictEqual(xhsRes.passed, true);
assert.ok(!/绝绝子|yyds|天花板|闭眼入|必买|宝藏|戳我|私信发你/.test(xhsRes.text), '小红书仍残留：' + xhsRes.text);
ok('小红书：夸张种草/主页导流自动改写');

// ---------- 视频号：诱导分享 / 公众号导流 ----------
var sph = '转发朋友圈领福利，点赞在看，关注领福利，进群，公众号回复领取，零首付';
var sphRes = audit.fix(sph, { platform: 'sph' });
assert.strictEqual(sphRes.passed, true);
assert.ok(!/转发朋友圈|点赞在看|关注领福利|进群|公众号|零首付/.test(sphRes.text), '视频号仍残留：' + sphRes.text);
ok('视频号：诱导分享/公众号导流自动改写');

// ---------- 位置 / 收益 / 租房敏感 ----------
var mix = '步行5分钟到地铁，租金回报率6%，以租养贷无压力，群租隔断房，日租短租，免押金，租金贷';
var mixRes = audit.fix(mix, { platform: 'all' });
assert.strictEqual(mixRes.passed, true);
assert.ok(!/5分钟|回报率|以租养贷|群租|隔断房|日租|短租|免押金|租金贷/.test(mixRes.text), '综合样例仍残留：' + mixRes.text);
ok('位置/收益/租房敏感词自动改写');

// ---------- 上限裁剪 + 幂等 ----------
var longText = '这是一套采光很好的两居室。'.repeat(40);
var cut = audit.fix(longText, { platform: 'douyin' });
assert.ok(cut.text.length <= 220, '抖音裁剪后仍超长：' + cut.text.length);
var again = audit.fix(cut.text, { platform: 'douyin' });
assert.strictEqual(again.changed, false, '二次审核不应再改写');
assert.strictEqual(again.passed, true);
ok('按平台上限整句裁剪，且二次审核幂等');

// ---------- scan / fixResult ----------
var scan = audit.scan('加微信 abc12345，学区房，零首付', { platform: 'douyin' });
assert.strictEqual(scan.passed, false);
assert.ok(scan.blocked.length >= 3, '扫描应命中多条硬红线');
var fixed = audit.fixResult({ platformKey: 'douyin', platformName: '抖音', text: '加微信 abc12345，学区房', maxChars: 220 }, { vertical: 'rental' });
assert.strictEqual(fixed.audit.passed, true);
assert.ok(fixed.audit.changed && fixed.audit.changeCount >= 2);
assert.ok(fixed.chars <= 220);
ok('scan 命中 + fixResult 返回审核后的结果卡');

// ---------- 本地引擎出稿即过审 ----------
var generated = localCopy.generateFromTopic({
  vertical: 'rental',
  topic: '学区房零首付加微信，全网最低价',
  platformKeys: ['xhs', 'douyin', 'sph', 'kuaishou'],
  seed: 7
});
assert.strictEqual(generated.length, 4);
generated.forEach(function (r) {
  var s = audit.scan(r.text, { platform: r.platformKey, vertical: 'rental' });
  assert.strictEqual(s.passed, true, r.platformKey + ' 本地稿未过审：' + JSON.stringify(s.blocked));
});
ok('本地零算力出稿四条平台全部通过自动审核');

// ---------- 云端提示词含平台专属红线 ----------
var p = prompt.build({ mode: 'topic', vertical: 'rental', topic: '租房避坑', platforms: ['xhs', 'douyin'] });
assert.ok(p.indexOf('平台专属红线') >= 0, '提示词缺平台专属红线');
assert.ok(p.indexOf('绝绝子') >= 0 || p.indexOf('粉丝群') >= 0, '提示词未带平台词');
assert.ok(p.indexOf('输出前自检') >= 0);
ok('云端提示词含四平台专属红线与输出前自检');

console.log('\n==== copy-audit: ' + pass + ' passed ====');
