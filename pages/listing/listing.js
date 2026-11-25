const listings = require('../../utils/listings.js');
const compliance = require('../../utils/compliance.js');
const policy = require('../../utils/listing-policy.js');
const SCHEMA = require('../../data/listing-schema.js');
const growth = require('../../utils/growth.js');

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
    publisherName: '',
    publisherKind: '',
    contactHint: '',
  },

  onLoad(options) {
    this.setData({
      id: options.id || '',
      trackCode: options.tk || (app.globalData && app.globalData.trackCode) || '',
      // 从谁的分享链接进来，机构房源就扣谁的积分；服务端按此码查转载者
      refCode: options.ref || '',
    });
    // 分享详情页也要带分享码，先预取
    growth.warmCode();
    this.load();
  },

  onShareAppMessage() {
    var item = this.data.item || {};
    var path = growth.withRef('/pages/listing/listing?id=' + encodeURIComponent(this.data.id || ''));
    growth.recordShare('message', path);
    return {
      title: (item.title || '这套房源') + (item.district ? ' · ' + item.district : '') + (item.price ? ' ' + item.price + (item.price_unit || '') : ''),
      path: path,
    };
  },

  onShareTimeline() {
    var item = this.data.item || {};
    var code = growth.cachedCode();
    var query = 'id=' + encodeURIComponent(this.data.id || '') + (code ? '&ref=' + code : '');
    growth.recordShare('timeline', '/pages/listing/listing?' + query);
    return { title: (item.title || '房源') + ' · 本地找房', query: query };
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      var l = await listings.getListing(this.data.id);
      if (!l) throw new Error('房源不存在');
      // 仅展示已上架且真实性核验通过的房源；待核验/驳回/下架不对找房用户公开。
      if (!policy.isPubliclyVisible(l)) throw new Error('该房源暂未公开（未上架或未通过真实性核验）');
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
        // 数据库 term_months 存整数月数；展示文案在这里还原，避免「36 个月」这类生硬口径。
        item: Object.assign({}, l, { termLabel: SCHEMA.termLabelFromMonths(l.term_months) }),
        images: imgs,
        videos: vids,
        voiceUrl: voiceUrls[0] || '',
        disclosure: descHasTail ? '' : tail,
        publisherName: policy.publisherName(l),
        publisherKind: l.publisher_kind === 'org' ? '机构/经营者' : '个人房东',
        contactHint: policy.contactHint(l),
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

  // 导航到房源位置：只到小区/位置级别，不带楼栋门牌（与详情页脱敏口径一致）
  openMap() {
    var l = this.data.item || {};
    var lat = Number(l.lat);
    var lng = Number(l.lng);
    if (!lat || !lng) {
      wx.showModal({
        title: '暂无位置',
        content: '发布者没有在地图上标注位置。可以先站内咨询，确认大概位置后再约看房。',
        showCancel: false,
        confirmText: '知道了',
      });
      return;
    }
    var name = l.community_name || l.title || '房源位置';
    var address = [l.city, l.district, l.community_name].filter(Boolean).join(' ');
    wx.openLocation({
      latitude: lat,
      longitude: lng,
      scale: 16,
      name: name,
      address: address || '房源所在位置',
    });
  },

  playVoice() {
    require('../../utils/speech.js').playVoice(this.data.voiceUrl);
  },

  async submitContact() {
    if (this.data.submitting) return;
    var name = (this.data.name || '').trim();
    var phone = (this.data.phone || '').trim();
    if (!name) { this.setData({ error: '请填写称呼' }); return; }
    if (!phone) { this.setData({ error: '请填写联系方式，方便发布者回复你' }); return; }
    var l = this.data.item;
    var contactKey = growth.contactKey(l.id, phone, this.data.intent);
    this.setData({ submitting: true, error: '' });
    try {
      await listings.contactPublisher({
        listingId: l.id,
        listing: l, // 分流在服务端按身份决定，不信任前端 ownerCode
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
      // 咨询已落库，再扣积分；扣费失败/余额不足不回滚咨询，只提示。
      var spend = await growth.spendPointsForContact({
        listingId: l.id,
        refCode: this.data.refCode || '',
        contactKey: contactKey,
        cost: 20,
      });
      this.setData({ submitting: false, success: true });
      if (spend && spend.ok) {
        wx.showToast({ title: '已提交，受理方会联系你', icon: 'success' });
      } else {
        wx.showToast({ title: '已提交（贡献记录不足或未登录，本次未扣）', icon: 'none' });
      }
    } catch (e) {
      this.setData({ submitting: false, error: (e && e.message) || '提交失败' });
    }
  },

  goBack() { wx.navigateBack(); },
});
