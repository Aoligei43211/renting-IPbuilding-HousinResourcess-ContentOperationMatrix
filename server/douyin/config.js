'use strict';
// 抖音私信自动回复服务端配置
//
// 安全边界（写死在代码里，不通过环境变量开放）：
//   只做「用户主动私信进来 → 被动回复」这一种场景 im_reply_msg。
//   主动触达场景（im_enter_direct_msg / im_b2b_direct_message /
//   im_authorize_message）一律不实现，改配置也打不开。
//
// 平台规则依据：
//   - 回复场景需从 webhook 取 server_message_id（24 小时有效）
//   - 用户未发下一条消息前，24 小时内最多回复 6 条
//   - 回调仅 HTTPS，需 5 秒内响应，按 Msg-Id 幂等去重

var path = require('path');

var ALLOWED_SCENES = Object.freeze(['im_reply_msg']);
var MAX_REPLIES_PER_WINDOW = 6;
var REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
var WEBHOOK_ACK_MS = 5000;
var QUEUE_INTERVAL_MS = 800;

function env(name, fallback) {
  var v = process.env[name];
  return (v === undefined || v === '') ? fallback : v;
}

function flag(name, fallback) {
  var v = env(name, fallback ? 'true' : 'false');
  return String(v).toLowerCase() === 'true' || v === '1';
}

function load() {
  return {
    appId: env('DOUYIN_APP_ID', ''),
    appSecret: env('DOUYIN_APP_SECRET', ''),
    webhookToken: env('DOUYIN_WEBHOOK_TOKEN', ''),
    encodingAesKey: env('DOUYIN_ENCODING_AES_KEY', ''),
    businessToken: env('DOUYIN_BUSINESS_TOKEN', ''),
    tokenUrl: env('DOUYIN_TOKEN_URL', ''),
    signMode: env('DOUYIN_SIGN_MODE', 'token_timestamp_nonce'),
    verifyStrict: flag('DOUYIN_VERIFY_STRICT', true),
    dryRun: flag('DOUYIN_DRY_RUN', true),
    city: env('DOUYIN_CITY', ''),
    vertical: env('DOUYIN_VERTICAL', 'rental') === 'property' ? 'property' : 'rental',
    port: Number(env('PORT', '8787')) || 8787,
    dataDir: env('DOUYIN_DATA_DIR') ? path.resolve(env('DOUYIN_DATA_DIR')) : path.resolve(__dirname, 'data'),
    catalogPath: path.resolve(__dirname, env('DOUYIN_CATALOG', 'catalog.example.json')),
    contentMode: env('DOUYIN_CONTENT_MODE', 'text'),
  };
}

function assertScene(scene) {
  if (ALLOWED_SCENES.indexOf(scene) < 0) {
    throw new Error('场景 ' + scene + ' 不在白名单，本服务只允许被动回复 im_reply_msg');
  }
  return scene;
}

module.exports = {
  load: load,
  assertScene: assertScene,
  ALLOWED_SCENES: ALLOWED_SCENES,
  MAX_REPLIES_PER_WINDOW: MAX_REPLIES_PER_WINDOW,
  REPLY_WINDOW_MS: REPLY_WINDOW_MS,
  WEBHOOK_ACK_MS: WEBHOOK_ACK_MS,
  QUEUE_INTERVAL_MS: QUEUE_INTERVAL_MS,
};
