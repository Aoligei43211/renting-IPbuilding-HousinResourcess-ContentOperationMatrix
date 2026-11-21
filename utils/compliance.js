// 合规后置层 —— 生成之后、发布之前的确定性校验
// 关键原则：不依赖提示词、不依赖模型自觉。扫描是规则匹配，结果可复现、可举证。

const R = require('../data/compliance-rules.js');

function matchRule(rule, text) {
  var hits = [];
  rule.patterns.forEach(function (p) {
    if (p instanceof RegExp) {
      var m = text.match(p);
      if (m) hits.push(m[0]);
    } else if (text.indexOf(p) >= 0) {
      hits.push(p);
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
  buildDisclosure: R.buildDisclosure,
  RULES: R.RULES,
};
