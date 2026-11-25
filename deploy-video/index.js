// 发布沙箱入口：把平台注入的 PORT 映射到视频服务的 VIDEO_PORT，
// 强制绑定 0.0.0.0，并把合规模块指向自包含副本。鉴权令牌由平台环境变量 VIDEO_API_TOKEN 提供。
const path = require('path');
process.env.VIDEO_PORT = process.env.PORT || process.env.VIDEO_PORT || '8795';
process.env.VIDEO_BIND = '0.0.0.0';
// 公网访问必须鉴权；令牌与小程序端 video-service.config.js 的 apiToken 一致。
// 注意：写死在前端配置的令牌等同于公开值，只用于防误调/限流，不作为安全边界。
process.env.VIDEO_API_TOKEN = process.env.VIDEO_API_TOKEN || 'jYZiFGD9q2xLGzq-WfbFLHo3xc3dL6kC';
process.env.VIDEO_COMPLIANCE_PATH = path.join(__dirname, 'compliance.js');
process.env.VIDEO_DATA_DIR = process.env.VIDEO_DATA_DIR || path.join(__dirname, '.runtime', 'data');
process.env.VIDEO_OUT_DIR = process.env.VIDEO_OUT_DIR || path.join(__dirname, '.runtime', 'out');

const app = require('./server/video/server.js');
if (!app.complianceReady) {
  console.error('FATAL: 合规模块不可用，拒绝启动');
  process.exit(1);
}
const port = Number(process.env.VIDEO_PORT) || 8795;
app.server.listen(port, '0.0.0.0', function () {
  console.log('STARTED', JSON.stringify({ port: port, auth: !!process.env.VIDEO_API_TOKEN }));
});
