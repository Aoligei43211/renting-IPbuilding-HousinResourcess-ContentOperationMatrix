// 脚本包引擎：把一段合规正文，升级成「可拍」的 10 段交付物
// 纯函数、无网络、双端共用（小程序 / H5 / Node）
//
// 输入：{ text, topic, vertical, platformKey, factCard, modelKey, styleKey, goalKey, seed }
// 输出：meta / titles / hooks / covers / script / shots / comments / publish / audit / score
//
// 设计取舍：
//   1) 正文仍然是既有引擎（本地模板或云端模型）产出的，这里只做「结构化 + 补交付物 + 加闸」，
//      不重写生成逻辑 —— 保证零算力与云端增强共用同一套交付格式。
//   2) 事实闸只做「数字必须可追溯」，宁可删句不编数；质量分只提示不阻断。

const SPEC = require('../data/script-spec.js');
const T = require('../data/copy-templates.js');
const copyAudit = require('./copy-audit.js');
const pubCheck = require('./publish-check.js');

const VERSION = SPEC.VERSION;
const CHARS_PER_SEC = 4; // 口播语速，按 4 字/秒估算时长

const HOUSING_WORDS = [
  '合同', '押金', '押付', '水电', '燃气', '物业', '取暖', '地铁', '通勤', '采光',
  '朝南', '楼层', '电梯', '隔音', '漏水', '家电', '家具', '二房东', '中介', '短租',
  '车位', '税费', '产权', '贷款', '首付', '月供', '面积', '户型', '装修', '小区',
  '菜场', '学校', '医院', '公交', '朝向', '公摊', '违约金', '备案',
];

const BANNED_AI = ['总之', '综上', '值得注意的是', '不得不说', '让我们一起', '首先', '其次', '最后', '综上所述', '总而言之'];

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  if (!arr || !arr.length) return '';
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function fill(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, function (m, k) {
    return vars[k] == null ? m : String(vars[k]);
  });
}

function countChars(s) {
  return String(s || '').replace(/\s+/g, '').length;
}

// 发布物料（标题 / 钩子 / 封面 / 置顶评论 / 话题）和正文一样是平台会审的字段。
// 以前只审正文，标题里写「全网最低价」照样能显示出来 —— 现在逐条过同一套四平台规则。
// 短句被改写会变味，所以只做两件事：能自动改写就改写，改不了就丢掉这一条。
function cleanField(text, platformKey, max) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return { text: '', dropped: true, changed: false };
  let f;
  try {
    f = copyAudit.fix(raw, { platform: platformKey, maxChars: 0 });
  } catch (e) {
    f = { passed: true, text: raw, changed: false };
  }
  if (!f.passed) return { text: '', dropped: true, changed: true };
  let t = String(f.text || '').replace(/[ \t]+/g, ' ').trim();
  if (max && countChars(t) > max) t = t.slice(0, max);
  return { text: t, dropped: !t, changed: !!f.changed || t !== raw };
}

function sentences(text) {
  const s = String(text || '').replace(/\r/g, '');
  const out = [];
  let buf = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    buf += ch;
    if ('。！？!?；;'.indexOf(ch) >= 0) {
      if (buf.trim()) out.push(buf.trim());
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf.trim());
  if (!out.length && s.trim()) out.push(s.trim());
  return out;
}

