// 意向打分引擎 —— 纯确定性规则，不调用模型、不消耗算力
// 输入：用户在评论区/私信/留资里的原话
// 输出：分数、等级、命中信号（可举证的判定依据）、风险提示、建议动作
// 关键约束：
//   1. 本模块只做"分析与排序"。平台内动作分两种：
//      - 主动触达陌生人：一律不做（各平台均无合规通道）
//      - 用户主动私信后的被动回复：可由 server/douyin 走官方 im_reply_msg 接口自动发出
//   2. 生成的回复话术强制过 utils/compliance.js，含导流词直接兜底替换
//   3. 命中"站外联系/同行"风险的转人工，不自动回复

const S = require('../data/intent-signals.js');
const compliance = require('./compliance.js');

function pick(v, fallback) { return v && String(v).trim() ? String(v).trim() : fallback; }

// 对单段文本打分
function scoreText(text, ctx) {
  var t = String(text || '').trim();
  var c = ctx || {};
  var hits = [];
  var score = 0;

  S.STRONG.forEach(function (sig) {
    var matched = [];
    sig.patterns.forEach(function (p) {
      var m = t.match(p);
      if (m) matched.push(m[0]);
    });
    if (matched.length) {
      score += sig.weight;
      hits.push({ key: sig.key, label: sig.label, weight: sig.weight, matched: matched.slice(0, 2), kind: 'strong' });
    }
  });

  S.WEAK.forEach(function (sig) {
    var matched = [];
    sig.patterns.forEach(function (p) {
      var m = t.match(p);
      if (m) matched.push(m[0]);
    });
    if (matched.length) {
      score += sig.weight;
      hits.push({ key: sig.key, label: sig.label, weight: sig.weight, matched: matched.slice(0, 2), kind: 'weak' });
    }
  });

  var risks = [];
  S.RISK.forEach(function (sig) {
    var matched = [];
    sig.patterns.forEach(function (p) {
      var m = t.match(p);
      if (m) matched.push(m[0]);
    });
    if (matched.length) {
      risks.push({ key: sig.key, label: sig.label, level: sig.level, matched: matched.slice(0, 2) });
    }
  });

  var highRisk = risks.some(function (r) { return r.level === 'high'; });
  var grade = S.GRADES.find(function (g) { return score >= g.min; }) || S.GRADES[S.GRADES.length - 1];
  // 高危风险（导流/同行）无论说得多具体，都降级为低意向，避免把垃圾流量排到最前
  var level = highRisk ? 'low' : grade.key;
  var gradeInfo = S.GRADES.find(function (g) { return g.key === level; });

  return {
    text: t,
    score: highRisk ? Math.min(score, 12) : score,
    level: level,
    levelName: gradeInfo.name,
    hits: hits,
    risks: risks,
    highRisk: highRisk,
    action: gradeInfo.hint,
    vertical: c.vertical || 'rental',
    source: c.source || '',
    scoredAt: new Date().toISOString(),
    ruleVersion: '2026-11-21',
  };
}

// 批量打分并按分数降序，风险项沉底
function scoreBatch(texts, ctx) {
  var list = (texts || []).filter(function (x) { return x && String(x).trim(); }).map(function (x) {
    var item = typeof x === 'string' ? { text: x } : x;
    var r = scoreText(item.text, Object.assign({}, ctx, { vertical: item.vertical || (ctx && ctx.vertical), source: item.source || (ctx && ctx.source) }));
    r.ref = item.ref || '';
    r.name = item.name || '';
    return r;
  });
  list.sort(function (a, b) {
    if (a.highRisk !== b.highRisk) return a.highRisk ? 1 : -1;
    return b.score - a.score;
  });
  return list;
}

