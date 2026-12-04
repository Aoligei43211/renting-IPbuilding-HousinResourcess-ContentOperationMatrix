const listings = require('../../utils/listings.js');
const growth = require('../../utils/growth.js');
const { explainCloudError } = require('../../utils/cloud.js');
const compliance = require('../../utils/compliance.js');
const speech = require('../../utils/speech.js');
const cities = require('../../data/cities.js');
const roles = require('../../utils/roles.js');
const SCHEMA = require('../../data/listing-schema.js');

const F = SCHEMA.LISTING_FIELDS;

Page({
  data: {
    cities: [], cityNames: [], cityIndex: 0,
    districtNames: [], districtIndex: 0,
    vertical: 'rental', sourceTypes: [], sourceIndex: 0,
    communities: [], communityNames: ['＋ 新建小区'], communityIndex: 0,
    newCommunity: '', address: '', lat: null, lng: null,
    priceUnit: '元/月',
    title: '', price: '', area: '', floor: '',
    priceValidIndex: 0, areaTypeIndex: 0, roomsIndex: 0,
    orientationIndex: 0, decorationIndex: 0, termIndex: 0, moveInIndex: 0,
    priceValidOptions: F.priceValidOptions, areaTypeOptions: F.areaType,
    roomOptions: F.rooms, orientationOptions: F.orientation,
    decorationOptions: F.decoration, termOptions: F.termOptions, moveInOptions: F.moveInOptions,
    facilityOptions: [], schoolZone: '', verifyCode: '', licenseNo: '',
    agencyName: '', agentName: '', businessPhone: '', showPhone: false, description: '',
    // 真实性：身份(含售房扩展)、楼栋号(留存不展示)、凭证类型/编号、承诺
    evidenceTypes: SCHEMA.EVIDENCE_TYPES.map(function (e) { return e.name; }),
    evidenceTypeIndex: 0, evidenceNo: '', building: '',
    publisherHint: '', truthPledged: false,
    imagePaths: [], videoPaths: [], voicePath: '', recording: false,
    evidencePaths: [], // 真实性凭证图片（敏感：仅管理员核验可见，不进公开读白名单）
    scan: null, scanSummary: '', agreed: false,
    loading: false, error: '', success: '', recorder: null,
    publishBlocked: false,
  },

  onLoad() {
    var cs = cities.listCities();
    var types = SCHEMA.getVertical('rental').sourceTypes;
    var idx = this.lastPublisherIndex('rental', types);
    this.setData({
      cities: cs,
      cityNames: cs.map(function (c) { return c.name; }),
      districtNames: ['全部区域'].concat(cities.getDistricts(cs[0].key)),
      facilityOptions: F.facilityOptions.map(function (n) { return { name: n, checked: false }; }),
      sourceTypes: types,
      sourceIndex: idx,
      publisherHint: this.publisherHintFor('rental', types[idx].key),
    });
    this.loadCommunities();
  },

  // 身份「定义后一直沿用」：上次发过就默认选中上次那个，
  // 但只在同一赛道里沿用（出租的选项和出售的选项不是一套）。
  lastPublisherIndex(vertical, types) {
    var last = '';
    try { last = wx.getStorageSync('lastPublisherType') || ''; } catch (e) {}
    if (!last) return 0;
    for (var i = 0; i < types.length; i++) {
      if (types[i].key === last) return i;
    }
    return 0;
  },

  // 发布准入以服务端 can_publish() 为准：未受邀账号这里给提示，数据库 RLS 会同时拒绝。
  async onShow() {
    var ok = false;
    try { ok = await roles.canPublish(); } catch (e) { ok = false; }
    this.setData({ publishBlocked: !ok });
  },

  async loadCommunities() {
    try {
      var rows = await listings.listCommunities(this.data.cityNames[this.data.cityIndex]);
      this.setData({
        communities: rows,
        communityNames: ['＋ 新建小区'].concat(rows.map(function (r) { return r.name; })),
        communityIndex: 0,
      });
    } catch (e) {
      this.setData({ error: (e && e.message) || '小区列表加载失败' });
    }
  },

  onCity(e) {
    var i = Number(e.detail.value);
    this.setData({ cityIndex: i, districtNames: ['全部区域'].concat(cities.getDistricts(this.data.cities[i].key)) });
    this.loadCommunities();
  },
  onDistrict(e) { this.setData({ districtIndex: Number(e.detail.value) }); },
  onCommunity(e) { this.setData({ communityIndex: Number(e.detail.value) }); },

  switchVertical(e) {
    var v = e.currentTarget.dataset.v;
    if (v === this.data.vertical) return;
    var types = SCHEMA.getVertical(v).sourceTypes;
    var idx = this.lastPublisherIndex(v, types);
    this.setData({
      vertical: v,
      priceUnit: v === 'property' ? '万元' : '元/月',
      sourceTypes: types,
      sourceIndex: idx,
      publisherHint: this.publisherHintFor(v, types[idx].key),
    });
  },

  publisherHintFor(vertical, key) {
    var t = SCHEMA.getPublisherType(key);
    var who = t.kind === 'org' ? '机构/经营者：客户咨询将直接联系你（推送链接的人）' : '个人房东：客户咨询由城市管理员或主管理员受理，不直接公开你的联系方式';
    return t.name + ' · ' + who;
  },

  onSource(e) {
    var i = Number(e.detail.value);
    this.setData({
      sourceIndex: i,
      publisherHint: this.publisherHintFor(this.data.vertical, this.data.sourceTypes[i].key),
    });
  },
  onInput(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },
  onPicker(e) { this.setData({ [e.currentTarget.dataset.field]: Number(e.detail.value) }); },
  onPhoneAgree(e) { this.setData({ showPhone: !!e.detail.value }); },
  onAgree(e) { this.setData({ agreed: !!e.detail.value }); },
  onTruthAgree(e) { this.setData({ truthPledged: !!e.detail.value }); },

  toggleFacility(e) {
    var name = e.currentTarget.dataset.name;
    var list = this.data.facilityOptions.map(function (f) {
      return f.name === name ? { name: f.name, checked: !f.checked } : f;
    });
    this.setData({ facilityOptions: list });
  },

  // 选小区位置：优先用微信地图选点；个人主体无 chooseLocation 权限时降级为
  // 用所选城市中心点近似（地图大致落在正确的城市/区域），保证房源可发布、可在地图显示。
  chooseLocation() {
    var self = this;
    var fallback = function (reason) {
      var c = cities.getCity(self.data.cities[self.data.cityIndex].key);
      var center = cities.getCenter(c.key);
      self.setData({ lat: center.latitude, lng: center.longitude });
      wx.showToast({ title: '已用' + c.name + '中心点，小区位置请填在下方', icon: 'none', duration: 2500 });
    };
    if (typeof wx.chooseLocation !== 'function') { fallback(); return; }
    wx.chooseLocation({
      success: function (r) {
        self.setData({
          newCommunity: r.name || '',
          address: r.address || '',
          lat: r.latitude,
          lng: r.longitude,
        });
      },
      fail: function (res) {
        var msg = (res && res.errMsg) || '';
        // 用户主动取消不强行填中心点；无权限/接口未开通才降级
        if (/cancel/i.test(msg)) { wx.showToast({ title: '未选择位置', icon: 'none' }); return; }
        fallback(msg);
      },
    });
  },

  chooseImages() {
    var self = this;
    wx.chooseMedia({
      count: 9, mediaType: ['image'], sourceType: ['album'],
      success: function (r) {
        var paths = (r.tempFiles || []).map(function (f) { return f.tempFilePath; });
        self.setData({ imagePaths: self.data.imagePaths.concat(paths).slice(0, 9) });
      },
    });
  },

  chooseVideos() {
    var self = this;
    wx.chooseMedia({
      count: 3, mediaType: ['video'], sourceType: ['album'], maxDuration: 60,
      success: function (r) {
        var paths = (r.tempFiles || []).map(function (f) { return f.tempFilePath; });
        self.setData({ videoPaths: self.data.videoPaths.concat(paths).slice(0, 3) });
      },
    });
  },

  // 真实性凭证图片（委托/产证/核验码截图等）。敏感信息：仅管理员核验可见，
  // 存到独立的 evidence_images 列，绝不与公开展示的 images 混用。
  chooseEvidence() {
    var self = this;
    wx.chooseMedia({
      count: 6, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: function (r) {
        var paths = (r.tempFiles || []).map(function (f) { return f.tempFilePath; });
        self.setData({ evidencePaths: self.data.evidencePaths.concat(paths).slice(0, 6) });
      },
    });
  },

  // 预览图片：支持房源实景图与凭证图共用，current 为本地临时路径。
  previewImage(e) {
    var key = e.currentTarget.dataset.key || 'imagePaths';
    var urls = this.data[key] || [];
    var current = e.currentTarget.dataset.src || '';
    wx.previewImage({ current: current, urls: urls });
  },

  // 删除已选媒体：dataset.key 指定数组字段，dataset.index 指定下标。
  removeMedia(e) {
    var key = e.currentTarget.dataset.key;
    var idx = Number(e.currentTarget.dataset.index);
    if (!key || !Array.isArray(this.data[key])) return;
    var next = this.data[key].slice();
    next.splice(idx, 1);
    var patch = {};
    patch[key] = next;
    this.setData(patch);
  },

  toggleRecord() {
    if (this.data.recording) this.stopRecord();
    else this.startRecord();
  },

  startRecord() {
    var self = this;
    var rec = speech.recordVoice({
      onStop: function (r) { self.setData({ voicePath: r.path, recording: false, recorder: null }); },
      onError: function (m) { self.setData({ recording: false, recorder: null, error: m }); },
    });
    if (rec) this.setData({ recording: true, recorder: rec });
  },

  stopRecord() {
    if (this.data.recorder) this.data.recorder.stop();
    this.setData({ recording: false });
  },

  selectedFacilities() {
    return this.data.facilityOptions.filter(function (f) { return f.checked; }).map(function (f) { return f.name; }).join('、');
  },

  buildPayload(media) {
    var d = this.data;
    var m = media || { images: [], videos: [], voice: '', evidence: [] };
    var publisherType = d.sourceTypes[d.sourceIndex].key;
    var pt = SCHEMA.getPublisherType(publisherType);
    var sourceType = pt.sourceType; // 旧筛选器粗分类
    var communityId = null;
    var communityName = '';
    if (d.communityIndex > 0 && d.communities[d.communityIndex - 1]) {
      communityId = d.communities[d.communityIndex - 1].id;
      communityName = d.communities[d.communityIndex - 1].name;
    } else {
      communityName = d.newCommunity || '';
    }
    return {
      city: d.cityNames[d.cityIndex],
      district: d.districtIndex > 0 ? d.districtNames[d.districtIndex] : '',
      community_id: communityId,
      community_name: communityName,
      lat: d.lat, lng: d.lng,
      vertical: d.vertical,
      publisher_type: publisherType,
      source_type: sourceType,
      owner_type: sourceType,
      title: d.title.trim(),
      price: d.price ? Number(d.price) : null,
      price_unit: d.priceUnit,
      area: d.area ? Number(d.area) : null,
      area_type: d.areaTypeOptions[d.areaTypeIndex],
      rooms: d.roomOptions[d.roomsIndex],
      floor: d.floor.trim(),
      orientation: d.orientationOptions[d.orientationIndex],
      decoration: d.decorationOptions[d.decorationIndex],
      // 数据库 term_months 是 integer（月数）；不能把「3个月」这类文案直接入库。
      // 买房没有「租期」概念，picker 显示的是「交付」，因此只租房写 term_months。
      term_months: d.vertical === 'rental'
        ? SCHEMA.normalizeTermMonths(d.termOptions[d.termIndex], d.termIndex)
        : null,
      move_in: d.moveInOptions[d.moveInIndex],
      facilities: this.selectedFacilities(),
      school_zone: d.schoolZone.trim(),
      verify_code: d.verifyCode.trim(),
      license_no: d.licenseNo.trim(),
      building: d.building.trim(),
      evidence_type: SCHEMA.EVIDENCE_TYPES[d.evidenceTypeIndex] ? SCHEMA.EVIDENCE_TYPES[d.evidenceTypeIndex].key : '',
      evidence_no: d.evidenceNo.trim(),
      truth_pledged: !!d.truthPledged,
      agency_name: d.agencyName.trim(),
      agent_name: d.agentName.trim(),
      business_phone: d.businessPhone.trim(),
      show_phone: d.showPhone,
      description: d.description.trim(),
      images: m.images, videos: m.videos, voice: m.voice,
      evidence_images: m.evidence || [],
      price_valid_until: d.priceValidOptions[d.priceValidIndex],
    };
  },

  runScan() {
    var payload = this.buildPayload();
    var result = compliance.scanListing(payload);
    var lines = [];
    (result.missing || []).forEach(function (m) { lines.push('缺少必载事项：' + m.label); });
    if (result.textScan && result.textScan.hits && result.textScan.hits.length) {
      lines.push(compliance.summarize(result.textScan));
    }
    if (!lines.length) lines.push('合规自检通过，未发现违禁表述，必载事项齐全。');
    this.setData({ scan: result, scanSummary: lines.join('\n'), error: '' });
  },

  async submit() {
    if (this.data.loading) return;
    if (this.data.publishBlocked) {
      this.setData({ error: '当前账号暂不能发布：账号可能被停用，请联系主管理员 18983760028。' });
      return;
    }
    if (!this.data.title.trim()) { this.setData({ error: '请填写房源标题' }); return; }
    if (!this.data.agreed) { this.setData({ error: '请先确认已取得业主书面委托并核验房源信息' }); return; }
    // 真实性闸门：承诺 + 凭证类型 +（凭证编号或凭证图片）+ 价格有效期必须齐全。
    // 前置校验时图片还是本地临时路径（未上传），把 evidencePaths 作为凭证图片传入，
    // 否则选了凭证图却因 evidence_images 为空被误判「缺凭证编号或凭证图片」。
    var payloadForCheck = this.buildPayload();
    payloadForCheck.evidence_images = this.data.evidencePaths;
    var policy = require('../../utils/listing-policy.js');
    var truth = policy.truthCheck(payloadForCheck);
    if (!truth.passed) { this.setData({ error: '为保证真实房源，请补齐：' + truth.missing.join('、') }); return; }
    var check = compliance.scanListing(payloadForCheck);
    if (!check.passed) {
      this.setData({ scan: check, error: '合规自检未通过，请先按提示修改后再发布。' });
      return;
    }
    this.setData({ loading: true, error: '' });
    try {
      // 图片内容指纹与 imagePaths / imgs 顺序一一对应，随房源提交用于「同一套房源」判重。
      // 指纹失败会自动降级为空串，由数据库退回路径判重，不挡发布。
      var imageFps = await listings.fingerprintImages(this.data.imagePaths);
      var imgs = await listings.uploadMedia(this.data.imagePaths, 'image');
      var vids = await listings.uploadMedia(this.data.videoPaths, 'video');
      var voice = this.data.voicePath ? (await listings.uploadMedia([this.data.voicePath], 'voice'))[0] : '';
      var evidenceImgs = await listings.uploadMedia(this.data.evidencePaths, 'evidence');
      if (this.data.communityIndex === 0 && this.data.newCommunity && this.data.lat) {
        var c = await listings.createCommunity({
          city: this.data.cityNames[this.data.cityIndex],
          district: this.data.districtIndex > 0 ? this.data.districtNames[this.data.districtIndex] : '',
          name: this.data.newCommunity,
          address: this.data.address,
          lat: this.data.lat, lng: this.data.lng,
        });
        this.data.communities.unshift(c);
        this.setData({
          communities: this.data.communities,
          communityNames: ['＋ 新建小区'].concat(this.data.communities.map(function (x) { return x.name; })),
          communityIndex: 1,
        });
      }
      var payload = this.buildPayload({ images: imgs, videos: vids, voice: voice, evidence: evidenceImgs });
      payload.image_fps = imageFps;
      var row = await listings.createListing(payload);
      // 记住这次选的发布身份，首页「发布与管理房源」显示当前身份用
      try { wx.setStorageSync('lastPublisherType', payload.publisher_type); } catch (err) {}
      this.setData({
        loading: false,
        success: '房源已提交给管理员审核（编号 ' + row.id + '），不会立即公开；管理员核对真实性与价格通过后才会进入地图。出租、出售房源均走同一审核队列，可在「房源管理」查看进度。',
      });
      wx.showToast({ title: '已提交审核', icon: 'success' });
      // 归因：这次发布算作「邀请人带来的人发布了房源」，未带 ref 进入则不记录
      growth.trackEvent('publish');
    } catch (e) {
      this.setData({ loading: false, error: explainCloudError(e) });
    }
  },

  goMap() { wx.navigateTo({ url: '/pages/map/map' }); },
});