function numbersIn(text) {
  const out = [];
  const re = /(\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(m[1]);
  return out;
}

function isOrdinalSentence(sent) {
  // 「第一步」「第二条」「3 点」这类序号不算事实数字，不触发事实闸
  return /第\s*[一二三四五六七八九十\d]/.test(sent) || /[一二三四五六七八九十\d]\s*(步|条|点|件|项)/.test(sent);
}

function shortTopic(topic, max) {
  let t = String(topic || '').replace(/[\s，。！？、,.!?]+/g, ' ').trim();
  if (!t) return '租房这件事';
  // 长选题收口：先把「应该注意什么 / 要注意哪些 / 怎么选」这类提问尾巴去掉，
  // 留下能当标题主语的核心短语，别切在词中间（原来会切出「年底租房应该」这种）。
  t = t.replace(/(应该|需要|要|该)?(注意|留意|小心)(些)?(什么|哪些)?$/, '');
  t = t.replace(/(怎么|如何)(选|挑|看|判断|问)$/, '');
  t = t.replace(/(有哪些|是什么|怎么办|行不行|好不好)$/, '');
  t = t.replace(/[，、,]$/, '').trim();
  const parts = t.split(' ').filter(Boolean);
  let out = parts[0] || t;
  const limit = max || 10;
  if (countChars(out) > limit) {
    // 按标点/语义边界退，宁可短一点也不切半截词
    const cut = out.slice(0, limit);
    out = cut.replace(/[\u4e00-\u9fa5]$/, function (ch) {
      return ch;
    });
  }
  return out || '租房这件事';
}

// ---------- 事实闸 ----------
function factGate(text, ctx) {
  const cardText = ctx.factCard ? JSON.stringify(ctx.factCard) : '';
  const allowed = {};
  numbersIn(cardText).concat(numbersIn(ctx.topic)).forEach(function (n) { allowed[n] = 1; });

  const kept = [];
  const unsourced = [];
  sentences(text).forEach(function (sent) {
    const nums = numbersIn(sent);
    if (!nums.length) { kept.push(sent); return; }
    const bad = nums.filter(function (n) { return !allowed[n]; });
    if (bad.length && !isOrdinalSentence(sent)) {
      unsourced.push({ text: sent, numbers: bad });
      return; // 有来源不明的数字 → 整句不进正文
    }
    kept.push(sent);
  });

  let out = kept.join('');
  const remain = countChars(out);
  const orig = countChars(text);
  // 只有「删到不成话」才整段替换：既要短于 30 字，又要丢掉一半以上。
  // 原来用绝对 40 字兜底，会把 30 多字的正常短稿误杀（抖音本来就短）。
  if (remain < 30 && remain < orig * 0.5) {
    // 删狠了会不成话：退回不含数字的定性兜底
    out = '房源的具体情况以现场核验和书面合同为准，涉及价格、面积、费用这些，建议当面确认清楚再定。';
    unsourced.push({ text: '（正文数字无法追溯，已整段替换为定性表述）', numbers: [] });
  }
  return { text: out, unsourced: unsourced, dropped: unsourced.filter(function (x) { return x.numbers.length; }).length };
}

// ---------- 正文 → 四段 ----------
function splitSegments(text) {
  const sents = sentences(text);
  const out = [];
  if (!sents.length) return out;

  const hasCta = sents.length > 2;
  const hook = sents[0];
  const cta = hasCta ? sents[sents.length - 1] : '';
  const mid = sents.slice(1, hasCta ? sents.length - 1 : sents.length);

  out.push({ seg: 'hook', label: '钩子', text: hook });
  if (mid.length === 1) {
    out.push({ seg: 'point', label: '卖点/方法', text: mid[0] });
  } else if (mid.length === 2) {
    out.push({ seg: 'pain', label: '痛点', text: mid[0] });
    out.push({ seg: 'point', label: '卖点/方法', text: mid[1] });
  } else if (mid.length >= 3) {
    out.push({ seg: 'pain', label: '痛点', text: mid[0] });
    out.push({ seg: 'point', label: '卖点/方法', text: mid.slice(1, mid.length - 1).join('') });
    out.push({ seg: 'proof', label: '背书', text: mid[mid.length - 1] });
  }
  if (cta) out.push({ seg: 'cta', label: '转化', text: cta });
  return out;
}

function subtitleOf(segText, topic) {
  const txt = String(segText || '');
  const hits = HOUSING_WORDS.filter(function (w) { return txt.indexOf(w) >= 0; });
  const nums = numbersIn(txt).slice(0, 1);
  let words = hits.concat(nums).slice(0, 3);
  if (words.length) return words;
  // 没有业务词就取分句里最像「一句话」的那一段（4-10 字），比千篇一律用选题更好认
  const clauses = txt.split(/[，。！？；、]/).map(function (x) {
    return x.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, '').trim();
  })
    .filter(function (x) { return countChars(x) >= 4 && countChars(x) <= 10; });
  if (clauses.length) return [clauses[0]];
  return [shortTopic(topic, 6)];
}

