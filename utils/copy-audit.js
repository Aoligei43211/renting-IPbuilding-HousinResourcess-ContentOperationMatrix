// 四平台文案自动审核 / 自动改写引擎
// 纯 JS，无 Node API，小程序、H5、服务端共用。
//
// 工作方式：
//   1) 先按「法规红线 + 平台红线」扫描；
//   2) 命中可改写项就按规则表替换（联系方式、绝对化、学区/落户、金融、促销、租房敏感词等）；
//   3) 改写后复扫，最多 8 轮；仍不过就删掉命中行，再不行由调用方决定是否用兜底话术；
//   4) 最后按平台字数上限整句裁剪，保证输出既能过审、又不超过平台限制。
//
// 关键原则：改写是可复现的字符串规则，不依赖大模型；命中与改写都留痕，方便排查。

var R = require('../data/compliance-rules.js');
var P = require('../data/platform-rules.js');
var C = require('./compliance.js');

var RULE_VERSION = P.VERSION;

function platformOf(key) {
  return P.platformOf(key);
}

function platformName(key) {
  return P.NAMES[platformOf(key)] || '四平台';
}

function platformMaxChars(key) {
  return P.MAX_CHARS[platformOf(key)] || 0;
}

// 把一条改写规则转成扫描规则（同一份词表既用来查，也用来改）
function ruleFromRewrite(r) {
  return {
    id: r.id,
    level: r.level || 'block',
    group: r.group || '平台违禁词',
    patterns: [r.re],
    label: r.label,
    reason: r.reason || r.suggestion || ('命中「' + r.label + '」'),
    suggestion: r.suggestion || ('改为「' + r.to + '」'),
    law: r.law || '',
    to: r.to,
  };
}

var cache = {};
function rulesFor(platform) {
  var key = platformOf(platform);
  if (cache[key]) return cache[key];

  var list = [];
  P.REWRITES.forEach(function (r) { list.push(ruleFromRewrite(r)); });

  var extras = [];
  if (key === 'all') {
    Object.keys(P.PLATFORM_REWRITES).forEach(function (k) {
      extras = extras.concat(P.PLATFORM_REWRITES[k] || []);
    });
  } else {
    extras = P.PLATFORM_REWRITES[key] || [];
  }
  extras.forEach(function (r) { list.push(ruleFromRewrite(r)); });

  // 法规层红线（学区、收益、金融、政策、迷信、隐私、站外导流等）
  R.RULES.forEach(function (r) {
    list.push({
      id: r.id,
      level: r.level,
      group: r.group,
      patterns: r.patterns,
      reason: r.reason,
      suggestion: r.suggestion,
      law: r.law,
    });
  });

  // 只提示、不改写
  P.WARN_RULES.forEach(function (r) {
    list.push({
      id: r.id,
      level: 'warn',
      group: r.group,
      patterns: r.patterns,
      reason: r.reason,
      suggestion: r.suggestion,
      law: r.law || '',
    });
  });

  cache[key] = list;
  return list;
}

function matchPattern(p, norm) {
  if (p instanceof RegExp) {
    var flags = p.flags.indexOf('g') >= 0 ? p.flags.replace(/g/g, '') : p.flags;
    var rx = new RegExp(p.source, flags);
    var m = rx.exec(norm);
    return m ? m[0] : '';
  }
  var needle = R.normalizeText(p);
  return needle && norm.indexOf(needle) >= 0 ? p : '';
}

function matchRule(rule, text) {
  var norm = R.normalizeText(text);
  var hits = [];
  (rule.patterns || []).forEach(function (p) {
    var m = matchPattern(p, norm);
    if (m && hits.indexOf(m) < 0) hits.push(m);
  });
  return hits;
}

function scan(text, opts) {
  opts = opts || {};
  var platform = platformOf(opts.platform);
  var t = String(text == null ? '' : text);
  var hits = [];
  rulesFor(platform).forEach(function (rule) {
    var matched = matchRule(rule, t);
    if (!matched.length) return;
    hits.push({
      id: rule.id,
      level: rule.level,
      group: rule.group,
      label: rule.label || rule.group,
      matched: matched.slice(0, 3),
      reason: rule.reason,
      suggestion: rule.suggestion,
      law: rule.law,
    });
  });
  var blocked = hits.filter(function (h) { return h.level === 'block'; });
  var warnings = hits.filter(function (h) { return h.level === 'warn'; });
  return {
    passed: blocked.length === 0,
    platform: platform,
    platformName: platformName(platform),
    blocked: blocked,
    warnings: warnings,
    hits: hits,
    version: RULE_VERSION,
    scannedAt: new Date().toISOString(),
  };
}

