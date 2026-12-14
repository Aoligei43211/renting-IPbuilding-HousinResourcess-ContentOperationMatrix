// 批量脚本计划：3 模型 × 3 风格 × 2 目标 = 18 条脚本包 + 3 周排期
// 纯函数、无网络，小程序 / H5 / Node 共用。
//
// 为什么是 18 条：一条选题只出一条稿，等于把「今天发什么」这件事每天都重做一遍。
// 拆成 18 条不是重复劳动 —— 模型换了结构、风格换了口吻、目标换了结尾动作，
// 同一条选题能覆盖「涨粉 / 获客 / 带看 / 去库存」四种用途，按周排期发出去。
//
// 每条正文都由零算力引擎现出（不同 seed + 不同骨架），再过四平台审核 + 发布体检，
// 所以 18 条里不会出现两条一模一样的口播稿。

var SPEC = require('../data/script-spec.js');
var local = require('./local-copy.js');
var SP = require('./script-pack.js');
var pubCheck = require('./publish-check.js');

var BATCH_MODELS = ['show', 'product', 'knowledge'];
var BATCH_STYLES = ['', 'account', 'truth'];
var BATCH_GOALS = ['lead', 'fans'];

// 18 条摊到 3 周：周一 / 周三 / 周五，中午 12 点与晚上 8 点各一条
var SLOT_DAYS = ['周一', '周三', '周五'];
var SLOT_TIMES = ['12:00', '20:00'];

function labelOf(list, key) {
  var hit = (list || []).filter(function (x) { return x.key === key; })[0];
  return hit ? hit.label : '';
}

function combos() {
  var out = [];
  BATCH_MODELS.forEach(function (m) {
    BATCH_STYLES.forEach(function (s) {
      BATCH_GOALS.forEach(function (g) {
        out.push({ modelKey: m, styleKey: s, goalKey: g });
      });
    });
  });
  return out;
}

function skeletonOf(modelKey) {
  return (SPEC.MODEL_SKELETON || {})[modelKey] || '';
}

// opts: { topic, vertical, platforms[], factCard, seed, startWeek }
function batch(opts) {
  var o = opts || {};
  var vertical = o.vertical === 'property' ? 'property' : 'rental';
  var topic = String(o.topic || '').trim();
  if (!topic) throw new Error('先填一个选题');

  var platforms = (o.platforms && o.platforms.length) ? o.platforms.slice() : ['douyin'];
  var list = combos();
  var items = [];
  var used = {};

  list.forEach(function (c, i) {
    var pk = platforms[i % platforms.length];
    var text = '';
    // 同一条选题要出 18 份不同的正文：换 seed + 换骨架，重复就再换一次
    for (var attempt = 0; attempt < 4 && !text; attempt++) {
      var rows;
      try {
        rows = local.generateFromTopic({
          vertical: vertical,
          topic: topic,
          platformKeys: [pk],
          style: skeletonOf(c.modelKey),
          seed: ((o.seed || 0) * 100) + i * 7 + attempt,
        });
      } catch (e) {
        rows = [];
      }
      var t = rows && rows[0] && rows[0].text;
      if (t && !used[t]) { used[t] = 1; text = t; }
    }
    if (!text) return;

    var pack;
    try {
      pack = SP.build({
        text: text,
        topic: topic,
        vertical: vertical,
        platformKey: pk,
        modelKey: c.modelKey,
        styleKey: c.styleKey,
        goalKey: c.goalKey,
        factCard: o.factCard || null,
        seed: i + 1,
      });
    } catch (e) {
      return;
    }

    items.push({
      i: items.length + 1,
      platformKey: pk,
      platformName: pack.meta.platformName,
      modelKey: c.modelKey,
      modelLabel: pack.meta.modelLabel,
      styleKey: c.styleKey,
      styleLabel: pack.meta.styleLabel || '本人口吻',
      goalKey: c.goalKey,
      goalLabel: pack.meta.goalLabel,
      pack: pack,
    });
  });

  // 18 条摊到 3 周，标题不能撞：撞了就从这条自己的备选标题里换一句没被用过的。
  // 平台对「同一账号连续发近似标题」是敏感的，排期表上看着一样也容易发错。
  var usedTitles = {};
  var spec = require('../data/publish-spec.js');
  items.forEach(function (it) {
    var pub = it.pack.publish;
    if (!usedTitles[pub.title]) { usedTitles[pub.title] = 1; return; }
    var max = spec.get(it.platformKey).title.display;
    var alt = (pub.altTitles || []).filter(function (t) {
      return t && !usedTitles[t];
    })[0];
    if (alt) {
      var t = alt.length > max ? alt.slice(0, max) : alt;
      pub.title = t;
      pub.altTitles = pub.altTitles.filter(function (x) { return x !== t; });
      usedTitles[t] = 1;
    } else {
      usedTitles[pub.title] = (usedTitles[pub.title] || 0) + 1;
    }
  });

  var schedule = items.map(function (it, idx) {
    var week = Math.floor(idx / 6) + 1;
    var k = idx % 6;
    return {
      week: week,
      day: SLOT_DAYS[Math.floor(k / 2)],
      time: SLOT_TIMES[k % 2],
      i: it.i,
      platformKey: it.platformKey,
      platformName: it.platformName,
      modelLabel: it.modelLabel,
      styleLabel: it.styleLabel,
      goalLabel: it.goalLabel,
      title: it.pack.publish.title,
      duration: it.pack.meta.duration,
      chars: it.pack.meta.chars,
      ready: it.pack.publish.ready,
      specScore: it.pack.publish.score,
    };
  });

  return {
    topic: topic,
    vertical: vertical,
    platforms: platforms,
    count: items.length,
    items: items,
    schedule: schedule,
    ruleVersion: pubCheck.VERSION,
    specVersion: SPEC.VERSION,
  };
}

