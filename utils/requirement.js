// 需求对话引擎：把自然语言（文字或语音转写）抽取成结构化找房需求
// 结构化抽取属于事实任务，温度用 0.2，不用 0.9（降低幻觉）。
// 政策/利率/学区等一律不推断、不补全，只记录用户自己说的话。

const { cloud } = require('./cloud.js');
const SCHEMA = require('../data/listing-schema.js');

let cachedModel = '';

async function pickModel() {
  if (cachedModel) return cachedModel;
  const list = await cloud.llm.models.list();
  const usable = (list || []).filter(function (m) { return m.disabled !== true && m.enabled !== false; });
  const hit = usable.find(function (m) { return m.id === 'auto'; }) || usable[0];
  if (!hit) throw new Error('暂无可用模型');
  cachedModel = hit.id;
  return cachedModel;
}

async function callModel(system, user) {
  const model = await pickModel();
  let content = '';
  for await (const chunk of cloud.llm.chat.completions.create({
    model: model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    stream: true,
    temperature: 0.2,
  })) {
    const d = chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
    if (d && d.content) content += d.content;
  }
  return content.trim();
}

function safeJSON(raw) {
  var s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  var start = s.indexOf('{');
  var end = s.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('需求解析失败，请换一种说法');
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch (e) {
    return JSON.parse(s.slice(start, end + 1).replace(/,\s*}/g, '}'));
  }
}

function normalize(obj, vertical) {
  var fields = SCHEMA.getRequirementFields(vertical);
  var out = { vertical: vertical, fields: {}, missing: [], raw: '' };
  fields.forEach(function (f) {
    var v = obj && obj[f.key] !== undefined ? obj[f.key] : (obj && obj.fields && obj.fields[f.key]);
    if (v === undefined || v === null || v === '' || v === '未提及') {
      if (f.required) out.missing.push(f.key);
    } else {
      out.fields[f.key] = String(v).trim();
    }
  });
  out.raw = (obj && obj.summary) ? String(obj.summary) : '';
  out.district = obj && obj.district ? String(obj.district) : '';
  out.city = obj && obj.city ? String(obj.city) : '';
  return out;
}

// 主入口：抽取（可传 history 做多轮补全）
async function extract(text, vertical, history) {
  var v = vertical === 'property' ? 'property' : 'rental';
  var fields = SCHEMA.getRequirementFields(v);
  var desc = fields.map(function (f) { return f.key + '(' + f.label + '：' + f.hint + ')'; }).join('\n');
  var system = [
    '你是本地房产找房需求解析器。只做信息抽取，不做任何推断、不补充任何政策/利率/学区结论。',
    '用户没说的字段一律输出 null，绝不编造。不要输出解释，只输出一个 JSON 对象。',
  ].join('\n');
  var user = [
    '赛道：' + (v === 'property' ? '买房' : '租房'),
    '需要抽取的字段：',
    desc,
    '',
    '历史需求（如有）：' + (history && Object.keys(history).length ? JSON.stringify(history) : '无'),
    '',
    '用户原话：' + text,
    '',
    '输出 JSON 格式：{"budget":null,"location":null,"term":null,"moveIn":null,"sourceType":null,"facilities":null,"school":null,"district":null,"city":null,"summary":"一句话复述需求"}',
  ].join('\n');

  var raw = await callModel(system, user);
  return normalize(safeJSON(raw), v);
}

// 多轮合并：新的一轮只覆盖非 null 字段
function merge(prev, next) {
  var out = { vertical: next.vertical || prev.vertical, fields: Object.assign({}, prev.fields || {}), missing: [], raw: next.raw || prev.raw, district: next.district || prev.district, city: next.city || prev.city };
  Object.keys(next.fields || {}).forEach(function (k) { out.fields[k] = next.fields[k]; });
  SCHEMA.getRequirementFields(out.vertical).forEach(function (f) {
    if (f.required && !out.fields[f.key]) out.missing.push(f.key);
  });
  return out;
}

