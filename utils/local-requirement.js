// 本地需求解析器（B 降级路线 / 提审版）
// 纯确定性规则：正则 + 词典抽取，不 require cloud、不联网、不消耗 token。
// 支持条件：预算 / 区域 / 户型（合租还是整租）/ 租期时间 / 入住时间 / 房源来源。
// 与 utils/requirement.js 导出同名 API，页面只需换一处 require 即可在「本地 / 云端」间切换。
//
// 设计约束：只抽取用户明说的字段，不推断政策/学区/利率；金额换算与查询口径沿用 requirement.toQuery。

const SCHEMA = require('../data/listing-schema.js');
const CITIES = require('../data/cities.js').CITIES;

// 常见商圈/地标（不是行政区划，只作为关键词，不作入学/升值承诺）
const LANDMARKS = ['国贸', '望京', '中关村', '三里屯', '五道口', '西单', '陆家嘴', '徐家汇', '静安寺', '天河城', '珠江新城', '科技园', '南山科技园', '光谷', '宽窄巷子', '解放碑'];

// 户型词典：把"两居/一室一厅/主卧独卫"归一到房源卡片 rooms 的取值。
const WHOLE_ROOMS = ['一室', '两室', '三室', '四室及以上'];
const SHARED_ROOMS = ['合租单间', '主卧独卫', '次卧', '厅卧'];
const ROOM_WORDS = [
  { re: /(四室|四居|4室|4居)/, room: '四室及以上' },
  { re: /(三室|三居|3室|3居)/, room: '三室' },
  { re: /(两室|二室|两居|二居|2室|2居)/, room: '两室' },
  { re: /(一室|一居|单间整租|开间|1室|1居)/, room: '一室' },
  { re: /(主卧独卫|主卧)/, room: '主卧独卫' },
  { re: /(次卧)/, room: '次卧' },
  { re: /(厅卧|客厅隔间)/, room: '厅卧' },
];

// 合租/整租意图词
const SHARED_WORDS = /(合租|拼租|与人合|室友|单间|隔间|主卧|次卧|厅卧)/;
const WHOLE_WORDS = /(整租|整套|独租|一家人|全家|自己住)/;

// 租期：归一到 LISTING_FIELDS.termOptions 的文案
const TERM_WORDS = [
  { re: /(半年|六个月|6个月)/, term: '6个月' },
  { re: /(一年|1年|十二个月|12个月|整年)/, term: '1年' },
  { re: /(两年|2年|24个月)/, term: '2年' },
  { re: /(三年|3年|三年以上)/, term: '3年以上' },
  { re: /(三个月|3个月|短租|季度)/, term: '3个月' },
  { re: /(可协商|商量|都行|灵活)/, term: '可协商' },
];

// 入住时间：归一到 moveInOptions
const MOVEIN_WORDS = [
  { re: /(随时|立刻|马上|即住)/, v: '随时入住' },
  { re: /(下个月|下月|一个月内)/, v: '1个月内' },
  { re: /(三个月内|3个月内|年底|下季度)/, v: '3个月内' },
  { re: /(未定|再说|可协商)/, v: '可协商' },
];

function firstMatch(text, table, key) {
  for (var i = 0; i < table.length; i++) {
    if (table[i].re.test(text)) return table[i][key];
  }
  return '';
}

// 预算：只取用户明说的数字，支持"8000""八千""300万""2500-3500""预算 3 千"
const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnDigits(s) {
  // 只处理常见的"八千/三千/两万/一万二"写法，复杂中文数字不强求
  var m = s.match(/^([一两二三四五六七八九十]+)(千|万|百)?$/);
  if (!m) return 0;
  var head = m[1];
  var n = 0;
  if (head.length === 1) n = CN_NUM[head] || 0;
  else if (head.length === 2 && head[0] === '十') n = 10 + (CN_NUM[head[1]] || 0);
  else if (head.length === 2) n = (CN_NUM[head[0]] || 0) * 10 + (CN_NUM[head[1]] || 0);
  if (!n) return 0;
  var unit = m[2] === '万' ? 10000 : m[2] === '千' ? 1000 : m[2] === '百' ? 100 : 1;
  return n * unit;
}

