// 视频产线客户端 —— 调用独立的 server/video 服务
// 服务地址在 video-service.config.js 配置（不入云、可本地/公网）
// 未配置或不可达时给出明确提示，不静默失败。

const CFG = require('../video-service.config.js');

function base() {
  return String(CFG.baseUrl || '').replace(/\/+$/, '');
}
function configured() { return !!base(); }

function request(path, method, data) {
  return new Promise(function (resolve, reject) {
    if (!configured()) {
      reject(new Error('尚未配置视频服务地址，请在 video-service.config.js 填写 baseUrl（详见 server/video/README.md）'));
      return;
    }
    wx.request({
      url: base() + path,
      method: method || 'GET',
      data: data || undefined,
      header: { 'Content-Type': 'application/json' },
      timeout: 30000,
      success: function (res) {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data);
        else reject(new Error('视频服务返回 ' + res.statusCode));
      },
      fail: function (e) { reject(new Error('连接视频服务失败：' + (e && e.errMsg || '未知错误'))); },
    });
  });
}

function getTypes() { return request('/types', 'GET'); }

function submitJob(payload) { return request('/job', 'POST', payload); }

function getJob(id) { return request('/job/' + encodeURIComponent(id), 'GET'); }

// 把服务返回的产物路径转成可访问 URL（服务地址 + /out/）
function artifactUrl(artifactPath) {
  if (!artifactPath) return '';
  if (/^https?:\/\//.test(artifactPath)) return artifactPath;
  return base() + '/out/' + String(artifactPath).replace(/^.*[\\/]out[\\/]/, '').replace(/^[\\/]+/, '');
}

module.exports = {
  configured: configured,
  getTypes: getTypes,
  submitJob: submitJob,
  getJob: getJob,
  artifactUrl: artifactUrl,
};