// 排期 CSV：直接给剪辑/运营，BOM 由调用方加
function scheduleCsv(plan) {
  var head = '周次,星期,时间,序号,平台,模型,风格,目标,标题,时长,字数,发布体检\n';
  var rows = (plan.schedule || []).map(function (r) {
    var cells = [
      '第' + r.week + '周', r.day, r.time, r.i + '', r.platformName,
      r.modelLabel, r.styleLabel, r.goalLabel,
      r.title, r.duration, r.chars + '', r.ready ? '可发 ' + r.specScore : '需改 ' + r.specScore,
    ];
    return cells.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(',');
  });
  return head + rows.join('\n');
}

// 全部脚本包纯文本：一条一段，含标题/话题/分镜/体检结论，方便整段贴给剪辑
function planText(plan) {
  var out = ['【选题】' + (plan.topic || '') + '　共 ' + plan.count + ' 条 · 3 周排期'];
  (plan.items || []).forEach(function (it) {
    var p = it.pack;
    out.push('');
    out.push('—— 第 ' + it.i + ' 条 · ' + it.platformName + ' · ' + it.modelLabel + ' · ' + it.styleLabel + ' · ' + it.goalLabel + ' ——');
    out.push('标题：' + p.publish.title);
    out.push('话题：' + (p.publish.tags || []).join(' '));
    out.push('时长：' + p.meta.duration + '　字数：' + p.meta.chars + '　体检：' + (p.publish.ready ? '可发' : '需改') + ' ' + p.publish.score);
    out.push('正文：' + p.text);
    out.push('分镜：');
    (p.shots || []).forEach(function (s) {
      out.push('  ' + s.t + ' ' + s.size + '：' + s.frame + (s.caption ? '（字幕：' + s.caption + '）' : ''));
    });
  });
  return out.join(String.fromCharCode(10));
}

module.exports = {
  batch: batch,
  combos: combos,
  scheduleCsv: scheduleCsv,
  planText: planText,
  BATCH_MODELS: BATCH_MODELS,
  BATCH_STYLES: BATCH_STYLES,
  BATCH_GOALS: BATCH_GOALS,
};
