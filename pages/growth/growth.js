// 邀请与积分
// 普通用户：自己的分享码、邀请进度、积分余额与流水
// 主管理员：全员「分享→打开→登录→发布→留资」漏斗 + 给全体/指定用户加减免积分
// 设计边界：只记录贡献与积分，不做多级分销、不在小程序内分钱；积分消耗规则待定。

const roles = require('../../utils/roles.js');
const video = require('../../utils/video.js');
const growth = require('../../utils/growth.js');

const REASONS = [
  { key: 'event', name: '活动奖励' },
  { key: 'content', name: '内容贡献' },
  { key: 'invite', name: '邀请奖励' },
  { key: 'violation', name: '违规扣减' },
  { key: 'manual', name: '手动调整' },
];
const REASON_NAMES = REASONS.map(function (r) { return r.name; });

function reasonText(key) {
  var hit = REASONS.find(function (r) { return r.key === key; });
  if (hit) return hit.name;
  return key || '手动调整';
}

function two(n) { return n < 10 ? '0' + n : String(n); }

function timeText(v) {
  if (!v) return '';
  var d = new Date(v);
  if (isNaN(d.getTime())) return '';
  return two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
}

function nameOf(p) {
  if (!p) return '用户';
  if (p.display_name && String(p.display_name).trim()) return String(p.display_name).trim();
  return '用户' + String(p.uid || '').slice(-4);
}

