// 租房爆款文案蒸馏引擎
// 所有生成走云端大模型（cloud.llm），小程序端只负责组装提示词和渲染结果

const { cloud } = require('./cloud.js');
const RENTAL = require('../data/rental.js');
const IP = require('../data/ip-framework.js');

let cachedModelId = '';

// 选取一个可用模型（优先 auto，其次第一个支持图片的可用模型）
async function ensureModel() {
  if (cachedModelId) return cachedModelId;
  const models = await cloud.llm.models.list();
  const usable = models.filter((m) => m.disabled !== true && m.enabled !== false);
  const preferred = usable.find((m) => m.id === 'auto') || usable.find((m) => m.supportsImages === true) || usable[0];
  if (!preferred) {
    throw new Error('当前应用暂无可用模型，请在控制台确认大模型已开通');
  }
  cachedModelId = preferred.id;
  return cachedModelId;
}

// 多模态调用时，确保选中一个支持图片的模型
let cachedVisionModelId = '';
async function ensureVisionModelIfNeeded(imageUrls) {
  if (!imageUrls || !imageUrls.length) return (await ensureModel());
  if (cachedVisionModelId) return cachedVisionModelId;
  const models = await cloud.llm.models.list();
  const usable = models.filter((m) => m.disabled !== true && m.enabled !== false);
  const vision = usable.find((m) => m.supportsImages === true && m.id !== 'default' && m.id !== 'auto')
    || usable.find((m) => m.supportsImages === true)
    || usable.find((m) => m.id === 'auto');
  if (!vision) throw new Error('当前应用暂无支持图片识别的模型，请在控制台开通多模态模型');
  cachedVisionModelId = vision.id;
  return cachedVisionModelId;
}

// 统一流式调用：收集完整文本。imageUrls 非空时走多模态（图片）路径
async function callLLM(systemPrompt, userPrompt, options) {
  const opts = options || {};
  const model = opts.model || (await ensureVisionModelIfNeeded(opts.imageUrls));
  let userContent = userPrompt;
  if (opts.imageUrls && opts.imageUrls.length) {
    // 图片必须放在 text 之前或之后均可，这里先文字说明再逐张图片
    userContent = [{ type: 'text', text: userPrompt }].concat(
      opts.imageUrls.map((url) => ({ type: 'image_url', image_url: { url: url, detail: 'high' } }))
    );
  }
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ];

  let content = '';
  for await (const chunk of cloud.llm.chat.completions.create({
    model: model,
    messages: messages,
    stream: true,
    temperature: 0.9,
  })) {
    const delta = chunk.choices[0] && chunk.choices[0].delta;
    if (delta && delta.content) content += delta.content;
  }
  return content.trim();
}

function pick(arr, n) {
  const copy = arr.slice();
  const out = [];
  while (copy.length && out.length < n) {
    out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }
  return out;
}

function buildSystemPrompt() {
  return [
    '你是深耕租房行业的爆款短视频文案策划专家，服务的是租房博主/房东/租房中介打造个人IP。',
    '你精通小红书、抖音、微信视频号、快手四个平台的内容调性和爆款逻辑。',
    '你的产出必须是真实、口语化、可直接拍摄口播的文案，不夸大不虚假，不承诺违规内容。',
    '严格按用户要求的结构输出，不要输出结构以外的解释说明。',
  ].join('\n');
}

