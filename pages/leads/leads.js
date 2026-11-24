const leads = require('../../utils/leads.js');
const video = require('../../utils/video.js');
const attribution = require('../../utils/attribution.js');
const followup = require('../../utils/followup.js');
const SCHEMA = require('../../data/listing-schema.js');

var GRADE_ORDER = { A: 0, B: 1, C: 2, D: 3 };
var GRADE_LABELS = [
  { key: 'all', name: '全部' },
  { key: 'A', name: 'A 类' },
  { key: 'B', name: 'B 类' },
  { key: 'C', name: 'C 类' },
  { key: 'D', name: 'D 类' },
];

function buildGradeOptions(counts) {
  var c = counts || { total: 0 };
  return GRADE_LABELS.map(function (d) {
    return {
      key: d.key,
      name: d.name,
      count: d.key === 'all' ? (c.total || 0) : (c[d.key] || 0),
    };
  });
}

Page({
  data: {
    tab: 'leads',
    loggedIn: false, loading: false, error: '',
    leadItems: [], total: 0, totalAll: 0, stats: null,
    gradeCounts: { total: 0, A: 0, B: 0, C: 0, D: 0 },
    gradeOptions: buildGradeOptions(null),
    gradeFilter: 'all',
    statusOptions: [{ key: 'all', name: '全部' }].concat(SCHEMA.LEAD_STATUS),
    statusIndex: 0,
    expandedId: null, detail: null, events: [], scripts: [], hint: '', noteText: '',
    myCode: '', entryPath: '', showEntry: false,
    summary: null, advice: [],
    sortByIntent: false,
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
  toggleIntentSort() {
    this.setData({ sortByIntent: !this.data.sortByIntent }, () => this.applyGrade());
  },

  // A/B/C/D 客户分级筛选：默认全部，点某一类只看该类客户
  setGrade(e) {
    var key = e.currentTarget.dataset.key || 'all';
    this.setData({ gradeFilter: key }, () => this.applyGrade());
  },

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
      }, this);
      this._allItems = items;
      var counts = leads.gradeSummary(items);
      this.setData({
        totalAll: items.length,
        stats: leads.summarizeStats(items),
        gradeCounts: counts,
        gradeOptions: buildGradeOptions(counts),
        loading: false,
      });
      this.applyGrade();
    } catch (err) {
      this.setData({ loading: false, error: (err && err.message) || '加载失败' });
    }
  },

  // 分级过滤 + 排序（A→D；同级别按分数降序）
  applyGrade() {
    var key = this.data.gradeFilter;
    var list = (this._allItems || []).filter(function (it) {
      return key === 'all' || it.intentGrade === key;
    });
    if (this.data.sortByIntent) {
      list = list.slice().sort(function (a, b) {
        var ga = GRADE_ORDER[a.intentGrade] == null ? 9 : GRADE_ORDER[a.intentGrade];
        var gb = GRADE_ORDER[b.intentGrade] == null ? 9 : GRADE_ORDER[b.intentGrade];
        if (ga !== gb) return ga - gb;
        return (b.intentScore || 0) - (a.intentScore || 0);
      });
    }
    this.setData({ leadItems: list, total: list.length });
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
      this.setData({
        expandedId: id, detail: d, events: evs, scripts: scripts,
        hint: followup.statusHint(d.status), noteText: d.follow_up_note || '',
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
});
