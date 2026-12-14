#!/usr/bin/env node
// 脚本包自检：把「交付物齐全、数字可追溯、字数不超、同参可复现」锁成断言
// 运行：node scripts/studio-selftest.cjs
'use strict';

const path = require('path');
const ROOT = path.join(__dirname, '..');
const SP = require(path.join(ROOT, 'utils/script-pack.js'));
const SPEC = require(path.join(ROOT, 'data/script-spec.js'));
const T = require(path.join(ROOT, 'data/copy-templates.js'));
const local = require(path.join(ROOT, 'utils/local-copy.js'));

let pass = 0;
let fail = 0;

function ok(name, detail) {
  pass++;
  console.log('PASS ' + name + (detail ? ' :: ' + detail : ''));
}
function bad(name, detail) {
  fail++;
  console.log('FAIL ' + name + (detail ? ' :: ' + detail : ''));
}
function assert(name, cond, detail) {
  if (cond) ok(name, detail); else bad(name, detail);
}

// ---------- 1. 规格完整性 ----------
assert('规格：6 个模型', SPEC.MODELS.length === 6, '模型 ' + SPEC.MODELS.map(function (m) { return m.label; }).join('/'));
assert('规格：7 种风格', SPEC.STYLES.length === 7, SPEC.STYLES.length + ' 种（含本人口吻）');
assert('规格：四段配额 5 段', SPEC.QUOTA.length === 5, '钩子/痛点/卖点/背书/转化');
const recipesOk = SPEC.MODELS.every(function (m) {
  // 'cta' 是独立池（T.CTAS），其余段位必须能在 SEGMENTS 找到
  return m.recipe.length >= 4 && m.recipe.every(function (k) {
    return k === 'cta' || (T.SEGMENTS || {})[k];
  });
});
assert('规格：模型配方都指向已有段位池', recipesOk, 'recipe 键全部能在 SEGMENTS 找到');

// ---------- 2. 十段交付物齐全 ----------
const sample = '年底租房最怕押金说不清。合同里把押付方式和退还条件写清楚，家电坏了谁修也要写明。' +
  '我见过一个租客，退房时被扣了半个月押金，就因为当时没写清楚。想看的评论区说一声。';
const pack = SP.build({
  text: sample, topic: '年底租房', vertical: 'rental',
  platformKey: 'douyin', modelKey: 'knowledge', goalKey: 'lead', seed: 7,
});

assert('交付：标题 4 流量 + 4 信任 + 内容型备选',
  pack.titles.length >= 8 &&
  pack.titles.filter(function (t) { return t.type === 'traffic'; }).length === 4 &&
  pack.titles.filter(function (t) { return t.type === 'trust'; }).length === 4,
  pack.titles.length + ' 个（流量 4 / 信任 4 / 内容型 ' + pack.titles.filter(function (t) { return t.type === 'content'; }).length + '）');
assert('交付：钩子 5 个', pack.hooks.length === 5, pack.hooks.length + ' 个');
assert('交付：封面 3 个且 ≤14 字',
  pack.covers.length === 3 && pack.covers.every(function (c) { return c.text.length <= 14; }),
  pack.covers.map(function (c) { return c.text; }).join(' | '));
assert('交付：正文分段含钩子与转化',
  pack.script.length >= 3 &&
  pack.script[0].seg === 'hook' &&
  pack.script[pack.script.length - 1].seg === 'cta',
  pack.script.map(function (s) { return s.seg + '(' + s.chars + ')'; }).join(','));
assert('交付：每段带换气位与字幕词',
  pack.script.every(function (s) { return s.pause && s.subtitle && s.subtitle.length; }),
  pack.script[0].pause + ' / ' + pack.script[0].subtitle.join(','));
assert('交付：分镜 3–6 镜且带时间码',
  pack.shots.length >= 3 && pack.shots.length <= 6 &&
  /^\d+-\d+s$/.test(pack.shots[0].t),
  pack.shots.map(function (s) { return s.t + ' ' + s.size; }).join(' / '));
assert('交付：评论区与发布包装',
  !!(pack.comments.pinned && pack.comments.guide && pack.publish.tags.length),
  pack.publish.tags.join(' '));
assert('交付：质检五维 0–100',
  pack.score && pack.score.total >= 0 && pack.score.total <= 100,
  'total=' + pack.score.total + '（合规 ' + pack.score.compliance + '/事实 ' + pack.score.fact +
  '/人设 ' + pack.score.persona + '/去AI ' + pack.score.antiAi + '/完播 ' + pack.score.retention + '）');

// ---------- 3. 事实闸：不编数字 ----------
const noCard = SP.build({
  text: '这套房月租 1800，步行 5 分钟到地铁。押金要问清楚，合同要看仔细。',
  topic: '江北租房', vertical: 'rental', platformKey: 'douyin',
});
const leaked = (noCard.text.match(/1800|5 分钟/g) || []).length;
assert('事实闸：无事实卡时不留下无出处数字',
  leaked === 0 && noCard.factGate.unsourced.length > 0,
  '删掉/替换 ' + noCard.factGate.unsourced.length + ' 句');

