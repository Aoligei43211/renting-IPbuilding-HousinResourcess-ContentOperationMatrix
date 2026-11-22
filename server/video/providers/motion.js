'use strict';
// 动态分镜卡：纯 SVG + SMIL/CSS 动画，浏览器打开即自动播放（无需 ffmpeg）
// 用于零成本档的"动态字幕视频骨架"：每个分镜一张会动的竖版卡，可录屏或导剪映。

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 单个字符的估算宽度（相对字号）：中文/全角=1，英文数字半角≈0.55，空格≈0.3
function charWidth(ch) {
  var code = ch.charCodeAt(0);
  if (ch === ' ') return 0.3;
  if (code < 0x2E80) return 0.55; // 半角（拉丁/数字/常见标点）
  return 1; // 中日韩全角
}

// 按可用宽度把长文本折成多行，避免单个 tspan 溢出竖版画布。
// 中文按字宽估算，中英文标点不出现在行首。
function wrapLines(text, maxWidth, fontSize) {
  var maxUnits = Math.max(4, maxWidth / fontSize); // 每行可容纳的"全角字数"
  var chars = Array.from(String(text == null ? '' : text));
  var lines = [];
  var cur = '';
  var curUnits = 0;
  var NO_LINE_START = '，。！？、；：）》」』】,.!?;:)]}';
  for (var i = 0; i < chars.length; i++) {
    var ch = chars[i];
    var uw = charWidth(ch);
    if (curUnits + uw > maxUnits && cur) {
      lines.push(cur);
      cur = '';
      curUnits = 0;
    }
    // 避免标点落在行首：若该字是禁则标点且已换行，把它接回上一行
    if (!cur && NO_LINE_START.indexOf(ch) >= 0 && lines.length) {
      var prev = lines.pop();
      cur = prev + ch;
      curUnits = 0;
      for (var k = 0; k < Array.from(cur).length; k++) curUnits += charWidth(Array.from(cur)[k]);
    } else {
      cur += ch;
      curUnits += uw;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

function motionCard(shot, cfg, opts) {
  var o = opts || {};
  var w = cfg.width || 1080;
  var h = cfg.height || 1920;
  var dur = shot.durationSec || 3;
  var bg = o.bg || '#0F6E56';
  var accent = o.accent || '#E1F5EE';
  var label = esc(o.label || cfg.aiLabel || 'AI生成');
  var rawText = String(shot.subtitle || shot.narration || '');
  var role = o.role ? '<text x="70" y="230" font-size="44" font-family="sans-serif" fill="' + accent + '">' + esc(o.role) + '</text>' : '';

  // 字号随行数自适应：行多则缩小，保证 12 行内不溢出竖版画面
  var lines = wrapLines(rawText, w - 140, 64);
  var fontSize = lines.length <= 3 ? 64 : lines.length <= 5 ? 56 : lines.length <= 8 ? 46 : 38;
  // 重新按目标字号折行（字号变小可容纳更多字，结果更紧凑）
  lines = wrapLines(rawText, w - 140, fontSize);
  var lineHeight = Math.round(fontSize * 1.32);
  var blockH = lineHeight * lines.length;
  var startY = Math.round(h / 2 - blockH / 2 + fontSize * 0.85); // 垂直居中的基线上移量
  var tspans = lines.map(function (ln, idx) {
    return '<tspan x="70" dy="' + (idx === 0 ? 0 : lineHeight) + '">' + esc(ln) + '</tspan>';
  }).join('\n');

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">',
    '<rect width="' + w + '" height="' + h + '" fill="' + bg + '"/>',
    '<circle cx="' + (w / 2) + '" cy="' + (h / 2) + '" r="360" fill="#ffffff" opacity="0.05">',
    '<animate attributeName="r" values="360;460;360" dur="' + dur + 's" repeatCount="indefinite"/>',
    '</circle>',
    role,
    // 字幕：自动折行 + 垂直居中 + 淡入淡出
    '<text x="70" y="' + startY + '" font-size="' + fontSize + '" font-family="sans-serif" fill="#ffffff" font-weight="bold">',
    tspans,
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

module.exports = { motionCard: motionCard, buildReelHTML: buildReelHTML, wrapLines: wrapLines, charWidth: charWidth };
