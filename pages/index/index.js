// reviewMode=true（个人主体提审版）用本地规则解析，绝不加载云端大模型；
// reviewMode=false（企业主体正式版）才走 utils/requirement.js 的云端抽取。
// 两个文件必须在顶层各自 require，避免把 cloud 打进提审包的执行路径。
const publicConfig = require('../../public-config.js');
const reqEngine = publicConfig.reviewMode
  ? require('../../utils/local-requirement.js')
  : require('../../utils/requirement.js');
const cities = require('../../data/cities.js');
const SCHEMA = require('../../data/listing-schema.js');
const roles = require('../../utils/roles.js');
const growth = require('../../utils/growth.js');

const app = getApp();

const PLACEHOLDER = {
  rental: '按条件填写，例如：国贸附近 预算3000 合租主卧 租一年',
  property: '按条件填写，例如：海淀 总价300万以内 房东直售',
};
const REVIEW_MODE = !!publicConfig.reviewMode;

// 停止输入后多久自动识别（毫秒）
const RECOGNIZE_DELAY = 700;

Page({
  data: {
    cities: [],
    cityNames: [],
    cityIndex: 0,
    vertical: 'rental',
    inputText: '',
    examplePlaceholder: PLACEHOLDER.rental,
    loading: false,
    error: '',
    requirement: null,
    summary: '',
    reqFields: [],
    ready: false,
    askVisible: false,
    pendingKey: '',
    pendingLabel: '',
    followOptions: [],
    canManage: false,
    isAdminUser: false,
    isOwnerUser: false,
    roleText: '',
    identityText: '未登录',
    adminPhone: publicConfig.adminPhone || '',
  },

  onLoad() {
    var list = cities.listCities();
    this.setData({
      cities: list,
      cityNames: list.map(function (c) { return c.name; }),
      reqFields: this.fieldsFor('rental'),
    });
    this.loadRole();
    // 预取分享码：分享卡片必须同步拼路径，不能等点击时再请求
    growth.warmCode();
  },

  onShow() {
    // 发布完成返回首页时，当前身份要跟着变（个人 / 中介 / 经纪人 / 托管）
    this.loadRole();
    // 地图页点「AI 助手重说需求」回来后，清空旧需求重新输入
    if (app.globalData.restateNeeds) {
      app.globalData.restateNeeds = false;
      this.restateNeeds();
    }
  },

  onUnload() {
    if (this._recognizeTimer) clearTimeout(this._recognizeTimer);
  },

  async loadRole() {
    try {
      var p = await roles.getProfile();
      this.setData({
        canManage: roles.canManageListings(p),
        isAdminUser: roles.isAdmin(p),
        isOwnerUser: roles.isOwner(p),
        roleText: roles.roleName(p),
        identityText: this.identityOf(p),
      });
    } catch (e) {
      // 权限信息加载失败不影响找房主链路
    }
  },

  // 这里显示的是「发布身份」，不是账号角色（账号角色在管理员入口里）。
  // 以最近一次发布时选的身份为准：房东直租/二房东/中介/托管代运营等；没发布过则为个人用户。
  identityOf(p) {
    if (!p) return '未登录';
    var last = '';
    try { last = wx.getStorageSync('lastPublisherType') || ''; } catch (e) {}
    var hit = last ? SCHEMA.PUBLISHER_TYPES.find(function (t) { return t.key === last; }) : null;
    if (hit) return hit.name;
    return p.role === 'landlord' ? '房东 / 经纪人' : '个人用户';
  },

  // 分享卡片带 ref，好友首次进入即绑定邀请人（服务端保证不可改）
  onShareAppMessage() {
    var path = growth.withRef('/pages/index/index');
    growth.recordShare('message', path);
    return {
      title: this.data.vertical === 'property'
        ? '荷包找房：一句话说需求，直接看能买的房子'
        : '荷包找房：一句话说需求，直接看能租的房子',
      path: path,
    };
  },

  onShareTimeline() {
    var code = growth.cachedCode();
    var query = code ? 'ref=' + code : '';
    growth.recordShare('timeline', '/pages/index/index' + (query ? '?' + query : ''));
    return {
      title: '荷包找房：一句话说需求，直接看房',
      query: query,
    };
  },

  fieldsFor(v) {
    return SCHEMA.getRequirementFields(v).map(function (f) {
      return { key: f.key, label: f.label, hint: f.hint, value: '' };
    });
  },

  switchVertical(e) {
    var v = e.currentTarget.dataset.v;
    if (v === this.data.vertical) return;
    if (this._recognizeTimer) { clearTimeout(this._recognizeTimer); this._recognizeTimer = null; }
    this._lastRecognized = '';
    this.setData({
      vertical: v,
      examplePlaceholder: PLACEHOLDER[v],
      reqFields: this.fieldsFor(v),
      inputText: '',
      requirement: null,
      summary: '',
      ready: false,
      error: '',
      loading: false,
      askVisible: false,
      pendingKey: '',
      pendingLabel: '',
      followOptions: [],
    });
  },

  onCityChange(e) {
    this.setData({ cityIndex: Number(e.detail.value) });
  },

  // 输入即启动防抖：停手 700ms 后 AI 自动识别，不需要发送按钮
  onInput(e) {
    var self = this;
    this.setData({ inputText: e.detail.value, error: '' });
    if (this._recognizeTimer) clearTimeout(this._recognizeTimer);
    this._recognizeTimer = setTimeout(function () {
      self._recognizeTimer = null;
      self.recognizeNow();
    }, RECOGNIZE_DELAY);
  },

  // 识别当前输入；同一段文字只识别一次，失败后可重试
  recognizeNow() {
    var self = this;
    if (this._recognizing) return this._recognizing;
    var text = (this.data.inputText || '').trim();
    if (!text) {
      this.setData({
        requirement: null, summary: '', reqFields: this.fieldsFor(this.data.vertical),
        ready: false, error: '', loading: false,
        askVisible: false, pendingKey: '', pendingLabel: '', followOptions: [],
      });
      this._lastRecognized = '';
      return Promise.resolve();
    }
    if (text === this._lastRecognized) return Promise.resolve();
    this._lastRecognized = text;
    this.setData({ loading: true, error: '' });
    this._recognizing = (async function () {
      try {
        var prev = self.data.requirement;
        var parsed = await reqEngine.extract(text, self.data.vertical, prev ? prev.fields : null);
        var merged = prev ? reqEngine.merge(prev, parsed) : parsed;
        merged = self.collectFields(merged);
        self.applyRequirement(merged);
      } catch (e) {
        self._lastRecognized = ''; // 允许重试
        self.setData({ loading: false, error: (e && e.message) || '没听明白，换个说法试试' });
      } finally {
        self._recognizing = null;
      }
    })();
    return this._recognizing;
  },

  collectFields(merged) {
    // 追问点选/跳过的答案优先于抽取结果
    this.data.reqFields.forEach(function (f) {
      if (f.value && String(f.value).trim()) merged.fields[f.key] = String(f.value).trim();
    });
    merged.missing = [];
    SCHEMA.getRequirementFields(merged.vertical).forEach(function (f) {
      if (f.required && !merged.fields[f.key]) merged.missing.push(f.key);
    });
    return merged;
  },

  applyRequirement(merged) {
    var fields = this.fieldsFor(merged.vertical).map(function (f) {
      return { key: f.key, label: f.label, hint: f.hint, value: merged.fields[f.key] || '' };
    });
    var summary = reqEngine.summarize(merged);
    var fu = reqEngine.nextFollowUp(merged);
    this.setData({
      reqFields: fields,
      requirement: merged,
      summary: summary,
      ready: !fu,
      loading: false,
      error: '',
      askVisible: !!fu,
      pendingKey: fu ? fu.key : '',
      pendingLabel: fu ? fu.label : '',
      followOptions: fu ? fu.options : [],
    });
  },

  // 点追问选项：直接补到需求里，不清空大输入框
  answerFollow(e) {
    var text = e.currentTarget.dataset.text || '';
    var key = this.data.pendingKey;
    if (!key || !text) return;
    var r = JSON.parse(JSON.stringify(this.data.requirement || { vertical: this.data.vertical, fields: {}, missing: [] }));
    r.fields[key] = text;
    this.applyRequirement(r);
  },

  skipField() {
    var key = this.data.pendingKey;
    if (!key) return;
    var r = JSON.parse(JSON.stringify(this.data.requirement || { vertical: this.data.vertical, fields: {}, missing: [] }));
    r.fields[key] = '不限';
    this.applyRequirement(r);
  },

  async goMap() {
    // 用户写完直接点确认：先把防抖中/进行中的识别落地
    if (this._recognizeTimer) { clearTimeout(this._recognizeTimer); this._recognizeTimer = null; }
    await this.recognizeNow();

    var r = this.data.requirement || { vertical: this.data.vertical, fields: {}, district: '', city: '' };
    r = this.collectFields(r);
    var hasNeed = Object.keys(r.fields || {}).some(function (k) {
      var v = String(r.fields[k] || '').trim();
      return v && v !== '不限';
    });
    if (!hasNeed) {
      this.setData({ error: '请先用一句话说清楚你的需求（预算、位置、租期/来源等），再进地图找房。' });
      wx.showToast({ title: '先说说你的需求', icon: 'none' });
      return;
    }
    var cityKey = this.data.cities[this.data.cityIndex].key;
    var q = reqEngine.toQuery(r, cityKey);
    app.globalData.city = cityKey;
    app.globalData.requirement = r;
    app.globalData.query = q;
    wx.navigateTo({ url: '/pages/map/map' });
  },

  restateNeeds() {
    if (this._recognizeTimer) { clearTimeout(this._recognizeTimer); this._recognizeTimer = null; }
    this._lastRecognized = '';
    this.setData({
      inputText: '', requirement: null, summary: '', ready: false, error: '', loading: false,
      askVisible: false, pendingKey: '', pendingLabel: '', followOptions: [],
    });
  },

  goManage() { wx.navigateTo({ url: '/pages/manage/manage' }); },
  goAdmin() { wx.navigateTo({ url: '/pages/admin/admin' }); },

  // 首页客服小字：点一下拉起系统拨号，用户取消不算失败
  callAdmin() {
    var phone = this.data.adminPhone;
    if (!phone) return;
    wx.makePhoneCall({
      phoneNumber: phone,
      fail: function (err) {
        var msg = (err && err.errMsg) || '';
        if (msg.indexOf('cancel') >= 0) return;
        wx.showToast({ title: '拨打失败，请手动记下号码', icon: 'none' });
      },
    });
  },
});
