Page({
  data: { url: '', key: '' },
  onLoad(options) {
    this.setData({
      url: decodeURIComponent(options.url || ''),
      key: options.key || '',
    });
    wx.setNavigationBarTitle({ title: options.key === 'cover' ? '短视频封面' : options.key === 'reel' ? '分镜预览' : '产物预览' });
  },
});
