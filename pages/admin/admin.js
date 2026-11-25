const roles = require('../../utils/roles.js');
const video = require('../../utils/video.js');
const listings = require('../../utils/listings.js');
const runtimeMode = require('../../utils/runtime-mode.js');
// 线上/体验版/审核=提审降级版；本地带口令的开发版=完整版（见 utils/runtime-mode.js）
// 不缓存成模块常量：长按解锁后需立即刷新本页显示，故每次进页面重新判定。
let REVIEW_MODE = runtimeMode.isReviewMode();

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
    inviteCode: '',
    canBindOwner: false,
    pendingAudit: 0, // 房源管理入口的待核验角标
    reviewMode: REVIEW_MODE,
  },

  onLoad() { this.syncMode(); this.load(); },
  onShow() { this.syncMode(); this.load(); },

  // 每次进入页面重算模式：启动参数可能在热启动时才带上，或刚刚长按解锁过
  syncMode() {
    REVIEW_MODE = runtimeMode.isReviewMode();
    this.setData({ reviewMode: REVIEW_MODE });
  },

  // 长按后台标题 → 仅「主管理员本人 + 可解锁环境」能打开完整工作台。
  // 可解锁环境二选一（见 utils/runtime-mode.js canUnlockInSession）：
  //   · 开发版 develop + 本次启动带 devunlock 口令（=「本地完整工作台」编译模式）
  //   · 体验版 trial（手机自用：不用开电脑，体验版长期有效）
  // 其余情况一律静默返回（不弹窗、不提示）：
  //   · 线上正式版 release → 永不解锁（审核和线上看到的始终是干净降级版）
  //   · 普通编译 develop 但不带口令 → 长按完全无反应
  //   · 任何环境的非 owner（审核员、普通用户、城市管理员）→ 静默返回
  async onDebugUnlock() {
    if (!runtimeMode.canUnlockInSession()) return;
    try {
      var p = await roles.getProfile(true);
      if (!roles.isOwner(p)) return;
    } catch (e) {
      return;
    }
    runtimeMode.unlockLocally();
    this.syncMode();
    wx.showToast({ title: '已解锁完整工作台', icon: 'success' });
  },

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
      };
      if (!admin) {
        var canBind = false;
        try { canBind = await roles.ownerBindingAvailable(); } catch (e) {}
        this.setData(Object.assign(base, { canBindOwner: canBind }));
        return;
      }
      // 只读待核验数量：核验队列本身已迁入「房源数据管理」，后台首页仅做角标提示。
      var rows = await listings.listManaged(p);
      var pending = (rows || []).filter(function (l) {
        return !l.audit_status || l.audit_status === 'pending';
      });
      var canBind = false;
      try { canBind = await roles.ownerBindingAvailable(); } catch (e) {}
      this.setData(Object.assign(base, {
        pendingAudit: pending.length,
        canBindOwner: canBind,
      }));
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '后台加载失败' });
    }
  },

  onInviteInput(e) { this.setData({ inviteCode: e.detail.value }); },

  // 微信授权登录后一键绑定主管理员（无需激活码，全局唯一）
  async claimByLogin() {
    var self = this;
    wx.showModal({
      title: '绑定主管理员',
      content: '将用当前微信账号绑定为主管理员。绑定后全国数据由你管理，且此唯一席位永久锁定；日后更换必须由你在「团队与权限」中转让。确认绑定？',
      success: async function (res) {
        if (!res.confirm) return;
        self.setData({ loading: true, error: '', success: '' });
        try {
          var p = await roles.claimOwnerByLogin();
          self.setData({ success: '主管理员绑定成功（' + roles.roleName(p) + '），你现在可以创建城市管理员账号。' });
          await self.load();
        } catch (e) {
          self.setData({ loading: false, error: (e && e.message) || '绑定失败' });
        }
      },
    });
  },

  // 兑换城市管理员邀请码（房东/经纪人/普通用户无需邀请码）
  async redeem() {
    var code = (this.data.inviteCode || '').trim();
    if (!code) { this.setData({ error: '请填写城市管理员邀请码' }); return; }
    this.setData({ loading: true, error: '', success: '' });
    try {
      var p = await roles.redeemInvite(code);
      this.setData({ success: '邀请码已兑换，身份已更新为：' + roles.roleName(p) });
      await this.load();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '兑换失败' });
    }
  },

  goManage() { wx.navigateTo({ url: '/pages/manage/manage?audit=1' }); },
  goStudio() { wx.navigateTo({ url: '/pages/studio/studio' }); },
  goVideo() { wx.navigateTo({ url: '/pages/video/video' }); },
  goLeads() { wx.navigateTo({ url: '/pages/leads/leads' }); },
  goGrowth() { wx.navigateTo({ url: '/pages/growth/growth' }); },
  goTeam() { wx.navigateTo({ url: '/pages/team/team' }); },
  goHome() { wx.navigateBack({ delta: 1 }); },

  // 商业化三个入口：只做提示，不开页面、不碰支付/资金。
  onCommerceSoon(e) {
    var key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.feature) || '';
    var detail = {
      contract: '线上签约需企业主体 + 第三方电子签 + 当地网签备案资质，当前仅完成数据结构预留。',
      payout: '佣金分账需持牌支付机构或微信电商收付通二级商户，平台严禁归集资金再二次清算（二清红线）。',
      member: '会员/上架费属于平台自收服务费，可在首批真实成交后评估，当前未开放收费。',
    }[key] || '该功能需资质完成后开放。';
    wx.showModal({
      title: '即将开放',
      content: detail + '\n上线进度见 README「Roadmap」。',
      showCancel: false,
      confirmText: '知道了',
    });
  },
});