// ① 选题 + 热点 → 四平台文案
async function generateFromTopic(params) {
  const topic = (params.topic || '').trim();
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : ['xhs', 'douyin', 'sph', 'kuaishou'];
  const hotKeywords = params.hotKeywords || [];
  const style = params.style || '避坑警告式';

  if (!topic) throw new Error('请输入选题');

  const pains = pick(RENTAL.PAIN_POINTS, 4).join('、');
  const sells = pick(RENTAL.SELLING_POINTS, 4).join('、');
  const audience = pick(RENTAL.AUDIENCES, 2).join('、');
  const toneLines = platformKeys
    .map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return t ? `- ${t.name}：${t.traits}；开头用${t.hookStyle}；篇幅${t.length}` : '';
    })
    .filter(Boolean)
    .join('\n');
  const hotLine = hotKeywords.length ? '当日热点方向：' + hotKeywords.join('、') : '可参考热点方向：' + pick(RENTAL.HOT_TOPIC_SEEDS, 3).join('、');

  const system = buildSystemPrompt();
  const user = [
    '请围绕选题「' + topic + '」，为以下平台各写一条租房行业爆款短视频文案。',
    '',
    '【当日热点】' + hotLine,
    '【目标人群】' + audience,
    '【可结合的租客痛点】' + pains,
    '【可结合的卖点/正向价值】' + sells,
    '【指定爆款骨架】' + style,
    '',
    '【平台要求】\n' + toneLines,
    '',
    '请严格按下面格式输出，每个平台一段，段与段之间用「|||」分隔，不要有其他文字：',
    platformKeys.map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return (t ? t.name : k) + '：钩子文案 + 正文口播 + 结尾引导 + 话题标签';
    }).join(' ||| '),
  ].join('\n');

  const raw = await callLLM(system, user);
  return parseMultiPlatform(raw, platformKeys);
}

function parseMultiPlatform(raw, platformKeys) {
  const parts = raw.split('|||').map((s) => s.trim()).filter(Boolean);
  return parts.map((text, i) => {
    const key = platformKeys[i] || platformKeys[0];
    const tone = RENTAL.PLATFORM_TONE[key] || { name: key };
    return {
      platformKey: key,
      platformName: tone.name || key,
      text: text.replace(/^[^：:]{1,12}[：:]\s*/, ''),
      raw: text,
    };
  });
}

// ② 爆款文案 → 蒸馏骨架 → 租房翻拍
async function distillFromText(params) {
  const sourceText = (params.sourceText || '').trim();
  const targetTopic = (params.topic || '').trim();
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : ['xhs', 'douyin', 'sph', 'kuaishou'];

  if (!sourceText) throw new Error('请粘贴爆款文案');

  const skeletons = RENTAL.SKELETON_TYPES.join('\n');
  const pains = pick(RENTAL.PAIN_POINTS, 5).join('、');
  const sells = pick(RENTAL.SELLING_POINTS, 5).join('、');
  const toneLines = platformKeys
    .map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return t ? '- ' + t.name + '：' + t.traits : '';
    })
    .filter(Boolean)
    .join('\n');

  const system = buildSystemPrompt() + '\n你的核心能力是「蒸馏翻拍」：先提炼参考文案的爆款骨架，再用租房行业素材重新填充，产出同款结构但完全不同的原创文案。';
  const user = [
    '【参考爆款文案】',
    sourceText,
    '',
    '【可选的爆款骨架类型】\n' + skeletons,
    '',
    '【租房行业素材】\n痛点：' + pains + '\n卖点/正向价值：' + sells,
    targetTopic ? '\n【本次翻拍主题】' + targetTopic : '',
    '',
    '【目标平台调性】\n' + toneLines,
    '',
    '请按两步完成：',
    '第一步：用一句话说明你从参考文案中提炼出的爆款骨架（钩子类型、叙事节奏、情绪触发点）。',
    '第二步：套用这个骨架，用租房行业素材，为目标平台各写一条全新的爆款文案。',
    '',
    '输出格式：',
    '骨架提炼：<一句话>',
    '---',
    platformKeys.map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return (t ? t.name : k) + '：<文案>';
    }).join('\n---\n'),
  ].join('\n');

  const raw = await callLLM(system, user);
  return parseDistillResult(raw, platformKeys);
}

