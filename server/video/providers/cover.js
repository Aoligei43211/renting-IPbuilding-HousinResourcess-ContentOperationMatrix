'use strict';
// 零成本封面生成：纯 SVG 输出（中文完美、矢量可缩放、浏览器可打开/导出 PNG）
// 不依赖 ffmpeg、不依赖付费 API、不依赖第三方字体文件。

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

var motion = require('./motion.js');

// 从文案里提取封面主标题：取钩子句（第一句），压到 24 字内（多行折行展示，不再硬截断成难看的省略号）
function hookFromText(text) {
  var s = String(text || '').split(/[。！？!?\n]/)[0].trim();
  if (s.length > 24) s = s.slice(0, 23) + '…';
  return s || '好房源 真实在租';
}

// 提取卖点短句（用于封面副标题）
function subFromText(text) {
  var all = String(text || '').split(/[。！？!?\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
  var pick = all.find(function (x) { return /面积|地铁|学校|价格|租金|万|元|室|厅/.test(x); }) || all[1] || '';
  if (pick.length > 18) pick = pick.slice(0, 17) + '…';
  return pick;
}

var THEMES = {
  rental: { bg: '#0F6E56', accent: '#E1F5EE', chip: '#0B5343' },
  property: { bg: '#185FA5', accent: '#E6F1FB', chip: '#0C447C' },
};

function buildCoverSVG(input) {
  var cfg = input.cfg || {};
  var v = input.vertical === 'property' ? 'property' : 'rental';
  var t = THEMES[v];
  var title = input.title || hookFromText(input.text);
  var sub = input.subtitle || subFromText(input.text);
  var label = cfg.aiLabel || 'AI生成';
  var w = cfg.width || 1080;
  var h = cfg.height || 1920;
  // 主标题按行折行，按行数自适应字号，避免长标题溢出画布
  var titleLines = motion.wrapLines(title, w - 140, 88);
  if (titleLines.length > 4) titleLines = titleLines.slice(0, 4);
  var titleSize = titleLines.length <= 1 ? 108 : titleLines.length <= 2 ? 88 : titleLines.length <= 3 ? 72 : 60;
  var titleY = 430;
  var titleTspans = titleLines.map(function (ln, idx) {
    return '<tspan x="70" dy="' + (idx === 0 ? 0 : Math.round(titleSize * 1.3)) + '">' + esc(ln) + '</tspan>';
  }).join('');
  // 副标题折行（最多 2 行）
  var subLines = motion.wrapLines(sub, w - 140, 46);
  if (subLines.length > 2) subLines = subLines.slice(0, 2);
  var subTspans = subLines.map(function (ln, idx) {
    return '<tspan x="70" dy="' + (idx === 0 ? 0 : 64) + '">' + esc(ln) + '</tspan>';
  }).join('');

  // 竖版 9:16 封面：顶部赛道标签 + 中部大标题 + 卖点 + 底部 AI 显式标识条
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">',
    '<rect width="' + w + '" height="' + h + '" fill="' + t.bg + '"/>',
    // 装饰色块（纯几何，避免渐变在预览时闪烁）
    '<circle cx="' + (w - 120) + '" cy="260" r="220" fill="' + t.chip + '" opacity="0.55"/>',
    '<rect x="0" y="' + (h - 360) + '" width="' + w + '" height="360" fill="' + t.chip + '" opacity="0.35"/>',
    // 赛道胶囊
    '<rect x="70" y="120" width="190" height="64" rx="32" fill="' + t.accent + '"/>',
    '<text x="165" y="162" font-size="34" font-family="sans-serif" fill="' + t.bg + '" text-anchor="middle" font-weight="bold">' + (v === 'property' ? '买房' : '租房') + '</text>',
    // 主标题（自动折行 + 按行数调整字号）
    '<text x="70" y="' + titleY + '" font-size="' + titleSize + '" font-family="sans-serif" fill="#ffffff" font-weight="bold">',
    titleTspans + '</text>',
    // 副标题（折行，起始位置随主标题行数下移）
    '<text x="70" y="' + (titleY + titleLines.length * Math.round(titleSize * 1.3) + 36) + '" font-size="46" font-family="sans-serif" fill="' + t.accent + '">',
    subTspans + '</text>',
    // 中部留白提示：此处放房源实拍照片（剪映导入清单会标注）
    '<rect x="70" y="800" width="' + (w - 140) + '" height="700" rx="24" fill="#ffffff" opacity="0.08" stroke="' + t.accent + '" stroke-width="2" stroke-dasharray="12 8"/>',
    '<text x="' + (w / 2) + '" y="1170" font-size="40" font-family="sans-serif" fill="' + t.accent + '" text-anchor="middle" opacity="0.85">房源实拍图位置</text>',
    // 底部 AI 显式标识条（法规强制，不能去除）
    '<rect x="0" y="' + (h - 110) + '" width="' + w + '" height="110" fill="#1a1a1a"/>',
    '<text x="' + (w / 2) + '" y="' + (h - 42) + '" font-size="38" font-family="sans-serif" fill="#ffffff" text-anchor="middle">' + esc(label) + '</text>',
    '</svg>',
  ].join('\n');
}

function buildCover(input) {
  var cfg = input.cfg || {};
  return {
    type: 'cover',
    provider: 'free',
    format: 'svg',
    vertical: input.vertical || 'rental',
    title: input.title || hookFromText(input.text),
    subtitle: input.subtitle || subFromText(input.text),
    svg: buildCoverSVG(input),
    aiLabel: cfg.aiLabel,
    // 隐式标识：元数据字段，随产物一起保存
    meta: {
      generatedBy: 'AI',
      label: cfg.aiLabel,
      sceneLabel: cfg.sceneLabel || '',
      createdAt: new Date().toISOString(),
      vertical: input.vertical || 'rental',
    },
    createdAt: new Date().toISOString(),
  };
}

module.exports = {
  buildCover: buildCover,
  buildCoverSVG: buildCoverSVG,
  hookFromText: hookFromText,
};