function applicableRewrites(platform) {
  var key = platformOf(platform);
  var list = P.REWRITES.slice();
  if (key === 'all') {
    Object.keys(P.PLATFORM_REWRITES).forEach(function (k) {
      list = list.concat(P.PLATFORM_REWRITES[k] || []);
    });
  } else {
    list = list.concat(P.PLATFORM_REWRITES[key] || []);
  }
  return list;
}

// 多个违禁词挨在一起时，替换结果容易变成「平台内咨询平台内咨询」；
// 只折叠相邻重复，不影响正常行文。
var COLLAPSE = [
  '平台内咨询', '平台内查看', '平台内互动', '近期可看', '价格较合适',
  '按教育部门政策申请', '首付按银行政策', '首付比例以银行审批为准',
  '居住价值', '不错', '尽量', '需谨慎评估', '风险需自行判断'
];
function collapseRepeats(s) {
  var out = String(s || '');
  for (var round = 0; round < 3; round++) {
    var before = out;
    COLLAPSE.forEach(function (t) {
      out = out.split(t + t).join(t);
    });
    if (out === before) break;
  }
  return out;
}

// 逐条改写；返回新文本，并把每个词的命中次数记到 changes
function applyRewrites(text, platform, changes) {
  var out = String(text == null ? '' : text);
  applicableRewrites(platform).forEach(function (r) {
    var flags = r.re.flags.indexOf('g') >= 0 ? r.re.flags : r.re.flags + 'g';
    var rx = new RegExp(r.re.source, flags);
    var count = 0;
    out = out.replace(rx, function (m) {
      if (!m || m === r.to) return m;
      count++;
      return r.to;
    });
    if (count) {
      var found = null;
      for (var i = 0; i < changes.length; i++) {
        if (changes[i].id === r.id) { found = changes[i]; break; }
      }
      if (found) found.count += count;
      else changes.push({ id: r.id, label: r.label, group: r.group, count: count, to: r.to });
    }
  });
  return collapseRepeats(out);
}

// 删掉仍含硬红线词的行（只在改写无进展时作为兜底；保留至少 40 字）
function dropBlockedLines(text, scanRes) {
  if (!scanRes || !scanRes.blocked || !scanRes.blocked.length) return text;
  var words = [];
  scanRes.blocked.forEach(function (h) {
    (h.matched || []).forEach(function (w) { words.push(R.normalizeText(w)); });
  });
  if (!words.length) return text;
  var kept = String(text || '').split('\n').filter(function (line) {
    var n = R.normalizeText(line);
    return !words.some(function (w) { return w && n.indexOf(w) >= 0; });
  });
  var out = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return out.length >= 40 ? out : text;
}