function parseDistillResult(raw, platformKeys) {
  const skeletonMatch = raw.match(/(?:骨架提炼|画面蒸馏)[：:]\s*([^\n]+)/);
  const skeleton = skeletonMatch ? skeletonMatch[1].trim() : '已提炼参考内容的爆款结构';
  const segments = raw.split('---').map((s) => s.trim()).filter(Boolean);
  const results = [];
  segments.forEach((seg) => {
    platformKeys.forEach((k) => {
      const t = RENTAL.PLATFORM_TONE[k] || { name: k };
      if (seg.indexOf(t.name) === 0 || seg.toLowerCase().indexOf(String(k).toLowerCase()) === 0) {
        const text = seg.replace(/^[^：:]{1,12}[：:]\s*/, '').trim();
        if (text) results.push({ platformKey: k, platformName: t.name, text: text });
      }
    });
  });
  if (!results.length) {
    results.push({ platformKey: platformKeys[0], platformName: (RENTAL.PLATFORM_TONE[platformKeys[0]] || {}).name || '文案', text: raw });
  }
  return { skeleton: skeleton, results: results };
}

// ③ 视频蒸馏：描述爆款视频画面 + 字幕/口播 → 蒸馏 → 租房翻拍
// 说明：BaaS 不提供视频逐帧理解，也不提供免登录的公开图片 URL。
// 因此采用「画面描述 + 字幕文案」的文本蒸馏路径，稳定且无需登录。
async function distillFromVideo(params) {
  const sceneDesc = (params.sceneDesc || '').trim();
  const subtitle = (params.subtitle || '').trim();
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : ['xhs', 'douyin', 'sph', 'kuaishou'];

  if (!sceneDesc && !subtitle) throw new Error('请描述视频画面或填写字幕文案');

  const pains = pick(RENTAL.PAIN_POINTS, 5).join('、');
  const sells = pick(RENTAL.SELLING_POINTS, 5).join('、');
  const toneLines = platformKeys
    .map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return t ? '- ' + t.name + '：' + t.traits : '';
    })
    .filter(Boolean)
    .join('\n');

  const system = buildSystemPrompt() + '\n你会参考爆款视频的画面描述和字幕内容，分析其爆款气质与叙事结构，再翻拍成租房行业文案。';
  const user = [
    '【爆款视频画面描述】',
    sceneDesc || '（未提供）',
    '',
    '【视频字幕/口播文案】',
    subtitle || '（未提供）',
    '',
    '请先分析这条视频的爆款钩子、节奏和情绪触发点，再用租房行业素材翻拍成同款结构的新文案。',
    '',
    '【租房行业素材】痛点：' + pains + '\n卖点/正向价值：' + sells,
    '',
    '【目标平台】\n' + toneLines,
    '',
    '输出格式：',
    '画面蒸馏：<一句话分析该视频的爆款气质>',
    '---',
    platformKeys.map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return (t ? t.name : k) + '：<文案>';
    }).join('\n---\n'),
  ].join('\n');

  const raw = await callLLM(system, user);
  const parsed = parseDistillResult(raw, platformKeys);
  return { skeleton: parsed.skeleton, results: parsed.results };
}

