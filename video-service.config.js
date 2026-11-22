// 视频服务地址（本地调试填局域网 IP，正式部署填 HTTPS 域名）
// 例：http://192.168.1.10:8795 或 https://video.yourdomain.com
// 留空则视频工作台会提示未配置，不影响小程序其它功能。
// apiToken：与服务端 VIDEO_API_TOKEN 一致的共享令牌；服务端绑定非本机地址时必填。
// 注意：令牌写入小程序前端代码即视为公开，仅用于阻挡随机扫描；付费档务必在服务网关侧鉴权。
module.exports = {
  baseUrl: '',
  apiToken: '',
};
