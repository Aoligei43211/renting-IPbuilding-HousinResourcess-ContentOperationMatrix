// 房源卡片 + 需求结构化定义
// 设计原则：房源是"事实对象"，字段未填写就不允许在文案里陈述。
// 需求字段分赛道，租房与买卖的决策链不同，CTA 也不同。

// 发布者身份（统一口径）：联系人分流只看 publisher_kind。
// - person（个人房东）→ 咨询只由城市管理员 / 主管理员承接，不直接给个人联系方式
// - org（中介/二房东/托管/装修代卖/法拍/开发商）→ 咨询直达推送该链接的发布者
// kind 决定分流；verticals 决定在哪个赛道出现；source_type 是给旧筛选器用的粗分类。
//
// 2026-11-27 按用户口径重排：
//   出租 = 中介 / 二房东 / 托管机构 / 房东直租
//   出售 = 中介 / 装修代卖 / 资产法拍 / 开发商（另保留「房东直售」给个人卖房，否则个人业主没有出口）
// 登录不要求选身份，只有发布房源时才定义（首页筛选里的身份只是筛别人发的房源）。
const PUBLISHER_TYPES = [
  { key: 'agent', name: '中介', kind: 'org', verticals: ['rental', 'property'], vertical: 'both', sourceType: 'agent' },
  { key: 'subletter', name: '二房东', kind: 'org', verticals: ['rental'], vertical: 'rental', sourceType: 'agent' },
  { key: 'operator', name: '托管机构', kind: 'org', verticals: ['rental'], vertical: 'rental', sourceType: 'agent' },
  { key: 'landlord', name: '房东直租', kind: 'person', verticals: ['rental'], vertical: 'rental', sourceType: 'landlord' },
  { key: 'renovation', name: '装修代卖', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent' },
  { key: 'auction', name: '资产法拍', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent' },
  { key: 'developer', name: '开发商', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent' },
  { key: 'owner', name: '房东直售', kind: 'person', verticals: ['property'], vertical: 'property', sourceType: 'owner' },
  // 旧数据的 key：名称要能显示，但不再出现在发布 / 筛选选项里（hidden）。
  { key: 'asset_auction', name: '资产法拍', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent', hidden: true },
];

// 真实性凭证类型（必填之一 + 编号）：发布即声明，管理员审核时才核验原件。
const EVIDENCE_TYPES = [
  { key: 'verify_code', name: '房源核验码' },
  { key: 'entrust', name: '业主书面委托' },
  { key: 'property_cert', name: '不动产权证' },
  { key: 'business_license', name: '营业执照 + 委托' },
  { key: 'auction_notice', name: '法院/拍卖公告' },
  { key: 'other', name: '其他可核验凭证' },
];

// 审核状态：pending 待核验 / approved 已核验上架 / rejected 驳回
const AUDIT_STATUS = [
  { key: 'pending', name: '待核验' },
  { key: 'approved', name: '已核验' },
  { key: 'rejected', name: '已驳回' },
];

function publisherTypesFor(vertical) {
  var v = vertical === 'property' ? 'property' : 'rental';
  return PUBLISHER_TYPES.filter(function (t) {
    return !t.hidden && (t.verticals || []).indexOf(v) >= 0;
  });
}
function getPublisherType(key) {
  var k = String(key == null ? '' : key).trim();
  var hit = PUBLISHER_TYPES.find(function (t) { return t.key === k; });
  if (hit) return hit;
  // 没填身份时按房东直租兜底（发布页一定会传，这里只保护历史数据与异常入参）
  return PUBLISHER_TYPES.find(function (t) { return t.key === 'landlord'; });
}

// 展示用：空身份不显示任何字，未知身份显示「其他身份」，
// 不要用 getPublisherType().name 兜底——那会把没填身份的房源显示成「中介」。
function publisherName(key) {
  var k = String(key == null ? '' : key).trim();
  if (!k) return '';
  var hit = PUBLISHER_TYPES.find(function (t) { return t.key === k; });
  return hit ? hit.name : '其他身份';
}
function isOrgPublisher(key) { return getPublisherType(key).kind === 'org'; }

const VERTICALS = {
  rental: {
    key: 'rental',
    label: '租房',
    priceLabel: '月租金',
    priceUnit: '元/月',
    cta: '约看房',
    sourceTypes: publisherTypesFor('rental').map(function (t) { return { key: t.key, name: t.name }; }),
  },
  property: {
    key: 'property',
    label: '买房',
    priceLabel: '总价',
    priceUnit: '万元',
    cta: '算资质 / 预约带看',
    sourceTypes: publisherTypesFor('property').map(function (t) { return { key: t.key, name: t.name }; }),
  },
};

// 租房需求：预算 / 区域 / 户型（合租还是整租）/ 租期时间 / 入住时间
// B 降级路线（个人主体提审版）用这些确定性条件筛选，替代自然语言大模型抽取。
const RENTAL_REQUIREMENT = [
  { key: 'budget', label: '预算', hint: '例如 3000 以内 / 2500-3500', required: true },
  { key: 'location', label: '区域', hint: '例如 国贸附近 / 2号线沿线 / 海淀中关村', required: true },
  { key: 'rentType', label: '户型', hint: '合租单间 还是 整租一套', required: true },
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
  // 「开间」已按合租分隔口径替换为更具体的隔间类型（2026-11-24 用户要求）
  // 2026-11-29：补「合租单间」——陈丽批量导入的 323 套就是这个值，
  // 早先不在选项里，编辑页选不中、筛选也判不出合租（见 RENT_SCOPE）。
  rooms: ['一室', '两室', '三室', '四室及以上', '合租单间', '主卧独卫', '次卧', '厅卧'],
  orientation: ['朝南', '朝北', '南北通透', '朝东', '朝西'],
  decoration: ['毛坯', '简装', '精装', '豪装'],
  areaType: ['建筑面积', '套内建筑面积'],
  // 租期展示文案与数据库 term_months(integer, 单位：月) 一一对应。
  // 旧版本直接把「3个月」写进 integer 列，提交会报 invalid input syntax for type integer。
  termOptions: ['3个月', '6个月', '1年', '2年', '3年以上', '可协商'],
  termMonthsByIndex: [3, 6, 12, 24, 36, 0], // 0 = 可协商；数据库仍存整数
  moveInOptions: ['随时入住', '1个月内', '3个月内', '可协商'],
  facilityOptions: ['地铁', '公交', '商超', '菜市场', '医院', '公园', '健身房', '餐饮', '银行', '快递柜'],
  priceValidOptions: ['7天内', '30天内', '长期有效', '以合同为准'],
};

/**
 * 出租方式（合租 / 整租）。
 * 房源表没有独立字段，一直按 rooms 取值推导；这里把两组取值收在一处，
 * 发布页的「合租 / 整租」切换、列表筛选、详情展示都引用同一份，避免各写一版。
 */
const RENT_SCOPE = {
  shared: ['合租单间', '主卧独卫', '次卧', '厅卧'],
  whole: ['一室', '两室', '三室', '四室及以上'],
  /** 某个 rooms 值属于合租还是整租；未知返回 '' */
  of: function (rooms) {
    var v = String(rooms == null ? '' : rooms).trim();
    if (RENT_SCOPE.shared.indexOf(v) >= 0) return '合租';
    if (RENT_SCOPE.whole.indexOf(v) >= 0) return '整租';
    return '';
  },
  /** 该出租方式下的户型选项 */
  roomsOf: function (scope) {
    return scope === '合租' ? RENT_SCOPE.shared.slice() : scope === '整租' ? RENT_SCOPE.whole.slice() : LISTING_FIELDS.rooms.slice();
  },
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

// 发布页收集的是人类可读文案；数据库 term_months 是整数月数。
// 统一在这里转换，避免「3个月 / 1年 / 可协商」被原样写进 integer 列。
function normalizeTermMonths(value, fallbackIndex) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(value);
  }
  var s = String(value).trim();
  var idx = LISTING_FIELDS.termOptions.indexOf(s);
  if (idx >= 0) return LISTING_FIELDS.termMonthsByIndex[idx];
  if (s === '可协商' || s === '协商' || /协商/.test(s)) return 0;
  var m = s.match(/^(\d+)\s*(?:个月|月)$/);
  if (m) return Number(m[1]);
  if (fallbackIndex !== undefined && fallbackIndex !== null) {
    var i = Number(fallbackIndex);
    if (Number.isInteger(i) && i >= 0 && i < LISTING_FIELDS.termMonthsByIndex.length) {
      return LISTING_FIELDS.termMonthsByIndex[i];
    }
  }
  return null;
}

// 详情展示用：把整数月数还原成中文口径；0 表示可协商，null/空表示未填写。
function termLabelFromMonths(months) {
  if (months === null || months === undefined || months === '') return '';
  var n = Number(months);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n === 0) return '可协商';
  if (n === 3) return '3个月';
  if (n === 6) return '6个月';
  if (n === 12) return '1年';
  if (n === 24) return '2年';
  if (n >= 36) return '3年以上';
  return n + '个月';
}

module.exports = {
  VERTICALS: VERTICALS,
  PUBLISHER_TYPES: PUBLISHER_TYPES,
  EVIDENCE_TYPES: EVIDENCE_TYPES,
  AUDIT_STATUS: AUDIT_STATUS,
  RENTAL_REQUIREMENT: RENTAL_REQUIREMENT,
  PROPERTY_REQUIREMENT: PROPERTY_REQUIREMENT,
  LISTING_FIELDS: LISTING_FIELDS,
  RENT_SCOPE: RENT_SCOPE,
  SHARED_ROOMS: RENT_SCOPE.shared,
  WHOLE_ROOMS: RENT_SCOPE.whole,
  LEAD_STATUS: LEAD_STATUS,
  INQUIRY_INTENTS: INQUIRY_INTENTS,
  getVertical: getVertical,
  getPublisherType: getPublisherType,
  publisherName: publisherName,
  publisherTypesFor: publisherTypesFor,
  isOrgPublisher: isOrgPublisher,
  getRequirementFields: getRequirementFields,
  getStatusName: getStatusName,
  nextStatus: nextStatus,
  normalizeTermMonths: normalizeTermMonths,
  termLabelFromMonths: termLabelFromMonths,
};