// ③-b 视频画面自动蒸馏：视觉模型直接观看抽帧图片 → 读字幕/场景 → 提骨架 → 租房翻拍
// imageUrls 来自 utils/video.js（视频帧上传云存储后的临时公网地址）
async function distillFromFrames(params) {
  const imageUrls = params.imageUrls || [];
  const subtitle = (params.subtitle || '').trim();
  const targetTopic = (params.topic || '').trim();
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : ['xhs', 'douyin', 'sph', 'kuaishou'];

  if (!imageUrls.length && !subtitle) throw new Error('未获取到视频画面，请重试或改用手动描述');

  const pains = pick(RENTAL.PAIN_POINTS, 5).join('、');
  const sells = pick(RENTAL.SELLING_POINTS, 5).join('、');
  const skeletons = RENTAL.SKELETON_TYPES.join('\n');
  const toneLines = platformKeys
    .map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return t ? '- ' + t.name + '：' + t.traits : '';
    })
    .filter(Boolean)
    .join('\n');

  const system = [
    buildSystemPrompt(),
    '你能看懂短视频画面：画面中若有字幕/文字，请准确读出并利用；同时分析场景、人物、节奏和情绪基调。',
    '你的核心能力是「蒸馏翻拍」：先提炼这条视频的爆款骨架，再用租房行业素材重新填充，产出同结构但完全原创的文案。',
    '若画面文字无法辨认，不要臆造，基于可见场景合理推断。',
  ].join('\n');

  const user = [
    '我上传了一条爆款短视频的关键画面帧（按时间顺序），请逐张观看。',
    subtitle ? '\n补充字幕/口播文案：\n' + subtitle : '\n（未提供额外字幕，请以画面中的文字为准）',
    targetTopic ? '\n【本次翻拍主题】' + targetTopic : '',
    '',
    '【可选的爆款骨架类型】\n' + skeletons,
    '',
    '【租房行业素材】\n痛点：' + pains + '\n卖点/正向价值：' + sells,
    '',
    '【目标平台调性】\n' + toneLines,
    '',
    '请先提炼这条视频的爆款骨架（钩子类型、叙事节奏、情绪触发点、画面/字幕传达的核心信息），再套用该骨架为各平台写全新租房文案。',
    '',
    '输出格式：',
    '画面蒸馏：<一句话分析该视频的爆款气质与骨架>',
    '---',
    platformKeys.map((k) => {
      const t = RENTAL.PLATFORM_TONE[k];
      return (t ? t.name : k) + '：<文案>';
    }).join('\n---\n'),
  ].join('\n');

  const raw = await callLLM(system, user, { imageUrls: imageUrls });
  const parsed = parseDistillResult(raw, platformKeys);
  return { skeleton: parsed.skeleton, results: parsed.results };
}

// ============ IP 增长作战：框架化批量生成 ============
// 按「内容方向 + 创作模型 + 爆款钩子 + 垂直选题」四维组合生成一条文案
function findByKey(arr, key, fallbackIndex) {
  const hit = arr.find((x) => x.key === key);
  return hit || arr[fallbackIndex || 0];
}

function buildFrameworkUserPrompt(params) {
  const direction = findByKey(IP.CONTENT_DIRECTIONS, params.directionKey, 0);
  const model = findByKey(IP.MODELS, params.modelKey, 0);
  const hook = findByKey(IP.HOOKS, params.hookKey, 0);
  const topic = findByKey(IP.TOPIC_BANK, params.topicKey, 0);
  const subtopic = params.subtopic || (topic.subtopics && pick(topic.subtopics, 1)[0]) || topic.name;

  const pains = pick(RENTAL.PAIN_POINTS, 4).join('、');
  const sells = pick(RENTAL.SELLING_POINTS, 4).join('、');
  const audience = pick(RENTAL.AUDIENCES, 2).join('、');

  return [
    '请为租房IP博主写一条爆款短视频文案。严格按下面四维框架创作：',
    '',
    '【内容方向】' + direction.name + '（' + direction.purpose + '）：' + direction.desc,
    '方向落地角度：' + direction.rentalAngle,
    '可选子类型：' + direction.subtypes.join('、'),
    '',
    '【创作模型】' + model.name,
    '结构：' + model.structure,
    '创作原则：' + model.principles,
    '落地提示：' + model.promptHint,
    '参考示例：' + model.rentalExample,
    '',
    '【爆款钩子】' + hook.name + '：' + hook.pattern,
    '钩子内核：' + hook.essence,
    '租房示例（务必化用，不要照抄）：' + hook.rentalExample,
    '',
    '【垂直选题】' + topic.name + ' → 本次具体切入点：' + subtopic,
    topic.summary ? '处理原则：' + topic.summary : '',
    '',
    '【本次可用素材】目标人群：' + audience + '\n租客痛点：' + pains + '\n房源/服务卖点：' + sells,
    params.extra ? '\n【博主补充要求】' + params.extra : '',
    '',
    '要求：开头必须体现「' + hook.name + '」钩子的内核；整体结构严格遵循「' + model.structure + '」；',
    '内容属于「' + direction.name + '」方向；语言口语化、可直接口播、真实不夸大；',
    '结尾做软性引导（关注/评论/私信咨询），不硬广、不违规。',
    '只输出文案正文，不要输出框架名、结构标签（如【开头钩子】【正文】）、分析或任何方括号标注。',
  ].filter(Boolean).join('\n');
}

