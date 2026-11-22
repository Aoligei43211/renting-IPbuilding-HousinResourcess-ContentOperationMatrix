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

Page({
  data: {
    types: TYPES,
    avatars: AVATARS,
    typeIndex: 0,
    avatarIndex: 0,
    verticalIndex: 0,
    verticals: ['租房', '买房'],
    text: '',
    roles: '房东,租客',
    portraitConsent: false,
    voiceConsent: false,
    submitting: false,
    result: null,
    resultText: '',
    error: '',
    configured: false,
    aiLabel: 'AI生成 · 内容仅供房源信息参考',
  },

  onLoad() {
    this.setData({ configured: produce.configured() });
    if (!produce.configured()) return;
    produce.getTypes().then((t) => {
      if (t && t.aiLabel) this.setData({ aiLabel: t.aiLabel });
    }).catch(() => {});
  },

  onType(e) { this.setData({ typeIndex: Number(e.currentTarget.dataset.i), result: null, error: '' }); },
  onAvatar(e) { this.setData({ avatarIndex: Number(e.currentTarget.dataset.i) }); },
  onVertical(e) { this.setData({ verticalIndex: Number(e.currentTarget.dataset.i) }); },
  onInput(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },
  onCheck(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },

  needAuth() {
    const a = AVATARS[this.data.avatarIndex].key;
    return a === 'photo' || a === 'clone';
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

    this.setData({ submitting: true, error: '', result: null });
    produce.submitJob(payload).then((r) => {
      this.setData({ submitting: false });
      if (r.error || r.status === 'blocked') {
        this.setData({ error: r.error || '内容被合规拦截' });
        return;
      }
      this.setData({ result: r, resultText: this.summarize(r) });
    }).catch((e) => {
      this.setData({ submitting: false, error: (e && e.message) || '生成失败' });
    });
  },

  summarize(r) {
    const res = r.result || {};
    const lines = [];
    if (res.storyboard) lines.push('分镜：' + res.storyboard.shotCount + ' 个，总时长 ' + res.storyboard.totalDurationSec + ' 秒');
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
    wx.navigateTo({ url: '/pages/video/preview?url=' + encodeURIComponent(url) + '&key=' + key });
  },
});