Page({
  data: {
    loading: false,
    saving: false,
    error: '',
    success: '',
    isOwner: false,
    shareCode: '',
    points: 0,
    shares: 0,
    invited: 0,
    childLogged: 0,
    childPublished: 0,
    childLeads: 0,
    children: [],
    pointsLog: [],
    // 管理端
    totals: {},
    inviters: [],
    recentPoints: [],
    pointsTop: [],
    scope: 'all',
    scopeText: '全体正常用户',
    memberNames: [],
    memberIndex: 0,
    memberUids: [],
    deltaSign: 1,
    deltaValue: '10',
    reasonNames: REASON_NAMES,
    reasonIndex: 4,
    // 线下海报 / 手动绑定
    posterMaking: false,
    posterPath: '',
    inviteInput: '',
    binding: false,
  },

  onLoad() {
    growth.warmCode().then(() => this.load());
  },

  onShow() { this.refreshCode(); },

  refreshCode() {
    var code = growth.cachedCode();
    if (code) this.setData({ shareCode: code });
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      await video.ensureLogin();
      var p = await roles.getProfile(true);
      var owner = roles.isOwner(p);
      var mine = await growth.myGrowth();
      var children = (mine.children || []).map(function (c) {
        return {
          name: c.name || '用户',
          tail: c.tail || '',
          boundText: timeText(c.boundAt),
          opened: c.opened || 0,
          published: c.published || 0,
          leads: c.leads || 0,
        };
      });
      var logs = (mine.pointsLog || []).map(function (l) {
        return {
          reasonText: reasonText(l.reason) + (l.note ? ' · ' + l.note : ''),
          deltaText: (l.delta > 0 ? '+' : '') + l.delta,
          positive: l.delta > 0,
          atText: timeText(l.at),
        };
      });
      this.setData({
        loading: false,
        isOwner: owner,
        shareCode: mine.shareCode || growth.cachedCode(),
        points: mine.points || 0,
        shares: mine.shares || 0,
        invited: mine.invited || 0,
        childLogged: children.filter(function (c) { return c.opened > 0; }).length,
        childPublished: children.filter(function (c) { return c.published > 0; }).length,
        childLeads: children.filter(function (c) { return c.leads > 0; }).length,
        children: children,
        pointsLog: logs,
      });
      if (mine.shareCode) {
        try { wx.setStorageSync('shareCode', mine.shareCode); } catch (e) {}
      }
      if (owner) await this.loadAdmin();
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '加载失败，请稍后重试' });
    }
  },

  async loadAdmin() {
    try {
      var ov = await growth.adminOverview(100);
      var totals = ov.totals || {};
      var inviters = (ov.inviters || []).map(function (x) {
        return {
          name: x.name || '用户',
          tail: x.tail || '',
          shares: x.shares || 0,
          invited: x.invited || 0,
          logged: x.logged || 0,
          published: x.published || 0,
          leads: x.leads || 0,
          points: x.points || 0,
        };
      });
      var recent = (ov.recentPoints || []).map(function (l) {
        return {
          name: l.name || '用户',
          tail: l.tail || '',
          reasonText: reasonText(l.reason) + (l.note ? ' · ' + l.note : ''),
          deltaText: (l.delta > 0 ? '+' : '') + l.delta,
          positive: l.delta > 0,
          atText: timeText(l.at),
        };
      });
      var top = (ov.pointsTop || []).map(function (x) {
        return { name: x.name || '用户', tail: x.tail || '', balance: x.balance || 0 };
      });
      this.setData({ totals: totals, inviters: inviters, recentPoints: recent, pointsTop: top });
      await this.loadMembers();
    } catch (e) {
      this.setData({ error: (e && e.message) || '管理数据加载失败' });
    }
  },

  async loadMembers() {
    var rows = await roles.listProfiles();
    var names = [];
    var uids = [];
    (rows || []).forEach(function (m) {
      if (m.status === 'disabled') return;
      names.push(nameOf(m) + (m.role === 'owner' ? '（我）' : ''));
      uids.push(m.uid);
    });
    this.setData({ memberNames: names, memberUids: uids });
  },

  setScope(e) {
    var scope = e.currentTarget.dataset.scope;
    if (scope === this.data.scope) return;
    this.setData({
      scope: scope,
      scopeText: scope === 'all' ? '全体正常用户' : '指定用户',
    });
  },

  onMemberChange(e) {
    var idx = Number(e.detail.value) || 0;
    this.setData({
      memberIndex: idx,
      scopeText: this.data.memberNames[idx] || '指定用户',
    });
  },

  setSign(e) {
    this.setData({ deltaSign: Number(e.currentTarget.dataset.sign) === -1 ? -1 : 1 });
  },

  onDeltaInput(e) {
    var v = String(e.detail.value || '').replace(/[^\d]/g, '').slice(0, 6);
    this.setData({ deltaValue: v });
  },

  onReasonChange(e) {
    this.setData({ reasonIndex: Number(e.detail.value) || 0 });
  },

  onNoteInput(e) {
    this.setData({ note: String(e.detail.value || '').slice(0, 100) });
  },

  async copyCode() {
    var code = this.data.shareCode;
    if (!code) { this.setData({ error: '分享码还没生成，请稍后重试' }); return; }
    wx.setClipboardData({ data: code });
  },

  onInviteInput(e) {
    this.setData({ inviteInput: String(e.detail.value || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24) });
  },

  // 好友拿到海报上的邀请码后手动绑定：走服务端 track_referral，首次绑定不可改
  async bindInvite() {
    if (this.data.binding) return;
    var code = (this.data.inviteInput || '').trim();
    if (!code) { wx.showToast({ title: '请先填写邀请码', icon: 'none' }); return; }
    var mine = this.data.shareCode;
    if (mine && code.toUpperCase() === mine.toUpperCase()) {
      wx.showToast({ title: '不能绑定自己的邀请码', icon: 'none' });
      return;
    }
    this.setData({ binding: true, error: '', success: '' });
    try {
      var r = await growth.bindInviteCode(code);
      this.setData({ binding: false, success: r && r.ok ? '绑定成功，对方的邀请关系已记录' : '邀请码无效或已被使用，请核对后重试' });
      if (r && r.ok) this.setData({ inviteInput: '' });
    } catch (e) {
      this.setData({ binding: false, error: (e && e.message) || '绑定失败，请稍后重试' });
    }
  },

  // 生成推广海报：纯本地 canvas，不联网。scene=ref=<邀请码> 写进说明，供将来小程序码服务复用。
  makePoster() {
    var self = this;
    var code = this.data.shareCode;
    if (!code) { wx.showToast({ title: '邀请码生成中，稍后再试', icon: 'none' }); return; }
    if (this.data.posterMaking) return;
    this.setData({ posterMaking: true });
    wx.createSelectorQuery().in(this).select('#posterCanvas').fields({ node: true, size: true }).exec(function (res) {
      var item = res && res[0];
      if (!item || !item.node) {
        self.setData({ posterMaking: false });
        wx.showToast({ title: '海报组件未就绪，请重试', icon: 'none' });
        return;
      }
      try {
        var canvas = item.node;
        var ctx = canvas.getContext('2d');
        var dpr = 2;
        var W = 750, H = 1120;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        ctx.scale(dpr, dpr);
        ctx.fillStyle = '#f3f7ff'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#1769e0'; ctx.fillRect(0, 0, W, 250);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 58px sans-serif'; ctx.fillText('一句话找房', 60, 130);
        ctx.font = '30px sans-serif'; ctx.fillText('本地租房 · 买房 · 房源信息', 60, 195);
        ctx.fillStyle = '#1f2329';
        ctx.font = 'bold 34px sans-serif'; ctx.fillText('我的邀请码', 60, 340);
        ctx.fillStyle = '#1769e0';
        ctx.font = 'bold 92px sans-serif'; ctx.fillText(code, 48, 465);
        ctx.fillStyle = '#4e5359';
        ctx.font = '30px sans-serif';
        ctx.fillText('打开小程序 → 邀请与积分 → 「我有朋友的邀请码」', 60, 575);
        ctx.fillText('填入上面的邀请码，即绑定你为邀请人', 60, 625);
        ctx.fillText('首次绑定后不可更改 · 只记录贡献，不涉及资金', 60, 675);
        ctx.strokeStyle = '#d6e6fb'; ctx.strokeRect(60, 735, 630, 260);
        ctx.fillStyle = '#646a73'; ctx.font = '26px sans-serif';
        ctx.fillText('微信扫码/转发卡片带 ref=' + code, 90, 800);
        ctx.fillText('好友首次进入即绑定，发布与留资都记在邀请人名下', 90, 850);
        ctx.fillText('有疑问联系管理员：' + (require('../../public-config.js').adminPhone || ''), 90, 900);
        ctx.fillStyle = '#9aa0a8'; ctx.font = '22px sans-serif';
        ctx.fillText('scene = ref=' + code + '（小程序码服务可直接复用）', 60, 1060);
        wx.canvasToTempFilePath({
          canvas: canvas,
          success: function (r) { self.setData({ posterPath: r.tempFilePath, posterMaking: false }); },
          fail: function () { self.setData({ posterMaking: false }); wx.showToast({ title: '海报生成失败，请重试', icon: 'none' }); },
        });
      } catch (e) {
        self.setData({ posterMaking: false });
        wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
      }
    });
  },

  savePoster() {
    var path = this.data.posterPath;
    if (!path) return;
    wx.saveImageToPhotosAlbum({
      filePath: path,
      success: function () { wx.showToast({ title: '已保存到相册' }); },
      fail: function (e) {
        var msg = (e && e.errMsg) || '';
        if (msg.indexOf('cancel') >= 0) return;
        wx.showToast({ title: '请在设置里允许保存到相册', icon: 'none' });
      },
    });
  },

  // 说明分享是怎么带归因的，避免用户以为随便转发就能统计
  shareHint() {
    wx.showModal({
      title: '分享归因怎么算',
      content: '好友通过你转发的卡片或小程序码首次进入，会绑定你为邀请人，之后不再改变。\n\n在微信里复制小程序路径发给别人，微信不会带上你的分享码，统计不到；请用页面上的「分享给好友」或右上角转发。',
      showCancel: false,
      confirmText: '知道了',
    });
  },

  async submitPoints() {
    if (!this.data.isOwner) return;
    var value = Number(this.data.deltaValue || 0);
    if (!value) { this.setData({ error: '请填写积分数量' }); return; }
    var delta = value * (this.data.deltaSign === -1 ? -1 : 1);
    var scope = this.data.scope;
    var uids = [];
    if (scope === 'pick') {
      var uid = this.data.memberUids[this.data.memberIndex];
      if (!uid) { this.setData({ error: '请先选择用户' }); return; }
      uids = [uid];
    }
    var who = scope === 'all' ? '全体正常用户' : (this.data.memberNames[this.data.memberIndex] || '指定用户');
    var reason = REASONS[this.data.reasonIndex] || REASONS[4];
    var self = this;
    var content = '将给「' + who + '」' + (delta > 0 ? '加 ' : '扣 ') + Math.abs(delta) + ' 积分。\n原因：' + reason.name + (this.data.note ? '（' + this.data.note + '）' : '') + '\n\n每次变动都会留痕，确认执行？';
    wx.showModal({
      title: '确认积分变动',
      content: content,
      success: async function (res) {
        if (!res.confirm) return;
        self.setData({ saving: true, error: '', success: '' });
        try {
          var r = await growth.adjustPoints({
            uids: uids,
            delta: delta,
            reason: reason.key,
            note: self.data.note || '',
          });
          self.setData({
            saving: false,
            success: '已' + (delta > 0 ? '加' : '扣') + ' ' + Math.abs(delta) + ' 积分，覆盖 ' + ((r && r.count) || 0) + ' 个用户。',
          });
          await self.load();
        } catch (e) {
          self.setData({ saving: false, error: (e && e.message) || '积分调整失败' });
        }
      },
    });
  },

  // 分享卡片必须同步返回，路径里的 ref 用本地缓存的分享码
  onShareAppMessage() {
    var path = growth.withRef('/pages/index/index');
    growth.recordShare('message', path);
    return {
      title: '本地找房：一句话说需求，直接看能租能买的房子',
      path: path,
    };
  },

  onShareTimeline() {
    var code = growth.cachedCode();
    var query = code ? 'ref=' + code : '';
    growth.recordShare('timeline', '/pages/index/index' + (query ? '?' + query : ''));
    return {
      title: '本地找房：一句话说需求，直接看房',
      query: query,
    };
  },
});
