const runtimeMode = require('../../utils/runtime-mode.js');
// 线上/体验版/审核=提审降级版；本地带口令的开发版=完整版（见 utils/runtime-mode.js）
// 用 let 并在 onShow 重算：后台长按解锁后跳转进来也要立即生效。
let REVIEW_MODE = runtimeMode.isReviewMode();
const distill = require('../../utils/distill.js');
const localCopy = require('../../utils/local-copy.js');
const usage = require('../../utils/usage.js');
const video = require('../../utils/video.js');
const compliance = require('../../utils/compliance.js');
const copyAudit = require('../../utils/copy-audit.js');
const scriptPack = require('../../utils/script-pack.js');
const attribution = require('../../utils/attribution.js');
const leadsUtil = require('../../utils/leads.js');
const ipTopics = require('../../data/ip-topics.js');

// 每方向 100 条选题（data/ip-topics.js）：纯本地展开，点一条直接带入四维组合。
// 只有租房赛道有素材，买房沿用框架但不铺选题库。
function buildLibrary(dirKey, vertical, hookName) {
  if (vertical !== 'rental') return [];
  return ipTopics.topicsOf(dirKey).map(function (t) {
    return {
      id: t.id, theme: t.theme, axis: t.axis,
      dir: t.dir, boom: t.boom, boomName: hookName[t.boom] || '',
    };
  });
}

function hookNames(list) {
  const map = {};
  (list || []).forEach(function (h) { map[h.key] = h.name; });
  return map;
}

// 赛道展示文案：切换时统一更新 hero/占位符/按钮文案
const VERTICAL_UI = {
  rental: {
    eyebrow: 'RENTAL · IP GROWTH SYSTEM',
    title: '租房IP增长作战台',
    subtitle: '本地模板素材生成 · 合规扫描 · 客户咨询入口',
    field: '租房',
    placeholderTopic: '例如：毕业季第一次租房怎么避坑',
    placeholderDistill: '例如：押一付一、地铁房，留空则自动匹配',
    placeholderSubtopic: '具体切入点（可选，如：租房贷套路）',
    distillButton: '蒸馏骨架并翻拍租房文案',
    videoNotice: '把视频字幕或画面描述贴进来，本地按模板翻拍成租房文案；自动读画面仅在非提审版可用。',
    footer: '租房文案素材工作台 · 本地模板生成',
  },
  property: {
    eyebrow: 'PROPERTY · IP GROWTH SYSTEM',
    title: '房产买卖IP增长作战台',
    subtitle: '买房卖房文案素材 · 本地模板生成 · 客户咨询入口',
    field: '房产买卖',
    placeholderTopic: '例如：首次买房怎么避开烂尾楼',
    placeholderDistill: '例如：定金陷阱、学区房，留空则自动匹配',
    placeholderSubtopic: '具体切入点（可选，如：二手房砍价）',
    distillButton: '蒸馏骨架并翻拍房产文案',
    videoNotice: '把视频字幕或画面描述贴进来，本地按模板翻拍成房产文案；自动读画面仅在非提审版可用。',
    footer: '房产买卖文案素材台 · 本地模板生成',
  },
};

