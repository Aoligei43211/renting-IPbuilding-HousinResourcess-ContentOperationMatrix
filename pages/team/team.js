const roles = require('../../utils/roles.js');
const cities = require('../../data/cities.js');
const SCHEMA = require('../../data/listing-schema.js');

const ROLE_OPTIONS = [
  { key: 'city_admin', name: '城市管理员' },
  { key: 'landlord', name: '房东 / 经纪人' },
  { key: 'consumer', name: '普通客户' },
];
const ROLE_KEYS = ROLE_OPTIONS.map(function (r) { return r.key; });

Page({
  data: {
    loading: false,
    error: '',
    success: '',
    isAdmin: false,
    isOwner: false,
    roleText: '',
    scopeText: '',
    cityOptions: [],
    roleOptions: ROLE_OPTIONS,
    roleNames: ROLE_OPTIONS.map(function (r) { return r.name; }),
    roleKeys: ROLE_KEYS,
    roleIndex: 1,
    maxUses: '1',
    note: '',
    lastCode: '',
    members: [],
    invites: [],
  },

  onLoad() { this.load(); },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      var p = await roles.getProfile(true);
      if (!roles.isAdmin(p)) {
        this.setData({ loading: false, isAdmin: false, error: '只有主管理员或城市管理员可以进入团队权限页。' });
        return;
      }
      var names = roles.scopeNames(p);
      var all = cities.listCities().map(function (c) { return c.name; });
      var allowed = roles.isOwner(p) ? all : names;
      this.setData({
        loading: false,
        isAdmin: true,
        isOwner: roles.isOwner(p),
        roleText: roles.roleName(p),
        scopeText: roles.scopeText(p),
        cityOptions: allowed.map(function (n) { return { name: n, checked: false }; }),
      });
      await this.loadMembers();
      await this.loadInvites();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '加载失败' });
    }
  },

  async loadMembers() {
    var p = await roles.getProfile();
    var allowed = roles.scopeNames(p);
    var rows = await roles.listProfiles();
    var self = this;
    var members = rows.filter(function (m) {
      if (roles.isOwner(p)) return true;
      if (m.uid === p.uid) return true;
      return (m.city_keys || []).some(function (c) { return allowed.indexOf(c) >= 0; });
    }).map(function (m) {
      var opt = ROLE_OPTIONS.find(function (o) { return o.key === m.role; });
      return {
        uid: m.uid,
        name: m.display_name || (m.uid ? m.uid.slice(0, 8) + '…' : '未命名'),
        role: m.role,
        roleIndex: Math.max(0, ROLE_KEYS.indexOf(m.role)),
        roleName: roles.roleName(m),
        cityText: (m.city_keys && m.city_keys.length) ? m.city_keys.join('、') : (m.role === 'owner' ? '全国' : '未分配'),
        status: m.status || 'active',
        statusName: m.status === 'disabled' ? '已停用' : '正常',
        cityKeys: m.city_keys || [],
      };
    });
    self.setData({ members: members });
  },

  async loadInvites() {
    var rows = await roles.listInvites();
    var invites = rows.map(function (i) {
      var opt = ROLE_OPTIONS.find(function (o) { return o.key === i.role; });
      return {
        code: i.code,
        roleName: opt ? opt.name : (i.role === 'owner' ? '主管理员' : i.role),
        cityText: (i.city_keys && i.city_keys.length) ? i.city_keys.join('、') : '不限',
        usage: (i.used_count || 0) + '/' + (i.max_uses || 1),
        statusName: i.status === 'active' ? '有效' : '已停用',
        note: i.note || '',
      };
    });
    this.setData({ invites: invites });
  },

  onRole(e) { this.setData({ roleIndex: Number(e.detail.value) }); },
  onMaxUses(e) { this.setData({ maxUses: e.detail.value }); },
  onNote(e) { this.setData({ note: e.detail.value }); },

  toggleCity(e) {
    var name = e.currentTarget.dataset.name;
    var list = this.data.cityOptions.map(function (c) {
      return c.name === name ? { name: c.name, checked: !c.checked } : c;
    });
    this.setData({ cityOptions: list });
  },

  async createCode() {
    this.setData({ loading: true, error: '', success: '' });
    try {
      var citiesSelected = this.data.cityOptions.filter(function (c) { return c.checked; }).map(function (c) { return c.name; });
      var r = await roles.createInvite({
        role: this.data.roleKeys[this.data.roleIndex],
        cityKeys: citiesSelected,
        maxUses: Number(this.data.maxUses) || 1,
        note: this.data.note,
        days: 30,
      });
      this.setData({ loading: false, lastCode: r.code, success: '邀请码已生成，30 天内有效，请复制发给对应城市的管理员或房东。' });
      await this.loadInvites();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '生成失败' });
    }
  },

  copyCode(e) {
    var code = e.currentTarget.dataset.code || this.data.lastCode;
    if (!code) return;
    wx.setClipboardData({ data: code, success: function () { wx.showToast({ title: '邀请码已复制', icon: 'success' }); } });
  },

  async onMemberRole(e) {
    if (!this.data.isOwner) return;
    var uid = e.currentTarget.dataset.uid;
    var idx = Number(e.detail.value);
    var m = this.data.members.find(function (x) { return x.uid === uid; });
    if (!m || !ROLE_KEYS[idx]) return;
    this.setData({ loading: true, error: '' });
    try {
      await roles.setUserRole(uid, ROLE_KEYS[idx], m.cityKeys);
      this.setData({ loading: false, success: '角色已更新' });
      await this.loadMembers();
    } catch (err) {
      this.setData({ loading: false, error: (err && err.message) || '更新失败' });
    }
  },

  toggleMemberStatus(e) {
    if (!this.data.isOwner) return;
    var uid = e.currentTarget.dataset.uid;
    var to = e.currentTarget.dataset.to;
    var self = this;
    wx.showModal({
      title: to === 'disabled' ? '停用账号' : '恢复账号',
      content: to === 'disabled' ? '停用后该账号立即失去管理权限，确认？' : '确认恢复该账号？',
      success: async function (r) {
        if (!r.confirm) return;
        try {
          await roles.setUserStatus(uid, to);
          self.setData({ success: '账号状态已更新' });
          await self.loadMembers();
        } catch (err) {
          self.setData({ error: (err && err.message) || '更新失败' });
        }
      },
    });
  },

  transferOwner(e) {
    if (!this.data.isOwner) return;
    var uid = e.currentTarget.dataset.uid;
    var name = e.currentTarget.dataset.name || '';
    var self = this;
    wx.showModal({
      title: '转让主管理员',
      content: '确认把主管理员转让给【' + name + '】？转让后你将变为房东账号，需重新登录生效。此操作不可自行撤销。',
      success: async function (r) {
        if (!r.confirm) return;
        try {
          await roles.transferOwner(uid);
          self.setData({ success: '已转让，当前账号权限已变更' });
          roles.resetCache();
          await self.load();
        } catch (err) {
          self.setData({ error: (err && err.message) || '转让失败' });
        }
      },
    });
  },

  goAdmin() { wx.navigateBack({ delta: 1 }); },
});
