const listings = require('../../utils/listings.js');
const cities = require('../../data/cities.js');
const SCHEMA = require('../../data/listing-schema.js');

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

  onLoad() {
    var q = app.globalData.query || {};
    var cityKey = app.globalData.city || cities.DEFAULT_CITY;
    var c = cities.getCity(cityKey);
    var ds = cities.getDistricts(cityKey);
    var st = SCHEMA.getVertical(q.vertical || 'rental').sourceTypes;
    this.setData({
      city: cityKey,
      cityName: c.name,
      districts: ds,
      districtNames: ['全部区域'].concat(ds),
      vertical: q.vertical || 'rental',
      sourceTypes: [{ key: '', name: '全部来源' }].concat(st),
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
    this.setData({ loading: true, error: '' });
    try {
      var q = Object.assign({}, this.data.query, {
        city: this.data.cityName,
        district: this.data.districtIndex > 0 ? this.data.districts[this.data.districtIndex - 1] : '',
        sourceType: this.data.sourceTypes[this.data.sourceIndex].key,
        keyword: this.data.keyword,
      });
      if (this.data.maxPrice && Number(this.data.maxPrice) > 0) q.maxPrice = Number(this.data.maxPrice);
      var rows = await listings.listListings(q);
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
      this.setData({ list: rows, markers: markers, loading: false, error: rows.length ? '' : '这个条件下暂时没有房源，换个区域或让发布者先上架' });
    } catch (e) {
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
});

function reqText(r) {
  var parts = Object.keys(r.fields || {}).map(function (k) { return r.fields[k]; });
  return parts.length ? parts.join(' · ') : '按你的需求筛选';
}