// 生成回复话术（供人工核对，或经官方接口在用户主动私信后被动回复；强制过合规扫描）
function buildReply(result, ctx) {
  var r = result || {};
  var c = Object.assign({}, ctx, { vertical: r.vertical || (ctx && ctx.vertical) || 'rental' });
  var isBuy = c.vertical === 'property';
  var raw = '';

  if (r.highRisk) {
    // 对方要求站外联系或疑似同行：不给任何联系方式，只给站内官方路径
    raw = '您好，为了保障双方权益，沟通和看房都在这个平台内进行。' +
      (isBuy ? '您关注的房源信息、产权与交易流程' : '您关注的房源信息、租金与租期条款') +
      '我可以在这里逐条说明；需要进一步登记需求的话，点主页的官方咨询入口填写即可。';
  } else if (r.level === 'high') {
    raw = '您好，看到您在找' + (isBuy ? '买房' : '租房') + '，条件说得挺清楚。' +
      '我这边按您的要求核对了几套真实在架的' + (isBuy ? '房源' : '出租房') + '，' +
      '面积口径、' + (isBuy ? '产权与总价' : '租金与押付') + '都核实过。' +
      '方便的话说一下您最看重哪一点，我优先把匹配的发您，合适再看房。';
  } else if (r.level === 'medium') {
    raw = '您好，可以帮您按条件筛' + (isBuy ? '房源' : '出租房') + '。' +
      '为了给您找得准，麻烦补充一下' + (isBuy ? '预算区间、意向区域和看房时间' : '预算、想住的区域和入住时间') +
      '，我按这三点给您整理真实在架的信息。';
  } else {
    raw = '您好，房源信息都在主页，您先看看有没有合适的；' +
      '有具体条件（' + (isBuy ? '预算、区域' : '预算、区域、租期') + '）随时告诉我，我再帮您核对。';
  }

  var scan = compliance.scanText(raw, c);
  // 命中硬红线则用保守通用话术兜底，绝不把违规文本交出去
  if (!scan.passed) {
    raw = '您好，房源信息都在主页，具体条件可以点主页的官方咨询入口登记，我按您的需求核对真实在架的房源。';
  }
  return {
    text: raw,
    compliance: scan.passed ? 'pass' : 'blocked',
    note: r.highRisk ? '对方含站外导流/同行特征：勿在站内回复任何联系方式，引导至官方组件' : '',
  };
}

// ABCD 客户分级 —— 把分数翻译成销售能直接执行的优先顺序
// A 高意向、B 中意向、C 低意向、D 无效/风险；有高危风险（导流/同行）一律 D，不看分数
var ABCD = [
  { key: 'A', short: 'A 类', name: 'A 类 · 高意向', tone: 'red', min: 46, hint: '5 分钟内人工首次联系，优先匹配真实在架房源' },
  { key: 'B', short: 'B 类', name: 'B 类 · 中意向', tone: 'amber', min: 22, hint: '2 小时内回复，先补齐预算、区域、入住时间' },
  { key: 'C', short: 'C 类', name: 'C 类 · 低意向', tone: 'gray', min: 1, hint: '内容培育为主，不主动打扰、不批量触达' },
  { key: 'D', short: 'D 类', name: 'D 类 · 无效/风险', tone: 'dark', min: 0, hint: '导流/同行/广告或没提找房需求，不投入跟进' },
];

function gradeOf(score, highRisk) {
  var s = Number(score) || 0;
  if (highRisk) return ABCD[3];
  for (var i = 0; i < ABCD.length; i++) {
    if (s >= ABCD[i].min) return ABCD[i];
  }
  return ABCD[3];
}

// 汇总统计（给后台展示）
function summarize(results) {
  var list = results || [];
  var byLevel = { high: 0, medium: 0, low: 0 };
  var riskCount = 0;
  list.forEach(function (r) {
    byLevel[r.level] = (byLevel[r.level] || 0) + 1;
    if (r.highRisk) riskCount++;
  });
  return {
    total: list.length,
    high: byLevel.high,
    medium: byLevel.medium,
    low: byLevel.low,
    risk: riskCount,
    top: list.slice(0, 3).map(function (r) { return { text: r.text, score: r.score, level: r.level }; }),
  };
}

// 命中信号的可读摘要（前端展示"为什么这么判"）
function explain(result) {
  var r = result || {};
  var parts = (r.hits || []).map(function (h) { return h.label + '（' + h.matched.join('、') + ' +' + h.weight + '）'; });
  var riskParts = (r.risks || []).map(function (x) { return '风险：' + x.label; });
  return parts.concat(riskParts).join('；') || '未命中明确意向信号';
}

module.exports = {
  scoreText: scoreText,
  scoreBatch: scoreBatch,
  buildReply: buildReply,
  summarize: summarize,
  explain: explain,
  gradeOf: gradeOf,
  GRADES: S.GRADES,
  ABCD: ABCD,
};
