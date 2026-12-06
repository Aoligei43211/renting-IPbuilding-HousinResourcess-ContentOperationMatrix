// 视频服务地址（本地调试填局域网 IP，正式部署填 HTTPS 域名）
// 例：http://192.168.1.10:8795 或 https://video.yourdomain.com
// 留空则视频工作台会提示未配置，不影响小程序其它功能。
// apiToken：与服务端 VIDEO_API_TOKEN 一致的共享令牌；服务端绑定非本机地址时必填。
// 注意：令牌写入小程序前端代码即视为公开，仅用于阻挡随机扫描；付费档务必在服务网关侧鉴权。
module.exports = {
  // 微信云托管/发布沙箱给的 HTTPS 域名（已发布，2026-11-25）
  baseUrl: 'https://baokuan-copy-gen-92802.app.workbuddy.host',
  // 与服务端 VIDEO_API_TOKEN 一致；公开在小程序包内，仅防随机扫描，不是安全边界
  apiToken: 'jYZiFGD9q2xLGzq-WfbFLHo3xc3dL6kC',
  // 发布平台网关要求每个请求带 sharecode，否则返回「链接不完整」。
  // 2026-12-06 重新发布：平台新建了应用实例，域名带后缀 -92802，分享码换发（旧域名 baokuan-copy-gen 已 502、旧码 4S6T5XB2KS 失效）。
  // H5 端优先从当前 URL 读 sharecode，此值仅给小程序端 / 无 URL 场景兜底。
  shareCode: 'HTOVFOI4DE',
};
