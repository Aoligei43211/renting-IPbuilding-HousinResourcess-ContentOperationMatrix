'use strict';
// 一对一差异化回复引擎
//
// 差异化怎么保证（不是关键词模板群发）：
//   1. 话术里填进「这个用户自己说过的」区域/预算/租期/来源，不同人填的内容不同；
//   2. 按意向等级 + 对话轮次 + 缺失字段选不同策略，同一个人每轮话术不同；
//   3. 话术指纹（去数字后的哈希）最近 5 条内出现过就换变体，防止重复刷同一句；
//   4. 房源只从已核实字段白名单取，没填的不说，匹配不到就明说没有。
//
// 所有输出强制过 utils/compliance.js 的确定性扫描，硬红线直接换保守话术。

var crypto = require('crypto');
var intentScore = require('../../utils/intent-score.js');
var compliance = require('../../utils/compliance.js');
var demandUtil = require('./demand.js');
var matching = require('./matching.js');

var SAFE_FALLBACK = '您好，您的需求我记下了。房源信息以平台内展示为准，具体条件可以再说一下，我按已核实的信息帮您核对。';

var TEMPLATES = {
  greet: [
    '您好，看到您咨询{place}的{noun}。您说一下{budgetHint}，我按真实在架的信息帮您核对。',
    '您好，我这边是房源发布方。{place}一带如果您有兴趣，把{budgetHint}告诉我，我按条件筛一遍再回您。',
  ],
  qualify: [
    '收到，{echo}我已经记下了。{question}',
    '明白，按{echo}这个方向找是吧？{question}',
    '好，{echo}这条我记下了。为了不发错信息，{question}',
  ],
  recommend: [
    '按您说的{echo}，我核对到 {n} 套在架房源：{list}。{tail}',
    '{echo}这个条件，目前核实到的在架房源有 {n} 套：{list}。{tail}',
    '您提的{echo}我记下了，先给您看这 {n} 套信息齐全的：{list}。{tail}',
  ],
  noMatch: [
    '{echo}这个条件，暂时没有完全符合的在架房源，我不想拿不实的信息凑数。{question}我按您说的再核对。',
    '按{echo}目前还没找到信息齐全的对口房源。您把{question}补充一下，我重新筛一遍，合适再联系您。',
  ],
  tour: [
    '看房可以安排，时间咱们在这个平台里定就行。{echo}我先核对一下房源当前状态，您周中还是周末方便？',
    '可以约看，咱们就在这个平台里约时间。按{echo}我先确认房源还在不在，您方便的时间段告诉我一下。',
  ],
  handoff: [
    '您好，您提到的沟通方式这边不方便在站内提供。为了保障双方权益，需求都在这个平台里登记和沟通就行，我继续为您核对真实房源。',
    '您好，这类请求我不能在这里答复。看房和房源信息都在平台内沟通，您把具体条件发我，我按核实过的信息回您。',
  ],
};

function fingerprint(text) {
  var s = String(text || '')
    .replace(/\d+/g, '#')
    .replace(/[，。！？、；：,.!?;:（）()]/g, '')
    .trim();
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
}

function echoOf(demand, text) {
  var f = (demand && demand.fields) || {};
  var parts = [f.location, f.budget, f.term, f.sourceType].filter(Boolean);
  if (parts.length) return parts.join('、');
  // 没抽到结构化字段时，引用用户原话的第一个分句，避免截在半句话上
  return String(text || '').split(/[，。！？,.!?\n]/)[0].slice(0, 12) || '您说的条件';
}

function formatList(items) {
  return (items || []).map(function (l, i) {
    var bits = [];
    if (l.title) bits.push(l.title);
    if (l.community_name) bits.push(l.community_name);
    if (l.area) bits.push(String(l.area) + '㎡' + (l.area_type ? '（' + l.area_type + '）' : ''));
    if (l.rooms) bits.push(l.rooms);
    if (l.price) bits.push(String(l.price) + (l.price_unit || ''));
    if (l.verify_code) bits.push('核验码 ' + l.verify_code);
    return '（' + (i + 1) + '）' + bits.join('，');
  }).join('；');
}

