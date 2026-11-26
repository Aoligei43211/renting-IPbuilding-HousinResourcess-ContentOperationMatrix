// 应用公开配置（来自云服务激活结果，仅含前端可用的公开值）
module.exports = {
  endpoint: 'https://mp-api.app.workbuddy.host',
  publishableKey: 'wbpk_9gvSFicXUHFoHLcXrdbcBY_IOvQNqg3I6Gf0bsOymNn40BjJ4MwqA2Z',
  workBuddyOAuthClientId: 'cb_jq6QyEPkOkJXPcpz0JxS_wbapp_9gvSFicXUHFoHLcXrdbcBY',
  // Web 端微信登录中继：只在浏览器里用（小程序走 wx.login，不需要）。
  // 缺了它 signInWithOAuth 会直接报 requires oauthRelayBaseUrl，且它不能从 endpoint 推导。
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  // 首页底部展示的客服电话：只存这一份，页面文案与拨号都从这里取
  // 2026-11-26 主管理员换号：13320299296 → 18983760028（与 owner_phone_allow 白名单同一个号）
  adminPhone: '18983760028',
  // 个人主体提审版（B 降级路线）：true = 本地规则解析、隐藏云端 AI 入口；
  // 换成企业主体后改 false 即恢复大模型/视频抽帧全套能力（代码保留，不做物理删除）。
  reviewMode: true,
};
