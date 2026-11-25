// 运行时模式判定（提审版 / 本地完整版）。
//
// 背景：个人主体提审必须提交「降级版」（无云端 AI 入口、无视频蒸馏、措辞为条件筛选）。
// public-config.js 的 reviewMode=true 是提审基线，保持不变——审核从后台打开提审包时
// envVersion 也可能是 develop（微信官方文档：提交代码审核时默认使用开发版审核），
// 因此不能只靠 envVersion 判断，必须再叠加一个「本地启动口令」双条件。
//
// 双条件同时满足才解锁完整工作台：
//   1) envVersion === 'develop'（开发者工具 / 真机调试；体验版 trial、正式版 release 不满足）
//   2) 满足以下任一本地口令信号：
//      a) 启动参数 query.devunlock === UNLOCK_VALUE（自定义编译模式）
//      b) 本地 storage 里已记住口令（长按解锁 / 曾经用 a 成功解锁过）
//
// 为什么要 storage 兜底：真机调试热启动时 getLaunchOptionsSync() 返回的仍是
// 上次冷启动的参数，自定义编译模式的启动参数会「丢失」，导致 a 判定失败。
// 因此额外读 getEnterOptionsSync()，并允许在本地 storage 记住解锁态。
//
// 用途：让管理员在个人主体、线上保持降级版的前提下，本地自用完整工作台
// （云端增强、视频蒸馏、转成视频）。不涉及任何业务数据，只读环境标识。
//
// 解锁方法见 docs/DEVICE-TEST.md §2.2：开发者工具「添加编译模式」→ 启动参数填
// devunlock=<口令>；或管理员后台长按标题直接解锁（仅 develop 生效）。
var publicConfig = require('../public-config.js');

var UNLOCK_KEY = 'devunlock';
// 本地自用口令。写在代码包里仅用于挡住普通访问，不是安全边界；
// 真正保证线上干净的是「线上 envVersion=release 永不满足 develop 条件」。
var UNLOCK_VALUE = 'local-full-2026';
var STORAGE_KEY = 'dev_full_unlock';

function envVersion() {
  try {
    if (typeof wx === 'undefined' || typeof wx.getAccountInfoSync !== 'function') return '';
    var info = wx.getAccountInfoSync();
    var mp = info && info.miniProgram;
    return (mp && mp.envVersion) || '';
  } catch (e) {
    return '';
  }
}

// 合并冷启动参数(getLaunchOptionsSync)与本次进入参数(getEnterOptionsSync)。
// 真机调试热启动时前者是旧值，后者才是本次编译模式带的口令。
function launchQuery() {
  var merged = {};
  try {
    if (typeof wx === 'undefined') return merged;
    if (typeof wx.getLaunchOptionsSync === 'function') {
      var a = wx.getLaunchOptionsSync();
      if (a && a.query) Object.keys(a.query).forEach(function (k) { merged[k] = a.query[k]; });
    }
    if (typeof wx.getEnterOptionsSync === 'function') {
      var b = wx.getEnterOptionsSync();
      if (b && b.query) Object.keys(b.query).forEach(function (k) { merged[k] = b.query[k]; });
    }
  } catch (e) {}
  return merged;
}

function rememberedUnlock() {
  try {
    if (typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return false;
    return wx.getStorageSync(STORAGE_KEY) === UNLOCK_VALUE;
  } catch (e) {
    return false;
  }
}

// 本地持久化解锁态：仅开发版可写，线上/体验版调用一律无效。
function unlockLocally() {
  if (envVersion() !== 'develop') return false;
  try {
    if (typeof wx === 'undefined' || typeof wx.setStorageSync !== 'function') return false;
    wx.setStorageSync(STORAGE_KEY, UNLOCK_VALUE);
    return true;
  } catch (e) {
    return false;
  }
}

function clearUnlock() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.removeStorageSync === 'function') {
      wx.removeStorageSync(STORAGE_KEY);
    }
  } catch (e) {}
}

// 诊断信息：管理员后台长按入口可查看，便于定位「按步骤操作仍看不到」的原因。
function diagnose() {
  return {
    envVersion: envVersion(),
    launchQuery: launchQuery(),
    launchHasKey: launchQuery()[UNLOCK_KEY] === UNLOCK_VALUE,
    remembered: rememberedUnlock(),
    reviewMode: isReviewMode(),
  };
}

// 是否本地开发者工具 + 带解锁口令（启动参数或已记住）
function isDevUnlocked() {
  if (envVersion() !== 'develop') return false;
  if (launchQuery()[UNLOCK_KEY] === UNLOCK_VALUE) return true;
  if (rememberedUnlock()) return true;
  return false;
}

// 是否处于「提审降级版」：线上、体验版、审核、普通开发版一律 true。
// 只有管理员本地带口令的开发版，或显式把 public-config.reviewMode 改成 false
// （企业主体正式版），才返回 false 解锁完整能力。
function isReviewMode() {
  if (!publicConfig.reviewMode) return false;
  if (isDevUnlocked()) return false;
  return true;
}

module.exports = {
  envVersion: envVersion,
  launchQuery: launchQuery,
  isDevUnlocked: isDevUnlocked,
  isReviewMode: isReviewMode,
  unlockLocally: unlockLocally,
  clearUnlock: clearUnlock,
  diagnose: diagnose,
  UNLOCK_KEY: UNLOCK_KEY,
  UNLOCK_VALUE: UNLOCK_VALUE,
  STORAGE_KEY: STORAGE_KEY,
};
