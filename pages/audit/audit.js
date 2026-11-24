// 房源真实性核验 · 详情查看 + 全字段编辑（仅主管理员 / 城市管理员）
// 权限边界：进入页先 roles.isAdmin 守卫；数据读全列、写全列都由云端 RLS 兜底
// （主管理员全国、城市管理员本城），前端不做安全判定。
const listings = require('../../utils/listings.js');
const roles = require('../../utils/roles.js');
const SCHEMA = require('../../data/listing-schema.js');
const { explainCloudError } = require('../../utils/cloud.js');

const CITY_NAMES = require('../../data/cities.js').CITIES.map(function (c) { return c.name; });

// 可编辑的文本/选择字段。city 不在此列：管理员不能把房源改到管辖范围外（RLS WITH CHECK 会拒绝）。
const TEXT_FIELDS = [
  { key: 'title', label: '标题', type: 'text' },
  { key: 'community_name', label: '小区', type: 'text' },
  { key: 'district', label: '区域', type: 'text' },
  { key: 'price', label: '价格', type: 'number' },
  { key: 'price_unit', label: '价格单位', type: 'text' },
  { key: 'area', label: '面积', type: 'number' },
  { key: 'area_type', label: '面积口径', type: 'pick', options: SCHEMA.LISTING_FIELDS.areaType },
  { key: 'rooms', label: '户型', type: 'pick', options: SCHEMA.LISTING_FIELDS.rooms },
  { key: 'floor', label: '楼层', type: 'text' },
  { key: 'building', label: '楼栋号（仅核验可见）', type: 'text' },
  { key: 'orientation', label: '朝向', type: 'pick', options: SCHEMA.LISTING_FIELDS.orientation },
  { key: 'decoration', label: '装修', type: 'pick', options: SCHEMA.LISTING_FIELDS.decoration },
  { key: 'move_in', label: '入住时间', type: 'pick', options: SCHEMA.LISTING_FIELDS.moveInOptions },
  { key: 'facilities', label: '周边配套', type: 'text' },
  { key: 'school_zone', label: '教育配套', type: 'text' },
  { key: 'verify_code', label: '核验码', type: 'text' },
  { key: 'license_no', label: '证照编号', type: 'text' },
  { key: 'agency_name', label: '机构名称', type: 'text' },
  { key: 'agent_name', label: '从业人员', type: 'text' },
  { key: 'business_phone', label: '联系电话（不公开展示）', type: 'text' },
  { key: 'price_valid_until', label: '价格有效期', type: 'pick', options: SCHEMA.LISTING_FIELDS.priceValidOptions },
  { key: 'evidence_type', label: '凭证类型', type: 'pick', options: SCHEMA.EVIDENCE_TYPES.map(function (e) { return e.name; }) },
  { key: 'evidence_no', label: '凭证编号', type: 'text' },
];

