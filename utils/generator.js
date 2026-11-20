// 本地爆款文案生成引擎
// 全程只做本地字符串替换与随机组合，无网络请求、无 AI 调用、零算力消耗

const T = require('../data/templates.js');

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickMany(arr, n) {
  const copy = arr.slice();
  const out = [];
  while (copy.length && out.length < n) {
    out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }
  return out;
}

function randomNum(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function fill(template, vars) {
  let result = template;
  Object.keys(vars).forEach(function (key) {
    const token = '{' + key + '}';
    result = result.split(token).join(vars[key]);
  });
  return result;
}

function buildVars(topic, industry) {
  const ind = T.INDUSTRIES[industry] || T.INDUSTRIES.general;
  return {
    topic: topic || '这件事',
    pain: pick(ind.pains),
    scene: pick(ind.scenes),
    benefit: pick(ind.benefits),
    one: pick(ind.scenes),
    two: pick(ind.pains),
    num: randomNum(3, 9),
  };
}

function buildEmojis(platform, n) {
  return pickMany(platform.emojis, n).join('');
}

// 生成单一平台的文案
function generateOne(platformKey, topic, industry, style) {
  const platform = T.PLATFORMS[platformKey];
  if (!platform) return null;

  const vars = buildVars(topic, industry);
  const hook = fill(pick(platform.hooks), vars);
  const frames = platform.bodies[style] || platform.bodies.dry;
  const body = fill(pick(frames), vars);
  const cta = fill(pick(platform.ctas), vars);
  const emoji = buildEmojis(platform, 2);

  const tagPool = platform.tags.concat(T.INDUSTRIES[industry] ? [] : []);
  const tags = pickMany(tagPool, randomNum(3, 5)).join(' ');

  const title = fill('关于{topic}，我想说点实在的', vars);

  return {
    platformKey: platform.key,
    platformName: platform.name,
    platformColor: platform.color,
    title: title,
    hook: hook,
    body: body,
    cta: cta,
    emoji: emoji,
    tags: tags,
    text: hook + '\n\n' + body + '\n\n' + cta + '\n\n' + tags,
  };
}

// 生成多平台文案
function generate(platformKeys, topic, industry, style) {
  const keys = platformKeys && platformKeys.length ? platformKeys : Object.keys(T.PLATFORMS);
  const results = [];
  keys.forEach(function (key) {
    const one = generateOne(key, topic, industry, style);
    if (one) results.push(one);
  });
  return results;
}

// 生成获客话术
function generateScripts(sceneKey, topic) {
  const scene = T.DM_SCENES[sceneKey] || T.DM_SCENES.generic;
  const vars = { topic: topic || '这件事' };
  return {
    sceneName: scene.name,
    scripts: scene.scripts.map(function (s) {
      return fill(s, vars);
    }),
  };
}

function getPlatformList() {
  return Object.keys(T.PLATFORMS).map(function (key) {
    return {
      key: key,
      name: T.PLATFORMS[key].name,
      color: T.PLATFORMS[key].color,
    };
  });
}

function getIndustryList() {
  return Object.keys(T.INDUSTRIES).map(function (key) {
    return { key: key, name: T.INDUSTRIES[key].name };
  });
}

function getStyleList() {
  return Object.keys(T.STYLE_NAMES).map(function (key) {
    return { key: key, name: T.STYLE_NAMES[key] };
  });
}

function getSceneList() {
  return Object.keys(T.DM_SCENES).map(function (key) {
    return { key: key, name: T.DM_SCENES[key].name };
  });
}

module.exports = {
  generate,
  generateScripts,
  getPlatformList,
  getIndustryList,
  getStyleList,
  getSceneList,
  COMPLIANCE_TIPS: T.COMPLIANCE_TIPS,
};
