// 跟进话术：按赛道、线索阶段、客户需求生成，且每条都过合规扫描
// 站内沟通用，不含任何站外导流、不含政策数字、不含入学/升值承诺。

const compliance = require('./compliance.js');
const SCHEMA = require('../data/listing-schema.js');

function pick(v, fallback) { return v && String(v).trim() ? String(v).trim() : fallback; }

function scrub(text, ctx) {
  var scan = compliance.scanText(text, ctx);
  if (scan.passed) return text;
  // 命中 block 时用保守通用话术兜底，不把违规文本交给用户
  if (scan.blocked.length) return '您好，我是房源发布方，看到您提交了咨询。方便的话我帮您把这套房源的具体情况、价格和看房时间整理一份发给您，您看什么时间方便沟通？';
  return text;
}

function buildScripts(lead, ctx) {
  var vertical = (lead && lead.vertical) || (ctx && ctx.vertical) || 'rental';
  var isBuy = vertical === 'property';
  var name = pick(lead && lead.name, '您');
  var area = pick(lead && lead.area, '您关注的区域');
  var budget = pick(lead && lead.budget, '您说的预算');
  var demand = pick(lead && lead.demand_detail, isBuy ? '买房' : '租房');
  var status = (lead && lead.status) || 'new';
  var c = { vertical: vertical, sourceType: (ctx && ctx.sourceType) || '' };

  var scripts = [];

  scripts.push({
    stage: 'first',
    title: '首次联系（黄金 5 分钟）',
    text: scrub(
      '您好 ' + name + '，我是您咨询房源的发布方，刚看到您在' + area + '的' + demand + '需求。' +
      '这边按' + budget + '帮您筛了几套符合条件的' + (isBuy ? '房源' : '出租房') + '，都是实地核实过、信息真实的。' +
      '方便的话我把具体户型、' + (isBuy ? '总价与产权情况' : '租金与押付方式') + '发您看看，您更看重哪一点？',
      c
    ),
  });

  scripts.push({
    stage: 'toured',
    title: '带看后跟进',
    text: scrub(
      name + '您好，今天看完' + area + '那套，想跟您对一下感受：采光、通勤、' +
      (isBuy ? '产权与税费' : '合同与押金条款') + '这几块有没有哪里还想再确认？' +
      '如果有顾虑您直接说，我把能核实的信息都查清楚再回您，不着急做决定。',
      c
    ),
  });

  scripts.push({
    stage: 'revive',
    title: '沉默唤醒（3 天后未推进）',
    text: scrub(
      name + '您好，之前您关注的' + area + '片区最近有几套条件更贴近' + budget + '的' +
      (isBuy ? '房源' : '出租房') + '上架，信息都已核验。需要我把清单发您参考吗？不需要也没关系，我就不打扰了。',
      c
    ),
  });

  if (status === 'deal') {
    scripts.push({
      stage: 'deal',
      title: '成交后维护（转介绍）',
      text: scrub(
        name + '您好，后续' + (isBuy ? '过户、交房' : '入住、水电交割') + '有任何问题随时找我。' +
        '身边如果有朋友也在看' + area + '的房子，欢迎把我的小程序入口转给他，我一样按实际需求帮着筛。',
        c
      ),
    });
  }
  return scripts;
}

function statusHint(status) {
  var map = {
    new: '建议 5 分钟内首次联系，响应速度直接决定转化率。',
    contacted: '记录客户最在意的 2 个点，下一次只针对这两点给房源。',
    toured: '带看后 24 小时内回访，把顾虑逐条核实清楚。',
    deal: '做好交割与售后，主动请对方转介绍。',
    lost: '标注流失原因（价格/位置/时机），用于反哺选题与房源结构。',
  };
  return map[status] || map.new;
}

module.exports = {
  buildScripts: buildScripts,
  statusHint: statusHint,
  STATUS_NAMES: SCHEMA.LEAD_STATUS,
};