function fill(template, ctx) {
  return String(template)
    .replace(/\{place\}/g, ctx.place)
    .replace(/\{noun\}/g, ctx.noun)
    .replace(/\{budgetHint\}/g, ctx.budgetHint)
    .replace(/\{echo\}/g, ctx.echo)
    .replace(/\{question\}/g, ctx.question)
    .replace(/\{n\}/g, String(ctx.matched ? ctx.matched.items.length : 0))
    .replace(/\{list\}/g, ctx.listText)
    .replace(/\{tail\}/g, ctx.tail);
}

function choose(stage, ctx, session, seed) {
  var arr = TEMPLATES[stage] || TEMPLATES.greet;
  var candidates = [];
  for (var i = 0; i < arr.length; i++) {
    var text = fill(arr[i], ctx);
    candidates.push({ text: text, fingerprint: fingerprint(text) });
  }
  // seed（如会话ID）决定起始变体：不同用户即使说同样的话也从不同模板开始，
  // 进一步降低"群发同一句"的特征。不传 seed 时从 0 开始，保持旧行为完全不变。
  var start = 0;
  if (seed && candidates.length > 1) {
    var h = 0, s = String(seed);
    for (var j = 0; j < s.length; j++) h = (h * 31 + s.charCodeAt(j)) >>> 0;
    start = h % candidates.length;
  }
  var ordered = candidates.slice(start).concat(candidates.slice(0, start));
  var fresh = ordered.filter(function (c) { return session.fingerprints.indexOf(c.fingerprint) < 0; });
  return fresh.length ? fresh[0] : ordered[0];
}

function decide(text, score, demand, catalog, cfg) {
  if (score.highRisk) return { stage: 'handoff', handoff: true };
  if (/看房|带看|约看|实地看|什么时候能看|去现场/.test(text)) return { stage: 'tour' };
  if (score.level === 'high') {
    var q = matching.toQuery(demand, cfg.city);
    var m = matching.match(catalog, q, 2);
    return { stage: m.items.length ? 'recommend' : 'noMatch', matched: m };
  }
  if (score.level === 'medium' && demand.missing.length) return { stage: 'qualify' };
  return { stage: 'greet' };
}

// 主入口：输入用户原话与会话，输出可直接发送的一条回复（或 null 表示不再自动回复）
function compose(input) {
  var cfg = input.cfg;
  var session = input.session;
  var text = String(input.text || '');
  var catalog = input.catalog || [];
  var isBuy = cfg.vertical === 'property';

  var source = input.source || cfg.platform || 'douyin';
  var score = input.score || intentScore.scoreText(text, { vertical: cfg.vertical, source: source });
  var demand = demandUtil.extract(text, cfg.vertical, session.demand);
  session.demand = demand.fields;

  var plan = decide(text, score, demand, catalog, cfg);
  var question = demandUtil.nextQuestion(demand);
  var place = demand.fields.location || (cfg.city || '您关注的片区');
  var listText = plan.matched ? formatList(plan.matched.items) : '';
  var tail = '';

  if (plan.stage === 'recommend') {
    tail = '您更看重哪一点，或者想先看哪套？';
    if (!plan.matched.locationMatched) {
      tail = '位置未必完全对口，具体以平台展示为准。您更看重哪一点？';
    } else if (question) {
      tail += '另外' + question;
    }
  }

  var ctx = {
    place: place,
    noun: isBuy ? '买房' : '租房',
    budgetHint: isBuy ? '预算和意向区域' : '预算和想住的区域',
    echo: echoOf(demand, text),
    question: question,
    matched: plan.matched,
    listText: listText,
    tail: tail,
  };

  var chosen = choose(plan.stage, ctx, session, input.seed);
  var raw = chosen.text;

  // 确定性合规后置层：命中硬红线一律换保守话术，不让违规文本出网
  var scan = compliance.scanText(raw, { vertical: cfg.vertical });
  if (!scan.passed) raw = SAFE_FALLBACK;

  return {
    text: raw,
    stage: plan.stage,
    level: score.level,
    score: score.score,
    highRisk: !!score.highRisk,
    handoff: !!plan.handoff,
    compliance: scan.passed ? 'pass' : 'blocked_and_replaced',
    fingerprint: fingerprint(raw),
    demand: demand.fields,
    question: question,
    matchedCount: plan.matched ? plan.matched.items.length : 0,
    explanation: intentScore.explain(score),
  };
}

module.exports = {
  compose: compose,
  fingerprint: fingerprint,
  formatList: formatList,
  TEMPLATES: TEMPLATES,
};
