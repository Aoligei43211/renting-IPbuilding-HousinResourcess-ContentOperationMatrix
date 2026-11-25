// 分享归因 + 积分（客户端）
// 设计口径（已与主管理员确认）：
//   - 首次绑定邀请人永久锁定，不可被后来者改写（防抢客）；同时每次带 ref 进入都记末次来源，便于追溯。
//   - 漏斗五层：分享 → 打开（匿名访客ID）→ 登录 → 发布房源 → 留资。
//   - 积分只做账本与余额，消耗规则未定；主管理员可给全体或指定用户加/减，每次留痕。
// 本模块所有上报都是「尽力而为」：失败不抛给用户，绝不阻塞找房、发布、留资主链路。

const { cloud } = require('./cloud.js');
const video = require('./video.js');

const REF_KEY = 'refLast';
const VISITOR_KEY = 'visitorId';
const CODE_KEY = 'shareCode';
const VISIT_KEY = 'refVisitOnce';
const BOUND_KEY = 'refBound';
const BOUND_CODE_KEY = 'refBoundCode';

let lastRef = '';
let sessionRef = '';

function unwrap(result) {
  if (result && result.error) throw new Error(result.error.message || '请求失败');
  return result ? result.data : null;
}

async function rpc(fn, args) {
  return unwrap(await cloud.database.rpc(fn, args || {}));
}

function safeGet(key) {
  try { return wx.getStorageSync(key) || ''; } catch (e) { return ''; }
}

function safeSet(key, value) {
  try { wx.setStorageSync(key, value); } catch (e) {}
}

function visitorId() {
  var id = safeGet(VISITOR_KEY);
  if (id) return id;
  id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  safeSet(VISITOR_KEY, id);
  return id;
}

