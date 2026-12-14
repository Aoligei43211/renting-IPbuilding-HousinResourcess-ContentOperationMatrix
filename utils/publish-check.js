// 发布体检引擎：把「一条稿 + 它的标题/话题/封面/时长」按平台发布规格逐项过一遍
// 纯函数、无网络，双端共用（小程序 / H5 / Node）。
//
// 与 utils/copy-audit.js 的分工：
//   copy-audit → 内容能不能过审（词表 + 自动改写）
//   publish-check → 这份物料能不能直接发（字数 / 话题数 / 封面字数 / 时长 / 引导语 / 全字段复扫）
//
// 输出里的 items 每条都带 level：
//   pass 达标 / warn 能发但会被截断或吃亏 / fail 发不出去或大概率被驳回
// ready = 没有 fail。score 只做提示，不阻断。

var P = require('../data/publish-spec.js');
var copyAudit = require('./copy-audit.js');

function plainChars(s) {
  return String(s == null ? '' : s).replace(/\s+/g, '').length;
}

function secondsOf(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  var m = /(\d+)/.exec(String(v == null ? '' : v));
  return m ? Number(m[1]) : 0;
}

function toText(x) {
  if (x == null) return '';
  if (typeof x === 'string') return x;
  return String(x.text || '');
}

function normalizeTags(list) {
  var out = [];
  (list || []).forEach(function (t) {
    var s = String(t == null ? '' : t).trim();
    if (!s) return;
    s = s.replace(/\s+/g, '');
    if (s.charAt(0) !== '#') s = '#' + s;
    if (out.indexOf(s) < 0) out.push(s);
  });
  return out;
}

function clampText(s, max) {
  var t = String(s || '');
  if (!max || plainChars(t) <= max) return t;
  return t.slice(0, max);
}

