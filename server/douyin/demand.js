'use strict';
// 服务端需求抽取：纯确定性规则，不调模型、不消耗算力。
// 只记录「用户自己说过的话」，不推断政策、不补全利率、不承诺学区。
// 小程序端 utils/requirement.js 依赖云 SDK，不能在独立服务端直接跑，故这里做服务端版。

var SCHEMA = require('../../data/listing-schema.js');

var FOLLOW_UP = {
  budget: '还差「预算」：大概多少？直接说个数或区间就行。',
  location: '还差「位置」：想在哪个片区或沿线找？',
  term: '还差「租期」：准备租多久？',
  moveIn: '还差「入住时间」：什么时候方便？',
  sourceType: '还差「房源来源」：看中介房源，还是房东直售？',
  facilities: '还差「周边配套」：比较看重地铁、商超还是医院？',
  school: '还差「教育配套」：是否关注周边学校？（只说配套，不作入学承诺）',
};

function extract(text, vertical, prev) {
  var t = String(text || '');
  var f = Object.assign({}, prev || {});
  var m;

  // 「租金3000以内」这类无单位写法是最常见表达，必须有上下文也要认
  m = t.match(/(?:(?:预算|租金|月租|总价|首付|价位)\s*(\d+(?:\.\d+)?\s*(?:万|元|块|千)?\s*(?:以内|左右)?))/);
  if (!m) m = t.match(/(\d+(?:\.\d+)?\s*(?:万|w|W|千|k|K|元|块)(?:以内|左右)?)/);
  if (m) f.budget = m[1].trim();

  m = t.match(/([\u4e00-\u9fa5]{2,10}(?:小区|花园|苑|家园|公寓|片区|地铁站|号线|附近|沿线))/);
  if (m) f.location = m[1].trim();

  m = t.match(/(一年|半年|三个月|3个月|两年|短租|长租)/);
  if (m) f.term = m[1];

  m = t.match(/(随时|下个月|这周|本周|月底|明天|今天|一周内|近期)/);
  if (m) f.moveIn = m[1];

  if (/中介/.test(t)) f.sourceType = '中介房源';
  else if (/房东直售|直租|房东本人|业主直/.test(t)) f.sourceType = '房东直售';

  var fac = t.match(/(地铁|商超|菜场|医院|公园|学校)/g);
  if (fac) f.facilities = Array.from(new Set(fac)).join('、');

  if (/学区|学校|上学|幼儿园/.test(t)) f.school = '关注周边教育配套';

  var required = SCHEMA.getRequirementFields(vertical)
    .filter(function (x) { return x.required; })
    .map(function (x) { return x.key; });
  var missing = required.filter(function (k) { return !f[k]; });

  return { vertical: vertical, fields: f, missing: missing };
}

function nextQuestion(demand) {
  var k = demand && demand.missing && demand.missing[0];
  if (!k) return '';
  return FOLLOW_UP[k] || ('还差「' + k + '」，方便说一下吗？');
}

module.exports = {
  extract: extract,
  nextQuestion: nextQuestion,
  FOLLOW_UP: FOLLOW_UP,
};
