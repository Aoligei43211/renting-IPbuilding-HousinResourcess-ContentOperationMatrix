// 零算力文案引擎
// 纯本地：模板槽位填充 + 选题相关性排序 + 确定性合规自愈。
// 全程不发起网络请求、不调用大模型、不消耗 token —— 断网也能出稿。
//
// 输出结构与 utils/distill.js 保持一致，页面可以在「零算力 / 云端增强」之间无缝切换。

const T = require('../data/copy-templates.js');
const RENTAL = require('../data/rental.js');
const PROPERTY = require('../data/property.js');
const IP_RENTAL = require('../data/ip-framework.js');
const IP_PROPERTY = require('../data/ip-framework-property.js');
const compliance = require('./compliance.js');
const copyAudit = require('./copy-audit.js');

const SRC = {
  rental: { industry: RENTAL, ip: IP_RENTAL },
  property: { industry: PROPERTY, ip: IP_PROPERTY },
};

const DEFAULT_PLATFORMS = ['xhs', 'douyin', 'sph', 'kuaishou'];

// ===== 随机：可复现的种子随机，避免「同一批四条一模一样」 =====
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
  let a = (seed >>> 0) || 1;
  return function () {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  if (!arr || !arr.length) return '';
  return arr[Math.floor(rng() * arr.length)];
}

function pickMany(rng, arr, n) {
  const copy = (arr || []).slice();
  const out = [];
  while (copy.length && out.length < n) {
    out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0]);
  }
  return out;
}

function fill(tpl, vars) {
  let s = String(tpl || '');
  Object.keys(vars).forEach(function (k) {
    s = s.split('{' + k + '}').join(vars[k] == null ? '' : String(vars[k]));
  });
  return s;
}