// input: { platform, titles[], text, tags[], covers[], duration(秒或 '58s'), comments, firstLine }
function check(input) {
  var o = input || {};
  var spec = P.get(o.platform);
  var items = [];
  var fixes = [];

  function add(key, label, level, value, msg) {
    items.push({ key: key, label: label, level: level, value: value || '', msg: msg || '' });
  }

  // ---------- 1. 标题 ----------
  var titleList = (o.titles || []).map(toText).filter(Boolean);
  var title = titleList[0] || '';
  if (!title) {
    add('title', '标题', 'warn', '缺', '这条还没有标题，发布时至少要定一个');
  } else {
    var tc = plainChars(title);
    if (tc > spec.title.field) {
      title = clampText(title, spec.title.display);
      fixes.push('标题超字段上限，已裁到 ' + spec.title.display + ' 字');
      add('title', '标题', 'fail', tc + ' / 上限 ' + spec.title.field, '超出输入框上限，发布时会被截断：' + spec.title.note);
    } else if (tc > spec.title.display) {
      title = clampText(title, spec.title.display);
      fixes.push('标题超展示位，已裁到 ' + spec.title.display + ' 字');
      add('title', '标题', 'warn', tc + ' / 展示 ' + spec.title.display, '超出信息流展示字数，后 ' + (tc - spec.title.display) + ' 字会被省略号吃掉');
    } else if (spec.title.sweet && (tc < spec.title.sweet[0] || tc > spec.title.sweet[1])) {
      add('title', '标题', 'warn', tc + ' 字', '建议 ' + spec.title.sweet[0] + '–' + spec.title.sweet[1] + ' 字，现在偏' + (tc < spec.title.sweet[0] ? '短' : '长'));
    } else {
      add('title', '标题', 'pass', tc + ' 字', spec.title.note);
    }
    if (title.indexOf('#') >= 0) {
      title = title.replace(/#[^\s#]+/g, '').trim();
      fixes.push('标题里的标签已移出（标签走话题栏）');
      add('title_tag', '标题不带标签', 'warn', '已移出', '标签放进话题栏，标题里出现会被当成正文');
    }
  }

  // ---------- 2. 开头钩子 ----------
  var firstLine = String(o.firstLine || '').split(/[。！？\n]/)[0] || '';
  if (firstLine) {
    var hc = plainChars(firstLine);
    if (hc > 30) add('hook', '开头钩子', 'warn', hc + ' 字', '第一句超过 30 字，完播率会掉；压到 20 字内更好');
    else add('hook', '开头钩子', 'pass', hc + ' 字', '第一句承担完播，别再铺垫');
  }

  // ---------- 3. 正文 / 描述 ----------
  var body = String(o.text || '');
  var bc = plainChars(body);
  var tagChars = normalizeTags(o.tags).join(' ').length;
  var total = bc + tagChars;
  if (total > spec.body.max) {
    add('body', '正文（含话题）', 'fail', total + ' / 上限 ' + spec.body.max,
      '超平台正文上限 ' + (total - spec.body.max) + ' 字，发布时会被拒或截断');
  } else if (spec.body.sweet && total < spec.body.sweet[0]) {
    add('body', '正文（含话题）', 'warn', total + ' / 上限 ' + spec.body.max,
      '偏短，建议 ' + spec.body.sweet[0] + '–' + spec.body.sweet[1] + ' 字，撑不住信息量');
  } else {
    add('body', '正文（含话题）', 'pass', total + ' / 上限 ' + spec.body.max, spec.body.note);
  }

  // ---------- 4. 话题数量 ----------
  var tags = normalizeTags(o.tags);
  if (tags.length > spec.tags.max) {
    tags = tags.slice(0, spec.tags.max);
    fixes.push('话题超量，已收到 ' + spec.tags.max + ' 个');
    add('tags', '话题数量', 'warn', '已收到 ' + spec.tags.max + ' 个', '话题太多会稀释分发：' + spec.tags.note);
  } else if (tags.length < spec.tags.min) {
    var pool = spec.tagPool || [];
    var need = spec.tags.min - tags.length;
    for (var i = 0; i < pool.length && need > 0; i++) {
      if (tags.indexOf(pool[i]) < 0) { tags.push(pool[i]); need--; }
    }
    fixes.push('话题不足，已按平台常用话题补到 ' + tags.length + ' 个');
    add('tags', '话题数量', 'warn', '已补到 ' + tags.length + ' 个', '少于 ' + spec.tags.min + ' 个：' + spec.tags.note);
  } else {
    add('tags', '话题数量', 'pass', tags.length + ' 个', spec.tags.note);
  }

  // ---------- 5. 封面字数 ----------
  var covers = (o.covers || []).map(toText).filter(Boolean);
  if (!covers.length) {
    add('cover', '封面', 'warn', '缺', '封面要单独做一张：' + spec.cover.note);
  } else {
    var over = covers.filter(function (c) { return plainChars(c) > spec.cover.max; });
    if (over.length) {
      covers = covers.map(function (c) { return clampText(c, spec.cover.max); });
      fixes.push('封面字超 ' + spec.cover.max + '，已裁');
      add('cover', '封面', 'warn', over.length + ' 条超字', '封面字超 ' + spec.cover.max + '：' + spec.cover.note);
    } else {
      add('cover', '封面', 'pass', covers.length + ' 条 · ≤' + spec.cover.max + ' 字', spec.cover.note);
    }
  }

  // ---------- 6. 时长 ----------
  var sec = secondsOf(o.duration);
  if (!sec) {
    add('duration', '时长', 'warn', '未知', '口播稿按时长换算（4 字/秒）再定分镜');
  } else if (sec > spec.duration.max) {
    add('duration', '时长', 'fail', sec + 's / 上限 ' + spec.duration.max + 's', '超出平台时长上限，发不出去');
  } else if (sec > spec.duration.sweet[1] || sec < spec.duration.sweet[0]) {
    add('duration', '时长', 'warn', sec + 's', '建议 ' + spec.duration.sweet[0] + '–' + spec.duration.sweet[1] + 's：' + spec.duration.note);
  } else {
    add('duration', '时长', 'pass', sec + 's', spec.duration.note);
  }

  // ---------- 7. 结尾引导 ----------
  var tail = body.slice(-40);
  if (!/评论区|平台内|问我|私信|说一声|留言/.test(tail)) {
    add('cta', '结尾引导', 'warn', '未命中', '最后一句没有引导，评论/咨询会少一截；写「评论区说一声」即可');
  } else {
    add('cta', '结尾引导', 'pass', '有', '引导语只写评论区/平台内咨询，不写联系方式');
  }

  // ---------- 8. 全字段合规复扫（标题/正文/话题/封面/置顶评论 一起扫） ----------
  var comments = o.comments || {};
  var bundle = [title, body, tags.join(' '), covers.join(' '), comments.pinned || '', comments.guide || ''].join('\n');
  var scanned = null;
  try {
    scanned = copyAudit.scan(bundle, { platform: spec.key });
  } catch (e) { scanned = null; }
  if (scanned && !scanned.passed) {
    var names = scanned.blocked.map(function (h) { return h.label + '（' + (h.matched || []).join('/') + '）'; });
    add('audit', '全字段审核', 'fail', scanned.blocked.length + ' 处', '标题/话题/封面里还有违禁表述：' + names.slice(0, 3).join('；'));
  } else {
    add('audit', '全字段审核', 'pass', '通过', '标题、正文、话题、封面、置顶评论按' + spec.name + '规则扫过');
  }

  var fails = items.filter(function (x) { return x.level === 'fail'; }).length;
  var warns = items.filter(function (x) { return x.level === 'warn'; }).length;
  var score = Math.max(0, 100 - fails * 25 - warns * 6);

  return {
    platform: spec.key,
    platformName: spec.name,
    spec: spec,
    ready: fails === 0,
    score: score,
    fails: fails,
    warns: warns,
    items: items,
    fixes: fixes,
    title: title,
    altTitles: titleList.slice(1),
    tags: tags,
    covers: covers,
    version: P.VERSION
  };
}

module.exports = {
  check: check,
  plainChars: plainChars,
  normalizeTags: normalizeTags,
  secondsOf: secondsOf,
  VERSION: P.VERSION
};
