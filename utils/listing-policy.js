'use strict';
// 房源身份、真实性、可见性与联系分流的统一策略（纯函数，零副作用，可单测）。
// 规则来源：用户产品需求 —— 身份四类（个人房东 / 中介 / 二房东 / 托管代运营）＋售房扩展；
// 真实性＝强制承诺+凭证 且 管理员核验通过；联系分流＝机构类找推送者，个人类找管理员。

var SCHEMA = require('../data/listing-schema.js');

// 个人房源咨询的受理方编码前缀：由城市管理员 / 主管理员在后台按城市受理。
// 之所以用稳定枚举码而非某个管理员 uid：仓库内无 SQL/RPC 可查"某城市管理员 uid"，
// 而后台线索列表本就按 RLS + city 收窄显示，故用 ADMIN::城市 即可让管理员看见、个人房东看不见。
var ADMIN_CODE_PREFIX = 'ADMIN::';

// 兼容旧数据：旧房源只有 source_type（landlord/owner/agent），无 publisher_type。
function publisherKey(listing) {
  if (!listing) return '';
  if (listing.publisher_type) return listing.publisher_type;
  var s = listing.source_type || '';
  if (s === 'landlord') return 'landlord';
  if (s === 'owner') return 'owner';
  if (s === 'agent') return 'agent';
  return '';
}

function publisherOf(listing) {
  var key = publisherKey(listing);
  return SCHEMA.getPublisherType(key);
}

function publisherName(listing) {
  // 别用 publisherOf().name 兜底：getPublisherType('') 现在回落到「房东直租」，
  // 会把没填身份的房源显示成房东直租，等于替用户编了个身份。
  return SCHEMA.publisherName(publisherKey(listing)) || '身份未填';
}

function isOrg(listing) {
  return SCHEMA.isOrgPublisher(publisherKey(listing));
}

// 联系对象：机构类（中介/二房东/托管/装修代卖/法拍/资产拍卖）→ 推送该链接的发布者本人；
// 个人房东 → 城市管理员 / 主管理员（稳定受理码，后台按城市收窄显示）。
function contactOwnerCode(listing) {
  if (!listing) return '';
  if (isOrg(listing)) return listing.owner_id || listing.owner_code || '';
  return ADMIN_CODE_PREFIX + (listing.city || '全国');
}

function contactRoute(listing) {
  return isOrg(listing) ? 'publisher' : 'admin';
}

function contactHint(listing) {
  return isOrg(listing)
    ? '由房源发布者本人（中介 / 二房东 / 托管公司等）受理你的咨询'
    : '该房源为个人房东发布，咨询由城市管理员或主管理员受理并协助联系';
}

// 公开可见：必须"在架"且"真实性已核验"。缺 audit_status 的旧数据视为待核验，不公开，
// 需管理员在后台补核验后再上架（保证"上架房源都真实"）。
function isPubliclyVisible(listing) {
  return !!listing && listing.status === 'published' && listing.audit_status === 'approved';
}
function isAdminAudience(code) {
  return typeof code === 'string' && code.indexOf(ADMIN_CODE_PREFIX) === 0;
}
function adminCity(code) {
  return isAdminAudience(code) ? code.slice(ADMIN_CODE_PREFIX.length) : '';
}

// 发布前真实性闸门：承诺 + 凭证类型 + （凭证编号 或 凭证图片）+ 价格有效期 必须齐全。
// 2026-11-24 调整：凭证编号不再强制——管理员能看到的凭证图片同样是有效凭证，
// 用户可直接上传图片凭证提交，不必手填核验码/委托编号。
function truthCheck(payload) {
  var missing = [];
  if (!payload || !payload.truth_pledged) missing.push('真实性承诺');
  if (!payload || !payload.evidence_type) missing.push('凭证类型');
  var hasNo = !!(payload && String(payload.evidence_no || '').trim());
  var hasImg = !!(payload && Array.isArray(payload.evidence_images) && payload.evidence_images.length);
  if (!hasNo && !hasImg) missing.push('凭证编号或凭证图片');
  if (!payload || !String(payload.price_valid_until || '').trim()) missing.push('价格有效期');
  return { passed: missing.length === 0, missing: missing };
}

module.exports = {
  ADMIN_CODE_PREFIX: ADMIN_CODE_PREFIX,
  publisherKey: publisherKey,
  publisherOf: publisherOf,
  publisherName: publisherName,
  isOrg: isOrg,
  contactOwnerCode: contactOwnerCode,
  contactRoute: contactRoute,
  contactHint: contactHint,
  isPubliclyVisible: isPubliclyVisible,
  isAdminAudience: isAdminAudience,
  adminCity: adminCity,
  truthCheck: truthCheck,
};
