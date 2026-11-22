const roles = require('../../utils/roles.js');
const video = require('../../utils/video.js');
const listings = require('../../utils/listings.js');
const leads = require('../../utils/leads.js');
const attribution = require('../../utils/attribution.js');

Page({
  data: {
    loading: false,
    error: '',
    success: '',
    loggedIn: false,
    isAdmin: false,
    isOwner: false,
    roleText: '未登录',
    scopeText: '',
    uid: '',
    stats: { listings: 0, published: 0, leads: 0, attributed: 0, records: 0 },
    ownerCode: '',
    claimCode: '',
    inviteCode: '',
    bootstrapAvailable: false,
  },

  onLoad() { this.load(); },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      var p = await roles.getProfile(true);
      if (!p) {
        await video.ensureLogin();
        p = await roles.getProfile(true);
      }
      if (!p) {
        this.setData({ loading: false, loggedIn: false, error: '当前环境未登录，主链路仍可找房；登录后再管理后台。' });
        return;
      }
      var admin = roles.isAdmin(p);
      var base = {
        loading: false,
        loggedIn: true,
        isAdmin: admin,
        isOwner: roles.isOwner(p),
        roleText: roles.roleName(p),
        scopeText: roles.scopeText(p),
        uid: p.uid || '',
        ownerCode: p.uid || '',
      };
      if (!admin) {
        this.setData(base);
        return;
      }
      var rows = await listings.listManaged(p);
      var leadRows = await leads.listVisibleLeads(500);
      var allowed = roles.scopeNames(p);
      if (!roles.isOwner(p)) {
        leadRows = leadRows.filter(function (l) { return allowed.indexOf(l.city) >= 0; });
      }
      var summary = await attribution.getSummary();
      var available = false;
      try { available = await roles.bootstrapLeft(); } catch (e) {}
      this.setData(Object.assign(base, {
        stats: {
          listings: rows.length,
          published: rows.filter(function (l) { return l.status === 'published'; }).length,
          leads: leadRows.length,
          attributed: summary.attributedLeads || 0,
          records: summary.totalRecords || 0,
        },
        bootstrapAvailable: available,
      }));
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '后台加载失败' });
    }
  },

  onClaimInput(e) { this.setData({ claimCode: e.detail.value }); },
  onInviteInput(e) { this.setData({ inviteCode: e.detail.value }); },

  async claim() {
    var code = (this.data.claimCode || '').trim();
    if (!code) { this.setData({ error: '请填写主管理员激活码' }); return; }
    this.setData({ loading: true, error: '', success: '' });
    try {
      await roles.claimOwner(code);
      this.setData({ success: '主管理员已开通，你现在可以创建城市管理员和房东账号。' });
      await this.load();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '激活失败' });
    }
  },

  async redeem() {
    var code = (this.data.inviteCode || '').trim();
    if (!code) { this.setData({ error: '请填写邀请码' }); return; }
    this.setData({ loading: true, error: '', success: '' });
    try {
      var p = await roles.redeemInvite(code);
      this.setData({ success: '邀请码已兑换，身份已更新为：' + roles.roleName(p) });
      await this.load();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '兑换失败' });
    }
  },

  copyOwnerCode() {
    var self = this;
    wx.setClipboardData({
      data: this.data.ownerCode,
      success: function () { wx.showToast({ title: '发布者编码已复制', icon: 'success' }); self.setData({}); },
    });
  },

  goManage() { wx.navigateTo({ url: '/pages/manage/manage' }); },
  goIntent() { wx.navigateTo({ url: '/pages/intent/intent' }); },
  goStudio() { wx.navigateTo({ url: '/pages/studio/studio' }); },
  goVideo() { wx.navigateTo({ url: '/pages/video/video' }); },
  goLeads() { wx.navigateTo({ url: '/pages/leads/leads' }); },
  goTeam() { wx.navigateTo({ url: '/pages/team/team' }); },
  goHome() { wx.navigateBack({ delta: 1 }); },
});
