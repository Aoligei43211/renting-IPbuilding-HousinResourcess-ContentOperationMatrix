// 房源卡片 + 需求结构化定义
// 设计原则：房源是"事实对象"，字段未填写就不允许在文案里陈述。
// 需求字段分赛道，租房与买卖的决策链不同，CTA 也不同。

const VERTICALS = {
  rental: {
    key: 'rental',
    label: '租房',
    priceLabel: '月租金',
    priceUnit: '元/月',
    cta: '约看房',
    sourceTypes: [
      { key: 'landlord', name: '房东直租' },
      { key: 'agent', name: '中介房源' },
    ],
  },
  property: {
    key: 'property',
    label: '买房',
    priceLabel: '总价',
    priceUnit: '万元',
    cta: '算资质 / 预约带看',
    sourceTypes: [
      { key: 'owner', name: '房东直售' },
      { key: 'agent', name: '中介房源' },
    ],
  },
};

// 租房需求：价格 / 位置 / 租期 / 入住时间
const RENTAL_REQUIREMENT = [
  { key: 'budget', label: '预算', hint: '例如 3000 以内 / 2500-3500', required: true },
  { key: 'location', label: '位置', hint: '例如 国贸附近 / 2号线沿线 / 海淀中关村', required: true },
  { key: 'term', label: '租期', hint: '例如 一年 / 半年 / 短租3个月', required: true },
  { key: 'moveIn', label: '入住时间', hint: '例如 随时 / 下个月 / 12月初', required: false },
];

// 买房需求：房源来源 / 价格 / 位置 / 周边配套 / 教育配套
const PROPERTY_REQUIREMENT = [
  { key: 'sourceType', label: '房源来源', hint: '中介房源 还是 房东直售', required: true },
  { key: 'budget', label: '预算', hint: '例如 总价 300万以内 / 首付 80万', required: true },
  { key: 'location', label: '位置', hint: '例如 学区周边 / 地铁沿线 / 某个区', required: true },
  { key: 'facilities', label: '周边配套', hint: '例如 地铁、商超、医院、公园', required: false },
  { key: 'school', label: '教育配套', hint: '例如 关注周边学校（不作入学承诺）', required: false },
];

// 房源卡片字段（发布表单与详情共用）
const LISTING_FIELDS = {
  rooms: ['一室', '两室', '三室', '四室及以上', '开间'],
  orientation: ['朝南', '朝北', '南北通透', '朝东', '朝西'],
  decoration: ['毛坯', '简装', '精装', '豪装'],
  areaType: ['建筑面积', '套内建筑面积'],
  termOptions: ['3个月', '6个月', '1年', '2年', '3年以上', '可协商'],
  moveInOptions: ['随时入住', '1个月内', '3个月内', '可协商'],
  facilityOptions: ['地铁', '公交', '商超', '菜市场', '医院', '公园', '健身房', '餐饮', '银行', '快递柜'],
  priceValidOptions: ['7天内', '30天内', '长期有效', '以合同为准'],
};

// 线索状态机
const LEAD_STATUS = [
  { key: 'new', name: '待联系', next: 'contacted' },
  { key: 'contacted', name: '已联系', next: 'toured' },
  { key: 'toured', name: '已带看', next: 'deal' },
  { key: 'deal', name: '已成交', next: null },
  { key: 'lost', name: '已流失', next: null },
];

const INQUIRY_INTENTS = [
  { key: 'consult', name: '咨询房源' },
  { key: 'tour', name: '预约看房' },
  { key: 'call', name: '电话沟通' },
];

function getVertical(key) {
  return VERTICALS[key] || VERTICALS.rental;
}

function getRequirementFields(vertical) {
  return vertical === 'property' ? PROPERTY_REQUIREMENT : RENTAL_REQUIREMENT;
}

function getStatusName(key) {
  var s = LEAD_STATUS.find(function (x) { return x.key === key; });
  return s ? s.name : '待联系';
}

function nextStatus(key) {
  var s = LEAD_STATUS.find(function (x) { return x.key === key; });
  return s ? s.next : null;
}

module.exports = {
  VERTICALS: VERTICALS,
  RENTAL_REQUIREMENT: RENTAL_REQUIREMENT,
  PROPERTY_REQUIREMENT: PROPERTY_REQUIREMENT,
  LISTING_FIELDS: LISTING_FIELDS,
  LEAD_STATUS: LEAD_STATUS,
  INQUIRY_INTENTS: INQUIRY_INTENTS,
  getVertical: getVertical,
  getRequirementFields: getRequirementFields,
  getStatusName: getStatusName,
  nextStatus: nextStatus,
};
