// 意向速判：把评论区 / 私信里人工复制来的客户原话批量打分、排序、生成合规回复
// 重要边界：本页只做"分析 + 话术建议"，不会替你在任何平台自动发送或私信
const intent = require('../../utils/intent-score.js');

Page({
  data: {
    vertical: 'rental',
    source: '抖音',
    sources: ['抖音', '小红书', '快手', '视频号', '其他'],
    sourceIndex: 0,
    verticals: [{ key: 'rental', name: '租房' }, { key: 'property', name: '买房' }],
    verticalIndex: 0,
    input: '',
    results: [],
    summary: null,
    analyzed: false,
    expandedRef: null,
    activeReply: null,
    error: '',
  },

  onVertical(e) {
    var i = Number(e.currentTarget.dataset.i);
    this.setData({ verticalIndex: i, vertical: this.data.verticals[i].key });
  },
  onSource(e) {
    var i = Number(e.detail.value);
    this.setData({ sourceIndex: i, source: this.data.sources[i] });
  },
  onInput(e) { this.setData({ input: e.detail.value }); },

  example() {
    this.setData({
      input: [
        '这套两室一厅多少钱？面积多大？我想明天实地看看',
        '总价300万以内，首套，想在这周看下学附近的房子',
        '有没有房',
        '加个微信私下聊，我给你返点',
      ].join('\n'),
    });
  },

  analyze() {
    var lines = (this.data.input || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!lines.length) { this.setData({ error: '请先粘贴客户评论或私信内容（每行一条）' }); return; }
    var items = lines.map(function (t, i) { return { ref: String(i + 1), text: t }; });
    var results = intent.scoreBatch(items, { vertical: this.data.vertical, source: this.data.source });
    results.forEach(function (r) {
      r.explain = intent.explain(r);
      r.reply = intent.buildReply(r, { vertical: r.vertical, source: r.source });
    });
    this.setData({
      results: results,
      summary: intent.summarize(results),
      analyzed: true,
      error: '',
      expandedRef: null,
      activeReply: null,
    });
  },

  toggleItem(e) {
    var ref = e.currentTarget.dataset.ref;
    this.setData({ expandedRef: this.data.expandedRef === ref ? null : ref });
  },

  showReply(e) {
    var ref = String(e.currentTarget.dataset.ref);
    var item = this.data.results.find(function (r) { return r.ref === ref; });
    this.setData({ activeReply: item ? item.reply : null });
  },
  hideReply() { this.setData({ activeReply: null }); },

  copyReply() {
    var r = this.data.activeReply;
    if (!r) return;
    wx.setClipboardData({ data: r.text, success: function () { wx.showToast({ title: '话术已复制，请在平台内手动发送', icon: 'none' }); } });
  },

  clear() {
    this.setData({ input: '', results: [], summary: null, analyzed: false, expandedRef: null, activeReply: null, error: '' });
  },

  goBack() { wx.navigateBack({ delta: 1 }); },
});
