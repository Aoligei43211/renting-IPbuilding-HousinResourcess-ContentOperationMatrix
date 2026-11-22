const listings = require('../../utils/listings.js');
const compliance = require('../../utils/compliance.js');

const app = getApp();

Page({
  data: {
    id: '',
    item: null,
    images: [],
    videos: [],
    voiceUrl: '',
    disclosure: '',
    loading: true,
    error: '',
    showForm: false,
    intent: 'consult',
    name: '',
    phone: '',
    message: '',
    bookTime: '',
    submitting: false,
    success: false,
    trackCode: '',
    canCall: false,
  },

  onLoad(options) {
    this.setData({
      id: options.id || '',
      trackCode: options.tk || (app.globalData && app.globalData.trackCode) || '',
    });
    this.load();
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      var l = await listings.getListing(this.data.id);
      if (!l) throw new Error('房源不存在或已下架');
      var imgs = await listings.resolveMedia(l.images);
      var vids = await listings.resolveMedia(l.videos);
      var voiceUrls = l.voice ? await listings.resolveMedia(JSON.stringify([l.voice])) : [];
      var tail = compliance.buildDisclosure({
        vertical: l.vertical,
        sourceType: l.source_type,
        areaType: l.area_type,
        agencyName: l.agency_name,
        agentName: l.agent_name,
        verifyCode: l.verify_code,
      });
      // 新版房源 description 已强制拼入尾板；旧数据未拼入时才在此补展示，避免重复。
      var descHasTail = String(l.description || '').indexOf('本内容仅作房源信息介绍') >= 0;
      this.setData({
        item: l,
        images: imgs,
        videos: vids,
        voiceUrl: voiceUrls[0] || '',
        disclosure: descHasTail ? '' : tail,
        canCall: !!l.show_phone && !!l.business_phone,
        loading: false,
      });
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '加载房源失败' });
    }
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  openForm(e) {
    this.setData({ showForm: true, intent: e.currentTarget.dataset.intent || 'consult', success: false });
  },

  closeForm() { this.setData({ showForm: false }); },

  playVoice() {
    require('../../utils/speech.js').playVoice(this.data.voiceUrl);
  },

  callPublisher() {
    var l = this.data.item;
    if (!l || !l.show_phone || !l.business_phone) return;
    wx.makePhoneCall({ phoneNumber: l.business_phone });
  },

  async submitContact() {
    if (this.data.submitting) return;
    var name = (this.data.name || '').trim();
    var phone = (this.data.phone || '').trim();
    if (!name) { this.setData({ error: '请填写称呼' }); return; }
    if (!phone) { this.setData({ error: '请填写联系方式，方便发布者回复你' }); return; }
    var l = this.data.item;
    this.setData({ submitting: true, error: '' });
    try {
      await listings.contactPublisher({
        listingId: l.id,
        ownerCode: l.owner_id,
        ownerName: l.owner_name || '',
        name: name,
        phone: phone,
        demand: this.data.message || l.title,
        intent: this.data.intent,
        message: this.data.message || '',
        bookTime: this.data.bookTime || '',
        trackCode: this.data.trackCode,
        vertical: l.vertical,
        city: l.city,
        source: '小程序房源详情',
        budget: l.price ? String(l.price) : '',
        area: l.district || '',
      });
      this.setData({ submitting: false, success: true });
      wx.showToast({ title: '已提交，发布者会联系你', icon: 'success' });
    } catch (e) {
      this.setData({ submitting: false, error: (e && e.message) || '提交失败' });
    }
  },

  goBack() { wx.navigateBack(); },
});
