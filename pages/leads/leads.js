const leads = require('../../utils/leads.js');
const video = require('../../utils/video.js');
const attribution = require('../../utils/attribution.js');
const followup = require('../../utils/followup.js');
const SCHEMA = require('../../data/listing-schema.js');
const intent = require('../../utils/intent-score.js');

Page({
  data: {
    tab: 'leads',
    loggedIn: false, loading: false, error: '',
    leadItems: [], total: 0, stats: null,
    statusOptions: [{ key: 'all', name: '全部' }].concat(SCHEMA.LEAD_STATUS),
    statusIndex: 0,
    expandedId: null, detail: null, events: [], scripts: [], hint: '', noteText: '', intentText: '',
    myCode: '', entryPath: '', showEntry: false,
    summary: null, advice: [],
    sortByIntent: false,
    // 意向速判（已从独立页合入本页第三个 tab，字段加 it 前缀避免与归因 summary 冲突）
    itVertical: 'rental',
    itSource: '抖音',
    itSources: ['抖音', '小红书', '快手', '视频号', '其他'],
    itSourceIndex: 0,
    itVerticals: [{ key: 'rental', name: '租房' }, { key: 'property', name: '买房' }],
    itVerticalIndex: 0,
    itInput: '',
    itResults: [],
    itSummary: null,
    itAnalyzed: false,
    itExpandedRef: null,
    itActiveReply: null,
  },

  onLoad(options) {
    if (options && options.tab === 'attribution') this.setData({ tab: 'attribution' });
    this.init();
  },

  onShow() {
    if (!this.data.loggedIn) this.checkLogin();
  },

  async init() {
    await this.checkLogin();
    if (this.data.loggedIn) { await this.loadLeads(); await this.loadAttribution(); }
  },

  async checkLogin() {
    try {
      var r = await require('../../utils/cloud.js').cloud.auth.getSession();
      this.setData({ loggedIn: !!(r && r.data) });
    } catch (e) { this.setData({ loggedIn: false }); }
  },

  async doLogin() {
    this.setData({ loading: true, error: '' });
    try {
      await video.ensureLogin();
      this.setData({ loggedIn: true, loading: false });
      await this.loadLeads();
      await this.loadAttribution();
    } catch (err) {
      this.setData({ loading: false, error: (err && err.message) || '登录失败' });
    }
  },

  switchTab(e) { this.setData({ tab: e.currentTarget.dataset.tab, error: '' }); },
  onStatus(e) { this.setData({ statusIndex: Number(e.detail.value) }); this.loadLeads(); },
  toggleIntentSort() { this.setData({ sortByIntent: !this.data.sortByIntent }, () => this.loadLeads()); },

  formatDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 16);
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  },

  async loadLeads() {
    this.setData({ loading: true, error: '' });
    try {
      var status = this.data.statusOptions[this.data.statusIndex].key;
      var items = await leads.listMyLeads(200, status);
      items.forEach(function (it) {
        it.timeText = this.formatDate(it.created_at);
        it.statusName = SCHEMA.getStatusName(it.status);
        it.maskedPhone = leads.maskPhone(it.phone);
      }, this);
      if (this.data.sortByIntent) {
        items.sort(function (a, b) { return (b.intentScore || 0) - (a.intentScore || 0); });
      }
      this.setData({
        leadItems: items, total: items.length,
        stats: leads.summarizeStats(items),
        loading: false,
      });
    } catch (err) {
      this.setData({ loading: false, error: (err && err.message) || '加载失败' });
    }
  },

  async loadAttribution() {
    try {
      var s = await attribution.getSummary();
      this.setData({ summary: s, advice: attribution.getUpgradeAdvice(s) });
    } catch (e) {
      this.setData({ error: (e && e.message) || '归因数据加载失败' });
    }
  },

  async onPullDownRefresh() {
    await this.loadLeads();
    await this.loadAttribution();
    wx.stopPullDownRefresh();
  },

  async expandLead(e) {
    var id = Number(e.currentTarget.dataset.id);
    if (this.data.expandedId === id) { this.setData({ expandedId: null, detail: null }); return; }
    try {
      var d = await leads.getLead(id);
      var evs = await leads.listEvents(id);
      evs.forEach(function (x) { x.timeText = this.formatDate(x.created_at); }, this);
      var scripts = followup.buildScripts(d, { vertical: d.vertical });
      var intentText = '';
      try {
        var scored = leads.scoreDemand([d.demand_detail, d.note].filter(Boolean).join(' '), { vertical: d.vertical });
        intentText = '意向判定：' + scored.levelName + ' ' + scored.score + ' 分 · ' + (scored.hits.map(function (h) { return h.label; }).join('、') || '需求较笼统') + '。' + (scored.highRisk ? ' 含站外导流/同行特征，勿在站内回复联系方式。' : '') + ' ' + scored.action;
      } catch (e) {}
      this.setData({
        expandedId: id, detail: d, events: evs, scripts: scripts,
        hint: followup.statusHint(d.status), noteText: d.follow_up_note || '',
        intentText: intentText,
      });
    } catch (err) { this.setData({ error: (err && err.message) || '加载详情失败' }); }
  },

  async advanceStatus(e) {
    var id = Number(e.currentTarget.dataset.id);
    var next = SCHEMA.nextStatus(this.data.detail.status);
    if (!next) { wx.showToast({ title: '已是终态', icon: 'none' }); return; }
    try {
      await leads.updateLeadStatus(id, next, this.data.noteText || '');
      wx.showToast({ title: '已推进到' + SCHEMA.getStatusName(next), icon: 'success' });
      await this.loadLeads();
      await this.loadAttribution();
      this.setData({ expandedId: null });
      await this.expandLead({ currentTarget: { dataset: { id: String(id) } } });
    } catch (err) { this.setData({ error: (err && err.message) || '更新失败' }); }
  },

  async setLost(e) {
    var id = Number(e.currentTarget.dataset.id);
    try {
      await leads.updateLeadStatus(id, 'lost', this.data.noteText || '标注为流失');
      await this.loadLeads();
      this.setData({ expandedId: null, detail: null });
    } catch (err) { this.setData({ error: (err && err.message) || '更新失败' }); }
  },

  onNote(e) { this.setData({ noteText: e.detail.value }); },

  async saveNote(e) {
    var id = Number(e.currentTarget.dataset.id);
    try {
      await leads.saveNote(id, this.data.noteText);
      wx.showToast({ title: '已记入跟进时间线', icon: 'success' });
      this.setData({ expandedId: null });
      await this.expandLead({ currentTarget: { dataset: { id: String(id) } } });
    } catch (err) { this.setData({ error: (err && err.message) || '保存失败' }); }
  },

  async deleteLead(e) {
    var id = Number(e.currentTarget.dataset.id);
    var ok = await new Promise(function (resolve) {
      wx.showModal({ title: '删除线索', content: '将不再展示该客户的档案，确认删除？', success: function (r) { resolve(!!r.confirm); } });
    });
    if (!ok) return;
    try {
      await leads.softDeleteLead(id);
      this.setData({ expandedId: null, detail: null });
      await this.loadLeads();
    } catch (err) { this.setData({ error: (err && err.message) || '删除失败' }); }
  },

  copyScript(e) {
    wx.setClipboardData({ data: e.currentTarget.dataset.text || '', success: function () { wx.showToast({ title: '话术已复制', icon: 'success' }); } });
  },

  async showMyEntry() {
    try {
      var code = await leads.getMyCode();
      if (!code) { this.setData({ error: '请先登录' }); return; }
      this.setData({ myCode: code, entryPath: leads.buildLeadPath(code, ''), showEntry: true });
    } catch (e) { this.setData({ error: '生成入口失败' }); }
  },

  copyTrackEntry(e) {
    var tk = e.currentTarget.dataset.tk;
    var self = this;
    leads.getMyCode().then(function (code) {
      if (!code) return;
      var path = leads.buildLeadPath(code, '短视频文案', { trackCode: tk });
      wx.setClipboardData({ data: path, success: function () { wx.showToast({ title: '带归因码的入口已复制', icon: 'success' }); } });
    });
  },

  hideEntry() { this.setData({ showEntry: false }); },
  copyEntry() {
    wx.setClipboardData({ data: this.data.entryPath, success: function () { wx.showToast({ title: '入口路径已复制', icon: 'success' }); } });
  },
  copyPhone(e) {
    wx.setClipboardData({ data: e.currentTarget.dataset.phone, success: function () { wx.showToast({ title: '号码已复制', icon: 'success' }); } });
  },
  callPhone(e) { wx.makePhoneCall({ phoneNumber: e.currentTarget.dataset.phone }); },

  // ===== 意向速判（合入自 pages/intent，只分析不发送）=====
  itOnVertical(e) {
    var i = Number(e.currentTarget.dataset.i);
    this.setData({ itVerticalIndex: i, itVertical: this.data.itVerticals[i].key });
  },
  itOnSource(e) {
    var i = Number(e.detail.value);
    this.setData({ itSourceIndex: i, itSource: this.data.itSources[i] });
  },
  itOnInput(e) { this.setData({ itInput: e.detail.value }); },
  itExample() {
    this.setData({
      itInput: [
        '这套两室一厅多少钱？面积多大？我想明天实地看看',
        '总价300万以内，首套，想在这周看下学附近的房子',
        '有没有房',
        '加个微信私下聊，我给你返点',
      ].join('\n'),
    });
  },
  itAnalyze() {
    var lines = (this.data.itInput || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!lines.length) { wx.showToast({ title: '请先粘贴客户原话（每行一条）', icon: 'none' }); return; }
    var items = lines.map(function (t, i) { return { ref: String(i + 1), text: t }; });
    var results = intent.scoreBatch(items, { vertical: this.data.itVertical, source: this.data.itSource });
    results.forEach(function (r) {
      r.explain = intent.explain(r);
      r.reply = intent.buildReply(r, { vertical: r.vertical, source: r.source });
    });
    this.setData({
      itResults: results, itSummary: intent.summarize(results), itAnalyzed: true,
      itExpandedRef: null, itActiveReply: null,
    });
  },
  itToggle(e) {
    var ref = e.currentTarget.dataset.ref;
    this.setData({ itExpandedRef: this.data.itExpandedRef === ref ? null : ref });
  },
  itShowReply(e) {
    var ref = String(e.currentTarget.dataset.ref);
    var item = this.data.itResults.find(function (r) { return r.ref === ref; });
    this.setData({ itActiveReply: item ? item.reply : null });
  },
  itHideReply() { this.setData({ itActiveReply: null }); },
  itCopyReply() {
    var r = this.data.itActiveReply;
    if (!r) return;
    wx.setClipboardData({ data: r.text, success: function () { wx.showToast({ title: '话术已复制，请在平台内手动发送', icon: 'none' }); } });
  },
  itClear() {
    this.setData({ itInput: '', itResults: [], itSummary: null, itAnalyzed: false, itExpandedRef: null, itActiveReply: null });
  },
});
