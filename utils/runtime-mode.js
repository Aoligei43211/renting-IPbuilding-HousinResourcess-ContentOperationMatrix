// 运行时模式判定（提审版 / 本地完整版）。
//
// 背景：个人主体提审必须提交「降级版」（无云端 AI 入口、无视频蒸馏、措辞为条件筛选）。
// public-config.js 的 reviewMode=true 是提审基线，保持不变——审核从后台打开提审包时
// envVersion 也可能是 develop（微信官方文档：提交代码审核时默认使用开发版审核），
// 因此不能只靠 envVersion 判断，必须再叠加「当前会话内由主管理员长按解锁」这一条件。
//
// 解锁条件（两条同时满足）：
//   1) envVersion === 'develop'（开发者工具 / 真机调试；体验版 trial、正式版 release 不满足）
//   2) 当前会话内已由主管理员长按标题解锁（见 pages/admin/admin.js 的 onDebugUnlock）
//
// 关键改动（2026-11-25）：解锁态**只保存在进程内存**，不写 storage。
// 因为 storage 会在普通重新编译时被读回，导致「普通编译进后台也自动解锁」，
// 与「只有长按才解锁」的预期不符，也容易被审核员在 develop 环境下看到完整版。
// 现在每次小程序重新启动（重新编译 / 重新扫码 / 杀进程重进）都回到干净降级版，
// 只有 develop + 主管理员本人长按才在当前会话内解锁。
//
// 用途：让管理员在个人主体、线上保持降级版的前提下，本地自用完整工作台
// （云端增强、视频蒸馏、转成视频）。不涉及任何业务数据，只读环境标识。
//
// 进入方式见 docs/DEVICE-TEST.md §2.2：开发者工具「编译」进管理员后台 →
// 主管理员本人长按标题直接解锁（无口令）。
var publicConfig = require('../public-config.js');

var UNLOCK_KEY = 'devunlock';
// 本地自用口令（启动参数备用通道）。写在代码包里仅用于挡普通访问，不是安全边界；
// 真正保证线上干净的是「线上 envVersion=release 永不满足 develop 条件」。
var UNLOCK_VALUE = 'local-full-2026';
var OLD_STORAGE_KEY = 'dev_full_unlock'; // 历史版本遗留键，启动时清理，不再使用

// 会话内解锁态：仅存内存。小程序进程结束即失效，重新编译必回到降级版。
var sessionUnlocked = false;

// 清理旧版本写进 storage 的解锁态，防止残留键被误用或被审核环境读到。
try {
  if (typeof wx !== 'undefined' && typeof wx.removeStorageSync === 'function') {
    wx.removeStorageSync(OLD_STORAGE_KEY);
  }
} catch (e) {}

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

// 会话内是否已解锁（主管理员长按后置位）
function sessionHasUnlock() {
  return sessionUnlocked === true;
}

// 会话内解锁：仅开发版可置位，且只存内存，不写 storage。
function unlockLocally() {
  if (envVersion() !== 'develop') return false;
  sessionUnlocked = true;
  return true;
}

function clearUnlock() {
  sessionUnlocked = false;
}

// 诊断信息（仅供排查；长按入口已不再弹诊断窗）
function diagnose() {
  return {
    envVersion: envVersion(),
    launchQuery: launchQuery(),
    launchHasKey: launchQuery()[UNLOCK_KEY] === UNLOCK_VALUE,
    sessionUnlocked: sessionHasUnlock(),
    reviewMode: isReviewMode(),
  };
}

// 是否本地开发者工具 + 当前会话已解锁（启动参数备用通道 或 主管理员长按）
function isDevUnlocked() {
  if (envVersion() !== 'develop') return false;
  if (launchQuery()[UNLOCK_KEY] === UNLOCK_VALUE) return true;
  if (sessionHasUnlock()) return true;
  return false;
}

// 是否处于「提审降级版」：线上、体验版、审核、普通开发版一律 true。
// 只有 develop + 会话内主管理员长按解锁，或显式把 public-config.reviewMode
// 改成 false（企业主体正式版），才返回 false 解锁完整能力。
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
};