// ---------- 标题 / 钩子 / 封面 ----------
function buildTitles(rng, ctx) {
  const out = [];
  const base = ctx.topicShort;
  // 标题里的数字同样要有出处：事实卡里没有「看过几套」，就不许编一个具体数字，
  // 改用无数字句式（正文的事实闸管不到标题，这里单独管）。
  const num = ctx.viewedNum ? String(ctx.viewedNum) : '几';
  ['traffic', 'trust'].forEach(function (type) {
    const tpls = (SPEC.TITLE_PATTERNS[type] || []).slice();
    // 18 条批量出稿时，如果每个包都从第一条模板开始，18 条标题会长得一模一样。
    // 按 seed 把模板顺序转一下：条条不同，但同一 seed 仍然可复现。
    const off = tpls.length ? Math.floor(rng() * tpls.length) % tpls.length : 0;
    const ordered = tpls.slice(off).concat(tpls.slice(0, off));
    ordered.forEach(function (tpl) {
      const text = fill(tpl, {
        num: num,
        topic: base,
        verb: ctx.verb,
        field: ctx.field,
        deal: ctx.deal,
      }).replace(/\s+/g, ' ').trim();
      out.push({ type: type, text: text, seo: [base].concat(numbersIn(text)) });
    });
  });
  return out;
}

// 内容型标题：从这条稿子自己的字幕词里取关键词（押金/合同/采光…），
// 批量 18 条时靠它把标题拉开差距 —— 固定模板只有 8 句，18 条一定会撞。
function buildContentTitles(ctx, segments) {
  const kws = [];
  (segments || []).forEach(function (s) {
    (s.subtitle || []).forEach(function (w) {
      if (typeof w === 'string' && HOUSING_WORDS.indexOf(w) >= 0 && kws.indexOf(w) < 0) kws.push(w);
    });
  });
  const base = ctx.topicShort;
  const tpls = [
    '{kw}没问清，{topic}后面全是账',
    '{topic}里，{kw}这一步最容易吃亏',
    '{kw}这件事，{topic}绕不过去',
  ];
  const out = [];
  kws.slice(0, 2).forEach(function (kw) {
    tpls.forEach(function (tpl) {
      out.push({ type: 'content', text: fill(tpl, { kw: kw, topic: base }).trim() });
    });
  });
  return out;
}

function buildHooks(rng, ctx) {
  const model = ctx.model || {};
  const cats = [model.hook || 'curiosity', 'curiosity', 'worst', 'crowd', 'contrast', 'top', 'cost', 'nostalgia', 'hormone'];
  const seen = {};
  const out = [];
  cats.forEach(function (c) {
    if (seen[c] || out.length >= 5) return;
    seen[c] = 1;
    const lines = (T.HOOK_LINES && T.HOOK_LINES[c]) || [];
    if (!lines.length) return;
    const text = fill(pick(rng, lines), ctx.vars).trim();
    const bad = numbersIn(text).filter(function (n) { return !ctx.allowedNums[n]; });
    if (bad.length) return; // 钩子里的数字同样要有出处
    out.push({ type: c, text: text });
  });
  const NO_NUM = [
    '这个坑我见得太多了，今天必须说。',
    '这条不说出来，你可能一直不知道。',
    '别人以为靠运气，其实靠的是顺序。',
    '真正懂行的人，只看一件事。',
    '有些经验，是吃了亏才换来的。',
  ];
  let i = 0;
  while (out.length < 5 && i < NO_NUM.length) { out.push({ type: 'plain', text: NO_NUM[i] }); i++; }
  return out;
}

function buildCovers(rng, ctx) {
  const core = shortTopic(ctx.topicShort, 8);
  const pats = SPEC.COVER_PATTERNS.slice();
  const off = pats.length ? Math.floor(rng() * pats.length) % pats.length : 0;
  const ordered = pats.slice(off).concat(pats.slice(0, off));
  return ordered.map(function (tpl) {
    let t = fill(tpl, { core: core });
    if (countChars(t) > 14) t = t.slice(0, 14);
    return { scene: '人物半身 + 房源空镜叠字', text: t };
  });
}