Page({
  data: {
    vertical: 'rental',
    ui: VERTICAL_UI.rental,
    tab: 'topic',
    // 生成引擎：local = 零算力（本地模板，断网可用、不耗 token）；cloud = 云端大模型增强
    engine: 'local',
    reviewMode: REVIEW_MODE,
    engineHint: '零算力模式：本地素材库拼装，不联网、不消耗 token，点击即刻出稿',
    loading: false,
    loadingText: '',
    error: '',
    notice: '',

    platforms: [],
    skeletons: [],
    hotTopics: [],
    selectedHot: [],
    customHot: '',

    topic: '',
    topicStyle: '',
    sourceText: '',
    distillTopic: '',

    // 视频蒸馏：三种模式 file / link / manual
    videoMode: 'file',
    videoPath: '',
    videoThumb: '',
    videoName: '',
    videoLink: '',
    subtitle: '',          // 手动兜底的字幕
    sceneDesc: '',         // 手动兜底的画面描述
    loggedIn: false,

    results: [],
    skeletonSummary: '',
    hasResult: false,
    lastAction: '',
    usageLine: '',

    // IP矩阵（增长作战系统）
    ipDirections: [],
    ipHooks: [],
    ipTopicList: [],
    ipLibFull: false,
    ipPickedId: '',
    ipModels: [],
    ipTopics: [],
    ipDirectionKey: 'story',
    ipDirectionDesc: '',
    ipModelKey: 'story',
    ipHookKey: 'cost',
    ipTopicKey: 'share-avoid',
    ipSubtopic: '',
    ipCount: 5,
    ipExtra: '',
    growthPlan: null,
    showPlan: false,
  },

  onShow() {
    // 后台可能刚刚长按解锁；每次显示页面都重新判定，保证 tab/引擎即时生效
    REVIEW_MODE = runtimeMode.isReviewMode();
    this.setData({ reviewMode: REVIEW_MODE });
  },

  async onLoad() {
    // 短视频文案生成仅主管理员可见可用（2026-11-26 收紧，城市管理员也不放行）
    try {
      const roles = require('../../utils/roles.js');
      var p = await roles.getProfile(true);
      if (!roles.isOwner(p)) {
        wx.showToast({ title: '仅主管理员可进入文案工作台', icon: 'none' });
        setTimeout(function () { wx.navigateBack({ fail: function () { wx.redirectTo({ url: '/pages/index/index' }); } }); }, 800);
        return;
      }
    } catch (e) {
      wx.showToast({ title: '身份校验失败，请在后台进入', icon: 'none' });
      return;
    }
    this.loadVerticalData('rental');
    this.checkLogin();
    // 记住上次选择：默认零算力，用户主动切过云端才记住云端
    try {
      const saved = wx.getStorageSync('studioEngine');
      if (saved === 'local' || saved === 'cloud') this.switchEngine({ currentTarget: { dataset: { engine: saved } } }, true);
    } catch (e) {}
  },

  // 按赛道加载选题库/热点/平台，并重置选择态
  loadVerticalData(vertical) {
    const platforms = distill.getPlatformList(vertical).map((p) => ({ ...p, checked: true }));
    const skeletons = distill.getSkeletonTypes(vertical);
    const fw = distill.getIPFramework(vertical);
    this.setData({
      vertical: vertical,
      ui: VERTICAL_UI[vertical],
      footerText: VERTICAL_UI[vertical].title + ' · ' + (this.data.engine === 'cloud' && !REVIEW_MODE ? '云端增强生成' : '本地模板生成'),
      platforms,
      skeletons,
      topicStyle: skeletons[0] || '',
      hotTopics: distill.getHotTopics([], vertical),
      selectedHot: [],
      ipDirections: fw.directions,
      ipDirectionDesc: fw.directions[0].purpose + ' · ' + fw.directions[0].desc,
      ipHooks: fw.hooks,
      ipModels: fw.models,
      ipTopics: fw.topics,
      ipTopicList: buildLibrary('story', vertical, hookNames(fw.hooks)),
      ipLibFull: false,
      ipDirectionKey: 'story',
      ipModelKey: 'story',
      ipHookKey: 'cost',
      ipTopicKey: fw.topics[0] ? fw.topics[0].key : '',
      ipSubtopic: '',
      growthPlan: null,
      showPlan: false,
      error: '',
      notice: '',
      hasResult: false,
      results: [],
      skeletonSummary: '',
    });
  },

  // 顶部赛道切换
  switchVertical(event) {
    const v = event.currentTarget.dataset.vertical;
    if (!v || v === this.data.vertical) return;
    this.loadVerticalData(v);
    wx.showToast({ title: '已切换到' + (v === 'property' ? '房产买卖' : '租房') + '赛道', icon: 'success' });
  },

  // 生成引擎切换：零算力（本地）/ 云端增强
  switchEngine(event, silent) {
    // 提审版禁止切云端：即使有人从缓存或别的入口注入，也强制本地
    const wantCloud = event && event.currentTarget && event.currentTarget.dataset.engine === 'cloud';
    const key = REVIEW_MODE || !wantCloud ? 'local' : 'cloud';
    const local = key === 'local';
    const ui = VERTICAL_UI[this.data.vertical] || VERTICAL_UI.rental;
    this.setData({
      engine: key,
      engineHint: local
        ? '零算力模式：本地素材库拼装，不联网、不消耗 token，点击即刻出稿'
        : '云端增强：调用大模型，句子更活、理解更细，按量消耗 token',
      footerText: ui.title + ' · ' + (local ? '本地模板生成' : '云端增强生成'),
    });
    if (silent) return;
    try { wx.setStorageSync('studioEngine', key); } catch (e) {}
    wx.showToast({ title: local ? '已切换零算力模式' : '已切换云端增强', icon: 'none' });
  },

  async checkLogin() {
    // 只读当前会话，不主动弹登录
    try {
      const { cloud } = require('../../utils/cloud.js');
      const s = await cloud.auth.getSession();
      this.setData({ loggedIn: !!(s && s.data) });
    } catch (e) {
      this.setData({ loggedIn: false });
    }
  },

  switchTab(event) {
    this.setData({
      tab: event.currentTarget.dataset.tab,
      error: '',
      hasResult: false,
      results: [],
      skeletonSummary: '',
      notice: '',
    });
  },

  goLeads() {
    wx.navigateTo({ url: '/pages/leads/leads' });
  },

  switchVideoMode(event) {
    this.setData({
      videoMode: event.currentTarget.dataset.mode,
      error: '',
      hasResult: false,
      results: [],
      skeletonSummary: '',
      notice: '',
    });
  },

  togglePlatform(event) {
    const key = event.currentTarget.dataset.key;
    const platforms = this.data.platforms.map((p) =>
      p.key === key ? { ...p, checked: !p.checked } : p
    );
    this.setData({ platforms });
  },

  onTopicStyle(event) {
    this.setData({ topicStyle: event.currentTarget.dataset.skeleton });
  },

  onInput(event) {
    const field = event.currentTarget.dataset.field;
    this.setData({ [field]: event.detail.value });
  },

  toggleHot(event) {
    const name = event.currentTarget.dataset.name;
    let selected = this.data.selectedHot.slice();
    if (selected.indexOf(name) >= 0) {
      selected = selected.filter((x) => x !== name);
    } else {
      selected.push(name);
    }
    this.setData({ selectedHot: selected });
  },

  addCustomHot() {
    const custom = (this.data.customHot || '').trim();
    if (!custom) return;
    const hotTopics = distill.getHotTopics([custom], this.data.vertical);
    this.setData({
      hotTopics,
      customHot: '',
      selectedHot: this.data.selectedHot.concat([custom]),
    });
  },

  selectedPlatformKeys() {
    const keys = this.data.platforms.filter((p) => p.checked).map((p) => p.key);
    return keys.length ? keys : ['xhs', 'douyin', 'sph', 'kuaishou'];
  },

  beginLoading(text) {
    this.setData({ loading: true, loadingText: text || 'AI 正在生成…', error: '', hasResult: false, usageLine: '' });
  },

  isLocal() {
    // 提审版永远走本地，杜绝任何云端 LLM 调用（包括缓存里残留的 cloud）
    return REVIEW_MODE || this.data.engine !== 'cloud';
  },

  // 用量自测：零算力固定 0；云端优先用网关返回的真实 usage，缺失时标记为估算
  usageLineOf(local) {
    if (local) return '零算力：本次 0 token（不联网，可断网生成）';
    try {
      return usage.describe() || '云端未返回用量明细，可在控制台查看本次消耗';
    } catch (e) {
      return '';
    }
  },

  // 零算力是同步计算，给一点延时让"生成中"状态能被看见
  tickLocal() {
    return new Promise(function (resolve) { setTimeout(resolve, 150); });
  },

  // 生成后统一：确定性合规扫描 + 落生成记录 + 分配归因码
  processResults(results, meta) {
    var v = this.data.vertical;
    var m = meta || {};
    return (results || []).map(function (r) {
      // 四平台自动审核：先按平台规则改写，改写后仍不过才用合规兜底话术。
      // 用户看到的、落库的、复制走的都是审核后的版本，违规原文不落地。
      var audit = copyAudit.fixOrFallback(r.text, {
        platform: r.platformKey,
        vertical: v,
        maxChars: r.maxChars,
      });
      var blocked = !audit.passed;
      var finalText = audit.text;
      // 与 H5 同一套脚本包 + 发布体检：标题按平台展示字数、话题按平台数量、时长按口播字数换算。
      // 小程序里只展示「主推标题 / 话题 / 体检结论」，完整脚本包在 H5 文案台导出。
      var pack = null;
      try {
        pack = scriptPack.build({
          text: finalText,
          topic: m.topic || '',
          vertical: v,
          platformKey: r.platformKey,
          modelKey: m.model || '',
          goalKey: 'lead',
        });
      } catch (e) { pack = null; }
      var pub = (pack && pack.publish) || null;
      var issues = pub ? (pub.items || []).filter(function (x) { return x.level !== 'pass'; }) : [];
      var packCopy = '';
      if (pack) {
        packCopy = ['【平台】' + pack.meta.platformName,
          '【主推标题】' + pub.title,
          '【话题】' + (pub.tags || []).join(' '),
          '【正文】' + pack.text,
          '【分镜】'].concat((pack.shots || []).map(function (s) {
          return s.t + ' ' + s.size + '：' + s.frame;
        })).concat(['【发布体检】' + (pub.ready ? '可发' : '需改') + ' ' + pub.score + '/100']).join('\n');
      }
      var tk = attribution.makeTrackCode();
      attribution.saveGeneration({
        trackCode: tk,
        vertical: v,
        platform: r.platformName || '',
        mode: m.mode || '',
        topic: m.topic || '',
        direction: m.direction || '',
        hook: m.hook || '',
        model: m.model || '',
        copyText: finalText,
        complianceOverride: audit.changed || audit.fallback
          ? JSON.stringify({
            v: audit.version,
            changed: audit.changed,
            fallback: audit.fallback,
            changes: audit.changes.map(function (c) { return { label: c.label, count: c.count }; }),
          })
          : '',
      }).catch(function () {});
      return {
        platformKey: r.platformKey,
        platformName: r.platformName,
        text: finalText,
        compliancePassed: audit.passed,
        complianceBlocked: blocked,
        complianceChanged: audit.changed,
        complianceFallback: audit.fallback,
        complianceLabel: audit.fallback
          ? '原文未过审，已替换为合规兜底话术'
          : (audit.changed
            ? '已按' + audit.platformName + '规则自动改写 ' + audit.changeCount + ' 处并通过'
            : audit.platformName + '规则审核通过'),
        complianceSummary: audit.summary,
        packTitle: pub ? pub.title : '',
        packTags: pub ? (pub.tags || []).join(' ') : '',
        packMeta: pack ? (pack.meta.duration + ' · ' + pack.meta.chars + ' 字') : '',
        packCopy: packCopy,
        publishReady: pub ? pub.ready : false,
        publishScore: pub ? pub.score : 0,
        publishLabel: pub
          ? (pub.ready
            ? '发布体检通过 ' + pub.score + '/100（' + pack.meta.platformName + '规格）'
            : '发布体检需改 ' + pub.score + '/100：' + ((issues[0] && issues[0].label) || '见下方'))
          : '',
        publishIssues: issues.slice(0, 3).map(function (x) {
          return x.label + '：' + x.value + (x.msg ? '（' + x.msg + '）' : '');
        }),
        trackCode: tk,
      };
    });
  },

  copyLeadEntry(e) {
    var tk = e.currentTarget.dataset.tk;
    var self = this;
    leadsUtil.getMyCode().then(function (code) {
      if (!code) { wx.showToast({ title: '请先微信登录', icon: 'none' }); return; }
      var path = leadsUtil.buildLeadPath(code, '短视频文案', { trackCode: tk, vertical: self.data.vertical });
      wx.setClipboardData({ data: path, success: function () { wx.showToast({ title: '留资入口已复制', icon: 'success' }); } });
    }).catch(function () { wx.showToast({ title: '生成入口失败', icon: 'none' }); });
  },

  goAttribution() { wx.navigateTo({ url: '/pages/leads/leads?tab=attribution' }); },

  showError(err) {
    const msg = err && err.message ? err.message : String(err || '生成失败，请重试');
    this.setData({ error: msg, loading: false, notice: '' });
  },

  // 选择本地视频
  async chooseVideo() {
    try {
      const v = await video.chooseVideo();
      this.setData({
        videoPath: v.path,
        videoThumb: v.thumb,
        videoName: (v.path || '').split('/').pop() || '已选择视频',
        error: '',
      });
      wx.showToast({ title: '视频已选择', icon: 'success' });
    } catch (e) {
      if (e && e.cancelled) return;
      this.showError(e);
    }
  },

  // 微信一键登录（用户主动点击）
  async doLogin() {
    this.beginLoading('正在微信登录…');
    try {
      await video.ensureLogin();
      this.setData({ loggedIn: true, loading: false, notice: '登录成功，可以使用视频自动解析了' });
    } catch (err) {
      this.showError(err);
    }
  },

  // ===== IP矩阵：四维框架选择 =====
  selectIP(event) {
    const field = event.currentTarget.dataset.field;
    const key = event.currentTarget.dataset.key;
    this.setData({ [field]: key });
  },

  // 切到某方向时，自动推荐匹配的创作模型
  selectIPDirection(event) {
    const key = event.currentTarget.dataset.key;
    const modelMap = { story: 'story', process: 'process', product: 'product', knowledge: 'knowledge', fun: 'fun', warmth: 'warmth' };
    const dir = this.data.ipDirections.find((d) => d.key === key);
    this.setData({
      ipDirectionKey: key,
      ipModelKey: modelMap[key] || 'story',
      ipDirectionDesc: dir ? dir.purpose + ' · ' + dir.desc : '',
      ipTopicList: buildLibrary(key, this.data.vertical, hookNames(this.data.ipHooks)),
      ipLibFull: false,
    });
  },

  // 点选题库里的一条：方向、钩子、细分一起带入，并且**就地出稿**。
  // 之前只带入不生成，用户还要自己滚回去点按钮，等于白点一下。
  async pickLibraryTopic(event) {
    const i = Number(event.currentTarget.dataset.i);
    const t = this.data.ipTopicList[i];
    if (!t) return;
    this.setData({
      ipDirectionKey: t.dir,
      ipHookKey: t.boom,
      ipSubtopic: t.theme + '｜' + t.axis,
      ipPickedId: t.id,
    });
    await this.generateIP();
    // 结果在页面下方：生成完直接滚过去，不用用户找
    try {
      wx.pageScrollTo({ selector: '#resultHead', duration: 300 });
    } catch (e) {
      wx.pageScrollTo({ scrollTop: 9999, duration: 300 });
    }
  },

  toggleLibFull() {
    this.setData({ ipLibFull: !this.data.ipLibFull });
  },

  applyCombo(event) {
    const d = event.currentTarget.dataset;
    this.setData({
      ipDirectionKey: d.field,
      ipHookKey: d.hook,
      ipTopicKey: d.topic,
      ipSubtopic: '',
    });
    wx.showToast({ title: '已带入选题组合', icon: 'success' });
  },

  toggleGrowthPlan() {
    if (this.data.growthPlan) {
      this.setData({ showPlan: !this.data.showPlan });
      return;
    }
    this.setData({ growthPlan: distill.getGrowthPlan(this.data.vertical), showPlan: true });
  },

  // 框架化批量生成
  async generateIP() {
    const local = this.isLocal();
    this.setData({ lastAction: 'ip' });
    this.beginLoading(local ? '本地零算力拼装中…' : 'AI 按IP框架批量生成中…');
    try {
      const params = {
        vertical: this.data.vertical,
        directionKey: this.data.ipDirectionKey,
        modelKey: this.data.ipModelKey,
        hookKey: this.data.ipHookKey,
        topicKey: this.data.ipTopicKey,
        subtopic: this.data.ipSubtopic,
        count: this.data.ipCount,
        extra: this.data.ipExtra,
      };
      let batch;
      if (local) {
        await this.tickLocal();
        batch = localCopy.generateFrameworkBatch(params);
      } else {
        batch = await distill.generateFrameworkBatch(params);
      }
      const results = this.processResults(batch.map((b) => ({
        platformKey: 'ip-' + b.index,
        platformName: b.subtopic,
        text: b.text,
      })), { mode: 'framework' + (local ? '-local' : ''), topic: this.data.ipSubtopic, direction: this.data.ipDirectionKey, hook: this.data.ipHookKey, model: this.data.ipModelKey });
      this.setData({ results, hasResult: true, loading: false, skeletonSummary: '', usageLine: this.usageLineOf(local) });
    } catch (err) {
      this.showError(err);
    }
  },

  async generateTopic() {
    if (!this.data.topic.trim()) {
      this.setData({ error: '请先输入选题' });
      return;
    }
    const local = this.isLocal();
    this.setData({ lastAction: 'topic' });
    this.beginLoading(local ? '本地零算力拼装中…' : 'AI 结合热点生成四平台文案…');
    try {
      const params = {
        vertical: this.data.vertical,
        topic: this.data.topic,
        platformKeys: this.selectedPlatformKeys(),
        hotKeywords: this.data.selectedHot,
        style: this.data.topicStyle,
      };
      let results0;
      if (local) {
        await this.tickLocal();
        results0 = localCopy.generateFromTopic(params);
      } else {
        results0 = await distill.generateFromTopic(params);
      }
      const results = this.processResults(results0, { mode: 'topic' + (local ? '-local' : ''), topic: this.data.topic });
      this.setData({ results, hasResult: true, loading: false, skeletonSummary: '', usageLine: this.usageLineOf(local) });
    } catch (err) {
      this.showError(err);
    }
  },

  async distillText() {
    if (!this.data.sourceText.trim()) {
      this.setData({ error: '请粘贴爆款文案' });
      return;
    }
    const local = this.isLocal();
    this.setData({ lastAction: 'text' });
    this.beginLoading(local ? '本地拆解骨架并翻拍…' : '正在蒸馏爆款骨架并翻拍…');
    try {
      const params = {
        vertical: this.data.vertical,
        sourceText: this.data.sourceText,
        topic: this.data.distillTopic,
        platformKeys: this.selectedPlatformKeys(),
      };
      let res;
      if (local) {
        await this.tickLocal();
        res = localCopy.distillFromText(params);
      } else {
        res = await distill.distillFromText(params);
      }
      this.setData({
        results: this.processResults(res.results, { mode: 'distill' + (local ? '-local' : ''), topic: this.data.distillTopic }),
        skeletonSummary: res.skeleton,
        hasResult: true,
        loading: false,
        usageLine: this.usageLineOf(local),
      });
    } catch (err) {
      this.showError(err);
    }
  },

  // 视频蒸馏统一入口：自动解析（file/link）或手动兜底（manual）
  async distillVideo() {
    const mode = this.data.videoMode;
    const local = this.isLocal();
    this.setData({ lastAction: 'video' });

    if (mode === 'manual') {
      if (!this.data.sceneDesc.trim() && !this.data.subtitle.trim()) {
        this.setData({ error: '请描述视频画面或填写字幕文案' });
        return;
      }
      this.beginLoading(local ? '本地拆解视频文案并翻拍…' : 'AI 正在理解视频并蒸馏翻拍…');
      try {
        const params = {
          vertical: this.data.vertical,
          sceneDesc: this.data.sceneDesc,
          subtitle: this.data.subtitle,
          topic: this.data.distillTopic,
          platformKeys: this.selectedPlatformKeys(),
        };
        let res;
        if (local) {
          await this.tickLocal();
          res = localCopy.distillFromVideo(params);
        } else {
          res = await distill.distillFromVideo(params);
        }
        this.setData({ results: this.processResults(res.results, { mode: 'video' + (local ? '-local' : ''), topic: this.data.distillTopic }), skeletonSummary: res.skeleton, hasResult: true, loading: false, usageLine: this.usageLineOf(local) });
      } catch (err) {
        this.showError(err);
      }
      return;
    }

    // 自动解析需要视觉模型，零算力模式不提供
    if (local) {
      this.setData({
        loading: false,
        error: '零算力模式不解析视频画面。请改用「手动描述」，把画面和字幕贴进来；或在顶部切到「云端增强」再上传视频。',
      });
      return;
    }

    if (mode === 'file' && !this.data.videoPath) {
      this.setData({ error: '请先选择一个视频文件' });
      return;
    }
    if (mode === 'link' && !this.data.videoLink.trim()) {
      this.setData({ error: '请填写视频直链' });
      return;
    }

    this.beginLoading('准备解析视频…');
    let cloudPaths = [];
    try {
      const parsed = await video.parseVideo(
        {
          mode: mode,
          videoPath: this.data.videoPath,
          videoThumb: this.data.videoThumb,
          videoLink: this.data.videoLink,
        },
        (text) => this.setData({ notice: text })
      );
      cloudPaths = parsed.cloudPaths || [];
      const res = await distill.distillFromFrames({
        vertical: this.data.vertical,
        imageUrls: parsed.imageUrls,
        subtitle: this.data.subtitle,
        topic: this.data.distillTopic,
        platformKeys: this.selectedPlatformKeys(),
      });
      this.setData({
        results: this.processResults(res.results, { mode: 'distill', topic: this.data.distillTopic }),
        skeletonSummary: res.skeleton,
        hasResult: true,
        usageLine: this.usageLineOf(false),
        loading: false,
        notice: '已从视频的 ' + parsed.frameCount + ' 帧画面完成解析与翻拍',
        loggedIn: true,
      });
      // 清理云端临时帧，节省存储
      video.cleanupFrames(cloudPaths);
    } catch (err) {
      this.setData({ loading: false });
      if (cloudPaths.length) video.cleanupFrames(cloudPaths);
      this.showError(err);
    }
  },

  // 零算力的一大好处：不满意就换一批，不花一分钱
  regenerate() {
    const a = this.data.lastAction;
    if (a === 'ip') this.generateIP();
    else if (a === 'topic') this.generateTopic();
    else if (a === 'text') this.distillText();
    else if (a === 'video') this.distillVideo();
  },

  // 文案 → 视频：一个入口走到底，把这条文案直接带进视频页（不再从后台另找入口）
  toVideo(event) {
    const text = String(event.currentTarget.dataset.text || '').slice(0, 6000);
    if (!text) { this.setData({ error: '这条文案为空，先重新生成' }); return; }
    wx.navigateTo({ url: '/pages/video/video?from=studio&text=' + encodeURIComponent(text) });
  },

  copyText(event) {
    const text = event.currentTarget.dataset.text;
    if (!text) return;
    wx.setClipboardData({
      data: text,
      success() {
        wx.showToast({ title: '已复制', icon: 'success' });
      },
    });
  },

  clearResult() {
    this.setData({ results: [], skeletonSummary: '', hasResult: false, error: '', notice: '' });
  },
});