const withCard = SP.build({
  text: '这套房月租 1800，步行 5 分钟到地铁。押金要问清楚，合同要看仔细。',
  topic: '江北租房', vertical: 'rental', platformKey: 'douyin',
  factCard: { id: 58, price: 1800, metro: 5 },
});
assert('事实闸：数字有出处时保留',
  withCard.text.indexOf('1800') >= 0 && withCard.factGate.unsourced.length === 0,
  '保留 1800 / 5 分钟');

const titled = SP.build({
  text: sample, topic: '年底租房', vertical: 'rental', platformKey: 'douyin',
});
const titleHasFakeNum = titled.titles.some(function (t) { return /^\d+套看下来/.test(t.text); });
assert('事实闸：标题不编「看了 N 套」', !titleHasFakeNum,
  titled.titles[0].text);

// ---------- 4. 平台字数 ----------
const longText = sample + sample + sample + sample;
['douyin', 'kuaishou', 'sph', 'xhs'].forEach(function (key) {
  const p = SP.build({ text: longText, topic: '年底租房', vertical: 'rental', platformKey: key });
  const cap = (T.PLATFORM_STYLE[key] || {}).maxChars || 0;
  assert('字数：' + key + ' 不超上限', p.meta.chars <= cap,
    p.meta.chars + ' / ' + cap);
});

// ---------- 5. 合规闸仍然生效 ----------
const risky = SP.build({
  text: '加V：hn12345 领取零首付房源，保证入学，全网最低价。押金方式可以商量的。',
  topic: '江北租房', vertical: 'rental', platformKey: 'douyin',
});
const badWords = ['加V', '零首付', '保证入学', '最低价'].filter(function (w) {
  return risky.text.indexOf(w) >= 0;
});
assert('合规：违禁词不出现在正文', badWords.length === 0, '命中 ' + (badWords.join('、') || '无'));
assert('合规：审核结论随包返回', typeof risky.audit.passed === 'boolean', 'passed=' + risky.audit.passed);

// ---------- 6. 可复现 ----------
const a = SP.build({ text: sample, topic: '年底租房', vertical: 'rental', platformKey: 'douyin', seed: 3 });
const b = SP.build({ text: sample, topic: '年底租房', vertical: 'rental', platformKey: 'douyin', seed: 3 });
assert('可复现：同参两次结果一致',
  JSON.stringify(a.titles) === JSON.stringify(b.titles) &&
  JSON.stringify(a.hooks) === JSON.stringify(b.hooks),
  '标题/钩子逐字相同');

// ---------- 7. 与本地引擎串起来 ----------
const arr = local.generateFromTopic({
  vertical: 'rental', topic: '年底租房应该注意什么', platformKeys: ['xhs'], seed: 1,
});
const fromLocal = SP.build({
  text: arr[0].text, topic: '年底租房应该注意什么', vertical: 'rental',
  platformKey: 'xhs', modelKey: 'knowledge',
});
assert('串联：本地引擎出稿 → 脚本包',
  fromLocal.titles.length >= 8 && fromLocal.score.total > 0 && fromLocal.meta.chars <= 900 && !!fromLocal.publish,
  fromLocal.meta.chars + ' 字 · 质检 ' + fromLocal.score.total);

// ---------- 8. 四平台发布规格 + 发布体检 ----------
const PS = require(path.join(ROOT, 'data/publish-spec.js'));
const PC = require(path.join(ROOT, 'utils/publish-check.js'));
const PLAN = require(path.join(ROOT, 'utils/script-plan.js'));

assert('发布规格：四平台各有独立规格', ['douyin', 'kuaishou', 'xhs', 'sph'].every(function (k) {
  const s = PS.get(k);
  return s && s.key === k && s.title && s.body && s.tags && s.cover && s.duration &&
    s.title.display > 0 && s.body.max > 0 && s.tags.min > 0 && (s.auditFocus || []).length >= 3;
}), ['douyin', 'kuaishou', 'xhs', 'sph'].map(function (k) {
  const s = PS.get(k);
  return k + ' 标题' + s.title.display + '/正文' + s.body.max + '/话题' + s.tags.min + '-' + s.tags.max;
}).join('，'));

assert('发布规格：小红书标题 20 字是硬线', PS.get('xhs').title.display === 20 && PS.get('xhs').title.field === 20,
  'display=' + PS.get('xhs').title.display + ' field=' + PS.get('xhs').title.field);