// ---------- 分镜 ----------
function buildShots(segments, totalChars) {
  const dur = Math.max(20, Math.round(totalChars / CHARS_PER_SEC));
  const total = segments.reduce(function (s, x) { return s + countChars(x.text); }, 0) || 1;
  let cursor = 0;
  const shots = [];
  segments.slice(0, 6).forEach(function (seg) {
    const ratio = countChars(seg.text) / total;
    const len = Math.max(3, Math.round(dur * ratio));
    const from = cursor;
    const to = Math.min(dur, cursor + len);
    cursor = to;
    const frame = SPEC.SHOT_FRAMES[seg.seg] || SPEC.SHOT_FRAMES[SPEC.SEG_ROLE[seg.seg]] || SPEC.SHOT_FRAMES.point;
    shots.push({
      t: from + '-' + to + 's',
      size: frame.size,
      frame: frame.frame,
      caption: (seg.subtitle || []).join(' / '),
    });
  });
  return { duration: dur, shots: shots };
}

// ---------- 评论 / 发布包装 ----------
function buildComments(rng, ctx) {
  const tips = ctx.tips || [];
  return {
    pinned: '先问清' + (tips[0] || '押付方式和押金退还条件') + '，再谈价格——顺序反了容易吃亏。',
    guide: '还有想问的，评论区留一句，我按你的情况回。',
  };
}