function parseBudget(text, vertical) {
  var s = String(text || '');
  // 区间优先：2500-3500 / 2500到3500 / 3000~4000，取上限作为预算
  var range = s.match(/(\d+(?:\.\d+)?|[\一两二三四五六七八九十]+[千万百]?)\s*[-~—至到]\s*(\d+(?:\.\d+)?|[\一两二三四五六七八九十]+[千万百]?)/);
  var numeral = range ? range[2] : '';
  if (!numeral) {
    // 中文数字（八千 / 两万）
    var cn = s.match(/([一两二三四五六七八九十]+)(千万|万|千|百)/);
    if (cn) numeral = cn[1] + cn[2];
  }
  if (!numeral) {
    var num = s.match(/(\d+(?:\.\d+)?)\s*(万|亿|千)?/);
    if (num) numeral = num[1] + (num[2] || '');
  }
  if (!numeral) return '';
  var value = 0;
  if (/\d/.test(numeral)) {
    value = parseFloat(numeral) || 0;
    if (/万/.test(numeral)) value *= 10000;
    else if (/亿/.test(numeral)) value *= 100000000;
    else if (/千/.test(numeral)) value *= 1000;
  } else {
    value = cnDigits(numeral);
  }
  if (!value || value < 100) return '';
  // 买房按"总价万元"说话时，用户说"300万"就是 3000000；toQuery 会再按 budget 文案换算
  return /万|亿/.test(numeral) ? value / 10000 + '万' : String(Math.round(value));
}

// 区域：优先按城市区域表 / 商圈词典命中；再退到"XX区/XX附近/XX沿线"通用写法。
// 命中后写入 keyword 做客户端匹配；若能同时确定 district 则写入 district 供服务端精确筛选。
function parseLocation(text) {
  var s = String(text || '');
  var i, j;
  for (i = 0; i < LANDMARKS.length; i++) {
    if (s.indexOf(LANDMARKS[i]) >= 0) return LANDMARKS[i];
  }
  for (i = 0; i < CITIES.length; i++) {
    var ds = CITIES[i].districts || [];
    for (j = 0; j < ds.length; j++) {
      if (ds[j].length >= 2 && s.indexOf(ds[j]) >= 0) return ds[j];
    }
  }
  var m = s.match(/([\u4e00-\u9fa5]{2,8}(?:区|县|街道|镇))/);
  if (m) return m[1];
  m = s.match(/([\u4e00-\u9fa5]{2,8}(?:附近|周边|沿线|地铁站|小区|花园|家园|苑|公寓))/);
  if (m) return m[1];
  m = s.match(/(\d+号线)/);
  if (m) return m[1];
  return '';
}

function parseSourceType(text, vertical) {
  var s = String(text || '');
  if (/(房东直租|直租|房东本人|个人房东|业主直租)/.test(s)) return '房东直租';
  if (/(房东直售|直售|业主直售|个人房源)/.test(s)) return '房东直售';
  if (/(机构|房产公司|中介房源|经纪)/.test(s)) return '机构房源';
  return '';
}

// 抽取主入口：返回与 requirement.extract 同形的结构
function extract(text, vertical, history) {
  var v = vertical === 'property' ? 'property' : 'rental';
  var s = String(text || '').trim();
  if (!s) return { vertical: v, fields: {}, missing: [], raw: '', district: '', city: '' };

  var fields = {};
  var budget = parseBudget(s, v);
  if (budget) fields.budget = budget;

  var location = parseLocation(s);
  if (location) fields.location = location;

  if (v === 'rental') {
    var shared = SHARED_WORDS.test(s);
    var whole = WHOLE_WORDS.test(s);
    var room = firstMatch(s, ROOM_WORDS, 'room');
    // 合租/整租优先于户型词：说"合租两室"时按合租算
    var rentType = shared ? '合租' : whole ? '整租' : '';
    if (!rentType && room) rentType = SHARED_ROOMS.indexOf(room) >= 0 ? '合租' : WHOLE_ROOMS.indexOf(room) >= 0 ? '整租' : '';
    if (rentType) fields.rentType = rentType;
    if (room) fields.rooms = room;
    var term = firstMatch(s, TERM_WORDS, 'term');
    if (term) fields.term = term;
    var moveIn = firstMatch(s, MOVEIN_WORDS, 'v');
    if (moveIn) fields.moveIn = moveIn;
  } else {
    var st = parseSourceType(s, v);
    if (st) fields.sourceType = st;
    if (/学[区块]/.test(s)) fields.school = '关注周边学校（不作入学承诺）';
    if (/(地铁|商超|菜场|医院|公园)/.test(s)) fields.facilities = (s.match(/(地铁|商超|菜场|医院|公园)/g) || []).join('、');
  }

  var out = { vertical: v, fields: fields, missing: [], raw: s, district: '', city: '' };
  SCHEMA.getRequirementFields(v).forEach(function (f) {
    if (f.required && !fields[f.key]) out.missing.push(f.key);
  });
  return out;
}