// 标题超展示位：要裁，并且给出 warn，不能原样放行
const longTitle = '这是一条故意写得很长的标题用来验证小红书二十字上限是否真的会被裁掉';
const chkT = PC.check({ platform: 'xhs', titles: [longTitle], text: '押金要问清楚再签合同。有拿不准的评论区说一句。', tags: ['#租房'], covers: ['租房？'], duration: 45 });
assert('体检：标题超 20 字被裁到 20 字',
  chkT.title.length <= 20 && chkT.items.filter(function (x) { return x.key === 'title'; })[0].level !== 'pass',
  chkT.title.length + ' 字：' + chkT.title);

// 话题不足：按平台最小数补齐，不凭空造违规标签
const chkG = PC.check({ platform: 'sph', titles: ['押金怎么问'], text: '押金要问清楚再签合同。有拿不准的评论区说一句。', tags: [], covers: ['押金？'], duration: 40 });
assert('体检：话题不足按平台补到最小数',
  chkG.tags.length >= PS.get('sph').tags.min && chkG.fixes.length > 0,
  '补到 ' + chkG.tags.length + ' 个：' + chkG.tags.join(' '));

// 全字段审核：标题里带违禁词，体检必须判 fail 或已被上游改写
const chkA = PC.check({
  platform: 'douyin',
  titles: ['加微信 hn12345 领零首付房源'],
  text: '押金要问清楚再签合同。有拿不准的评论区说一句。',
  tags: ['#租房', '#租房避坑', '#涨知识'],
  covers: ['押金？'], duration: 40,
});
assert('体检：标题/话题/封面一起复扫，违禁词判不过',
  chkA.ready === false && chkA.items.filter(function (x) { return x.key === 'audit'; })[0].level === 'fail',
  'ready=' + chkA.ready);

// 包装层面：标题/钩子/封面进正文之外也要过闸
const fieldRisky = SP.build({
  text: '押金要问清楚再签合同。有拿不准的评论区说一句。',
  topic: '全网最低价租房', vertical: 'rental', platformKey: 'douyin',
});
const fieldBad = ['最低价', '加微信'].filter(function (w) {
  return fieldRisky.publish.title.indexOf(w) >= 0 ||
    fieldRisky.covers.some(function (c) { return c.text.indexOf(w) >= 0; });
});
assert('发布物料：标题/封面不出现违禁词', fieldBad.length === 0,
  '标题：' + fieldRisky.publish.title + '｜封面：' + fieldRisky.covers.map(function (c) { return c.text; }).join('/'));
assert('发布物料：字段过审留痕', typeof fieldRisky.fieldAudit.scanned === 'number' && fieldRisky.fieldAudit.scanned > 10,
  '扫 ' + fieldRisky.fieldAudit.scanned + ' 条 · 丢 ' + fieldRisky.fieldAudit.dropped + ' · 改 ' + fieldRisky.fieldAudit.changed);

// ---------- 9. 批量 18 条 + 3 周排期 ----------
const bplan = PLAN.batch({ vertical: 'rental', topic: '年底租房', platforms: ['douyin', 'xhs'] });
assert('批量：3×3×2 = 18 条', bplan.count === 18 && PLAN.combos().length === 18, bplan.count + ' 条');
assert('批量：正文两两不同', new Set(bplan.items.map(function (x) { return x.pack.text; })).size === bplan.count,
  new Set(bplan.items.map(function (x) { return x.pack.text; })).size + ' 份不同正文');
assert('批量：每条都带发布体检', bplan.items.every(function (x) { return x.pack.publish && typeof x.pack.publish.ready === 'boolean'; }),
  '体检通过 ' + bplan.items.filter(function (x) { return x.pack.publish.ready; }).length + '/18');
assert('排期：3 周 × 每周 6 条', bplan.schedule.length === 18 &&
  bplan.schedule.filter(function (r) { return r.week === 3; }).length === 6,
  '周次 ' + bplan.schedule.map(function (r) { return r.week; }).join(''));
assert('排期：标题基本不重复（≥12 句不同）',
  new Set(bplan.schedule.map(function (r) { return r.title; })).size >= 12,
  new Set(bplan.schedule.map(function (r) { return r.title; })).size + ' 句不同');
const csv = PLAN.scheduleCsv(bplan);
assert('排期：CSV 表头与 18 行',
  csv.split('\n')[0].indexOf('周次,星期,时间') === 0 && csv.split('\n').length === 19,
  csv.split('\n').length - 1 + ' 行数据');

// ---------- 10. 构建产物导出 ----------
const W = {};
global.window = W;
require(path.join(ROOT, 'h5/public/hd-core.js'));
assert('构建：hd-core 暴露 scriptPack',
  !!(W.HD && W.HD.scriptPack && typeof W.HD.scriptPack.build === 'function'),
  'HD.scriptPack.build 可用');
assert('构建：hd-core 暴露 publishCheck / scriptPlan / publishSpec',
  !!(W.HD && W.HD.publishCheck && W.HD.scriptPlan && W.HD.publishSpec),
  '发布体检与批量计划都能在浏览器里跑');

console.log('\n==== studio-selftest: ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
