// 合规后置层 —— 生成之后、发布之前的确定性校验
// 关键原则：不依赖提示词、不依赖模型自觉。扫描是规则匹配，结果可复现、可举证。

const R = require('../data/compliance-rules.js');

function matchRule(rule, text) {
  var hits = [];
  // 归一化文本用于匹配（覆盖繁体/空格/全角/零宽绕过）；原文仅用于回显命中词。
  var norm = R.normalizeText(text);
  rule.patterns.forEach(function (p) {
    if (p instanceof RegExp) {
      // 正则也走归一化文本，确保 \s* 等空白写法与去空格后仍能匹配
      var m = norm.match(p);
      if (m) hits.push(m[0]);
    } else if (norm.indexOf(R.normalizeText(p)) >= 0) {
      // 命中词优先回显原文中的对应片段（若有），否则回显归一化词，便于用户定位
      hits.push(text.indexOf(p) >= 0 ? p : R.normalizeText(p));
    }
  });
  return hits;
}

// 扫描文案：返回命中项、是否可发布、合规尾板
function scanText(text, ctx) {
  var t = String(text || '');
  var hits = [];
  R.RULES.forEach(function (rule) {
    var matched = matchRule(rule, t);
    if (matched.length) {
      hits.push({
        id: rule.id,
        level: rule.level,
        group: rule.group,
        matched: matched.slice(0, 3),
        reason: rule.reason,
        suggestion: rule.suggestion,
        law: rule.law,
      });
    }
  });
  var blocked = hits.filter(function (h) { return h.level === 'block'; });
  return {
    passed: blocked.length === 0,
    blocked: blocked,
    hits: hits,
    disclosure: R.buildDisclosure(ctx || {}),
    scannedAt: new Date().toISOString(),
    ruleVersion: '2026-11-21',
  };
}

// 房源结构化字段的必载事项检查
function scanListing(listing) {
  var missing = [];
  R.REQUIRED_DISCLOSURES.forEach(function (d) {
    var ok = false;
    try { ok = d.check(listing || {}); } catch (e) { ok = false; }
    if (!ok) missing.push({ key: d.key, label: d.label, law: d.law });
  });
  var textHits = scanText(
    [listing.title, listing.description, listing.facilities, listing.school_zone].filter(Boolean).join('\n'),
    { vertical: listing.vertical, sourceType: listing.source_type, areaType: listing.area_type }
  );
  return {
    passed: missing.length === 0 && textHits.passed,
    missing: missing,
    textScan: textHits,
    disclosure: R.buildDisclosure({
      vertical: listing.vertical,
      sourceType: listing.source_type,
      areaType: listing.area_type,
      agencyName: listing.agency_name,
      agentName: listing.agent_name,
      verifyCode: listing.verify_code,
    }),
  };
}

// 把扫描结果序列化成可存库的留痕（不存全文，只存命中摘要）
function toAudit(result) {
  return JSON.stringify({
    v: result.ruleVersion,
    at: result.scannedAt,
    passed: result.passed,
    hits: result.hits.map(function (h) { return { id: h.id, level: h.level, m: h.matched }; }),
  });
}

// 合规兜底话术：命中硬红线时替换违规文本，保证出网与落库的都是安全内容。
function safeFallback(ctx) {
  var v = ctx && ctx.vertical === 'property' ? 'property' : 'rental';
  var base = v === 'property'
    ? '这套房源的具体情况，以现场核验和书面合同为准。价格、面积与配套信息以证照及主管部门公布为准，欢迎通过平台内咨询了解详情。'
    : '这套房源的具体情况，以现场核验和租赁合同为准。租金、押付方式与租期以合同约定为准，欢迎通过平台内咨询了解详情。';
  return base;
}

// 人性化提示（给前端展示）
function summarize(result) {
  if (result.passed && !result.hits.length) return '合规扫描通过，未发现违禁表述。';
  var parts = result.hits.map(function (h) {
    return (h.level === 'block' ? '【禁止】' : h.level === 'replace' ? '【建议改写】' : '【请确认】') + h.group + '：' + h.matched.join('、') + ' → ' + h.suggestion;
  });
  return parts.join('\n');
}

module.exports = {
  scanText: scanText,
  scanListing: scanListing,
  toAudit: toAudit,
  summarize: summarize,
  safeFallback: safeFallback,
  buildDisclosure: R.buildDisclosure,
  RULES: R.RULES,
};
