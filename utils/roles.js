// 四级账号与权限客户端
// owner(主管理员) → city_admin(城市管理员) → landlord(房东/经纪人) → consumer(客户)
// 权限边界在数据库 RLS + SECURITY DEFINER 函数，本文件只做展示与调用，不做"客户端判定即安全"的假设。

const { cloud } = require('./cloud.js');
const video = require('./video.js');
const cities = require('../data/cities.js');

const ROLE_NAMES = {
  owner: '主管理员',
  city_admin: '城市管理员',
  landlord: '房东 / 经纪人',
  consumer: '普通客户',
};

const ALL_CITY_NAMES = cities.CITIES.map(function (c) { return c.name; });

let cachedProfile = null;

function unwrap(result) {
  if (result.error) throw new Error(result.error.message || '请求失败');
  return result.data;
}

async function rpc(fn, args) {
  var r = await cloud.database.rpc(fn, args || {});
  return unwrap(r);
}

async function currentUid() {
  var s = await cloud.auth.getSession();
  return s && s.data && s.data.user ? s.data.user.id : null;
}

// 登录后确保 profiles 有一行（RPC 内部写，绕过客户端 RLS 的插入歧义）
async function ensureProfile() {
  await video.ensureLogin();
  var p = await rpc('ensure_profile', { p_name: '' });
  cachedProfile = p;
  return p;
}

async function getProfile(force) {
  if (!force && cachedProfile) return cachedProfile;
  var uid = await currentUid();
  if (!uid) return null;
  var rows = unwrap(await cloud.database.from('profiles').select('*').eq('uid', uid).limit(1));
  if (rows && rows.length) {
    cachedProfile = rows[0];
  } else {
    try { cachedProfile = await ensureProfile(); } catch (e) { return null; }
  }
  return cachedProfile;
}

function resetCache() { cachedProfile = null; }

function roleName(profile) {
  if (!profile) return '未登录';
  return ROLE_NAMES[profile.role] || '普通客户';
}

function isOwner(profile) { return !!profile && profile.role === 'owner' && profile.status !== 'disabled'; }
function isCityAdmin(profile) { return !!profile && profile.role === 'city_admin' && profile.status !== 'disabled'; }
function isAdmin(profile) { return isOwner(profile) || isCityAdmin(profile); }
function canManageListings(profile) { return isAdmin(profile) || (!!profile && profile.role === 'landlord' && profile.status !== 'disabled'); }

// 发布准入：以服务端 can_publish() 为准（owner/city_admin 或已绑定邀请人）。
// 本地角色只能用来提前给提示，不能代替服务端判定 —— 真正拦人的是 listings 的 RLS。
async function canPublish() {
  try {
    var r = await cloud.database.rpc('can_publish', {});
    return unwrap(r) === true;
  } catch (e) {
    return false;
  }
}

// 数据可见城市：主管理员=全国，其余按 city_keys
function scopeNames(profile) {
  if (!profile) return [];
  if (isOwner(profile)) return ALL_CITY_NAMES.slice();
  return (profile.city_keys || []).slice();
}

function scopeText(profile) {
  if (isOwner(profile)) return '全国（所有城市）';
  var s = scopeNames(profile);
  return s.length ? s.join('、') : '尚未分配城市';
}

function canManageCity(profile, cityName) {
  if (!canManageListings(profile)) return false;
  if (isOwner(profile)) return true;
  return (profile.city_keys || []).indexOf(cityName) >= 0;
}

// ===== 邀请码 / 成员管理（均走 SECURITY DEFINER RPC，服务端校验角色）=====
async function createInvite(payload) {
  var p = payload || {};
  return rpc('create_invite', {
    p_role: p.role,
    p_city_keys: p.cityKeys || [],
    p_max_uses: p.maxUses || 1,
    p_note: p.note || '',
    p_days: p.days || 30,
  });
}

async function redeemInvite(code) {
  var p = await rpc('redeem_invite', { p_code: code });
  cachedProfile = p;
  return p;
}

// 已停用：激活码通道作废，保留此函数只为旧缓存兼容，新流程请用 claimOwnerByLogin。
async function claimOwner(code) {
  var p = await rpc('claim_owner', { p_code: code });
  cachedProfile = p;
  return p;
}

// 微信授权登录后一键绑定主管理员（全局唯一，绑定后永久锁死）
async function claimOwnerByLogin() {
  var p = await rpc('claim_owner_by_login', {});
  cachedProfile = p;
  return p;
}

// 是否仍可绑定主管理员（只返回布尔，不暴露任何码值/身份）
async function ownerBindingAvailable() {
  var r = await cloud.database.rpc('owner_binding_available', {});
  return unwrap(r) === true;
}

async function setUserRole(uid, role, cityKeys) {
  return rpc('set_user_role', { p_uid: uid, p_role: role, p_city_keys: cityKeys || [] });
}

async function setUserStatus(uid, status) {
  return rpc('set_user_status', { p_uid: uid, p_status: status });
}

async function transferOwner(uid) {
  return rpc('transfer_owner', { p_uid: uid });
}

async function listProfiles() {
  return unwrap(await cloud.database.from('profiles').select('*').order('created_at', { ascending: false }).limit(300)) || [];
}

async function listInvites() {
  return unwrap(await cloud.database.from('invite_codes').select('*').order('created_at', { ascending: false }).limit(100)) || [];
}

async function bootstrapLeft() {
  // 仅做"是否还有未使用激活码"的存在性判断；码值本身不通过客户端列表暴露
  var r = await cloud.database.rpc('bootstrap_available', {});
  return unwrap(r) > 0;
}

module.exports = {
  ROLE_NAMES: ROLE_NAMES,
  ALL_CITY_NAMES: ALL_CITY_NAMES,
  ensureProfile: ensureProfile,
  getProfile: getProfile,
  resetCache: resetCache,
  currentUid: currentUid,
  roleName: roleName,
  isOwner: isOwner,
  isCityAdmin: isCityAdmin,
  isAdmin: isAdmin,
  canManageListings: canManageListings,
  canPublish: canPublish,
  canManageCity: canManageCity,
  scopeNames: scopeNames,
  scopeText: scopeText,
  createInvite: createInvite,
  redeemInvite: redeemInvite,
  claimOwner: claimOwner,
  claimOwnerByLogin: claimOwnerByLogin,
  ownerBindingAvailable: ownerBindingAvailable,
  setUserRole: setUserRole,
  setUserStatus: setUserStatus,
  transferOwner: transferOwner,
  listProfiles: listProfiles,
  listInvites: listInvites,
  bootstrapLeft: bootstrapLeft,
};
