// 产物预览：web-view 只在 HTTPS 且已配置业务域名时可用。
// 真机上 HTTP / 本地路径 / 未配业务域名都会白屏，所以这里先判定再决定是否渲染 web-view，
// 不可渲染时给出可操作提示 + 复制链接，避免"点了预览一片空白还不知道为什么"。

Page({
  data: {
    url: '',
    key: '',
    webviewable: false,
    hint: '',
  },

  onLoad(options) {
    var raw = '';
    try {
      raw = decodeURIComponent(options.url || '');
    } catch (e) {
      raw = options.url || '';
    }
    var key = options.key || '';
    var isHttps = /^https:\/\//i.test(raw);
    var isHttp = /^http:\/\//i.test(raw);
    var hint = '';

    if (!raw) {
      hint = '产物地址为空：请先在上一步生成，或检查视频服务 baseUrl 是否已配置。';
    } else if (isHttp) {
      hint = '这是 HTTP 地址，真机上的 web-view 只能打开 HTTPS。请把视频服务换成 HTTPS 域名，或复制链接到浏览器查看。';
    } else if (!isHttps) {
      hint = '这是本地文件路径，真机无法直接预览。请把视频服务部署到 HTTPS 域名后重试。';
    }

    this.setData({
      url: raw,
      key: key,
      webviewable: isHttps,
      hint: hint,
    });

    var title = key === 'cover' ? '短视频封面' : key === 'reel' ? '分镜预览' : '产物预览';
    wx.setNavigationBarTitle({ title: title });
  },

  copyUrl() {
    if (!this.data.url) return;
    wx.setClipboardData({
      data: this.data.url,
      success: function () {
        wx.showToast({ title: '链接已复制', icon: 'none' });
      },
    });
  },
});
