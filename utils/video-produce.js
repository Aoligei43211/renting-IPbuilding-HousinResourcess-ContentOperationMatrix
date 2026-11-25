// 视频产线客户端 —— 调用独立的 server/video 服务
// 服务地址在 video-service.config.js 配置（不入云、可本地/公网）
// 未配置或不可达时给出明确提示，不静默失败。

const CFG = require('../video-service.config.js');

function base() {
  return String(CFG.baseUrl || '').replace(/\/+$/, '');
}
function configured() { return !!base(); }

function withShareCode(path) {
  if (!CFG.shareCode) return path;
  return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(CFG.shareCode);
}

function request(path, method, data) {
  return new Promise(function (resolve, reject) {
    if (!configured()) {
      reject(new Error('尚未配置视频服务地址，请在 video-service.config.js 填写 baseUrl（详见 server/video/README.md）'));
      return;
    }
    var header = { 'Content-Type': 'application/json' };
    if (CFG.apiToken) header['X-Video-Token'] = CFG.apiToken;
    wx.request({
      url: withShareCode(base() + path),
      method: method || 'GET',
      data: data || undefined,
      header: header,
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

// 提交前按文案精确报价（服务端用同一分镜器算时长，预览=实付）；不落库、不联网生成
function quoteJob(payload) { return request('/quote', 'POST', payload); }

function submitJob(payload) { return request('/job', 'POST', payload); }

function getJob(id) { return request('/job/' + encodeURIComponent(id), 'GET'); }

// 把服务返回的产物路径转成可访问 URL（服务地址 + /out/）
function artifactUrl(artifactPath) {
  if (!artifactPath) return '';
  if (/^https?:\/\//.test(artifactPath)) return artifactPath;
  var rel = String(artifactPath).replace(/^.*[\\/]out[\\/]/, '').replace(/^[\\/]+/, '');
  var url = base() + '/out/' + rel;
  // <image>/<web-view> 无法自定义请求头，产物鉴权走 query token
  if (CFG.apiToken) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(CFG.apiToken);
  if (CFG.shareCode) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(CFG.shareCode);
  return url;
}

module.exports = {
  configured: configured,
  getTypes: getTypes,
  quoteJob: quoteJob,
  submitJob: submitJob,
  getJob: getJob,
  artifactUrl: artifactUrl,
};
