const { cloud } = require('./utils/cloud.js');
const roles = require('./utils/roles.js');

App({
  globalData: {
    appName: '本地找房 · 留资转化',
    city: 'beijing',
    sessionReady: false,
    profile: null,
  },

  onLaunch() {
    // 静默登录：不弹授权框，只为让房源图片/语音等 shared 资源可读、咨询可归属。
    // 客户留资本身仍允许匿名提交。
    this.silentLogin();
  },

  ensureSession() {
    if (!this.sessionPromise) this.sessionPromise = cloud.auth.getSession();
    return this.sessionPromise;
  },

  resetSession() {
    this.sessionPromise = null;
  },

  async bindProfile() {
    try {
      await roles.ensureProfile();
      this.globalData.profile = await roles.getProfile(true);
    } catch (e) {
      // 账号档案初始化失败不阻塞找房
    }
  },

  async silentLogin() {
    try {
      var s = await cloud.auth.getSession();
      if (s && s.data) { this.globalData.sessionReady = true; await this.bindProfile(); return s.data; }
      if (typeof wx.login !== 'function') return null;
      var code = await new Promise(function (resolve, reject) {
        wx.login({
          success: function (r) { r && r.code ? resolve(r.code) : reject(new Error('no code')); },
          fail: reject,
        });
      });
      var appid = 'touristappid';
      try {
        var info = wx.getAccountInfoSync && wx.getAccountInfoSync();
        if (info && info.miniProgram && info.miniProgram.appId) appid = info.miniProgram.appId;
      } catch (e) {}
      var r = await cloud.auth.signInWithWechat(code, appid);
      if (r && r.data) { this.globalData.sessionReady = true; await this.bindProfile(); return r.data; }
    } catch (e) {
      // 预览环境不支持微信登录时保持匿名，主链路仍可用
    }
    return null;
  },
});
