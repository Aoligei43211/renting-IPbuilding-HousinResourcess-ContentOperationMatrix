'use strict';
// 动态分镜卡：纯 SVG + SMIL/CSS 动画，浏览器打开即自动播放（无需 ffmpeg）
// 用于零成本档的"动态字幕视频骨架"：每个分镜一张会动的竖版卡，可录屏或导剪映。

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function motionCard(shot, cfg, opts) {
  var o = opts || {};
  var w = cfg.width || 1080;
  var h = cfg.height || 1920;
  var dur = shot.durationSec || 3;
  var bg = o.bg || '#0F6E56';
  var accent = o.accent || '#E1F5EE';
  var label = esc(o.label || cfg.aiLabel || 'AI生成');
  var text = esc(shot.subtitle || shot.narration || '');
  var role = o.role ? '<text x="70" y="230" font-size="44" font-family="sans-serif" fill="' + accent + '">' + esc(o.role) + '</text>' : '';

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">',
    '<rect width="' + w + '" height="' + h + '" fill="' + bg + '"/>',
    '<circle cx="' + (w / 2) + '" cy="' + (h / 2) + '" r="360" fill="#ffffff" opacity="0.05">',
    '<animate attributeName="r" values="360;460;360" dur="' + dur + 's" repeatCount="indefinite"/>',
    '</circle>',
    role,
    // 字幕：淡入 + 轻微上浮
    '<text x="70" y="' + (h / 2) + '" font-size="64" font-family="sans-serif" fill="#ffffff" font-weight="bold">',
    '<tspan x="70" dy="0">' + text + '</tspan>',
    '<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.12;0.85;1" dur="' + dur + 's" repeatCount="indefinite"/>',
    '</text>',
    // 进度条
    '<rect x="70" y="' + (h - 170) + '" width="' + (w - 140) + '" height="8" rx="4" fill="#ffffff" opacity="0.3"/>',
    '<rect x="70" y="' + (h - 170) + '" width="0" height="8" rx="4" fill="' + accent + '">',
    '<animate attributeName="width" from="0" to="' + (w - 140) + '" dur="' + dur + 's" repeatCount="indefinite"/>',
    '</rect>',
    // 显式标识常驻
    '<text x="' + (w / 2) + '" y="' + (h - 60) + '" font-size="34" font-family="sans-serif" fill="#ffffff" text-anchor="middle" opacity="0.9">' + label + '</text>',
    '</svg>',
  ].join('\n');
}

// 生成一个可自动翻页的分镜预览页（HTML，浏览器打开即按顺序播放全部镜头）
function buildReelHTML(board, cfg, opts) {
  var o = opts || {};
  var cards = (board.shots || []).map(function (sh, i) {
    var svg = motionCard(sh, cfg, Object.assign({}, o, { role: o.roles ? o.roles[i] : '' }));
    return '<div class="shot" style="animation-delay:' + (i * (sh.durationSec || 3)) + 's">' + svg + '</div>';
  }).join('\n');
  var total = board.totalDurationSec || 10;
  return [
    '<!doctype html><html><head><meta charset="utf-8"><title>分镜预览</title>',
    '<style>',
    'body{margin:0;background:#111;display:flex;justify-content:center;overflow:hidden}',
    '.shot{position:absolute;opacity:0;animation:show ' + total + 's linear infinite}',
    '.shot svg{height:100vh;width:auto}',
    '@keyframes show{0%{opacity:0}2%{opacity:1}98%{opacity:1}100%{opacity:0}}',
    '</style></head><body>',
    cards,
    '</body></html>',
  ].join('\n');
}

module.exports = { motionCard: motionCard, buildReelHTML: buildReelHTML };
