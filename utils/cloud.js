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

// 把云服务抛出的鉴权/网络错误翻译成用户可操作的提示。
// 背景：换真实 AppID 后若小程序尚未在 WorkBuddy 云服务授权，微信登录会被云端拒绝，
// 原始文案（如「小程序未授权给 WorkBuddy」）对使用者没有行动指引，这里统一补充。
function explainCloudError(e) {
  var msg = (e && e.message) || String(e || '请求失败');
  if (/未授权|unauthor|forbidden|403|授权给/i.test(msg)) {
    return '小程序尚未授权给 WorkBuddy 云服务，无法登录提交。请让管理员在 WorkBuddy 里重新授权本小程序后重试。（原始提示：' + msg + '）';
  }
  if (/fileName error/i.test(msg)) {
    return '上传文件名参数异常（fileName error）：这是代码层问题，不是域名或网络。请回开发者工具点「编译」、重新生成预览/调试码并重新扫描，确认发布页徽标为 v7 及以上。（' + msg + '）';
  }
  if (/ERR_FAILED|request:fail|net::|uploadFile/i.test(msg)) {
    return '文件上传失败。请确认：① 手机网络正常（可切 4G/WiFi 试）；② uploadFile 合法域名含 https://mp-api.app.workbuddy.host（若小程序已授权第三方平台代开发，此栏由平台配置、个人无法修改，可跳过此项）；③ 配置后需重新编译并重新扫码。（' + msg + '）';
  }
  if (/同一套房源|重复发布|重复上架/.test(msg)) {
    return '这套房源的图片已由另一条房源上架——同一套房只能发布一条，以先上架的为准。请改用自己的真实房源图（原房源下架后可再发）。';
  }
  if (/listings_approved_truth_chk/.test(msg)) {
    return '通过核验还差真实性材料：真实性承诺 + 凭证类型 +（凭证编号或凭证图片）+ 价格有效期 + 发布身份，缺一项数据库就会拒绝上架。请先在核验详情里点「编辑信息」补全后再通过。（' + msg + '）';
  }
  if (/violates check constraint|violates foreign key|duplicate key|violates not-null/i.test(msg)) {
    return '数据未通过云端校验：' + msg + '。请检查必填项是否齐全（凭证、价格有效期、发布身份），或联系管理员确认字段规则。';
  }
  if (/invalid input syntax for type integer/i.test(msg)) {
    return '数字字段填入了文字（例如把「3个月」写进整数列）。请重新选择选项后提交。（' + msg + '）';
  }
  if (/network|timeout|fetch|ECONN|网络/i.test(msg)) {
    return '连接云服务失败，请检查网络后重试。（' + msg + '）';
  }
  return msg;
}

module.exports = { cloud, explainCloudError };
