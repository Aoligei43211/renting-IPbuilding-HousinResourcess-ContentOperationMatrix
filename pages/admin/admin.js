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
    stats: { listings: 0, published: 0, leads: 0, attributed: 0, records: 0, pendingAudit: 0 },
    ownerCode: '',
    claimCode: '',
    inviteCode: '',
    bootstrapAvailable: false,
    canBindOwner: false, // 当前是否仍可用微信一键绑定主管理员（全局唯一，绑定后为 false）
    // 房源真实性核验队列
    auditRows: [],
    auditLoading: false,
    evidenceNames: require('../../data/listing-schema.js').EVIDENCE_TYPES.map(function (e) { return e.name; }),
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
        var canBind = false;
        try { canBind = await roles.ownerBindingAvailable(); } catch (e) {}
        this.setData(Object.assign(base, { canBindOwner: canBind }));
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
      var canBind = false;
      try { canBind = await roles.ownerBindingAvailable(); } catch (e) {}
      var pending = (rows || []).filter(function (l) {
        return !l.audit_status || l.audit_status === 'pending';
      });
      var auditRows = [];
      for (var i = 0; i < pending.length; i++) {
        auditRows.push(await this.decorateAuditRowAsync(pending[i]));
      }
      this.setData(Object.assign(base, {
        stats: {
          listings: rows.length,
          published: rows.filter(function (l) { return l.status === 'published' && l.audit_status === 'approved'; }).length,
          leads: leadRows.length,
          attributed: summary.attributedLeads || 0,
          records: summary.totalRecords || 0,
          pendingAudit: pending.length,
        },
        bootstrapAvailable: available,
        canBindOwner: canBind,
        auditRows: auditRows,
      }));
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '后台加载失败' });
    }
  },

  // 把房源整理成核验队列行：展示身份、凭证、承诺、价格与可核验信息；楼栋号仅内部核验用。
  decorateAuditRow(l) {
    var names = this.data.evidenceNames || [];
    var et = l.evidence_type || '';
    var evIdx = require('../../data/listing-schema.js').EVIDENCE_TYPES.findIndex(function (e) { return e.key === et; });
    var pub = require('../../utils/listing-policy.js').publisherName(l);
    return {
      id: l.id,
      title: l.title || '未命名房源',
      community: (l.community_name || '—') + ' · ' + (l.district || '—') + ' · ' + (l.city || '—'),
      priceText: l.price ? (l.price + (l.price_unit || '')) : '面议',
      publisherName: pub,
      publisherKind: l.publisher_kind === 'org' ? '机构/经营者' : '个人房东',
      evidenceName: evIdx >= 0 ? names[evIdx] : (et || '未填'),
      evidenceNo: l.evidence_no || l.verify_code || '—',
      building: l.building || '—', // 仅管理员可见，用于现场核验
      pledged: !!l.truth_pledged,
      auditNote: l.audit_note || '',
      status: l.status || '',
      evidenceUrls: [], // 由 decorateAuditRowAsync 异步填入
    };
  },

  // 凭证图片是敏感列，签 URL 需在管理端异步换取；失败不阻塞核验队列展示。
  async decorateAuditRowAsync(l) {
    var row = this.decorateAuditRow(l);
    try {
      if (l.evidence_images) row.evidenceUrls = await listings.resolveMedia(l.evidence_images);
    } catch (e) {}
    return row;
  },

  // 管理员点凭证缩略图时全屏查看（签名 URL）
  previewEvidence(e) {
    var id = e.currentTarget.dataset.id;
    var row = (this.data.auditRows || []).find(function (r) { return r.id === id; });
    if (!row || !row.evidenceUrls || !row.evidenceUrls.length) return;
    wx.previewImage({ current: e.currentTarget.dataset.src || row.evidenceUrls[0], urls: row.evidenceUrls });
  },

  async refreshAudit() {
    try {
      var p = await roles.getProfile(true);
      if (!roles.isAdmin(p)) return;
      var rows = await listings.listManaged(p);
      var pending = (rows || []).filter(function (l) { return !l.audit_status || l.audit_status === 'pending'; });
      var auditRows = [];
      for (var i = 0; i < pending.length; i++) {
        auditRows.push(await this.decorateAuditRowAsync(pending[i]));
      }
      this.setData({ auditRows: auditRows });
    } catch (e) {
      this.setData({ error: (e && e.message) || '刷新核验队列失败' });
    }
  },

  auditConfirm(e) {
    var id = e.currentTarget.dataset.id;
    var decision = e.currentTarget.dataset.decision;
    var note = e.currentTarget.dataset.note || '';
    var self = this;
    var title = decision === 'approved' ? '通过核验并上架' : '驳回房源';
    wx.showModal({
      title: title,
      content: (decision === 'approved'
        ? '确认已核对凭证原件、真实房源与真实价格？通过后房源将在地图公开。'
        : '确认该房源不符合上架要求？驳回后找房用户看不到。') + (note ? '\n上次说明：' + note : ''),
      success: async function (res) {
        if (!res.confirm) return;
        self.setData({ auditLoading: true, error: '', success: '' });
        try {
          await listings.auditListing(id, decision, decision === 'approved' ? '管理员核验通过' : '管理员驳回');
          if (decision === 'approved') await listings.setListingStatus(id, 'published');
          self.setData({ success: decision === 'approved' ? '已通过并通过上架' : '已驳回', auditLoading: false });
          await self.load();
        } catch (err) {
          self.setData({ auditLoading: false, error: (err && err.message) || '操作失败' });
        }
      },
    });
  },

  onInviteInput(e) { this.setData({ inviteCode: e.detail.value }); },

  // 微信授权登录后一键绑定主管理员：无需激活码，全局唯一，绑定后不可再改（换人走转让）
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
          self.setData({ success: '主管理员绑定成功（' + roles.roleName(p) + '），你现在可以创建城市管理员和房东账号。' });
          await self.load();
        } catch (e) {
          self.setData({ loading: false, error: (e && e.message) || '绑定失败' });
        }
      },
    });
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

  // 商业化三个入口：只做提示，不开页面、不碰支付/资金。
  // 资质与主体要求见 README §8「商业化改造时机」与 server/db/2026-11-23-commerce-reserve.sql。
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
