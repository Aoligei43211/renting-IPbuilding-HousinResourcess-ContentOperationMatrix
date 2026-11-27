const listings = require('../../utils/listings.js');
const cities = require('../../data/cities.js');
const SCHEMA = require('../../data/listing-schema.js');
const places = require('../../data/places.js');
const policy = require('../../utils/listing-policy.js');

const app = getApp();

Page({
  data: {
    city: '',
    cityName: '',
    cityList: [],
    cityNames: [],
    cityIndex: 0,
    districts: [],
    districtIndex: 0,
    districtNames: [],
    vertical: 'rental',
    sourceTypes: [],
    sourceIndex: 0,
    rentTypes: ['户型不限', '整租', '合租'],
    rentTypeIndex: 0,
    termNames: ['租期不限'].concat(SCHEMA.LISTING_FIELDS.termOptions),
    termIndex: 0,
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
      if (options.rentType) q.rentType = options.rentType;
      if (options.term) q.term = options.term;
      if (options.keyword) q.keyword = decodeURIComponent(options.keyword);
      if (options.maxPrice) q.maxPrice = Number(options.maxPrice) || 0;
    }
    var cityKey = q.city || app.globalData.city || cities.DEFAULT_CITY;
    var c = cities.getCity(cityKey) || cities.getCity(cities.DEFAULT_CITY);
    var cityList = cities.listCities();
    var cityNames = cityList.map(function (x) { return x.name; });
    var cityIndex = Math.max(0, cityList.findIndex(function (x) { return x.key === c.key; }));
    var ds = cities.getDistricts(cityKey);
    var st = SCHEMA.getVertical(q.vertical || 'rental').sourceTypes;
    this._reqId = 0;
    // 把需求对话已解析出的条件回填到筛选控件，避免被空值覆盖丢失
    var districtIndex = q.district ? ds.indexOf(q.district) + 1 : 0;
    if (districtIndex < 0) districtIndex = 0;
    var sourceTypes = [{ key: '', name: '全部身份' }].concat(st);
    var sourceIndex = q.publisherType ? sourceTypes.findIndex(function (s) { return s.key === q.publisherType; }) : 0;
    if (sourceIndex < 0) sourceIndex = 0;
    var rentTypes = ['户型不限', '整租', '合租'];
    var termNames = ['租期不限'].concat(SCHEMA.LISTING_FIELDS.termOptions);
    this.setData({
      city: c.key,
      cityName: c.name,
      cityList: cityList,
      cityNames: cityNames,
      cityIndex: cityIndex,
      districts: ds,
      districtNames: ['全部区域'].concat(ds),
      vertical: q.vertical || 'rental',
      sourceTypes: sourceTypes,
      districtIndex: districtIndex,
      sourceIndex: sourceIndex,
      rentTypes: rentTypes,
      rentTypeIndex: rentTypes.indexOf(q.rentType || '') > 0 ? rentTypes.indexOf(q.rentType) : 0,
      termNames: termNames,
      termIndex: termNames.indexOf(q.term || '') > 0 ? termNames.indexOf(q.term) : 0,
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
  onRentType(e) { this.setData({ rentTypeIndex: Number(e.detail.value) }); this.applyFilter(); },
  onTerm(e) { this.setData({ termIndex: Number(e.detail.value) }); this.applyFilter(); },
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
      if (this.data.districtIndex > 0) {
        var dn = this.data.districts[this.data.districtIndex - 1];
        q.district = dn;
        // 「两江新区」现在合并了原江北 / 渝北，老房源还写着旧区名，要一起查
        q.districts = (places.districtValues ? places.districtValues(dn) : [dn]);
      } else {
        q.district = '';
        q.districts = [];
      }
      // 身份按 publisher_type 精确筛：source_type 只有 agent/landlord/owner 三档，
      // 选「二房东」会把中介的房源也带出来。
      var srcKey = this.data.sourceTypes[this.data.sourceIndex].key;
      q.publisherType = srcKey || '';
      q.sourceType = '';
      q.rentType = this.data.rentTypeIndex > 0 ? this.data.rentTypes[this.data.rentTypeIndex] : '';
      q.term = this.data.termIndex > 0 ? this.data.termNames[this.data.termIndex] : '';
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

  // 手动切换城市（不依赖 wx.getLocation / wx.chooseLocation）。
  // 个人主体小程序无定位接口权限，提审时声明了会被拦；地图视野改用所选城市的公开中心点。
  onCityChange(e) {
    var idx = Number(e.detail.value);
    var picked = this.data.cityList[idx];
    if (!picked) return;
    var c = cities.getCity(picked.key);
    var ds = cities.getDistricts(picked.key);
    // 换城市后区域选择重置为"全部区域"，避免沿用上一城的区名导致筛选为空
    var q = Object.assign({}, this.data.query, { city: c.name, district: '' });
    this.setData({
      city: c.key,
      cityName: c.name,
      cityIndex: idx,
      districts: ds,
      districtNames: ['全部区域'].concat(ds),
      districtIndex: 0,
      center: cities.getCenter(c.key),
      query: q,
    }, () => this.applyFilter());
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
