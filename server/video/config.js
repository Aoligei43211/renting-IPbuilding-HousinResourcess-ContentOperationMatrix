'use strict';
// 视频产线配置（零第三方依赖）
// 设计原则：
//   1. 四种生成方式统一为一个菜单：script / cover / talking / drama
//   2. 三种形象来源统一为一个参数：public（公模）/ photo（照片）/ clone（复刻）
//   3. 每种方式都有 free（零成本）与 tokenhub（付费直出 mp4）两档 provider
//   4. 默认全部 free + dry-run；付费档无凭证绝不联网
//   5. 所有产物强制注入 AI 生成显式标识 + 房产合规后置层

var path = require('path');

function env(name, fallback) {
  var v = process.env[name];
  return (v === undefined || v === '') ? fallback : v;
}
function flag(name, fallback) {
  var v = env(name, fallback ? 'true' : 'false');
  return String(v).toLowerCase() === 'true' || v === '1';
}

// 生成方式 × 默认 provider。付费档需显式配置 VIDEO_PROVIDER=tokenhub 且有凭证才生效。
var JOB_TYPES = Object.freeze({
  script: '分镜脚本 + 字幕时间轴',
  cover: '短视频封面',
  talking: '单人口播数字人',
  drama: '多角色剧情数字人',
});
var AVATAR_SOURCES = Object.freeze({
  public: '平台公模数字人（无肖像风险）',
  photo: '上传真人照片驱动（需肖像授权）',
  clone: '真人形象 + 声音复刻（需书面授权）',
});
// 产物强制标识文案（显式标识，符合《人工智能生成合成内容标识办法》）
var AI_LABEL = 'AI生成 · 内容仅供房源信息参考';
var SCENE_LABEL = '情景演绎 · 人物与对话为AI合成';

function load() {
  return {
    port: Number(env('VIDEO_PORT', '8795')) || 8795,
    dataDir: env('VIDEO_DATA_DIR') ? path.resolve(env('VIDEO_DATA_DIR')) : path.resolve(__dirname, 'data'),
    outDir: env('VIDEO_OUT_DIR') ? path.resolve(env('VIDEO_OUT_DIR')) : path.resolve(__dirname, 'out'),
    // 默认零成本档；设为 tokenhub 走付费直出
    provider: env('VIDEO_PROVIDER', 'free') === 'tokenhub' ? 'tokenhub' : 'free',
    // 付费档凭证（腾讯云 TokenHub / 混元生视频）
    tokenhubEndpoint: env('TOKENHUB_ENDPOINT', ''),
    tokenhubSecretId: env('TOKENHUB_SECRET_ID', ''),
    tokenhubSecretKey: env('TOKENHUB_SECRET_KEY', ''),
    tokenhubModel: env('TOKENHUB_MODEL', 'yt-video-humanactor'),
    dryRun: flag('VIDEO_DRY_RUN', true),
    // 成本护栏：单任务最大镜数、最大时长（秒），防止一次请求打爆预算
    maxShots: Math.max(1, Math.min(30, Number(env('VIDEO_MAX_SHOTS', '12')) || 12)),
    maxDurationSec: Math.max(5, Math.min(300, Number(env('VIDEO_MAX_DURATION', '90')) || 90)),
    // 短剧/口播默认竖版 9:16
    width: 1080,
    height: 1920,
    aiLabel: AI_LABEL,
    sceneLabel: SCENE_LABEL,
    // 合规：房产文案扫描复用隔壁模块的规则，路径写死相对位置
    compliancePath: path.resolve(__dirname, '..', '..', 'utils', 'compliance.js'),
  };
}

function tokenhubReady(cfg) {
  return !!(cfg.tokenhubEndpoint && cfg.tokenhubSecretId && cfg.tokenhubSecretKey);
}

module.exports = {
  load: load,
  JOB_TYPES: JOB_TYPES,
  AVATAR_SOURCES: AVATAR_SOURCES,
  tokenhubReady: tokenhubReady,
  AI_LABEL: AI_LABEL,
  SCENE_LABEL: SCENE_LABEL,
};
