// 视频工作台：文案 → 短视频（四种生成方式 × 三种形象来源）
const produce = require('../../utils/video-produce.js');

const TYPES = [
  { key: 'script', name: '分镜脚本', desc: '拆镜头 + 字幕时间轴，零成本' },
  { key: 'cover', name: '短视频封面', desc: '竖版封面，自动加 AI 标识' },
  { key: 'talking', name: '单人口播', desc: '公模/照片/复刻数字人' },
  { key: 'drama', name: '多角色剧情', desc: '多角色分镜 + 情景演绎标注' },
];
const AVATARS = [
  { key: 'public', name: '平台公模', desc: '无肖像风险，推荐先用' },
  { key: 'photo', name: '真人照片', desc: '需肖像授权' },
  { key: 'clone', name: '形象+声音复刻', desc: '需书面授权' },
];
const PROVIDER_NAMES = {
  free: '零成本分镜骨架',
  lowcost: '图片数字人口播档',
  tokenhub: '逐帧人像驱动档',
};

Page({
  data: {
    types: TYPES,
    avatars: AVATARS,
    typeIndex: 0,
    avatarIndex: 0,
    verticalIndex: 0,
    verticals: ['租房', '买房'],
    text: '',
    fromStudio: false,
    roles: '房东,租客',
    portraitConsent: false,
    voiceConsent: false,
    submitting: false,
    result: null,
    resultText: '',
    error: '',
    configured: false,
    aiLabel: 'AI生成 · 内容仅供房源信息参考',
    // 提交前的成本预览（由服务端 /quote 按文案真实时长计算）
    quote: null,
    quoteLoading: false,
    quoteError: '',
    provider: 'free',
    providerName: '零成本分镜骨架',
    maxYuan: 1,
  },

  async onLoad(options) {
    this._opts = options || {};
    // 文案转短视频仅主管理员/城市管理员可用（直接输入路径也拦截）
    try {
      const roles = require('../../utils/roles.js');
      var p = await roles.getProfile(true);
      if (!roles.isAdmin(p)) {
        wx.showToast({ title: '仅管理员可进入视频工作台', icon: 'none' });
        setTimeout(function () { wx.navigateBack({ fail: function () { wx.redirectTo({ url: '/pages/index/index' }); } }); }, 800);
        return;
      }
    } catch (e) {
      wx.showToast({ title: '身份校验失败，请在后台进入', icon: 'none' });
      return;
    }
    this._quoteTimer = null;
    this._quoteSeq = 0;
    // 从文案工作台「转成视频」跳进来：带入这条文案，用户不用再复制粘贴
    var incoming = this._opts && this._opts.text ? String(this._opts.text) : '';
    if (incoming) {
      try { incoming = decodeURIComponent(incoming); } catch (e) {}
      this.setData({ text: incoming.slice(0, 6000), fromStudio: true });
    }
    this.setData({ configured: produce.configured() });
    if (!produce.configured()) return;
    produce.getTypes().then((t) => {
      if (!t) return;
      const patch = {};
      if (t.aiLabel) patch.aiLabel = t.aiLabel;
      if (t.provider) {
        patch.provider = t.provider;
        patch.providerName = PROVIDER_NAMES[t.provider] || t.provider;
      }
      if (typeof t.maxYuanPerVideo === 'number') patch.maxYuan = t.maxYuanPerVideo;
      this.setData(patch);
      // 报价依赖档位与上限，等配置回来再算，避免用默认值报出错误价格
      if (this.data.text) this.refreshQuote();
    }).catch(() => {});
  },

  onUnload() {
    if (this._quoteTimer) clearTimeout(this._quoteTimer);
  },

  onType(e) {
    this.setData({ typeIndex: Number(e.currentTarget.dataset.i), result: null, error: '' });
    this.scheduleQuote();
  },
  onAvatar(e) { this.setData({ avatarIndex: Number(e.currentTarget.dataset.i) }); },
  onVertical(e) {
    this.setData({ verticalIndex: Number(e.currentTarget.dataset.i) });
    this.scheduleQuote();
  },
  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
    if (e.currentTarget.dataset.field === 'text') this.scheduleQuote();
  },
  onCheck(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },

  needAuth() {
    const a = AVATARS[this.data.avatarIndex].key;
    return a === 'photo' || a === 'clone';
  },

  // 防抖：文案连续输入时只在停手 400ms 后请求一次
  scheduleQuote() {
    if (this._quoteTimer) clearTimeout(this._quoteTimer);
    this._quoteTimer = setTimeout(() => this.refreshQuote(), 400);
  },

  refreshQuote() {
    if (!this.data.configured) return;
    const text = (this.data.text || '').trim();
    if (!text) {
      this.setData({ quote: null, quoteLoading: false, quoteError: '' });
      return;
    }
    const payload = {
      text: text,
      type: TYPES[this.data.typeIndex].key,
      vertical: this.data.verticalIndex === 1 ? 'property' : 'rental',
    };
    // 竞态保护：输入过程中可能连发多次，只接受最新一次的响应
    const seq = (this._quoteSeq || 0) + 1;
    this._quoteSeq = seq;
    this.setData({ quoteLoading: true, quoteError: '' });
    produce.quoteJob(payload).then((r) => {
      if (seq !== this._quoteSeq) return;
      if (r.error) {
        this.setData({ quoteLoading: false, quoteError: r.error });
        return;
      }
      this.applyQuote(r.quote, r.guard);
    }).catch(() => {
      if (seq !== this._quoteSeq) return;
      this.setData({ quoteLoading: false, quoteError: '成本预览暂不可用（不影响生成）' });
    });
  },

  applyQuote(q, guard) {
    if (!q) return;
    this.setData({
      quoteLoading: false,
      quoteError: '',
      quote: {
        total: q.total,
        videoCost: q.videoCost,
        ttsCost: q.ttsCost,
        seconds: q.seconds,
        withinOneYuan: !!q.withinOneYuan,
        ok: guard ? !!guard.ok : (Number(q.total) <= this.data.maxYuan),
        reason: guard ? guard.reason : '',
        provider: q.provider,
      },
    });
  },

  submit() {
    if (!this.data.configured) {
      this.setData({ error: '未配置视频服务地址。请在 video-service.config.js 填写 baseUrl 后重新编译。' });
      return;
    }
    const text = (this.data.text || '').trim();
    if (!text) { this.setData({ error: '请先粘贴要转成视频的文案' }); return; }
    const type = TYPES[this.data.typeIndex].key;
    const avatarSource = AVATARS[this.data.avatarIndex].key;
    const vertical = this.data.verticalIndex === 1 ? 'property' : 'rental';
    const auth = {
      portraitConsent: !!this.data.portraitConsent,
      voiceConsent: !!this.data.voiceConsent,
    };
    if ((type === 'talking' || type === 'drama') && this.needAuth() && !auth.portraitConsent) {
      this.setData({ error: '使用真人形象需先勾选肖像授权确认' });
      return;
    }
    if (type === 'talking' && avatarSource === 'clone' && !auth.voiceConsent) {
      this.setData({ error: '声音复刻需先勾选书面声音授权确认' });
      return;
    }
    const payload = { type, text, vertical, avatarSource, auth };
    if (type === 'drama') {
      payload.roles = (this.data.roles || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean);
      if (payload.roles.length < 2) { this.setData({ error: '剧情类至少需要 2 个角色，用逗号分隔' }); return; }
    }

    // 超预算只提示、不硬拦截：dry-run 档仍可预览，真实发送由服务端护栏兜底
    const q = this.data.quote;
    const budgetWarn = q && !q.ok ? '\n注意：本条预估 ' + q.total + ' 元，超出 ' + this.data.maxYuan + ' 元上限，真实发送时会被服务端拦截。' : '';

    this.setData({ submitting: true, error: '', result: null });
    produce.submitJob(payload).then((r) => {
      this.setData({ submitting: false });
      if (r.error || r.status === 'blocked') {
        this.setData({ error: (r.error || '内容被合规拦截') + budgetWarn });
        return;
      }
      // 用服务端实际计费口径刷新报价（若文案被合规降级，时长可能与预览不同）
      if (r.quote) this.applyQuote(r.quote, r.budget);
      this.setData({ result: r, resultText: this.summarize(r) + budgetWarn });
    }).catch((e) => {
      this.setData({ submitting: false, error: (e && e.message) || '生成失败' });
    });
  },

  summarize(r) {
    const res = r.result || {};
    const lines = [];
    if (res.storyboard) lines.push('分镜：' + res.storyboard.shotCount + ' 个，总时长 ' + res.storyboard.totalDurationSec + ' 秒');
    if (r.quote) lines.push('成本：约 ' + r.quote.total + ' 元（画面 ' + r.quote.videoCost + ' + 配音 ' + r.quote.ttsCost + '）');
    if (res.meta) lines.push('标识：' + (res.meta.label || this.data.aiLabel));
    if (res.note) lines.push('说明：' + res.note);
    if (res.editList) lines.push('剪映清单：' + res.editList.length + ' 条，按镜头顺序导入即可');
    if (res.mode === 'dry-run') lines.push('付费档未联网（dry-run），已返回调用规格与成本说明');
    if (r.artifacts) lines.push('产物：' + Object.keys(r.artifacts).join(' / '));
    return lines.join('\n') || '已生成，详见产物文件';
  },

  openArtifact(e) {
    const key = e.currentTarget.dataset.key;
    const art = this.data.result && this.data.result.artifacts;
    if (!art || !art[key]) return;
    const url = produce.artifactUrl(art[key]);
    if (!url) {
      wx.showToast({ title: '产物地址为空，请检查视频服务 baseUrl', icon: 'none' });
      return;
    }
    // 路径必须与 app.json 注册的 pages/video/preview/preview 完全一致，少一段会跳转失败
    wx.navigateTo({ url: '/pages/video/preview/preview?url=' + encodeURIComponent(url) + '&key=' + key });
  },
});
