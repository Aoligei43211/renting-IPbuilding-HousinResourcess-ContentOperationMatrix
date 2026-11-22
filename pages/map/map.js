const listings = require('../../utils/listings.js');
const cities = require('../../data/cities.js');
const SCHEMA = require('../../data/listing-schema.js');
const policy = require('../../utils/listing-policy.js');

const app = getApp();

Page({
  data: {
    city: '',
    cityName: '',
    districts: [],
    districtIndex: 0,
    districtNames: [],
    vertical: 'rental',
    sourceTypes: [],
    sourceIndex: 0,
    keyword: '',
    maxPrice: '',
    query: {},
    list: [],
    markers: [],
    center: { latitude: 39.9042, longitude: 116.4074 },
    scale: 13,
    viewMode: 'map',
    loading: false,
    error: '',
    summary: '',
  },

  onLoad(options) {
    // 优先用 URL 参数（可分享/直达），其次用首页需求对话写入的 globalData.query。
    var gq = app.globalData.query || {};
    var q = Object.assign({}, gq);
    if (options) {
      if (options.v) q.vertical = options.v === 'property' ? 'property' : 'rental';
      if (options.city) q.city = options.city;
      if (options.district) q.district = options.district;
      if (options.sourceType) q.sourceType = options.sourceType;
      if (options.keyword) q.keyword = decodeURIComponent(options.keyword);
      if (options.maxPrice) q.maxPrice = Number(options.maxPrice) || 0;
    }
    var cityKey = q.city || app.globalData.city || cities.DEFAULT_CITY;
    var c = cities.getCity(cityKey) || cities.getCity(cities.DEFAULT_CITY);
    var ds = cities.getDistricts(cityKey);
    var st = SCHEMA.getVertical(q.vertical || 'rental').sourceTypes;
    this._reqId = 0;
    // 把需求对话已解析出的条件回填到筛选控件，避免被空值覆盖丢失
    var districtIndex = q.district ? ds.indexOf(q.district) + 1 : 0;
    if (districtIndex < 0) districtIndex = 0;
    var sourceTypes = [{ key: '', name: '全部来源' }].concat(st);
    var sourceIndex = q.sourceType ? sourceTypes.findIndex(function (s) { return s.key === q.sourceType; }) : 0;
    if (sourceIndex < 0) sourceIndex = 0;
    this.setData({
      city: cityKey,
      cityName: c.name,
      districts: ds,
      districtNames: ['全部区域'].concat(ds),
      vertical: q.vertical || 'rental',
      sourceTypes: sourceTypes,
      districtIndex: districtIndex,
      sourceIndex: sourceIndex,
      keyword: q.keyword || '',
      maxPrice: q.maxPrice > 0 ? String(q.maxPrice) : '',
      query: q,
      center: cities.getCenter(cityKey),
      summary: (app.globalData.requirement && reqText(app.globalData.requirement)) || '按你的需求筛选',
    });
    this.load();
  },

  onDistrict(e) { this.setData({ districtIndex: Number(e.detail.value) }); this.applyFilter(); },
  onSource(e) { this.setData({ sourceIndex: Number(e.detail.value) }); this.applyFilter(); },
  onKeyword(e) { this.setData({ keyword: e.detail.value }); },
  onPrice(e) { this.setData({ maxPrice: e.detail.value }); },
  applyFilter() { this.load(); },

  async load() {
    // 并发保护：快速切换筛选时只接受最新一次响应的结果，避免旧结果覆盖新条件
    var reqId = (this._reqId || 0) + 1;
    this._reqId = reqId;
    this.setData({ loading: true, error: '' });
    try {
      // 以需求对话生成的 query 为底：只有用户在筛选控件里显式选择/输入时才覆盖对应字段。
      // 之前用空串无条件覆盖，导致"位置+来源+配套"条件进地图后全部丢失。
      var q = Object.assign({}, this.data.query, { city: this.data.cityName });
      if (this.data.districtIndex > 0) q.district = this.data.districts[this.data.districtIndex - 1];
      else q.district = '';
      var srcKey = this.data.sourceTypes[this.data.sourceIndex].key;
      if (srcKey) q.sourceType = srcKey;
      else q.sourceType = '';
      if (String(this.data.keyword || '').trim()) q.keyword = this.data.keyword.trim();
      if (this.data.maxPrice && Number(this.data.maxPrice) > 0) q.maxPrice = Number(this.data.maxPrice);
      var rows = await listings.listListings(q);
      if (reqId !== this._reqId) return;
      // 为列表卡片准备封面缩略图与"有视频"标记（地址只到小区/区域，不含楼栋门牌）。
      var decorated = await Promise.all((rows || []).map(async function (l) {
        var imgs = await listings.resolveMedia(l.images, 3600);
        var vids = await listings.resolveMedia(l.videos, 3600);
        return Object.assign({}, l, {
          coverUrl: imgs[0] || '',
          hasVideo: vids.length > 0,
          addressText: [l.community_name, l.district, l.city].filter(Boolean).join(' · '),
          publisherName: policy.publisherName(l),
        });
      }));
      var markers = rows.filter(function (l) { return l.lat && l.lng; }).map(function (l) {
        return {
          id: Number(l.id),
          latitude: Number(l.lat),
          longitude: Number(l.lng),
          title: l.community_name || l.title,
          callout: {
            content: (l.community_name || '房源') + ' · ' + (l.price ? l.price + (l.price_unit || '') : '价格面议'),
            display: 'BYCLICK',
            padding: 8,
            borderRadius: 8,
            bgColor: '#ffffff',
            color: '#1a4f9c',
            fontSize: 12,
          },
        };
      });
      this.setData({ list: decorated, markers: markers, loading: false, error: rows.length ? '' : '这个条件下暂时没有房源，换个区域或让发布者先上架' });
    } catch (e) {
      if (reqId !== this._reqId) return;
      this.setData({ loading: false, error: (e && e.message) || '加载房源失败' });
    }
  },

  toggleView() { this.setData({ viewMode: this.data.viewMode === 'map' ? 'list' : 'map' }); },

  locate() {
    var self = this;
    wx.getLocation({
      type: 'gcj02',
      success: function (r) {
        // 仅用于本地地图视野，不上传、不落库
        self.setData({ center: { latitude: r.latitude, longitude: r.longitude }, scale: 14 });
      },
      fail: function () { wx.showToast({ title: '未获得定位授权，已用城市中心', icon: 'none' }); },
    });
  },

  onMarkerTap(e) {
    var id = e.detail && e.detail.markerId;
    if (id) wx.navigateTo({ url: '/pages/listing/listing?id=' + id });
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/listing/listing?id=' + e.currentTarget.dataset.id });
  },

  goPublish() { wx.navigateTo({ url: '/pages/publish/publish' }); },

  // 想找别的房源：回对话页重新说需求（不清空，让用户在此基础上补充/重述）
  restateNeeds() {
    app.globalData.restateNeeds = true;
    wx.navigateBack({
      fail: function () { wx.redirectTo({ url: '/pages/index/index' }); },
    });
  },
});

function reqText(r) {
  var parts = Object.keys(r.fields || {}).map(function (k) { return r.fields[k]; });
  return parts.length ? parts.join(' · ') : '按你的需求筛选';
}
