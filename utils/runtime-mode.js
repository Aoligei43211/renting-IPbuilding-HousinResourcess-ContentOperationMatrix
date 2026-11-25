// 运行时模式判定（提审版 / 本地完整版）。
//
// 背景：个人主体提审必须提交「降级版」（无云端 AI 入口、无视频蒸馏、措辞为条件筛选）。
// public-config.js 的 reviewMode=true 是提审基线，保持不变——审核从后台打开提审包时
// envVersion 也可能是 develop（微信官方文档：提交代码审核时默认使用开发版审核）。
//
// 解锁完整工作台：环境门槛二选一，且都必须由主管理员本人长按。
//   A) 开发版 develop + 本次启动带调试口令参数 devunlock=local-full-2026
//      —— 必须用「本地完整工作台」自定义编译模式启动；普通编译不带参数，长按完全无反应
//   B) 体验版 trial（手机端长期自用：不用开电脑、不用每次生成预览码）
//      —— 体验版没有启动参数通道，唯一把关的是「主管理员 owner」身份
//   共同条件：当前会话内由主管理员本人长按标题解锁（pages/admin/admin.js onDebugUnlock）
// 线上正式版 release 两条门槛都不满足 → 永远是干净降级版。
//
// 为什么要用启动参数当「钥匙」：在开发者工具里，「普通编译」和「自定义编译模式」的
// envVersion 都是 develop，光靠环境区分不了。唯一能区分的是自定义编译模式注入的启动参数。
// 所以普通编译 / 审核版 / 线上不带参数 → 长按入口静默无反应，绝不会解锁完整工作台。
//
// 关键约束：解锁态**只保存在进程内存**，不写 storage（见下方 sessionUnlocked）。
// 重新编译 / 重新扫码 / 杀进程重进都回到干净降级版，只有 develop + 带参数 + owner 长按
// 才在当前会话内解锁。
//
// 进入方式见 docs/DEVICE-TEST.md §2.2：先用「本地完整工作台」编译模式启动 →
// 主管理员本人长按后台标题直接解锁（无口令输入）。
var publicConfig = require('../public-config.js');

var UNLOCK_KEY = 'devunlock';
// 本地自用口令（自定义编译模式的启动参数值）。写在代码包里仅用于挡普通访问，不是安全边界；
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

// 是否「已武装」：develop + 本次启动带调试口令参数（=切到「本地完整工作台」编译模式）。
// 普通编译、审核版、体验版、线上都不满足 → 长按解锁入口直接静默返回，绝不解锁。
function canDebugUnlock() {
  if (envVersion() !== 'develop') return false;
  if (launchQuery()[UNLOCK_KEY] !== UNLOCK_VALUE) return false;
  return true;
}

// 本次环境是否允许长按解锁：开发版走口令通道，体验版直接放开（靠 owner 身份把关）。
// 线上 release 恒为 false；审核走 develop 但不带口令，也不满足。
function canUnlockInSession() {
  if (canDebugUnlock()) return true;
  return envVersion() === 'trial';
}

// 会话内是否已解锁（主管理员长按后置位）
function sessionHasUnlock() {
  return sessionUnlocked === true;
}

// 会话内解锁：必须先过环境门槛（develop 带参数 / trial），且只存内存，不写 storage。
function unlockLocally() {
  if (!canUnlockInSession()) return false;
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
    canDebugUnlock: canDebugUnlock(),
    canUnlockInSession: canUnlockInSession(),
    sessionUnlocked: sessionHasUnlock(),
    reviewMode: isReviewMode(),
  };
}

// 是否已解锁完整版：develop 或 trial + 当前会话已由主管理员长按解锁。
// 注意：带启动参数本身不会自动解锁——必须再长按一次；普通编译即使长按也无效。
function isDevUnlocked() {
  var env = envVersion();
  if (env !== 'develop' && env !== 'trial') return false;
  return sessionHasUnlock();
}

// 是否处于「提审降级版」：线上、体验版、审核、普通开发版一律 true。
// 只有 develop + 带启动参数 + 会话内主管理员长按解锁，或显式把 public-config.reviewMode
// 改成 false（企业主体正式版），才返回 false 解锁完整能力。
function isReviewMode() {
  if (!publicConfig.reviewMode) return false;
  if (isDevUnlocked()) return false;
  return true;
}

module.exports = {
  envVersion: envVersion,
  launchQuery: launchQuery,
  canDebugUnlock: canDebugUnlock,
  canUnlockInSession: canUnlockInSession,
  isDevUnlocked: isDevUnlocked,
  isReviewMode: isReviewMode,
  unlockLocally: unlockLocally,
  clearUnlock: clearUnlock,
  diagnose: diagnose,
  UNLOCK_KEY: UNLOCK_KEY,
  UNLOCK_VALUE: UNLOCK_VALUE,
};
