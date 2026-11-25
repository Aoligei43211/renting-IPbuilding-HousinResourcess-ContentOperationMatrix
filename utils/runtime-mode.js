// 运行时模式判定（提审版 / 本地完整版）。
//
// 背景：个人主体提审必须提交「降级版」（无云端 AI 入口、无视频蒸馏、措辞为条件筛选）。
// public-config.js 的 reviewMode=true 是提审基线，保持不变——审核从后台打开提审包时
// envVersion 也可能是 develop（微信官方文档：提交代码审核时默认使用开发版审核），
// 因此不能只靠 envVersion 判断，必须再叠加一个「本地启动口令」双条件。
//
// 双条件同时满足才解锁完整工作台：
//   1) envVersion === 'develop'（开发者工具 / 真机调试；体验版 trial、正式版 release 不满足）
//   2) 启动参数 query.devunlock === UNLOCK_VALUE（只有本地自定义编译模式会带，审核/线上不会带）
//
// 用途：让管理员在个人主体、线上保持降级版的前提下，本地自用完整工作台
// （云端增强、视频蒸馏、转成视频）。不涉及任何业务数据，只读环境标识。
//
// 解锁方法见 docs/DEVICE-TEST.md：开发者工具「添加编译模式」→ 启动参数填 devunlock=<口令>。
var publicConfig = require('../public-config.js');

var UNLOCK_KEY = 'devunlock';
// 本地自用口令。写在代码包里仅用于挡住普通访问，不是安全边界；
// 真正保证线上干净的是「线上 envVersion=release 永不满足 develop 条件」。
var UNLOCK_VALUE = 'local-full-2026';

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

function launchQuery() {
  try {
    if (typeof wx === 'undefined' || typeof wx.getLaunchOptionsSync !== 'function') return {};
    var opts = wx.getLaunchOptionsSync();
    return (opts && opts.query) || {};
  } catch (e) {
    return {};
  }
}

// 是否本地开发者工具 + 带解锁口令的自定义编译模式
function isDevUnlocked() {
  return envVersion() === 'develop' && launchQuery()[UNLOCK_KEY] === UNLOCK_VALUE;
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
  isDevUnlocked: isDevUnlocked,
  isReviewMode: isReviewMode,
  UNLOCK_KEY: UNLOCK_KEY,
  UNLOCK_VALUE: UNLOCK_VALUE,
};