Page({
  data: {
    loading: true,
    error: '',
    success: '',
    isAdmin: false,
    id: null,
    raw: null,
    // 展示态
    cityText: '',
    verticalName: '',
    publisherName: '',
    auditName: '',
    statusName: '',
    termText: '',
    evidenceName: '',
    images: [],
    videos: [],
    voiceUrl: '',
    evidenceUrls: [],
    // 编辑态
    editing: false,
    fields: [],          // [{key,label,type,value,options,index}]
    publisherTypes: [],
    publisherIndex: 0,
    description: '',
    disclosure: '',
    hasTruth: false,
  },

  onLoad(query) {
    var id = Number(query && query.id);
    if (!id) { this.setData({ loading: false, error: '房源编号无效' }); return; }
    this.setData({ id: id });
    this.load();
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      var p = await roles.getProfile(true);
      if (!p || !roles.isAdmin(p)) {
        this.setData({ loading: false, error: '只有主管理员或城市管理员可以进入核验详情。' });
        return;
      }
      var l = await listings.getListingFull(this.data.id);
      var types = SCHEMA.publisherTypesFor(l.vertical);
      var pidx = 0;
      types.forEach(function (t, i) { if (t.key === l.publisher_type) pidx = i; });
      var ev = SCHEMA.EVIDENCE_TYPES.find(function (e) { return e.key === l.evidence_type; });

      // 编辑字段：把数据库原始值映射成表单值；租期 integer → 选项文案。
      var termIdx = SCHEMA.LISTING_FIELDS.termMonthsByIndex.indexOf(Number(l.term_months || 0));
      if (termIdx < 0) termIdx = 5; // 可协商
      var fields = TEXT_FIELDS.map(function (f) {
        var value = l[f.key];
        if (f.key === 'evidence_type') value = ev ? ev.name : '';
        var index = -1;
        if (f.type === 'pick') {
          index = f.options.findIndex(function (o) { return String(o) === String(value); });
          if (index < 0 && f.options.length) index = 0;
          value = index >= 0 ? f.options[index] : (value || '');
        }
        return {
          key: f.key, label: f.label, type: f.type, options: f.options || [],
          value: value === null || value === undefined ? '' : String(value),
          index: index,
        };
      });
      // 租期作为单独字段插入。
      fields.splice(12, 0, {
        key: 'term_months', label: '租期', type: 'pick',
        options: SCHEMA.LISTING_FIELDS.termOptions,
        value: SCHEMA.LISTING_FIELDS.termOptions[termIdx], index: termIdx,
      });

      var audit = l.audit_status || 'pending';
      this.setData({
        loading: false,
        isAdmin: true,
        raw: l,
        cityText: (l.city || '') + (l.district ? ' · ' + l.district : ''),
        verticalName: l.vertical === 'property' ? '买房' : '租房',
        publisherName: SCHEMA.getPublisherType(l.publisher_type || '').name || '个人',
        auditName: audit === 'approved' ? '已核验' : audit === 'rejected' ? '已驳回' : '待核验',
        statusName: l.status === 'published' ? '在架' : '已下架',
        termText: SCHEMA.termLabelFromMonths && l.vertical !== 'property'
          ? SCHEMA.termLabelFromMonths(Number(l.term_months || 0)) : '',
        evidenceName: ev ? ev.name : (l.evidence_type || ''),
        description: l.description || '',
        disclosure: l.disclosure || '',
        hasTruth: !!l.truth_pledged,
        fields: fields,
        publisherTypes: types.map(function (t) { return t.name; }),
        publisherIndex: pidx,
      });
      await this.resolveMedia(l);
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '加载房源失败' });
    }
  },

  async resolveMedia(l) {
    try {
      var imgs = await listings.resolveMedia(l.images);
      var vids = await listings.resolveMedia(l.videos);
      var evs = await listings.resolveMedia(l.evidence_images);
      var voice = l.voice ? await listings.resolveMedia(JSON.stringify([l.voice])) : [];
      this.setData({
        images: imgs || [], videos: vids || [], evidenceUrls: evs || [],
        voiceUrl: voice && voice[0] ? voice[0] : '',
      });
    } catch (e) {}
  },

  toggleEdit() {
    this.setData({ editing: !this.data.editing, error: '', success: '' });
  },

  onFieldInput(e) {
    var key = e.currentTarget.dataset.key;
    var val = e.detail.value;
    var fields = this.data.fields.map(function (f) {
      if (f.key !== key) return f;
      return Object.assign({}, f, { value: String(val) });
    });
    this.setData({ fields: fields });
  },

  onFieldPick(e) {
    var key = e.currentTarget.dataset.key;
    var idx = Number(e.detail.value);
    var fields = this.data.fields.map(function (f) {
      if (f.key !== key) return f;
      return Object.assign({}, f, { index: idx, value: f.options[idx] || '' });
    });
    this.setData({ fields: fields });
  },

  onPublisher(e) { this.setData({ publisherIndex: Number(e.detail.value) }); },
  onDescription(e) { this.setData({ description: e.detail.value }); },

  // 替换房源图片：原图上传，覆盖原路径列表。
  async replaceImages(e) {
    var kind = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.kind) || 'image';
    var self = this;
    var isVideo = kind === 'video';
    var isEvidence = kind === 'evidence';
    wx.chooseMedia({
      count: isVideo ? 3 : 9,
      mediaType: isVideo ? ['video'] : ['image'],
      sourceType: ['album', 'camera'],
      success: async function (res) {
        var paths = (res.tempFiles || []).map(function (f) { return f.tempFilePath; });
        if (!paths.length) return;
        wx.showLoading({ title: '上传中' });
        try {
          var uploaded = await listings.uploadMedia(paths, isVideo ? 'video' : isEvidence ? 'evidence' : 'image');
          var key = isVideo ? 'videos' : isEvidence ? 'evidence_images' : 'images';
          // 上传后立即落库（keepAudit=true 保留审核态由管理员最终决定）。
          var patch = {}; patch[key] = uploaded;
          await listings.updateListingFull(self.data.id, patch, { keepAudit: true });
          var l = self.data.raw;
          l[key] = JSON.stringify(uploaded);
          await self.resolveMedia(l);
          wx.hideLoading();
          self.setData({
            raw: l, editing: true,
            success: (isVideo ? '视频' : isEvidence ? '凭证图片' : '房源图片') + '已更新，请核对后上架或驳回',
          });
        } catch (err) {
          wx.hideLoading();
          self.setData({ error: (err && err.message) || '上传失败' });
        }
      },
    });
  },

  async saveFields() {
    var self = this;
    wx.showModal({
      title: '保存修改',
      content: '保存后房源会回到「待核验」，需重新审核才会对找房用户公开。确认保存？',
      success: async function (res) {
        if (!res.confirm) return;
        self.setData({ loading: true, error: '', success: '' });
        try {
          var patch = {};
          self.data.fields.forEach(function (f) {
            if (f.key === 'term_months') {
              // 文案 → 整数月数，与发布页口径一致。
              patch.term_months = SCHEMA.LISTING_FIELDS.termMonthsByIndex[f.index] || 0;
            } else if (f.key === 'evidence_type') {
              var ev = SCHEMA.EVIDENCE_TYPES.find(function (e) { return e.name === f.value; });
              patch.evidence_type = ev ? ev.key : '';
            } else if (f.type === 'number') {
              patch[f.key] = f.value === '' ? null : Number(f.value);
            } else {
              patch[f.key] = f.value;
            }
          });
          var pt = self.data.publisherTypes[self.data.publisherIndex];
          var ptObj = SCHEMA.PUBLISHER_TYPES.find(function (t) { return t.name === pt; });
          if (ptObj) {
            patch.publisher_type = ptObj.key;
            patch.publisher_kind = ptObj.kind;
            patch.source_type = ptObj.sourceType;
          }
          patch.description = self.data.description;
          patch.truth_pledged = true; // 管理员确认后维持真实性承诺
          await listings.updateListingFull(self.data.id, patch);
          await self.load();
          self.setData({ editing: false, success: '已保存并回到待核验，请重新审核' });
        } catch (e) {
          self.setData({ loading: false, error: explainCloudError(e) });
        }
      },
    });
  },

  // 上架前本地预检：与云端 CHECK 约束（listings_approved_truth_chk）同口径，
  // 避免管理员点「通过并上架」才看到数据库原始报错。
  approveBlockers() {
    var l = this.data.raw || {};
    var reasons = [];
    if (!l.truth_pledged) reasons.push('真实性承诺');
    if (!String(l.evidence_type || '').trim()) reasons.push('凭证类型');
    var hasNo = String(l.evidence_no || '').trim() !== '';
    var hasImg = (this.data.evidenceUrls || []).length > 0;
    if (!hasNo && !hasImg) reasons.push('凭证编号或凭证图片');
    if (!String(l.price_valid_until || '').trim()) reasons.push('价格有效期');
    if (!String(l.publisher_kind || '').trim()) reasons.push('发布身份');
    return reasons;
  },

  auditConfirm(e) {
    var decision = e.currentTarget.dataset.decision;
    var self = this;
    if (decision === 'approved') {
      var missing = this.approveBlockers();
      if (missing.length) {
        this.setData({
          editing: true,
          error: '还不能上架，缺少：' + missing.join('、') + '。请在上面编辑里补全并保存后再通过核验。',
        });
        wx.showToast({ title: '缺少' + missing[0], icon: 'none' });
        return;
      }
    }
    wx.showModal({
      title: decision === 'approved' ? '通过核验并上架' : '驳回房源',
      content: decision === 'approved'
        ? '确认已核对凭证原件、真实房源与真实价格？通过后房源将在地图公开。'
        : '确认该房源不符合上架要求？驳回后找房用户看不到。',
      success: async function (res) {
        if (!res.confirm) return;
        self.setData({ loading: true, error: '', success: '' });
        try {
          await listings.auditListing(self.data.id, decision, decision === 'approved' ? '管理员核验通过' : '管理员驳回');
          if (decision === 'approved') await listings.setListingStatus(self.data.id, 'published');
          else await listings.setListingStatus(self.data.id, 'offline');
          await self.load();
          self.setData({ success: decision === 'approved' ? '已通过并上架' : '已驳回' });
        } catch (err) {
          self.setData({ loading: false, error: explainCloudError(err) });
        }
      },
    });
  },

  // 语音播放（不提供下载）
  playVoice() {
    if (!this.data.voiceUrl) return;
    wx.playBackgroundAudio && wx.playBackgroundAudio({ dataUrl: this.data.voiceUrl, title: '房源语音介绍' });
  },

  goBack() { wx.navigateBack({ delta: 1 }); },
});