// 框架化单条生成
async function generateByFramework(params) {
  const system = buildSystemPrompt();
  const user = buildFrameworkUserPrompt(params);
  const raw = await callLLM(system, user);
  return raw.trim();
}

// 框架化批量生成：同一框架下换角度出多条，保证每条切入点不同
async function generateFrameworkBatch(params) {
  const count = Math.max(1, Math.min(20, parseInt(params.count, 10) || 5));
  const direction = findByKey(IP.CONTENT_DIRECTIONS, params.directionKey, 0);
  const topic = findByKey(IP.TOPIC_BANK, params.topicKey, 0);
  const subtopics = topic.subtopics && topic.subtopics.length ? topic.subtopics : [topic.name];

  const tasks = [];
  for (let i = 0; i < count; i++) {
    // 循环取不同子话题，保证批量内容切入点分散
    const subtopic = subtopics[i % subtopics.length];
    const angleNote = i >= subtopics.length
      ? '（换一个全新角度切入，避免和前面重复）'
      : '';
    tasks.push(
      generateByFramework({
        directionKey: direction.key,
        modelKey: params.modelKey,
        hookKey: params.hookKey,
        topicKey: topic.key,
        subtopic: subtopic,
        extra: (params.extra || '') + angleNote,
      }).then((text) => ({
        index: i + 1,
        subtopic: subtopic,
        directionName: direction.name,
        text: text,
      }))
    );
  }
  return Promise.all(tasks);
}

// 生成 90 天作战计划：按 6 方向 × 8 钩子 × 选题库组合成排期建议
function getGrowthPlan() {
  const phases = IP.GROWTH_PHASES.map((p) => ({ ...p }));
  const combos = [];
  const directions = IP.CONTENT_DIRECTIONS;
  const hooks = IP.HOOKS;
  const topics = IP.TOPIC_BANK;
  for (let d = 0; d < directions.length; d++) {
    for (let h = 0; h < hooks.length; h += 2) {
      const topic = topics[(d * 3 + h) % topics.length];
      const subtopic = topic.subtopics[(d + h) % topic.subtopics.length];
      combos.push({
        direction: directions[d].name,
        directionKey: directions[d].key,
        hook: hooks[h].name,
        hookKey: hooks[h].key,
        topic: topic.name,
        topicKey: topic.key,
        subtopic: subtopic,
      });
    }
  }
  return { phases: phases, rhythm: IP.DAILY_RHYTHM, combos: combos };
}

function getIPFramework() {
  return {
    directions: IP.CONTENT_DIRECTIONS,
    hooks: IP.HOOKS,
    models: IP.MODELS,
    topics: IP.TOPIC_BANK,
  };
}

// ④ 租房垂类热点榜（开发期种子 + 用户可叠加当日热词）
function getHotTopics(customKeywords) {
  const seeds = RENTAL.HOT_TOPIC_SEEDS.map((name, i) => ({
    rank: i + 1,
    name: name,
    heat: Math.floor(Math.random() * 40 + 60) + '万',
    source: '租房垂类',
  }));
  const customs = (customKeywords || []).map((name, i) => ({
    rank: seeds.length + i + 1,
    name: name,
    heat: '自定义',
    source: '我关注的',
  }));
  return seeds.concat(customs);
}

function getSkeletonTypes() {
  return RENTAL.SKELETON_TYPES;
}

function getPlatformList() {
  return Object.keys(RENTAL.PLATFORM_TONE).map((k) => ({
    key: k,
    name: RENTAL.PLATFORM_TONE[k].name,
  }));
}

module.exports = {
  ensureModel,
  generateFromTopic,
  distillFromText,
  distillFromVideo,
  distillFromFrames,
  generateByFramework,
  generateFrameworkBatch,
  getGrowthPlan,
  getIPFramework,
  getHotTopics,
  getSkeletonTypes,
  getPlatformList,
};
