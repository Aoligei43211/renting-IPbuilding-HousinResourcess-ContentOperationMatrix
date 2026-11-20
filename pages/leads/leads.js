const leads = require('../../utils/leads.js');
const video = require('../../utils/video.js');
const { cloud } = require('../../utils/cloud.js');

Page({
  data: {
    loggedIn: false,
    loading: false,
    error: '',
    leadItems: [],
    total: 0,
    myCode: '',
    entryPath: '',
    showEntry: false,
  },

  async onLoad() {
    await this.checkLogin();
    if (this.data.loggedIn) await this.loadLeads();
  },

  async onShow() {
    // 从留资页/登录返回时刷新登录态
    if (!this.data.loggedIn) await this.checkLogin();
  },

  async checkLogin() {
    try {
      var r = await cloud.auth.getSession();
      this.setData({ loggedIn: !!(r && r.data) });
    } catch (e) {
      this.setData({ loggedIn: false });
    }
  },

  async doLogin() {
    this.setData({ loading: true, error: '' });
    try {
      await video.ensureLogin();
      this.setData({ loggedIn: true, loading: false });
      await this.loadLeads();
    } catch (err) {
      var msg = err && err.message ? err.message : '登录失败';
      this.setData({ loading: false, error: msg });
    }
  },

  formatDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 16);
    var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  },

  async loadLeads() {
    this.setData({ loading: true, error: '' });
    try {
      var items = await leads.listMyLeads(200);
      items.forEach(function (it) {
        it.timeText = this.formatDate(it.created_at);
      }, this);
      this.setData({
        leadItems: items,
        total: items.length,
        loading: false,
      });
    } catch (err) {
      var msg = err && err.message ? err.message : '加载失败';
      this.setData({ loading: false, error: msg });
    }
  },

  async onPullDownRefresh() {
    await this.loadLeads();
    wx.stopPullDownRefresh();
  },

  // 生成"我的留资入口"，供发布者复制到各平台
  async showMyEntry() {
    try {
      var code = await leads.getMyCode();
      if (!code) {
        this.setData({ error: '请先登录' });
        return;
      }
      this.setData({
        myCode: code,
        entryPath: leads.buildLeadPath(code, ''),
        showEntry: true,
      });
    } catch (e) {
      this.setData({ error: '生成入口失败，请重试' });
    }
  },

  hideEntry() {
    this.setData({ showEntry: false });
  },

  copyEntry() {
    wx.setClipboardData({
      data: this.data.entryPath,
      success() { wx.showToast({ title: '入口路径已复制', icon: 'success' }); },
    });
  },

  copyPhone(event) {
    var phone = event.currentTarget.dataset.phone;
    if (!phone) return;
    wx.setClipboardData({
      data: phone,
      success() { wx.showToast({ title: '号码已复制', icon: 'success' }); },
    });
  },

  callPhone(event) {
    var phone = event.currentTarget.dataset.phone;
    if (!phone) return;
    wx.makePhoneCall({ phoneNumber: phone });
  },
});
