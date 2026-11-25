'use strict';
// 单人口播数字人：三种形象来源统一为 avatarSource 参数
//   public（公模）/ photo（照片驱动）/ clone（形象+声音复刻）
// free 档：产出动态字幕视频骨架 + 剪映导入清单（真能落地，不依赖付费 API）
// tokenhub 档：照片/形象 + 音频 → 口型视频（dry-run 默认，无凭证不联网）

var storyboard = require('./storyboard.js');
var motion = require('./motion.js');
var C = require('../config.js');

function requireLicense(avatarSource, auth) {
  if (avatarSource === 'public') return { ok: true };
  var a = auth || {};
  // photo/clone 必须有肖像（及 clone 的声音）授权确认，留痕到产物
  if (!a.portraitConsent) return { ok: false, reason: '使用真人形象需确认已获得肖像授权' };
  if (avatarSource === 'clone' && !a.voiceConsent) {
    return { ok: false, reason: '声音复刻需确认已获得书面声音授权' };
  }
  return { ok: true, consent: a };
}

function buildFreeTalking(board, cfg, input) {
  var avatarSource = input.avatarSource || 'public';
  var roles = board.shots.map(function () { return ''; }); // 单人无角色名
  return {
    type: 'talking',
    provider: 'free',
    avatarSource: avatarSource,
    format: 'motion-skeleton',
    storyboard: board,
    srt: storyboard.toSRT(board),
    reelHTML: motion.buildReelHTML(board, cfg, { label: cfg.sceneLabel || cfg.aiLabel }),
    // 剪映导入清单：用户按此把房源照片 + 动态卡合成导出 mp4
    editList: board.shots.map(function (sh) {
      return {
        shot: sh.index,
        seconds: sh.durationSec,
        material: sh.sceneHint,
        subtitle: sh.subtitle,
        voiceover: sh.narration,
        transition: '叠化 0.3s',
      };
    }),
    note: '零成本档产出动态字幕骨架与剪映清单；导入剪映导入清单 + 房源实拍即可合成 mp4。',
    meta: {
      generatedBy: 'AI', label: cfg.aiLabel, avatarSource: avatarSource,
      license: input.auth || { portraitConsent: avatarSource === 'public' },
      createdAt: new Date().toISOString(),
    },
    createdAt: new Date().toISOString(),
  };
}

async function buildTalking(input) {
  var cfg = input.cfg || {};
  var board = input.storyboard || storyboard.buildStoryboard({ text: input.text, cfg: cfg, vertical: input.vertical });
  var avatarSource = input.avatarSource || 'public';
  if (!C.AVATAR_SOURCES[avatarSource]) throw new Error('不支持的形象来源：' + avatarSource);

  var lic = requireLicense(avatarSource, input.auth);
  if (!lic.ok) throw new Error(lic.reason);

  // 低成本档：腾讯云图片数字人（≈0.2元/分钟），默认 dry-run，无凭证不联网
  if (cfg.provider === 'lowcost') {
    var lc = require('../lowcost.js');
    var low = await lc.renderTalking(cfg, {
      board: board, avatarSource: avatarSource, auth: input.auth,
      audioUrl: input.audioUrl, referenceImage: input.referenceImage, text: input.text,
    });
    // dry-run / 无凭证：返回低价通道的成本规格，但附零成本骨架让用户当下就能用
    if (low.mode === 'dry-run' || low.mode !== 'live') {
      var fallback = buildFreeTalking(board, cfg, input);
      fallback.lowcostPreview = low;
      fallback.requestedProvider = 'lowcost';
      fallback.downgraded = true; // 无凭证/ dry-run：已降级为零成本骨架
      return fallback;
    }
    return low;
  }
  if (cfg.provider === 'tokenhub' && C.tokenhubReady(cfg)) {
    var th = require('../tokenhub.js');
    return await th.renderTalking(cfg, { board: board, avatarSource: avatarSource, auth: input.auth, audioUrl: input.audioUrl });
  }
  // 无凭证或显式 free：走零成本骨架
  return buildFreeTalking(board, cfg, input);
}

module.exports = { buildTalking: buildTalking, buildFreeTalking: buildFreeTalking, requireLicense: requireLicense };