function merge(prev, next) {
  var out = { vertical: next.vertical || prev.vertical, fields: Object.assign({}, prev.fields || {}), missing: [], raw: next.raw || prev.raw, district: next.district || prev.district, city: next.city || prev.city };
  Object.keys(next.fields || {}).forEach(function (k) { out.fields[k] = next.fields[k]; });
  SCHEMA.getRequirementFields(out.vertical).forEach(function (f) {
    if (f.required && !out.fields[f.key]) out.missing.push(f.key);
  });
  return out;
}

const FOLLOW_UP = {
  budget: {
    text: '还差「预算」：大概多少？（直接说个数或区间都行）',
    options: ['3000 以内', '2500-3500', '总价 300 万以内', '首付 80 万左右', '暂不确定'],
  },
  location: {
    text: '还差「位置」：想在哪个片区或沿线找？',
    options: ['国贸附近', '地铁沿线', '某个区就行', '具体小区名'],
  },
  rentType: {
    text: '还差「户型」：想合租单间，还是整租一套？',
    options: ['合租单间', '整租一室', '整租两室', '都可以'],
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
    text: '还差「房源来源」：看机构房源，还是房东直售？',
    options: ['机构房源', '房东直售', '两种都可以'],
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

function nextQuestion(req) {
  var miss = (req && req.missing) || [];
  if (!miss.length) return '';
  var f = SCHEMA.getRequirementFields(req.vertical).find(function (x) { return x.key === miss[0]; });
  return f ? '还想确认一下：' + f.label + '？（' + f.hint + '）' : '';
}

function nextFollowUp(req) {
  var miss = (req && req.missing) || [];
  if (!miss.length) return null;
  var f = SCHEMA.getRequirementFields(req.vertical).find(function (x) { return x.key === miss[0]; });
  if (!f) return null;
  var cfg = FOLLOW_UP[f.key] || {};
  return { key: f.key, label: f.label, text: cfg.text || ('还想确认一下：' + f.label + '？'), options: cfg.options || [] };
}

function summarize(req) {
  var v = SCHEMA.getVertical(req.vertical);
  var parts = Object.keys(req.fields || {}).map(function (k) {
    var f = SCHEMA.getRequirementFields(req.vertical).find(function (x) { return x.key === k; });
    return (f ? f.label : k) + '：' + req.fields[k];
  });
  return v.label + '需求 · ' + parts.join(' / ');
}

function toQuery(req, cityKey) {
  var f = req.fields || {};
  var q = { vertical: req.vertical, city: cityKey || req.city || '', district: req.district || '', sourceType: '', maxPrice: 0, keyword: '', term: '', rentType: '', rooms: '' };
  var budget = String(f.budget || '');
  var nums = budget.match(/\d+(\.\d+)?/g);
  if (nums && nums.length) {
    var n = Number(nums[nums.length - 1]);
    if (/万/.test(budget)) n = n * 10000;
    else if (/亿/.test(budget)) n = n * 100000000;
    q.maxPrice = n;
  }
  if (f.sourceType) {
    if (/机构|中介|经纪/.test(f.sourceType)) q.sourceType = 'agent';
    if (/直售|直租|房东/.test(f.sourceType)) q.sourceType = req.vertical === 'property' ? 'owner' : 'landlord';
  }
  q.keyword = [f.location, f.facilities, f.school].filter(Boolean).join(' ');
  q.term = f.term || '';
  q.rentType = f.rentType || '';
  q.rooms = f.rooms || '';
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
  ENGINE: 'local-rule-based',
};