// ===== 语义相关性：用 2-gram 交集给素材打分，让文案贴题 =====
function bigrams(text) {
  const s = String(text || '').replace(/[\s，。、！？,.!?「」【】（）()]/g, '');
  const out = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

function score(text, topic) {
  if (!topic) return 0;
  const tb = bigrams(topic);
  if (!tb.length) return 0;
  const s = String(text || '');
  let hit = 0;
  tb.forEach(function (g) {
    if (s.indexOf(g) >= 0) hit += 1;
  });
  return hit;
}

// 相关度高的排前面，其余随机补充，保证「贴题」又「不重复」
function pool(list, topic, rng, topN) {
  const scored = list.map(function (s, i) {
    return { s: s, i: i, sc: score(s, topic) };
  });
  scored.sort(function (a, b) {
    return b.sc - a.sc || a.i - b.i;
  });
  const head = scored
    .slice(0, topN)
    .filter(function (x) { return x.sc > 0; })
    .map(function (x) { return x.s; });
  if (head.length >= 2) {
    const rest = list.filter(function (x) { return head.indexOf(x) < 0; });
    return head.concat(pickMany(rng, rest, Math.min(rest.length, 3)));
  }
  return pickMany(rng, list, Math.min(list.length, topN));
}

// ===== 合规：软化 + 自愈 =====
function softenText(text) {
  let s = String(text || '');
  T.SOFTEN.forEach(function (pair) {
    s = s.split(pair[0]).join(pair[1]);
  });
  return s;
}

function safeTopic(topic) {
  return softenText(String(topic || '')).replace(/\s+/g, ' ').trim();
}

// 剥掉疑问式尾巴，得到能塞进句子的名词短语：
// "独立电表怎么查" → "独立电表"；"商住公寓的坑" → "商住公寓"
function shortTopic(topic) {
  let s = String(topic || '').trim();
  // 只要出现"怎么/如何/怎样/咋"，后面基本都是疑问部分，直接截掉
  s = s.replace(/(怎么|如何|怎样|咋).*$/, '');
  s = s.replace(/(有哪些|是什么|什么意思|要注意什么|注意什么|要注意|有哪些坑|的坑)$/g, '');
  // "能租到什么 / 能买到啥 / 能住哪些" 这类问句尾巴，直接摘掉，
  // 否则会拼出「3 套1500 在两江新区能租到什么看下来」这种病句。
  s = s.replace(/能(租|买|住|找)到?(什么|啥|哪些)(样|的)?/g, '');
  s = s.replace(/能(租|买|住)得?起(吗|么)?/g, '');
  s = s.replace(/[？?！!。，,、；;\s]+$/, '');
  s = s.replace(/的$/, '').trim();
  return s || String(topic || '').trim();
}

function blockedWords(scan) {
  const out = [];
  (scan.hits || []).forEach(function (h) {
    if (h.level === 'block') (h.matched || []).forEach(function (w) { out.push(w); });
  });
  return out;
}

function dropBlocked(text, scan) {
  const words = blockedWords(scan);
  if (!words.length) return '';
  const kept = String(text || '').split('\n').filter(function (line) {
    return !words.some(function (w) { return w && line.indexOf(w) >= 0; });
  });
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// 依次尝试：软化 → 删句；都过不了才放弃这一条。
// 注意：软化是无条件执行的（不只是为了过扫描），"学区"这类边缘表述统一改成中性说法。
function makeSafe(text, vertical, platformKey) {
  const softened = softenText(String(text || ''));
  // 先走四平台自动改写（联系方式/绝对化/学区/金融/促销/租房敏感词），
  // maxChars 先不裁：装饰阶段还要加钩子、CTA 和话题标签，最后统一裁。
  let fixed = copyAudit.fix(softened, {
    vertical: vertical,
    platform: platformKey || 'all',
    maxChars: 0
  });
  if (fixed.passed) return fixed.text;

  // 仍有改不掉的硬红线：删掉命中行再试一次，保住其余段落
  const scan = fixed.remaining && fixed.remaining.length
    ? { hits: fixed.remaining }
    : compliance.scanText(fixed.text, { vertical: vertical });
  const dropped = dropBlocked(fixed.text, scan);
  if (dropped && dropped.length >= 80) {
    fixed = copyAudit.fix(dropped, {
      vertical: vertical,
      platform: platformKey || 'all',
      maxChars: 0
    });
    if (fixed.passed) return fixed.text;
  }
  return '';
}

// ===== 变量池 =====
function makeVars(p) {
  const vertical = p.vertical === 'property' ? 'property' : 'rental';
  const L = T.LANGS[vertical];
  const src = SRC[vertical];
  const rng = p.rng;
  const topic = p.topic || '';

  // 痛点：先取与选题真正相关的（"押金"就只用跟押金有关的痛点），
  // 一条都不相关时才退回随机池 —— 宁可少变化，也不要跑题
  const relPains = src.industry.PAIN_POINTS
    .map(function (x) { return { x: x, sc: score(x, topic) }; })
    .filter(function (o) { return o.sc > 0; })
    .sort(function (a, b) { return b.sc - a.sc; })
    .map(function (o) { return o.x; });
  const otherPains = src.industry.PAIN_POINTS.filter(function (x) { return relPains.indexOf(x) < 0; });
  const pains = relPains.length
    ? relPains.concat(pickMany(rng, otherPains, 2))
    : pickMany(rng, src.industry.PAIN_POINTS, 4);
  const sells = pool(src.industry.SELLING_POINTS, topic, rng, 5);
  const tips = pickMany(rng, pool(T.TIPS[vertical], topic, rng, 7), 3);
  const realTopic = topic || pick(rng, src.industry.HOT_TOPIC_SEEDS);

  // 人群优先取与选题最贴近的那个（"毕业季"就找毕业生，而不是自由职业者）
  // 默认排除"投资/配置"类人群：房产内容不做投资暗示，选题本身讲投资时才放行
  const audPool = src.industry.AUDIENCES.filter(function (a) {
    return topic.indexOf('投资') >= 0 || a.indexOf('投资') < 0;
  });
  const audScored = audPool.map(function (a) {
    return { a: a, sc: score(a, topic) };
  }).sort(function (x, y) { return y.sc - x.sc; });
  const audience = (audScored[0] && audScored[0].sc > 0) ? audScored[0].a : pick(rng, audPool);

  return {
    topic: realTopic,
    tt: shortTopic(realTopic),
    field: L.field,
    verb: L.verb,
    doc: L.doc,
    owner: L.owner,
    who: L.who,
    deal: L.deal,
    unit: L.unit,
    moveIn: L.moveIn,
    audience: audience,
    pain: pains[0],
    sell: pick(rng, sells),
    tips1: tips[0] || T.TIPS[vertical][0],
    tips2: tips[1] || T.TIPS[vertical][1],
    tips3: tips[2] || T.TIPS[vertical][2],
    num: 3 + Math.floor(rng() * 7),
    _pains: pains,
    _painsRel: relPains,
  };
}

function skeletonByKey(key) {
  return T.SKELETONS.find(function (s) { return s.key === key; }) || T.SKELETONS[0];
}

// 中文骨架描述 → key（"避坑警告式：用损失厌恶驱动完播"）
function skeletonKeyFromLabel(label) {
  const s = String(label || '');
  const hit = T.SKELETONS.find(function (sk) { return s.indexOf(sk.name) === 0 || s.indexOf(sk.name) >= 0; });
  return hit ? hit.key : '';
}

function pickHook(rng, sk, platformKey) {
  const prefer = sk.hooks.filter(function (h) {
    return !h.t.length || h.t.indexOf(platformKey) >= 0;
  });
  return pick(rng, prefer.length ? prefer : sk.hooks).s;
}

function pickCta(rng, platformKey) {
  const prefer = T.CTAS.filter(function (c) { return c.t.indexOf(platformKey) >= 0; });
  return pick(rng, prefer.length ? prefer : T.CTAS).s;
}

function platformName(vertical, key) {
  const tone = SRC[vertical].industry.PLATFORM_TONE[key];
  return (tone && tone.name) || key;
}

// 超上限时按「整句」裁，绝不切半个字（切字会出病句，念出来就露馅）
function trimTo(text, max) {
  if (!max || text.length <= max) return text;
  var out = '';
  var buf = '';
  for (var i = 0; i < text.length; i++) {
    buf += text[i];
    if ('。！？\n'.indexOf(text[i]) >= 0) {
      if ((out + buf).length > max) return out.trim();
      out += buf;
      buf = '';
    }
  }
  if ((out + buf).length <= max) return (out + buf).trim();
  return out.trim();
}

// ===== 平台装饰：同一骨架在小红书/抖音/视频号/快手要长得不一样 =====
function decorate(p) {
  const st = T.PLATFORM_STYLE[p.platformKey] || T.PLATFORM_STYLE.xhs;
  let head = p.hook;
  if (p.platformKey === 'kuaishou') head = '老铁们，' + head;

  let segs = p.body.slice();
  // 抖音/快手要短：去掉最后一段收尾
  if ((p.platformKey === 'douyin' || p.platformKey === 'kuaishou') && segs.length > 2) {
    segs = segs.slice(0, segs.length - 1);
  }

  const tags = pickMany(p.rng, T.LANGS[p.vertical].tags, st.tags).concat([st.extraTag]).join(' ');
  const tail = '\n\n' + tags;
  // 标签是平台分发要用的，不能砍；先给它留位置，剩下的才是正文预算
  const room = st.maxChars ? Math.max(60, st.maxChars - tail.length) : 0;

  function build(list) {
    const bodyText = st.emoji.length
      ? list.map(function (s, i) { return st.emoji[i % st.emoji.length] + ' ' + s; }).join('\n\n')
      : list.join('\n\n');
    let t = head + '\n\n' + bodyText + '\n\n' + p.cta;
    if (st.split) t = t.replace(/。/g, '。\n');
    return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  let text = build(segs);
  if (room && text.length > room) {
    // 逐段砍正文，钩子和结尾引导一定保留（引导是唯一能带来互动的一句）
    let cur = segs.slice();
    while (cur.length > 1 && build(cur).length > room) cur = cur.slice(0, cur.length - 1);
    text = build(cur);
    if (text.length > room) text = trimTo(text, room);
    text = text.replace(/。\n$/, '。');
  }
  return text + tail;
}

function composeOne(p) {
  const vertical = p.vertical === 'property' ? 'property' : 'rental';
  const rng = p.rng;
  const sk = skeletonByKey(p.skeletonKey);
  const vars = Object.assign({}, p.vars);
  if (sk.key === 'list' || sk.key === 'number') vars.num = 3 + Math.floor(rng() * 7);

  // 钩子已经用过这个痛点，正文就换一个；只在"相关痛点"里换，避免跑题
  const relPool = (p.vars._painsRel && p.vars._painsRel.length) ? p.vars._painsRel : (p.vars._pains || []);
  const alt = relPool.filter(function (x) { return x !== vars.pain; });
  const varsBody = Object.assign({}, vars, {
    pain: alt.length ? pick(rng, alt) : vars.pain,
  });

  const hook = fill(pickHook(rng, sk, p.platformKey), vars);
  const group = sk.bodies[Math.floor(rng() * sk.bodies.length)];
  const body = group.map(function (tpl) { return fill(tpl, varsBody); });
  const cta = fill(pickCta(rng, p.platformKey), varsBody);

  return decorate({ vertical: vertical, platformKey: p.platformKey, hook: hook, body: body, cta: cta, rng: rng });
}

// 组装一条：最多换 4 次角度，直到合规扫描通过
function safeCompose(p) {
  for (let i = 0; i < 4; i++) {
    const text = composeOne(p);
    const safe = makeSafe(text, p.vertical, p.platformKey);
    if (safe) return safe;
  }
  return '';
}

// ===== 人设三件套：固定开场 / 固定收尾 / 互动指令 =====
// IP 靠重复被记住。这三句不硬塞进正文（正文由骨架生成、受合规约束），
// 作为「口播提示」附在结果下方，可单独复制、也可整段贴进提词器。
function personaPack(vertical, seed) {
  const key = vertical === 'property' ? 'property' : 'rental';
  const all = (IP_RENTAL && IP_RENTAL.PERSONA) || null;
  const ps = all && all[key];
  if (!ps) return null;
  const rng = makeRng(hashSeed('persona|' + (seed != null ? String(seed) : String(Date.now()))));
  return {
    opener: pick(rng, ps.openers),
    closer: pick(rng, ps.closers),
    interaction: pick(rng, ps.interactions),
    pool: {
      openers: ps.openers.slice(),
      closers: ps.closers.slice(),
      interactions: ps.interactions.slice()
    }
  };
}

// ===== ① 选题 + 热点 → 多平台文案 =====
function generateFromTopic(params) {
  const vertical = params.vertical === 'property' ? 'property' : 'rental';
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : DEFAULT_PLATFORMS;
  const topic = safeTopic(params.topic).slice(0, 24);
  if (!topic) throw new Error('请输入选题');

  // 热点只做「辅助角度」，且只使用软化后不变的安全词，避免生硬插入敏感政策
  const hot = (params.hotKeywords || []).map(String).filter(function (w) {
    return w && softenText(w) === w;
  });
  // seed：传了就用传的（同一选题 + 同一 seed 必出同一稿，可复现、可 A/B）；
  // 没传才用时间+随机（每次都不一样）。原来无条件随机，好稿再也回不来。
  const seed = params.seed != null
    ? hashSeed('v' + String(params.seed) + '|' + topic)
    : hashSeed(topic + '|' + hot.join(',') + '|' + Date.now() + '|' + Math.random());
  const rng = makeRng(seed);

  const styleKey = skeletonKeyFromLabel(params.style);
  const order = T.SKELETONS.map(function (s) { return s.key; });
  const results = [];

  platformKeys.forEach(function (key, i) {
    let skKey = '';
    if (i === 0 && styleKey) skKey = styleKey;
    else skKey = order[(order.indexOf(styleKey) + i) % order.length] || order[i % order.length];

    const vars = makeVars({ vertical: vertical, topic: topic, rng: rng });
    const text = safeCompose({ vertical: vertical, platformKey: key, skeletonKey: skKey, vars: vars, rng: rng });
    if (!text) return;

    // 勾了热点：用一句口语化的引子把热点带进来（放在最前，不打断钩子→正文的节奏）
    let finalText = text;
    if (hot.length && key !== 'douyin' && key !== 'kuaishou') {
      finalText = '最近「' + hot[0] + '」这个话题，被问了很多次。\n\n' + text;
    }
    // 热点引子也可能带敏感词，出稿前再按平台规则整体审一次并裁剪
    const maxChars = (T.PLATFORM_STYLE[key] || {}).maxChars || 0;
    const audited = copyAudit.fixOrFallback(finalText, {
      vertical: vertical,
      platform: key,
      maxChars: maxChars
    });
    finalText = audited.text;
    results.push({
      platformKey: key,
      platformName: platformName(vertical, key),
      text: finalText,
      chars: finalText.length,
      maxChars: maxChars,
      audit: {
        changed: audited.changed,
        changeCount: audited.changeCount,
        summary: audited.summary,
        fallback: audited.fallback
      }
    });
  });

  if (!results.length) throw new Error('本地引擎未能生成合规文案，请换个选题再试');
  return results;
}

// ===== ② 爆款文案 → 本地蒸馏骨架 → 翻拍 =====
function analyzeSource(text) {
  const t = String(text || '');
  let best = { key: 'pain', label: '痛点直击式', score: 0 };
  T.SKELETON_SIGNALS.forEach(function (sig) {
    let sc = 0;
    sig.words.forEach(function (w) { if (t.indexOf(w) >= 0) sc += sig.weight; });
    if (sig.regex && sig.regex.test(t)) sc += sig.weight;
    if (sc > best.score) best = { key: sig.key, label: sig.label, score: sc };
  });

  const sentences = t.split(/[。！？!?\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
  const first = sentences[0] || '';
  let hookType = '陈述式';
  if (/[？?]/.test(first) || first.indexOf('为什么') >= 0) hookType = '提问式';
  else if (/^\d/.test(first) || /[一二三四五六七八九十]\s*(个|条|步|点)/.test(first)) hookType = '数字冲击式';
  else if (/(别|不要|千万|警惕)/.test(first)) hookType = '警告式';
  else if (first.indexOf('我') >= 0) hookType = '第一人称式';
  else if (first.indexOf('你') >= 0) hookType = '对话式';

  const total = sentences.reduce(function (n, s) { return n + s.length; }, 0);
  const avg = sentences.length ? Math.round(total / sentences.length) : 0;
  const pace = avg <= 12 ? '快' : avg <= 22 ? '中' : '慢';

  let emotion = '共鸣';
  if (/(钱|省|亏|坑|押金|成本)/.test(t)) emotion = '损失厌恶';
  else if (/(怕|焦虑|难|累|慌|压力)/.test(t)) emotion = '焦虑';
  else if (/(真相|原来|竟然|秘密|关键)/.test(t)) emotion = '好奇';

  const essence = (T.SKELETONS.find(function (s) { return s.key === best.key; }) || {}).essence || '';
  const summary = '骨架：' + best.label + '（' + essence + '）｜ 钩子：' + hookType +
    ' ｜ 节奏：' + sentences.length + ' 句、平均 ' + avg + ' 字，' + pace +
    ' ｜ 情绪触发：' + emotion;

  return { key: best.key, label: best.label, hookType: hookType, pace: pace, emotion: emotion, summary: summary };
}

function distillGeneric(params) {
  const vertical = params.vertical === 'property' ? 'property' : 'rental';
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : DEFAULT_PLATFORMS;
  const srcText = [params.sourceText, params.sceneDesc, params.subtitle].filter(Boolean).join('\n');
  if (!srcText.trim()) throw new Error('请先粘贴文案或填写视频信息');

  const analysis = analyzeSource(srcText);
  let topic = safeTopic(params.topic);
  if (!topic) {
    const safeSeeds = SRC[vertical].industry.HOT_TOPIC_SEEDS.filter(function (w) { return softenText(w) === w; });
    topic = safeSeeds.length ? safeSeeds[0] : (vertical === 'property' ? '买房避坑' : '租房避坑');
  }

  const seed = hashSeed(srcText.slice(0, 80) + '|' + topic + '|' + Date.now() + '|' + Math.random());
  const rng = makeRng(seed);
  const results = [];

  platformKeys.forEach(function (key, i) {
    const skKey = i === 0 ? analysis.key : T.SKELETONS[(i + 1) % T.SKELETONS.length].key;
    const vars = makeVars({ vertical: vertical, topic: topic, rng: rng });
    const text = safeCompose({ vertical: vertical, platformKey: key, skeletonKey: skKey, vars: vars, rng: rng });
    if (!text) return;
    const maxChars = (T.PLATFORM_STYLE[key] || {}).maxChars || 0;
    const audited = copyAudit.fixOrFallback(text, {
      vertical: vertical,
      platform: key,
      maxChars: maxChars
    });
    results.push({
      platformKey: key,
      platformName: platformName(vertical, key),
      text: audited.text,
      chars: audited.text.length,
      maxChars: maxChars,
      audit: {
        changed: audited.changed,
        changeCount: audited.changeCount,
        summary: audited.summary,
        fallback: audited.fallback
      }
    });
  });

  if (!results.length) throw new Error('本地引擎未能生成合规文案，请换个主题再试');
  return { skeleton: analysis.summary, results: results };
}

function distillFromText(params) {
  return distillGeneric(params);
}

function distillFromVideoDesc(params) {
  const res = distillGeneric(params);
  return { skeleton: res.skeleton.replace(/^骨架：/, '画面蒸馏：'), results: res.results };
}

// ===== ③ IP 四维框架批量生成（本地） =====
function findByKey(arr, key) {
  return (arr || []).find(function (x) { return x.key === key; }) || (arr || [])[0] || {};
}

function generateFrameworkBatch(params) {
  const vertical = params.vertical === 'property' ? 'property' : 'rental';
  const ip = SRC[vertical].ip;
  const direction = findByKey(ip.CONTENT_DIRECTIONS, params.directionKey);
  const model = findByKey(ip.MODELS, params.modelKey);
  const hook = findByKey(ip.HOOKS, params.hookKey);
  const topicObj = findByKey(ip.TOPIC_BANK, params.topicKey);

  const count = Math.max(1, Math.min(20, parseInt(params.count, 10) || 5));
  const subtopics = (topicObj.subtopics && topicObj.subtopics.length) ? topicObj.subtopics : [topicObj.name || ''];
  const recipe = T.MODEL_RECIPES[model.key] || T.MODEL_RECIPES.knowledge;
  const hookLines = T.HOOK_LINES[hook.key] || T.HOOK_LINES.curiosity;
  const seed = hashSeed([vertical, direction.key, model.key, hook.key, topicObj.key, Date.now(), Math.random()].join('|'));
  const rng = makeRng(seed);

  const out = [];
  const used = {};

  for (let i = 0; i < count; i++) {
    const custom = (params.subtopic || '').trim();
    const sub = i === 0 && custom ? custom : subtopics[i % subtopics.length];
    const safeSub = safeTopic(sub);
    let text = '';

    for (let attempt = 0; attempt < 3 && !text; attempt++) {
      const vars = makeVars({ vertical: vertical, topic: safeSub, rng: rng });
      // 框架批量要贴题：钩子/首段用与本子话题最相关的痛点
      if (vars._pains && vars._pains.length) vars.pain = vars._pains[0];
      // 同一条里每段用不同痛点，避免"首付凑不齐"连续出现三次
      const painList = (vars._pains || [vars.pain]).slice();
      // 钩子不一定用到痛点，所以从 -1 开始，让第一次取到的是最相关的那个
      let painIdx = -1;
      const nextPain = function () {
        painIdx = (painIdx + 1) % painList.length;
        return painList[painIdx];
      };

      const lines = [fill(pick(rng, hookLines), vars)];

      recipe.forEach(function (seg) {
        const segVars = Object.assign({}, vars, { pain: nextPain() });
        if (seg === 'cta') {
          lines.push(fill(pickCta(rng, ''), vars));
          return;
        }
        if (seg === 'steps') {
          // 步骤必须按顺序：第一步 → 第二步 → 第三步，末尾补一句收尾
          const steps = T.SEGMENTS.steps.slice(0, 3).map(function (s) { return fill(s, segVars); });
          lines.push(steps.join('\n') + '\n就这三步，顺序别乱。');
          return;
        }
        lines.push(fill(pick(rng, T.SEGMENTS[seg] || T.SEGMENTS.cause), segVars));
      });

      let candidate = makeSafe(lines.join('\n\n').replace(/\n{3,}/g, '\n\n'), vertical, 'all');
      if (candidate) {
        candidate = copyAudit.fixOrFallback(candidate, {
          vertical: vertical,
          platform: 'all',
          maxChars: 900
        }).text;
      }
      if (candidate && !used[candidate]) {
        used[candidate] = 1;
        text = candidate;
      }
    }

    if (text) {
      out.push({ index: i + 1, subtopic: sub, directionName: direction.name, text: text });
    }
  }

  if (!out.length) throw new Error('本地引擎未能生成合规文案，请换一组框架再试');
  return out;
}

module.exports = {
  ENGINE: 'local-zero-token',
  generateFromTopic: generateFromTopic,
  personaPack: personaPack,
  trimTo: trimTo,
  distillFromText: distillFromText,
  distillFromVideo: distillFromVideoDesc,
  generateFrameworkBatch: generateFrameworkBatch,
  analyzeSource: analyzeSource,
  softenText: softenText,
  safeTopic: safeTopic,
};