// 超上限按整句裁；尽量保留结尾的话题标签（平台分发要用）
function trimTo(text, max) {
  var s = String(text || '');
  if (!max || s.length <= max) return s;

  var tags = '';
  var m = s.match(/(?:\s*#[^\s#]+)+\s*$/);
  if (m && m.index > 0 && m[0].length < max - 60) {
    tags = m[0];
    s = s.slice(0, m.index).trim();
    max = max - tags.length;
  }

  var out = '';
  var buf = '';
  for (var i = 0; i < s.length; i++) {
    buf += s[i];
    if ('。！？\n'.indexOf(s[i]) >= 0) {
      if ((out + buf).length > max) return (out.trim() + tags).trim();
      out += buf;
      buf = '';
    }
  }
  if ((out + buf).length <= max) return (out + buf + tags).trim();
  return (out.trim() + tags).trim();
}

function countChars(text) {
  return String(text || '').replace(/\s/g, '').length;
}

function summarize(fix) {
  if (fix.fallback) return '原文未能在保留语义的前提下过审，已替换为合规兜底话术';
  if (!fix.changed) return fix.platformName + '规则审核通过，未发现违禁表述';
  var parts = (fix.changes || []).map(function (c) {
    return c.label + '×' + c.count;
  });
  return '已按' + fix.platformName + '规则自动改写 ' + fix.changeCount + ' 处（' + parts.join('、') + '）';
}

// 审核并改写；不通过时返回 passed:false（由调用方决定重试或兜底）
function fix(text, opts) {
  opts = opts || {};
  var platform = platformOf(opts.platform);
  var maxChars = opts.maxChars == null ? platformMaxChars(platform) : Number(opts.maxChars) || 0;
  var original = String(text == null ? '' : text);
  var current = original;
  var changes = [];
  var attempts = 0;
  var scanRes;

  // 先无条件跑一遍改写：有些“敏感词”不是硬红线，但也应该主动清掉
  current = applyRewrites(current, platform, changes);
  scanRes = scan(current, { platform: platform, vertical: opts.vertical });

  while (!scanRes.passed && attempts < 8) {
    attempts++;
    var before = current;
    current = applyRewrites(current, platform, changes);
    if (current === before) current = dropBlockedLines(current, scanRes);
    if (current === before) break;
    scanRes = scan(current, { platform: platform, vertical: opts.vertical });
  }

  if (maxChars && current.length > maxChars) {
    current = trimTo(current, maxChars);
    scanRes = scan(current, { platform: platform, vertical: opts.vertical });
  }

  var changeCount = changes.reduce(function (n, c) { return n + c.count; }, 0);
  var out = {
    passed: scanRes.passed,
    platform: platform,
    platformName: platformName(platform),
    text: current,
    before: original,
    changed: current !== original,
    changeCount: changeCount,
    changes: changes,
    remaining: scanRes.blocked,
    warnings: scanRes.warnings,
    hits: scanRes.hits,
    attempts: attempts,
    maxChars: maxChars,
    chars: current.length,
    fallback: false,
    version: RULE_VERSION,
  };
  out.summary = summarize(out);
  return out;
}

// 审核并改写；仍不过就换成合规兜底话术，保证调用方拿到的内容一定能展示
function fixOrFallback(text, opts) {
  opts = opts || {};
  var f = fix(text, opts);
  if (f.passed) return f;

  var fallback = C.safeFallback({ vertical: opts.vertical });
  var fbScan = scan(fallback, { platform: opts.platform, vertical: opts.vertical });
  if (!fbScan.passed) {
    fallback = '房源具体情况以现场核验和书面合同为准，欢迎通过平台内咨询了解详情。';
    fbScan = scan(fallback, { platform: opts.platform, vertical: opts.vertical });
  }

  var out = {
    passed: fbScan.passed,
    platform: f.platform,
    platformName: f.platformName,
    text: fallback,
    before: f.before,
    changed: fallback !== f.before,
    changeCount: f.changeCount,
    changes: f.changes,
    remaining: fbScan.blocked,
    warnings: fbScan.warnings,
    hits: fbScan.hits,
    attempts: f.attempts,
    maxChars: f.maxChars,
    chars: fallback.length,
    fallback: true,
    version: RULE_VERSION,
  };
  out.summary = summarize(out);
  return out;
}

// 结果卡统一处理：返回浅拷贝，带上轻量 audit，避免把 before/after 全文写进 localStorage
function fixResult(result, opts) {
  var r = result || {};
  var platform = r.platformKey || (opts && opts.platform) || 'all';
  var f = fixOrFallback(r.text, {
    platform: platform,
    vertical: opts && opts.vertical,
    maxChars: r.maxChars || (opts && opts.maxChars) || platformMaxChars(platform),
  });

  return Object.assign({}, r, {
    text: f.text,
    chars: f.text.length,
    audit: {
      passed: f.passed,
      changed: f.changed,
      changeCount: f.changeCount,
      changes: f.changes.map(function (c) { return { label: c.label, count: c.count }; }),
      summary: f.summary,
      fallback: f.fallback,
      platform: f.platform,
      platformName: f.platformName,
      warnings: f.warnings.map(function (w) { return { group: w.group, matched: w.matched }; }),
      version: f.version,
    },
  });
}

module.exports = {
  VERSION: RULE_VERSION,
  platformOf: platformOf,
  platformName: platformName,
  platformMaxChars: platformMaxChars,
  rulesFor: rulesFor,
  scan: scan,
  fix: fix,
  fixOrFallback: fixOrFallback,
  fixResult: fixResult,
  trimTo: trimTo,
  countChars: countChars,
  summarize: summarize,
};
