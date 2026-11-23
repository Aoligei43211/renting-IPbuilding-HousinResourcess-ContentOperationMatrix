// WorkBuddy 云服务客户端 —— 单例，全应用复用
// 公开配置来自云服务激活结果，不含任何长期密钥

// 直接引用项目内固化的 SDK 副本（vendor/），不再依赖微信开发者工具的「构建 npm」。
// SDK 为单文件、零外部依赖；放本地后真机/预览与普通 JS 一样加载，彻底避免 miniprogram_npm 缺失导致白屏。
// 副本来源：node_modules/@tencent-ai/workbuddy-cloud-sdk/miniprogram_dist/miniprogram.js（字节一致）
const { createMiniProgramWorkBuddyCloud } = require('../vendor/workbuddy-cloud-sdk.js');
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics');
const publicConfig = require('../public-config.js');

const cloud = createMiniProgramWorkBuddyCloud({
  endpoint: publicConfig.endpoint,
  publishableKey: publicConfig.publishableKey,
  workBuddyOAuthClientId: publicConfig.workBuddyOAuthClientId,
  wx: createDiagnosticWx(wx),
});

module.exports = { cloud };
