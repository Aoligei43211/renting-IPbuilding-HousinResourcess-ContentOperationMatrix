'use strict';
// 多平台被动回复统一配置（视频号 / 快手 / 小红书）
//
// 全局安全边界（写死，配置打不开）：
//   只处理「用户主动私信进来 → 被动回复」；任何主动触达 / 批量群发 / 评论区截流
//   都不在本服务实现范围内。每个 adapter 的 extractUserMessage 只认用户上行的文本私信。

var path = require('path');

function env(name, fallback) {
  var v = process.env[name];
  return (v === undefined || v === '') ? fallback : v;
}
function flag(name, fallback) {
  var v = env(name, fallback ? 'true' : 'false');
  return String(v).toLowerCase() === 'true' || v === '1';
}

// 各平台「用户开口后，企业可下发消息的窗口」——来自公开官方文档，写死不允许配置放大
var LIMITS = Object.freeze({
  'wechat-kf': { windowMs: 48 * 3600 * 1000, maxReplies: 5, label: '视频号·微信客服' },
  kuaishou: { windowMs: 24 * 3600 * 1000, maxReplies: 5, label: '快手·电商客服' },
  xiaohongshu: { windowMs: 24 * 3600 * 1000, maxReplies: 5, label: '小红书·聚光私信' },
});
// 注：小红书/快手窗口与条数官方未在上游公开文档给出精确值，采用保守值（≤抖音/微信客服），
//     上线时按自己账号的开放平台后台实际规则为准，只允许调小不允许调大。

function load(platform) {
  var p = platform || 'wechat_kf';
  if (!LIMITS[p]) throw new Error('不支持的平台: ' + p + '（可选 ' + Object.keys(LIMITS).join(', ') + '）');
  var pre = p.toUpperCase().replace(/-/g, '_');
  return {
    platform: p,
    limit: LIMITS[p],
    // 微信客服（视频号）
    wxCorpId: env(pre + '_CORP_ID', ''),
    wxSecret: env(pre + '_SECRET', ''),
    wxToken: env(pre + '_TOKEN', ''),
    wxEncodingAesKey: env(pre + '_ENCODING_AES_KEY', ''),
    wxOpenKfId: env(pre + '_OPEN_KF_ID', ''),
    // 快手 / 小红书通用
    appKey: env(pre + '_APP_KEY', ''),
    appSecret: env(pre + '_APP_SECRET', ''),
    accessToken: env(pre + '_ACCESS_TOKEN', ''),
    apiBase: env(pre + '_API_BASE', ''),
    verifyToken: env(pre + '_VERIFY_TOKEN', ''),
    // 通用
    verifyStrict: flag(pre + '_VERIFY_STRICT', true),
    dryRun: flag(pre + '_DRY_RUN', true),
    city: env(pre + '_CITY', ''),
    vertical: env(pre + '_VERTICAL', 'rental') === 'property' ? 'property' : 'rental',
    dataDir: env(pre + '_DATA_DIR')
      ? path.resolve(env(pre + '_DATA_DIR'))
      : path.resolve(__dirname, 'data', p),
    catalogPath: path.resolve(__dirname, env(pre + '_CATALOG', 'catalog.example.json')),
  };
}

module.exports = {
  load: load,
  LIMITS: LIMITS,
  SUPPORTED: Object.keys(LIMITS),
};
