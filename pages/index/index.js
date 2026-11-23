const reqEngine = require('../../utils/requirement.js');
const speech = require('../../utils/speech.js');
const cities = require('../../data/cities.js');
const SCHEMA = require('../../data/listing-schema.js');
const roles = require('../../utils/roles.js');

const app = getApp();

const EXAMPLES = {
  rental: ['国贸附近 3000 以内租一年，下个月入住', '2号线沿线两室，预算 4500，长租', '毕业季短租3个月，靠近地铁，随时入住'],
  property: ['想看房东直售，总价 300 万以内，靠近公园', '中介房源，首付 80 万，关注周边学校和医院', '预算 500 万，南北通透，地铁沿线'],
};

Page({
  data: {
    cities: [],
    cityNames: [],
    cityIndex: 0,
    vertical: 'rental',
    reqFields: [],
    examples: EXAMPLES.rental,
    messages: [],
    inputText: '',
    asrOn: false,
    asrText: '',
    loading: false,
    error: '',
    requirement: null,
    summary: '',
    ready: false,
    autoFollow: true,
    askVisible: false,
    pendingKey: '',
    pendingLabel: '',
    followOptions: [],
    canManage: false,
    isAdminUser: false,
    roleText: '',
  },

  onLoad() {
    var list = cities.listCities();
    this.setData({
      cities: list,
      cityNames: list.map(function (c) { return c.name; }),
      reqFields: this.fieldsFor('rental'),
    });
    this.say('ai', '你好，我是本地找房助手。用一句话说清需求就行，例如「国贸附近 3000 以内租一年，下个月入住」。');
    this.say('ai', '我会自动追问缺的信息：租房问预算、位置、租期；买房问来源、价格、位置。你也可以直接跳过某一项。');
    this.loadRole();
  },

  onShow() {
    if (!this.data.roleText) this.loadRole();
    // 地图页点「AI 助手重说需求」回来后，清空旧需求进入重新对话
    if (app.globalData.restateNeeds) {
      app.globalData.restateNeeds = false;
      this.restateNeeds();
    }
  },

  async loadRole() {
    try {
      var p = await roles.getProfile();
      this.setData({
        canManage: roles.canManageListings(p),
        isAdminUser: roles.isAdmin(p),
        roleText: roles.roleName(p),
      });
    } catch (e) {
      // 权限信息加载失败不影响找房主链路
    }
  },

  fieldsFor(v) {
    return SCHEMA.getRequirementFields(v).map(function (f) {
      return { key: f.key, label: f.label, hint: f.hint, value: '' };
    });
  },

  say(role, text) {
    var msgs = this.data.messages.slice();
    msgs.push({ id: Date.now() + Math.random(), role: role, text: text });
    this.setData({ messages: msgs });
  },

  switchVertical(e) {
    var v = e.currentTarget.dataset.v;
    if (v === this.data.vertical) return;
    this.setData({
      vertical: v,
      reqFields: this.fieldsFor(v),
      examples: EXAMPLES[v],
      requirement: null,
      summary: '',
      ready: false,
      error: '',
      askVisible: false,
      pendingKey: '',
      pendingLabel: '',
      followOptions: [],
    });
    this.say('ai', v === 'property'
      ? '切到买房了。请说清：中介房源还是房东直售、总价或首付、位置、周边配套、是否关注教育配套。'
      : '切到租房了。请说清：预算、位置、租期、什么时候入住。');
  },

  onCityChange(e) {
    this.setData({ cityIndex: Number(e.detail.value) });
  },

  onInput(e) {
    this.setData({ inputText: e.detail.value });
  },

  onFieldInput(e) {
    var key = e.currentTarget.dataset.key;
    var fields = this.data.reqFields.map(function (f) {
      return f.key === key ? { key: f.key, label: f.label, hint: f.hint, value: e.detail.value } : f;
    });
    this.setData({ reqFields: fields });
  },

  useExample(e) {
    this.setData({ inputText: e.currentTarget.dataset.text });
  },

  toggleVoice() {
    if (this.data.asrOn) this.stopVoice();
    else this.startVoice();
  },

  startVoice() {
    var self = this;
    var ok = speech.startASR({
      onStart: function () { self.setData({ asrOn: true, asrText: '' }); },
      onPartial: function (t) { self.setData({ asrText: t }); },
      onFinal: function (t) {
        self.setData({ asrOn: false, asrText: '', inputText: t });
        self.send();
      },
      onFallback: function (msg) {
        self.setData({ asrOn: false, asrText: '' });
        wx.showToast({ title: msg || '请改用文字输入', icon: 'none', duration: 2500 });
      },
    });
    // startASR 的所有失败路径都会调 onFallback，这里不再重复弹 toast（避免连弹两次、第二次覆盖第一次）
    void ok;
  },

  stopVoice() {
    speech.stopASR();
    this.setData({ asrOn: false });
  },

  toggleAutoFollow(e) {
    var on = !!e.detail.value;
    this.setData({ autoFollow: on });
    if (on && this.data.askVisible) this.askNext();
  },

  useFollowOption(e) {
    var text = e.currentTarget.dataset.text || '';
    var self = this;
    this.setData({ inputText: text }, function () { self.send(); });
  },

  collectFields(merged) {
    // 手动填的需求卡优先于对话抽取结果
    this.data.reqFields.forEach(function (f) {
      if (f.value && String(f.value).trim()) merged.fields[f.key] = String(f.value).trim();
    });
    merged.missing = [];
    SCHEMA.getRequirementFields(merged.vertical).forEach(function (f) {
      if (f.required && !merged.fields[f.key]) merged.missing.push(f.key);
    });
    return merged;
  },

  // 统一落地一次抽取结果：更新需求卡 → 判断缺项 → 自动追问
  applyRequirement(merged, silentQuestion) {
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
    if (fu) {
      if (this.data.autoFollow || silentQuestion) this.say('ai', fu.text);
      else this.say('ai', '还差「' + fu.label + '」，点快捷回答或「问下一项」继续，也可以选「这项不限」。');
    } else {
      this.say('ai', '需求齐了：' + summary + '\n点「在地图上找房」，我按这些条件去筛具体房源。');
    }
  },

  askNext() {
    var r = this.data.requirement || { vertical: this.data.vertical, fields: {} };
    var fu = reqEngine.nextFollowUp(r);
    if (!fu) return;
    this.setData({
      askVisible: true,
      pendingKey: fu.key,
      pendingLabel: fu.label,
      followOptions: fu.options || [],
    });
    this.say('ai', fu.text);
  },

  skipField() {
    var key = this.data.pendingKey;
    if (!key) return;
    var r = JSON.parse(JSON.stringify(this.data.requirement || { vertical: this.data.vertical, fields: {}, missing: [] }));
    r.fields[key] = '不限';
    r = this.collectFields(r);
    this.say('me', '这项不限');
    this.applyRequirement(r, true);
  },

  async send() {
    if (this.data.loading) return;
    var text = (this.data.inputText || '').trim();
    if (!text) {
      wx.showToast({ title: '先说一句你的需求', icon: 'none' });
      return;
    }
    this.say('me', text);
    this.setData({ inputText: '', loading: true, error: '' });
    try {
      var prev = this.data.requirement;
      var parsed = await reqEngine.extract(text, this.data.vertical, prev ? prev.fields : null);
      var merged = prev ? reqEngine.merge(prev, parsed) : parsed;
      merged = this.collectFields(merged);
      this.applyRequirement(merged, false);
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '没听明白，换个说法试试' });
    }
  },

  goMap() {
    // 先说清楚需求才进地图：至少要有需求对话产出的、非空的需求字段，避免无差别浏览全部房源。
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

  // 地图页「AI 助手 · 重说需求」回到对话页：清空旧需求与追问，让用户重新说。
  restateNeeds() {
    this.setData({
      requirement: null, summary: '', ready: false, error: '',
      askVisible: false, pendingKey: '', pendingLabel: '', followOptions: [],
      inputText: '',
    });
    this.say('ai', '好的，重新说一次你的需求吧：预算、位置、' + (this.data.vertical === 'property' ? '来源与配套' : '租期与入住时间') + '。');
  },

  goPublish() { wx.navigateTo({ url: '/pages/publish/publish' }); },
  goManage() { wx.navigateTo({ url: '/pages/manage/manage' }); },
  goAdmin() { wx.navigateTo({ url: '/pages/admin/admin' }); },
});
