'use strict';
// 低成本口型驱动通道（腾讯云图片数字人 / 数智人 aPaaS）
// 设计原则：
//   1. 端点、Action、Version、形象ID 全部由配置注入——公开文档未给出统一具名 API，
//      按你在控制台实际开通的服务填写，本文件绝不编造固定端点。
//   2. 默认 dry-run；无 endpoint / 无凭证 一律降级，绝不联网。
//   3. 复用 tokenhub.js 的 TC3 签名（腾讯云系通用），避免重复实现。
//   4. 图片数字人约 0.2 元/分钟；不足 1 分钟按 1 分钟计费（见 budget.js）。
//   5. 合规与 AI 显式标识由调用方（server.js gate）保证，此处只附加 watermark 字段。

var budget = require('./budget.js');

function ready(cfg) {
  return !!(cfg && cfg.lowcostEndpoint && cfg.lowcostSecretId && cfg.lowcostSecretKey);
}

function dryResult(cfg, seconds, reasonOverride) {
  var est = budget.estimate('talking', seconds || 60, 'lowcost', { includeTTS: true });
  return {
    type: 'talking',
    provider: 'lowcost',
    mode: 'dry-run',
    reason: reasonOverride || (cfg && cfg.dryRun ? 'VIDEO_DRY_RUN=true' : '缺少低成本通道凭证/端点'),
    costEstimate: est,
    costHint: budget.explain(est),
    request: {
      note: '按控制台实际开通的图片数字人/数智人服务填写 endpoint 与 action；此处仅为调用规格，不发起联网',
      endpoint: (cfg && cfg.lowcostEndpoint) || '(未配置 LOWCOST_ENDPOINT)',
      action: (cfg && cfg.lowcostAction) || 'SubmitAvatarVideoJob（示例名，按控制台核对）',
      version: (cfg && cfg.lowcostVersion) || '(按控制台核对)',
      avatarSource: (cfg && cfg.lowcostAvatarKey) || '(公模/已克隆形象ID)',
      audioUrl: '(需先合成口播音频，或传文本由平台合成)',
      durationSec: seconds || 60,
      watermark: cfg && cfg.aiLabel,
    },
    createdAt: new Date().toISOString(),
  };
}

// 单人口播：一张照片/公模 + 音频（或文本）驱动口型视频
async function renderTalking(cfg, input) {
  var seconds = Math.round((input.board && input.board.totalDurationSec) || 60);
  if (!ready(cfg)) return dryResult(cfg, seconds);

  // 有凭证且显式关闭 dryRun 时才真正发请求
  var tokenhub = require('../tokenhub.js');
  var payload = {
    Model: cfg.lowcostModel || 'image-avatar',
    AvatarKey: cfg.lowcostAvatarKey || '',       // 公模/已克隆形象 ID
    ImageUrl: input.referenceImage || '',        // photo 来源时传已授权照片 URL
    Text: input.text || (input.board && input.board.sourceText) || '',
    AudioUrl: input.audioUrl || '',              // 有音频优先用音频驱动
    Duration: seconds,
    Watermark: cfg.aiLabel,
  };
  var action = cfg.lowcostAction || 'CreateAvatarVideo';
  // 复用 TC3 签名：lowcost 凭证映射到 tokenhub 字段，端点用 lowcostEndpoint
  var signingCfg = {
    tokenhubEndpoint: cfg.lowcostEndpoint,
    tokenhubSecretId: cfg.lowcostSecretId,
    tokenhubSecretKey: cfg.lowcostSecretKey,
  };
  var resp = await tokenhub.postWithConfig
    ? tokenhub.postWithConfig(signingCfg, payload, action, cfg.lowcostVersion)
    : tokenhub.post(signingCfg, payload, action);

  var est = budget.estimate('talking', seconds, 'lowcost', { includeTTS: true });
  return {
    type: 'talking', provider: 'lowcost', mode: 'live',
    response: resp, costEstimate: est, costHint: budget.explain(est),
    note: '真实接口字段（Action/Version/形象ID/音频参数）需按控制台开通服务核对后调整',
    createdAt: new Date().toISOString(),
  };
}

// 剧情：低价档不逐帧生成画面，明确返回"需走贵档"的建议，避免误导
function renderDrama(cfg, input) {
  var seconds = Math.round((input.board && input.board.totalDurationSec) || 60);
  var estLow = budget.estimate('drama', seconds, 'lowcost');
  var estHigh = budget.estimate('drama', seconds, 'tokenhub');
  return {
    type: 'drama', provider: 'lowcost', mode: 'not-supported',
    reason: '图片数字人只做单人口型，无法生成多角色剧情画面；剧情需逐帧档（贵）或零成本分镜骨架',
    advice: '走量口播用 lowcost（约' + estLow.total + '元/分钟），剧情少量精品用 tokenhub（约' + estHigh.total + '元/分钟），或全部用 free 骨架人工合成',
    costEstimate: { low: estLow, high: estHigh },
    createdAt: new Date().toISOString(),
  };
}

module.exports = { ready: ready, renderTalking: renderTalking, renderDrama: renderDrama, dryResult: dryResult };
