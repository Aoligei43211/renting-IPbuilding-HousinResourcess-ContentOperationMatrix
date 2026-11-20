const leads = require('../../utils/leads.js');

const DEMAND_TYPES = ['整租', '合租', '单间', '买房', '商铺/办公', '其他咨询'];
const BUDGETS = ['1000以下', '1000-2000', '2000-3000', '3000-5000', '5000以上', '暂不确定'];
const MOVE_IN = ['随时入住', '1个月内', '3个月内', '暂不确定'];
const SOURCES = ['微信视频号', '微信公众号', '朋友推荐', '微信群', '其他'];

Page({
  data: {
    ownerCode: '',
    ownerName: '',
    source: '',

    name: '',
    phone: '',
    demandTypes: DEMAND_TYPES,
    demandTypeIndex: -1,
    demandType: '',
    budgets: BUDGETS,
    budgetIndex: -1,
    budget: '',
    moveInOptions: MOVE_IN,
    moveInIndex: -1,
    moveIn: '',
    sources: SOURCES,
    sourceIndex: -1,

    area: '',
    note: '',
    agreed: false,

    submitting: false,
    submitted: false,
    error: '',
  },

  onLoad(options) {
    var code = options.code || '';
    var src = options.src || '';
    var ownerName = options.owner || '';
    var sourceIndex = src ? SOURCES.indexOf(src) : -1;
    this.setData({
      ownerCode: decodeURIComponent(code),
      ownerName: decodeURIComponent(ownerName),
      source: src,
      sourceIndex: sourceIndex,
    });
  },

  onShareAppMessage() {
    var path = leads.buildLeadPath(this.data.ownerCode, this.data.source);
    return {
      title: (this.data.ownerName || '房东') + ' · 租房咨询登记',
      path: path,
    };
  },

  onInput(event) {
    var field = event.currentTarget.dataset.field;
    this.setData({ [field]: event.detail.value });
  },

  onPicker(event) {
    var field = event.currentTarget.dataset.field;
    var listField = field + 's';
    var index = Number(event.detail.value);
    var list = field === 'demandType' ? DEMAND_TYPES
      : field === 'budget' ? BUDGETS
      : field === 'moveIn' ? MOVE_IN
      : SOURCES;
    this.setData({
      [field + 'Index']: index,
      [field]: list[index],
    });
  },

  toggleAgree() {
    this.setData({ agreed: !this.data.agreed });
  },

  async submit() {
    if (this.data.submitting) return;
    this.setData({ error: '' });

    if (!this.data.ownerCode) {
      this.setData({ error: '入口无效，请联系发布者获取正确的咨询入口' });
      return;
    }
    if (!this.data.name.trim()) {
      this.setData({ error: '请填写称呼' });
      return;
    }
    if (!this.data.phone.trim()) {
      this.setData({ error: '请填写联系方式' });
      return;
    }
    if (!this.data.agreed) {
      this.setData({ error: '请先同意信息用于联系你' });
      return;
    }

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
      });
      this.setData({ submitting: false, submitted: true });
      wx.showToast({ title: '提交成功', icon: 'success' });
    } catch (err) {
      var msg = err && err.message ? err.message : '提交失败，请重试';
      this.setData({ submitting: false, error: msg });
    }
  },

  fillAgain() {
    this.setData({
      submitted: false,
      name: '', phone: '', demandType: '', demandTypeIndex: -1,
      budget: '', budgetIndex: -1, moveIn: '', moveInIndex: -1,
      area: '', note: '', agreed: false, error: '',
    });
  },
});