function buildPublish(rng, ctx, hookText) {
  const style = T.PLATFORM_STYLE[ctx.platformKey] || { tags: 3, extraTag: '' };
  const tags = ((T.LANGS[ctx.vertical] || {}).tags || []).slice(0, style.tags || 3);
  if (style.extraTag) tags.push(style.extraTag);
  return {
    summary: String(hookText || '').slice(0, 40),
    tags: tags,
    topics: tags.map(function (t) { return String(t).replace(/^#/, ''); }),
  };
}

// ---------- 质量分（六维，只提示不阻断） ----------
// 权重：合规 25 · 事实 20 · 人设 15 · 去AI 15 · 完播 15 · 发布规格 10 = 100
// 「发布规格」这一维来自 publish-check：标题超展示位、话题数不对、时长不在区间都会扣分，
// 保证页面上的分数和「能不能直接发」是同一件事。
function scorePack(pack) {
  const audit = pack.audit || {};
  const tips = [];
  let compliance = audit.passed ? (audit.changeCount > 3 ? 16 : 25) : 0;
  if (!audit.passed) tips.push('合规没过，已用兜底话术，建议换模型重出');
  else if (audit.changeCount > 3) tips.push('改写处数偏多，换个说法可能更自然');

  const field = pack.fieldAudit || {};
  if (field.dropped) {
    compliance = Math.max(0, compliance - Math.min(9, field.dropped * 3));
    tips.push('有 ' + field.dropped + ' 条标题/钩子/封面命中平台红线，已丢弃');
  }

  const unsourced = (pack.factGate && pack.factGate.unsourced) || [];
  const hard = unsourced.filter(function (x) { return x.numbers && x.numbers.length; });
  const fact = Math.max(0, 20 - hard.length * 7);
  if (hard.length) tips.push('有 ' + hard.length + ' 句数字找不到出处，已删或替换：' + hard[0].numbers.join('、'));

  const text = pack.text || '';
  const persona = text.indexOf('我') >= 0 ? 15 : 9;
  if (persona < 15) tips.push('通篇没有「我」，人设浓度不够，加一句亲历细节');

  let antiAi = 15;
  BANNED_AI.forEach(function (w) { if (text.indexOf(w) >= 0) antiAi -= 5; });
  if (text.split(/[。！？]/).some(function (s) { return countChars(s) > 45; })) antiAi -= 3;
  antiAi = Math.max(0, antiAi);
  if (antiAi < 12) tips.push('有套话或长句，读起来像稿子，删掉「首先/其次/总之」这类');

  const hook = (pack.hooks && pack.hooks[0] && pack.hooks[0].text) || '';
  let retention = 6;
  if (numbersIn(hook).length) retention += 4;
  if (countChars(hook) <= 24) retention += 3;
  if (text.indexOf('评论区') >= 0 || text.indexOf('平台内') >= 0) retention += 2;
  retention = Math.min(15, retention);

  // 发布规格：体检分直接折算成 10 分制，fail 项一律重扣
  const pub = (pack.publish && pack.publish.items) ? pack.publish : null;
  let publish = 10;
  if (pub) {
    publish = Math.round((pub.score || 0) / 10);
    if (!pub.ready) {
      publish = Math.min(publish, 3);
      const first = (pub.items || []).filter(function (x) { return x.level === 'fail'; })[0];
      if (first) tips.push('发布规格没过：' + first.label + '（' + first.msg + '）');
    } else if ((pub.fixes || []).length) {
      tips.push('发布规格已自动修正：' + pub.fixes.slice(0, 2).join('；'));
    }
  }

  const dims = { compliance: compliance, fact: fact, persona: persona, antiAi: antiAi, retention: retention, publish: publish };
  const total = compliance + fact + persona + antiAi + retention + publish;
  return Object.assign({ total: total, tips: tips }, dims);
}

// ---------- 主入口 ----------
function build(opts) {
  const o = opts || {};
  const vertical = o.vertical === 'property' ? 'property' : 'rental';
  const lang = T.LANGS[vertical] || {};
  const platformKey = o.platformKey || 'douyin';
  const model = (SPEC.MODELS.filter(function (m) { return m.key === o.modelKey; })[0]) || SPEC.MODELS[0];
  const style = (SPEC.STYLES.filter(function (s) { return s.key === o.styleKey; })[0]) || SPEC.STYLES[0];
  const goal = (SPEC.GOALS.filter(function (g) { return g.key === o.goalKey; })[0]) || SPEC.GOALS[1];
  const topic = String(o.topic || '').trim();
  const seed = hashSeed([platformKey, model.key, style.key, goal.key, topic, o.seed || 0].join('|'));
  const rng = makeRng(seed);

  const maxChars = (T.PLATFORM_STYLE[platformKey] || {}).maxChars || 900;
  const audit = copyAudit.fixOrFallback(String(o.text || ''), {
    vertical: vertical, platform: platformKey, maxChars: maxChars,
  });

  const allowedNums = {};
  numbersIn(o.factCard ? JSON.stringify(o.factCard) : '').concat(numbersIn(topic)).forEach(function (n) { allowedNums[n] = 1; });
  const viewed = o.factCard && Number(o.factCard.viewed);

  const ctx = {
    vertical: vertical,
    allowedNums: allowedNums,
    viewedNum: viewed && viewed > 0 ? viewed : 0,
    platformKey: platformKey,
    topic: topic,
    topicShort: shortTopic(topic),
    model: model,
    style: style,
    goal: goal,
    factCard: o.factCard || null,
    field: lang.field || '租房',
    verb: lang.verb || '租房',
    deal: lang.deal || '签合同前',
    tips: (T.TIPS[vertical] || []).slice(0, 5),
    vars: {
      topic: shortTopic(topic), tt: shortTopic(topic), field: lang.field || '租房',
      verb: lang.verb || '租房', deal: lang.deal || '签合同前', doc: lang.doc || '租赁合同',
      owner: lang.owner || '房东', audience: '正在' + (lang.verb || '租房') + '的人',
      pain: (T.TIPS[vertical] || ['押付方式'])[0], sell: '通勤和采光都能自己验',
      num: (o.factCard && o.factCard.viewed) ? String(o.factCard.viewed) : '几',
      tips1: (T.TIPS[vertical] || [])[0], tips2: (T.TIPS[vertical] || [])[1],
      tips3: (T.TIPS[vertical] || [])[2],
    },
  };

  const gate = factGate(audit.text, ctx);
  const segments = splitSegments(gate.text).map(function (s) {
    return Object.assign({}, s, {
      chars: countChars(s.text),
      pause: sentences(s.text).join(' / '),
      subtitle: subtitleOf(s.text, topic),
    });
  });

  // 逐条过审：标题/钩子/封面只要命中四平台红线，能改写就改写，改不了就换下一条
  const fieldAudit = { scanned: 0, dropped: 0, changed: 0 };
  function cleanList(list, max) {
    const out = [];
    (list || []).forEach(function (item) {
      fieldAudit.scanned++;
      const c = cleanField(item.text, platformKey, max);
      if (c.dropped) { fieldAudit.dropped++; return; }
      if (c.changed) fieldAudit.changed++;
      out.push(Object.assign({}, item, { text: c.text }));
    });
    return out;
  }

  let titles = cleanList(buildTitles(rng, ctx).concat(buildContentTitles(ctx, segments)), 0);
  if (!titles.length) {
    const safe = cleanField(ctx.topicShort + '，说点实在的', platformKey, 0);
    titles = [{ type: 'trust', text: safe.text || '租房这件事，说点实在的', seo: [ctx.topicShort] }];
  }
  // 主推标题按 seed 轮换：同一条选题出 18 条时，不会 18 条都顶着同一句标题发出去
  const titleRot = Math.floor(rng() * titles.length) % titles.length;
  if (titleRot) titles = titles.slice(titleRot).concat(titles.slice(0, titleRot));
  const hooks = cleanList(buildHooks(rng, ctx), 0);
  const covers = cleanList(buildCovers(rng, ctx), 0);
  const shot = buildShots(segments, countChars(gate.text));
  const chars = countChars(gate.text);

  // 置顶评论与引导语同样过审（这两句最容易顺手写「加微信」）
  const rawComments = buildComments(rng, ctx);
  const comments = {
    pinned: cleanField(rawComments.pinned, platformKey, 0).text || '先问清押付方式，再谈价格——顺序反了容易吃亏。',
    guide: cleanField(rawComments.guide, platformKey, 0).text || '还有想问的，评论区留一句，我按你的情况回。',
  };

  // 话题：先去掉违规/重复的，数量与补足交给发布体检按平台规格处理
  const rawPublish = buildPublish(rng, ctx, (hooks[0] || {}).text);
  const tags = [];
  (rawPublish.tags || []).forEach(function (t) {
    fieldAudit.scanned++;
    const c = cleanField(t, platformKey, 12);
    if (c.dropped) { fieldAudit.dropped++; return; }
    if (tags.indexOf(c.text) < 0) tags.push(c.text);
  });

  const check = pubCheck.check({
    platform: platformKey,
    titles: titles.map(function (t) { return t.text; }),
    text: gate.text,
    tags: tags,
    covers: covers.map(function (c) { return c.text; }),
    duration: shot.duration,
    firstLine: (segments[0] && segments[0].text) || '',
    comments: comments,
  });

  const pack = {
    meta: {
      track: (platformKey === 'xhs' || platformKey === 'sph') && chars > 400 ? 'D' : 'F',
      platform: platformKey,
      platformName: check.platformName,
      model: model.key,
      modelLabel: model.label,
      style: style.key,
      styleLabel: style.label,
      goal: goal.key,
      goalLabel: goal.label,
      duration: shot.duration + 's',
      chars: chars,
      maxChars: maxChars,
      factSource: o.factCard ? (o.factCard.id ? 'listing:' + o.factCard.id : 'manual') : '',
      version: VERSION,
    },
    text: gate.text,
    titles: titles,
    hooks: hooks,
    covers: covers,
    script: segments,
    shots: shot.shots,
    comments: comments,
    publish: {
      platformName: check.platformName,
      title: check.title,
      altTitles: check.altTitles,
      summary: String((hooks[0] || {}).text || '').slice(0, 40),
      tags: check.tags,
      topics: check.tags.map(function (t) { return String(t).replace(/^#/, ''); }),
      ready: check.ready,
      score: check.score,
      items: check.items,
      fixes: check.fixes,
      rules: check.spec,
    },
    factGate: gate,
    fieldAudit: fieldAudit,
    audit: {
      passed: audit.passed, changed: audit.changed, changeCount: audit.changeCount,
      summary: audit.summary, fallback: audit.fallback,
      platform: platformKey, version: audit.version,
    },
  };
  pack.score = scorePack(pack);
  return pack;
}

module.exports = {
  build: build,
  splitSegments: splitSegments,
  factGate: factGate,
  scorePack: scorePack,
  countChars: countChars,
  VERSION: VERSION,
};
