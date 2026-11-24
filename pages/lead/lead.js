const leads = require('../../utils/leads.js');
const growth = require('../../utils/growth.js');

const RENTAL_TYPES = ['整租', '合租', '单间', '商铺/办公', '其他咨询'];
const PROPERTY_TYPES = ['首套刚需', '改善换房', '关注教育配套', '卖房置换', '投资收租', '其他咨询'];
const RENTAL_BUDGETS = ['1000以下', '1000-2000', '2000-3000', '3000-5000', '5000以上', '暂不确定'];
const PROPERTY_BUDGETS = ['100万以内', '100-200万', '200-300万', '300-500万', '500万以上', '暂不确定'];
const MOVE_IN = ['随时入住', '1个月内', '3个月内', '暂不确定'];
const SOURCES = ['微信视频号', '微信公众号', '朋友推荐', '微信群', '抖音', '小红书', '快手', '房源详情', '短视频文案', '其他'];

Page({
  data: {
    ownerCode: '', ownerName: '', source: '',
    vertical: 'rental', verticalLabel: '租房', trackCode: '', listingId: '', city: '',
    name: '', phone: '',
    demandTypes: RENTAL_TYPES, demandTypeIndex: -1, demandType: '',
    budgets: RENTAL_BUDGETS, budgetIndex: -1, budget: '',
    moveInOptions: MOVE_IN, moveInIndex: -1, moveIn: '',
    sources: SOURCES, sourceIndex: -1,
    area: '', note: '', agreed: false,
    submitting: false, submitted: false, error: '',
  },

  _init(options) {
    var v = options.v === 'property' ? 'property' : 'rental';
    var src = options.src || '';
    var si = src ? SOURCES.indexOf(src) : -1;
    this.setData({
      ownerCode: decodeURIComponent(options.code || ''),
      ownerName: decodeURIComponent(options.owner || ''),
      source: src,
      sourceIndex: si,
      vertical: v,
      verticalLabel: v === 'property' ? '买房' : '租房',
      trackCode: options.tk || '',
      listingId: options.lid || '',
      city: options.city || '',
      demandTypes: v === 'property' ? PROPERTY_TYPES : RENTAL_TYPES,
      budgets: v === 'property' ? PROPERTY_BUDGETS : RENTAL_BUDGETS,
    });
  },

  onLoad(options) {
    growth.warmCode();
    this._init(options);
  },

  onShareAppMessage() {
    var base = leads.buildLeadPath(this.data.ownerCode, this.data.source, {
      trackCode: this.data.trackCode,
      listingId: this.data.listingId,
      vertical: this.data.vertical,
      city: this.data.city,
    });
    var path = growth.withRef(base);
    growth.recordShare('message', path);
    return {
      title: (this.data.ownerName || '房源发布者') + ' · ' + this.data.verticalLabel + '咨询登记',
      path: path,
    };
  },

  onInput(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },

  onPicker(e) {
    var field = e.currentTarget.dataset.field;
    var index = Number(e.detail.value);
    var list = field === 'demandType' ? this.data.demandTypes
      : field === 'budget' ? this.data.budgets
      : field === 'moveIn' ? MOVE_IN : SOURCES;
    this.setData({ [field + 'Index']: index, [field]: list[index] });
  },

  toggleAgree() { this.setData({ agreed: !this.data.agreed }); },

  async submit() {
    if (this.data.submitting) return;
    this.setData({ error: '' });
    if (!this.data.ownerCode) { this.setData({ error: '入口无效，请联系发布者获取正确的咨询入口' }); return; }
    if (!this.data.name.trim()) { this.setData({ error: '请填写称呼' }); return; }
    if (!this.data.phone.trim()) { this.setData({ error: '请填写联系方式' }); return; }
    if (!this.data.agreed) { this.setData({ error: '请先阅读并同意信息处理说明' }); return; }

    this.setData({ submitting: true });
    try {
      await leads.submitLead({
        ownerCode: this.data.ownerCode,
        ownerName: this.data.ownerName,
        name: this.data.name,
        phone: this.data.phone,
        demandType: this.data.demandType,
        budget: this.data.budget,
        area: this.data.area,
        moveIn: this.data.moveIn,
        note: this.data.note,
        source: this.data.source,
        vertical: this.data.vertical,
        city: this.data.city,
        listingId: this.data.listingId || null,
        trackCode: this.data.trackCode || null,
        demandDetail: [this.data.demandType, this.data.budget, this.data.area, this.data.note].filter(Boolean).join(' / '),
      });
      this.setData({ submitting: false, submitted: true });
      wx.showToast({ title: '提交成功', icon: 'success' });
      // 归因：这条留资计入邀请人的漏斗（失败不影响留资结果）
      growth.trackEvent('lead');
    } catch (err) {
      this.setData({ submitting: false, error: (err && err.message) || '提交失败，请重试' });
    }
  },

  fillAgain() {
    this.setData({
      submitted: false, name: '', phone: '', demandType: '', demandTypeIndex: -1,
      budget: '', budgetIndex: -1, moveIn: '', moveInIndex: -1,
      area: '', note: '', agreed: false, error: '',
    });
  },
});