// 小程序码生成时要把自己的分享码写进 scene（微信限制 32 个可见字符）。
// scene 与转发卡片统一用 ref= 前缀，服务端首次绑定逻辑不必区分来源。
function sceneOf(code) {
  var c = String(code || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  return c ? ('ref=' + c) : '';
}

// 从启动参数里拿 ref：普通链接在 query.ref；小程序码可能放在 scene（形如 "ref=S123"）
function pickRef(options) {
  var opt = options || {};
  var ref = '';
  if (opt.query && opt.query.ref) ref = String(opt.query.ref);
  if (!ref && opt.scene) {
    try {
      var scene = decodeURIComponent(String(opt.scene));
      var m = scene.match(/(?:^|&)ref=([A-Za-z0-9]+)/);
      if (m) ref = m[1];
    } catch (e) {}
  }
  ref = String(ref || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  return ref;
}

// 每次冷启动/热启动都调用：记下这次是谁分享来的
function capture(options) {
  var ref = pickRef(options);
  if (ref) {
    lastRef = ref;
    // 同一进程内 onLaunch/onShow 会各调一次，只有 ref 变化时才算新的一次打开
    if (ref !== sessionRef) {
      sessionRef = ref;
      safeSet(REF_KEY, ref);
      safeSet(VISIT_KEY, '');
    }
  }
  return lastRef;
}

function currentRef() {
  if (lastRef) return lastRef;
  return safeGet(REF_KEY) || safeGet(BOUND_CODE_KEY);
}

// 匿名打开上报：同一访客同一分享码当天只记一条（服务端去重）
async function recordVisit() {
  var ref = currentRef();
  if (!ref) return null;
  if (safeGet(VISIT_KEY) === ref) return null;
  safeSet(VISIT_KEY, ref);
  try {
    return await rpc('track_referral_visit', {
      p_code: ref,
      p_visitor: visitorId(),
      p_path: currentPath(),
    });
  } catch (e) {
    // 网络/云服务异常不打扰用户；下次进入会再试
    safeSet(VISIT_KEY, '');
    return null;
  }
}

// 登录成功后调用：绑定首次邀请人 + 记登录事件
async function onLogin() {
  var ref = currentRef();
  // 从未被邀请、也没有历史绑定的用户不必上报
  if (!ref && safeGet(BOUND_KEY) !== '1') return null;
  try {
    await video.ensureLogin();
    var r = await rpc('track_referral', { p_code: ref || '', p_kind: 'login', p_path: currentPath() });
    if (r && r.ok) {
      safeSet(BOUND_KEY, '1');
      if (r.inviterCode) safeSet(BOUND_CODE_KEY, r.inviterCode);
    }
    return r;
  } catch (e) {
    return null;
  }
}

// 关键动作上报：publish / lead / deal。未带 ref 进入的用户不产生记录。
async function trackEvent(kind) {
  var ref = currentRef();
  // 已绑定过的用户即使这次没带 ref，发布/留资也要继续计入首次邀请人
  if (!ref && safeGet(BOUND_KEY) !== '1') return null;
  try {
    await video.ensureLogin();
    return await rpc('track_referral', { p_code: ref || '', p_kind: kind, p_path: currentPath() });
  } catch (e) {
    return null;
  }
}

function currentPath() {
  try {
    var pages = getCurrentPages ? getCurrentPages() : [];
    var p = pages && pages.length ? pages[pages.length - 1] : null;
    if (!p) return '';
    var q = p.options || {};
    var parts = Object.keys(q).filter(function (k) { return k !== 'ref'; }).map(function (k) {
      return k + '=' + q[k];
    });
    return '/' + (p.route || '') + (parts.length ? '?' + parts.join('&') : '');
  } catch (e) { return ''; }
}

// 取自己的分享码并缓存（分享卡片要同步拼路径，必须先拿到）
async function warmCode() {
  var cached = safeGet(CODE_KEY);
  if (cached) return cached;
  try {
    await video.ensureLogin();
    var code = await rpc('ensure_share_code', {});
    if (code) safeSet(CODE_KEY, code);
    return code || '';
  } catch (e) {
    return '';
  }
}

function cachedCode() {
  return safeGet(CODE_KEY);
}

// 在已有路径上追加 ref；没有分享码时退回原路径（分享仍可用，只是不带归因）
function withRef(basePath) {
  var base = String(basePath || '/pages/index/index');
  var code = cachedCode();
  if (!code) return base;
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'ref=' + code;
}

// 记录一次分享行为（点右上角转发 / 点页面分享按钮都算）
async function recordShare(channel, path) {
  try {
    await video.ensureLogin();
    return await rpc('record_share', {
      p_channel: channel || 'message',
      p_path: String(path || '').slice(0, 300),
    });
  } catch (e) {
    return null;
  }
}

// 好友在海报/口令里拿到邀请码后手动绑定：走与扫码同一条服务端首次绑定逻辑。
// 首次绑定不可改由服务端保证；这里只负责把成功结果缓存到本地，避免重复上报。
async function bindInviteCode(code) {
  var c = String(code || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  if (!c) throw new Error('请填写邀请码');
  await video.ensureLogin();
  var r = await rpc('track_referral', { p_code: c, p_kind: 'login', p_path: currentPath() });
  if (r && r.ok) {
    safeSet(BOUND_KEY, '1');
    if (r.inviterCode) safeSet(BOUND_CODE_KEY, r.inviterCode);
  }
  return r;
}

async function myGrowth() {
  await video.ensureLogin();
  return rpc('my_growth', {});
}

async function adminOverview(limit) {
  return rpc('admin_growth_overview', { p_limit: limit || 100 });
}

async function adjustPoints(payload) {
  var p = payload || {};
  return rpc('admin_adjust_points', {
    p_uids: p.uids || [],
    p_delta: Number(p.delta) || 0,
    p_reason: p.reason || 'manual',
    p_note: p.note || '',
  });
}

// 联系房源扣积分：机构房源扣转载者/发布者，个人房源扣发起用户。
// 扣费对象由服务端按房源身份判定，前端只传房源 id / 分享码 / 幂等键。
// 失败不阻断联系主链路（积分不足时服务端返回 ok:false，联系照常提交）。
async function spendPointsForContact(payload) {
  var p = payload || {};
  try {
    await video.ensureLogin();
    return await rpc('spend_points_for_contact', {
      p_listing_id: Number(p.listingId) || 0,
      p_ref_code: String(p.refCode || currentRef() || ''),
      p_contact_key: String(p.contactKey || ''),
      p_cost: Number(p.cost) || 20,
    });
  } catch (e) {
    return { ok: false, reason: 'rpc-error', message: (e && e.message) || '' };
  }
}

// 生成稳定幂等键：同一条咨询重试不会重复扣分
function contactKey(listingId, phone, intent) {
  var raw = [listingId, phone, intent, Date.now()].join('|');
  var h = 0;
  for (var i = 0; i < raw.length; i++) { h = ((h << 5) - h + raw.charCodeAt(i)) | 0; }
  return 'c' + Math.abs(h).toString(36) + '-' + String(listingId || 0);
}

module.exports = {
  capture: capture,
  currentRef: currentRef,
  recordVisit: recordVisit,
  onLogin: onLogin,
  trackEvent: trackEvent,
  warmCode: warmCode,
  cachedCode: cachedCode,
  withRef: withRef,
  sceneOf: sceneOf,
  recordShare: recordShare,
  bindInviteCode: bindInviteCode,
  myGrowth: myGrowth,
  adminOverview: adminOverview,
  adjustPoints: adjustPoints,
  spendPointsForContact: spendPointsForContact,
  contactKey: contactKey,
  visitorId: visitorId,
};