// 生成下一句追问（不调 LLM，确定性）
function nextQuestion(req) {
  var fields = SCHEMA.getRequirementFields(req.vertical);
  var miss = fields.filter(function (f) { return f.required && !req.fields[f.key]; });
  if (!miss.length) return '';
  var f = miss[0];
  return '还想确认一下：' + f.label + '大概是多少？（' + f.hint + '）';
}

// 自动追问库：每个必填字段配一句确定性的追问和快捷回答，不浪费一次模型调用
const FOLLOW_UP = {
  budget: {
    text: '还差「预算」：大概多少？（直接说个数或区间都行）',
    options: ['3000 以内', '2500-3500', '总价 300 万以内', '首付 80 万左右', '暂不确定'],
  },
  location: {
    text: '还差「位置」：想在哪个片区或沿线找？',
    options: ['国贸附近', '地铁沿线', '某个区就行', '具体小区名'],
  },
  term: {
    text: '还差「租期」：准备租多久？',
    options: ['一年', '半年', '短租 3 个月', '两年以上'],
  },
  moveIn: {
    text: '还差「入住时间」：什么时候搬进去？',
    options: ['随时入住', '下个月', '一个月内', '时间未定'],
  },
  sourceType: {
    text: '还差「房源来源」：看中介房源，还是房东直售？',
    options: ['中介房源', '房东直售', '两种都可以'],
  },
  facilities: {
    text: '还差「周边配套」：比较看重什么？',
    options: ['地铁', '商超菜场', '医院', '公园', '都行'],
  },
  school: {
    text: '还差「教育配套」：是否关注周边学校？（只描述配套，不作入学承诺）',
    options: ['关注周边学校', '不关注', '有幼儿园就行'],
  },
};

// 返回下一个要追问的字段对象；全部齐了返回 null
function nextFollowUp(req) {
  var fields = SCHEMA.getRequirementFields(req.vertical);
  var miss = fields.filter(function (f) { return f.required && !req.fields[f.key]; });
  if (!miss.length) return null;
  var f = miss[0];
  var cfg = FOLLOW_UP[f.key] || {};
  return {
    key: f.key,
    label: f.label,
    text: cfg.text || ('还想确认一下：' + f.label + '？（' + f.hint + '）'),
    options: cfg.options || [],
  };
}

// 人可读的需求卡
function summarize(req) {
  var v = SCHEMA.getVertical(req.vertical);
  var parts = Object.keys(req.fields || {}).map(function (k) {
    var f = SCHEMA.getRequirementFields(req.vertical).find(function (x) { return x.key === k; });
    return (f ? f.label : k) + '：' + req.fields[k];
  });
  return v.label + '需求 · ' + parts.join(' / ');
}

// 转成房源查询条件
function toQuery(req, cityKey) {
  var f = req.fields || {};
  // 城市以用户当前选择为准：LLM 抽取的 city 不作为覆盖，避免地图标题与结果城市不一致。
  var q = { vertical: req.vertical, city: cityKey || req.city || '', district: req.district || '', sourceType: '', maxPrice: 0, keyword: '' };
  var budget = String(f.budget || '');
  var nums = budget.match(/\d+(\.\d+)?/g);
  if (nums && nums.length) {
    var n = Number(nums[nums.length - 1]);
    // maxPrice 统一为"元"：买房"300万"→3,000,000；租房"3000"→3000；"3000元/月"仍为3000。
    if (/万/.test(budget)) n = n * 10000;
    else if (/亿/.test(budget)) n = n * 100000000;
    q.maxPrice = n;
  }
  if (f.sourceType) {
    if (/中介/.test(f.sourceType)) q.sourceType = 'agent';
    if (/直售|直租|房东/.test(f.sourceType)) q.sourceType = req.vertical === 'property' ? 'owner' : 'landlord';
  }
  q.keyword = [f.location, f.facilities, f.school].filter(Boolean).join(' ');
  q.term = f.term || '';
  q.moveIn = f.moveIn || '';
  return q;
}

module.exports = {
  extract: extract,
  merge: merge,
  nextQuestion: nextQuestion,
  nextFollowUp: nextFollowUp,
  summarize: summarize,
  toQuery: toQuery,
};
