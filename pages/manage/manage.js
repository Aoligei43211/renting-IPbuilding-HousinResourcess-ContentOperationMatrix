const listings = require('../../utils/listings.js');
const roles = require('../../utils/roles.js');
const cities = require('../../data/cities.js');
const speech = require('../../utils/speech.js');
const command = require('../../utils/listing-command.js');
const SCHEMA = require('../../data/listing-schema.js');
const growth = require('../../utils/growth.js');

const CITY_NAMES = ['全部城市'].concat(cities.CITIES.map(function (c) { return c.name; }));

Page({
  data: {
    pageTitle: '发布与管理房源',
    cityNames: CITY_NAMES,
    cityIndex: 0,
    verticalNames: ['全部', '租房', '买房'],
    verticalIndex: 0,
    allRows: [],
    list: [],
    commandText: '',
    asrOn: false,
    asrText: '',
    parsing: false,
    preview: null,
    selectedId: null,
    roleText: '',
    scopeText: '',
    isAdmin: false,
    auditMode: false,
    auditRows: [],
    loading: false,
    error: '',
    success: '',
    // 邀请与积分（从首页并入本页）
    shareCode: '',
    points: 0,
    invited: 0,
    childPublished: 0,
    childLeads: 0,
  },

  // audit=1：从管理员后台进入，才显示房源真实性核验队列；
  // 首页「发布与管理房源」是个人 / 中介 / 经纪人 / 托管入口，不出现核验栏，
  // 但会显示「我的邀请与积分」——邀请与积分明细统一在这里，首页不再单列入口。
  onLoad(options) {
    var auditMode = !!(options && String(options.audit) === '1');
    this.setData({
      auditMode: auditMode,
      pageTitle: auditMode ? '房源数据管理' : '发布与管理房源',
    });
    this.load();
    if (!auditMode) {
      var self = this;
      growth.warmCode().then(function (code) {
        if (code) self.setData({ shareCode: code });
        self.loadGrowth();
      });
    }
  },

  // 邀请进度只做展示：失败不打扰用户，也不影响上下架/改价
  async loadGrowth() {
    try {
      var mine = await growth.myGrowth();
      var children = mine.children || [];
      this.setData({
        points: mine.points || 0,
        invited: mine.invited || 0,
        childPublished: children.filter(function (c) { return (c.published || 0) > 0; }).length,
        childLeads: children.filter(function (c) { return (c.leads || 0) > 0; }).length,
        shareCode: mine.shareCode || growth.cachedCode() || this.data.shareCode,
      });
      if (mine.shareCode) {
        try { wx.setStorageSync('shareCode', mine.shareCode); } catch (e) {}
      }
    } catch (e) {
      // 网络或未登录时保持默认值（积分 0 / 邀请码生成中）
    }
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      // 任何登录用户都可管理自己发布的房源（上下架 / 改价）；归属由 RLS 兜底。
      var p = await roles.getProfile();
      if (!p) { this.setData({ loading: false, error: '请先登录后管理你发布的房源。' }); return; }
      var rows = await listings.listManaged(p);
      var decorated = (rows || []).map(function (l) {
        var audit = l.audit_status || 'pending';
        var auditName = audit === 'approved' ? '已审核' : audit === 'rejected' ? '已驳回' : '待审核';
        var visible = l.status === 'published' && audit === 'approved';
        return {
          id: l.id,
          title: l.title || '未命名房源',
          community: l.community_name || l.city || '',
          city: l.city || '',
          vertical: l.vertical,
          verticalName: l.vertical === 'property' ? '买房' : '租房',
          price: l.price,
          priceUnit: l.price_unit || '',
          status: l.status || 'offline',
          statusName: l.status === 'published' ? '在架' : '已下架',
          auditStatus: audit,
          auditName: auditName,
          visible: visible,
          priceText: l.price ? (l.price + (l.price_unit || '')) : '价格待填',
        };
      });
      var isAdmin = roles.isAdmin(p);
      this.setData({
        allRows: decorated,
        roleText: roles.roleName(p),
        scopeText: roles.scopeText(p),
        isAdmin: isAdmin,
        loading: false,
      });
      this.applyFilter();
      if (isAdmin && this.data.auditMode) await this.refreshAudit();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '房源加载失败' });
    }
  },

  onCity(e) { this.setData({ cityIndex: Number(e.detail.value) }); this.applyFilter(); },
  onVertical(e) { this.setData({ verticalIndex: Number(e.detail.value) }); this.applyFilter(); },

  applyFilter() {
    var city = this.data.cityNames[this.data.cityIndex];
    var v = this.data.verticalNames[this.data.verticalIndex];
    var list = this.data.allRows.filter(function (l) {
      if (city !== '全部城市' && l.city !== city) return false;
      if (v !== '全部' && l.verticalName !== v) return false;
      return true;
    });
    this.setData({ list: list });
  },

  onCommandInput(e) { this.setData({ commandText: e.detail.value }); },

  toggleVoice() {
    if (this.data.asrOn) {
      speech.stopASR();
      this.setData({ asrOn: false });
      return;
    }
    var self = this;
    var ok = speech.startASR({
      onStart: function () { self.setData({ asrOn: true, asrText: '' }); },
      onPartial: function (t) { self.setData({ asrText: t }); },
      onFinal: function (t) {
        self.setData({ asrOn: false, asrText: '', commandText: t }, function () { self.parseCommand(); });
      },
      onFallback: function (msg) {
        self.setData({ asrOn: false, asrText: '' });
        wx.showToast({ title: msg || '请改用文字输入', icon: 'none', duration: 2500 });
      },
    });
    // startASR 的所有失败路径都会调 onFallback，这里不再重复弹 toast（避免连弹两次、第二次覆盖第一次）
    void ok;
  },

  useTemplate(e) {
    var self = this;
    var text = e.currentTarget.dataset.text || '';
    this.setData({ commandText: text }, function () { self.parseCommand(); });
  },

  selectListing(e) {
    var id = Number(e.currentTarget.dataset.id);
    var row = this.data.allRows.find(function (l) { return Number(l.id) === id; });
    if (!row) return;
    var action = row.status === 'published' ? 'offline' : 'online';
    this.setData({
      selectedId: id,
      preview: {
        ok: true,
        action: action,
        listing: row,
        price: null,
        reply: action === 'offline'
          ? '把【' + row.community + ' · ' + row.title + '】下架，客户将不再看到这套房源'
          : '把【' + row.community + ' · ' + row.title + '】重新上架发布',
        source: 'manual',
      },
      error: '',
    });
  },

  chooseCandidate(e) {
    var id = Number(e.currentTarget.dataset.id);
    var row = this.data.allRows.find(function (l) { return Number(l.id) === id; });
    var preview = this.data.preview || {};
    if (!row) return;
    var action = preview.action || 'offline';
    this.setData({
      selectedId: id,
      preview: {
        ok: true,
        action: action,
        listing: row,
        price: preview.price || null,
        reply: action === 'price'
          ? '把【' + row.community + ' · ' + row.title + '】价格改为 ' + (preview.price || '')
          : (action === 'online' ? '把【' + row.community + ' · ' + row.title + '】重新上架发布' : '把【' + row.community + ' · ' + row.title + '】下架，客户将不再看到这套房源'),
        source: 'choice',
      },
    });
  },

  async parseCommand() {
    var text = (this.data.commandText || '').trim();
    if (!text) { wx.showToast({ title: '先说一句要做什么', icon: 'none' }); return; }
    this.setData({ parsing: true, error: '', success: '' });
    try {
      var r = await command.parse(text, this.data.allRows);
      this.setData({ parsing: false, preview: r });
      if (r.ok) this.setData({ selectedId: Number(r.listing.id) });
    } catch (e) {
      this.setData({ parsing: false, error: (e && e.message) || '指令解析失败' });
    }
  },

  confirmCommand() {
    var p = this.data.preview;
    if (!p || !p.ok) return;
    var self = this;
    wx.showModal({
      title: '确认执行',
      content: p.reply + '\n\n执行前请再次确认，房源上下架会立即影响客户能否看到。',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          if (p.action === 'price') {
            await listings.updatePrice(p.listing.id, p.price, p.listing.priceUnit);
          } else {
            await listings.setListingStatus(p.listing.id, p.action === 'online' ? 'published' : 'offline');
          }
          self.setData({ preview: null, selectedId: null, commandText: '', success: '已执行：' + p.reply });
          await self.load();
        } catch (e) {
          self.setData({ error: (e && e.message) || '执行失败' });
        }
      },
    });
  },

  cancelPreview() { this.setData({ preview: null, selectedId: null }); },

  toggleStatus(e) {
    var id = Number(e.currentTarget.dataset.id);
    var to = e.currentTarget.dataset.to;
    var name = e.currentTarget.dataset.name || '';
    var self = this;
    // 上架前必须已有审核结论：待审核/已驳回的房源只能等管理员，服务端触发器也会拒
    if (to === 'published') {
      var row = (this.data.list || []).filter(function (l) { return Number(l.id) === id; })[0];
      if (row && row.auditStatus !== 'approved') {
        this.setData({ error: '这套房源还没通过审核，不能上架' });
        return;
      }
    }
    wx.showModal({
      title: '确认' + (to === 'published' ? '上架' : '下架'),
      content: '确认把【' + name + '】' + (to === 'published' ? '重新上架' : '下架') + '？',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          await listings.setListingStatus(id, to);
          self.setData({ success: '操作成功' });
          await self.load();
        } catch (err) {
          self.setData({ error: (err && err.message) || '操作失败' });
        }
      },
    });
  },

  // 管理员核验队列：只列待核验；楼栋号/凭证编号仅用于后台核对，不进公开白名单。
  async refreshAudit() {
    try {
      var p = await roles.getProfile(true);
      if (!roles.isAdmin(p)) return;
      var rows = await listings.listManaged(p);
      var names = SCHEMA.EVIDENCE_TYPES.map(function (e) { return e.name; });
      var pending = (rows || []).filter(function (l) {
        return !l.audit_status || l.audit_status === 'pending';
      });
      var auditRows = pending.map(function (l) {
        var ev = SCHEMA.EVIDENCE_TYPES.find(function (e) { return e.key === l.evidence_type; });
        return {
          id: l.id,
          title: l.title || '未命名房源',
          community: [l.community_name, l.district, l.city].filter(Boolean).join(' · '),
          priceText: l.price ? (l.price + (l.price_unit || '')) : '面议',
          publisherName: SCHEMA.getPublisherType(l.publisher_type || l.source_type || '').name || '个人',
          evidenceName: ev ? ev.name : (l.evidence_type || '未填'),
          pledged: !!l.truth_pledged,
        };
      });
      this.setData({ auditRows: auditRows });
    } catch (e) {
      this.setData({ error: (e && e.message) || '核验队列加载失败' });
    }
  },

  openAudit(e) {
    if (!this.data.isAdmin) return;
    var id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    wx.navigateTo({ url: '/pages/audit/audit?id=' + id });
  },

  goPublish() { wx.navigateTo({ url: '/pages/publish/publish' }); },
  goAdmin() { wx.navigateTo({ url: '/pages/admin/admin' }); },
  goGrowth() { wx.navigateTo({ url: '/pages/growth/growth' }); },

  copyCode() {
    var code = this.data.shareCode;
    if (!code) { wx.showToast({ title: '邀请码生成中，稍后再试', icon: 'none' }); return; }
    wx.setClipboardData({ data: code });
  },

  // 分享落地页统一指回首页：新用户先看到「一句话找房」，而不是一个要登录的管理页。
  // 路径带 ref，好友首次进入即绑定当前用户为邀请人（服务端首次绑定不可改）。
  onShareAppMessage() {
    var path = growth.withRef('/pages/index/index');
    growth.recordShare('message', path);
    return {
      title: '荷包找房：一句话说需求，直接看能租能买的房子',
      path: path,
    };
  },

  onShareTimeline() {
    var code = growth.cachedCode();
    var query = code ? 'ref=' + code : '';
    growth.recordShare('timeline', '/pages/index/index' + (query ? '?' + query : ''));
    return {
      title: '荷包找房：一句话说需求，直接看房',
      query: query,
    };
  },
});
