/* 自动生成，请勿手改 —— 源文件 utils/listing-video.js（sha256:5f316090d26464fe）
   同步命令：npm run sync:videolib */
/**
 * 房源短视频 composition 生成器
 * ------------------------------------------------------------------
 * 只做一件事：把「一套房源 + 一段文案」变成一份可渲染的 HyperFrames HTML。
 * 不依赖云端、不依赖 ffmpeg、不依赖浏览器 —— 纯字符串拼接，两端都能用。
 *
 * 竖屏 720×1280 / 11.8 秒 / 三张实拍 + 片尾：
 *   0.0–3.2  实拍图一
 *   3.2–6.4  实拍图二
 *   6.4–9.6  实拍图三
 *   9.6–11.8 片尾（荷包找房 · 你想要的这里都有）
 *
 * 画面上只允许两类文字（2026-11-29 用户要求）：
 *   1. 文案字幕 —— 文案切成最多四句，压在画面底部；
 *   2. 片尾字幕 —— 品牌 + 一句口号。
 * 片头钩子、小区名卡、户型药丸、价格大字全部删掉，不要让它们再回到画面里。
 */

(function (root, factory) {
  // 同一份逻辑要跑在三个地方：Node 渲染脚本、H5 浏览器预览、node 自测。
  // 所以做成 UMD，浏览器里挂 window.HDListingVideo。
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HDListingVideo = factory();
})(typeof self !== 'undefined' ? self : this, function () {

const W = 720;
const H = 1280;
const SHOT = {
  photo1: { start: 0, dur: 3.2 },
  photo2: { start: 3.2, dur: 3.2 },
  photo3: { start: 6.4, dur: 3.2 },
  outro: { start: 9.6, dur: 2.2 }
};
// 字幕：第一条从画面入场后 0.3s 开始，四条铺到第三张实拍结束（9.4s），片尾前收干净
const CAP_START = SHOT.photo1.start + 0.3;
const CAP_GAP = 2.3;
const CAP_DUR = CAP_GAP - 0.1;
const DURATION = SHOT.outro.start + SHOT.outro.dur; // 11.8s

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 按标点优先断行；单个分句超长才硬切。返回行数组 */
function splitLines(text, maxChars, maxLines) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  // 中文标点后可以断行，避免「这」这类单字被挤到行首/行尾
  const clauses = t.split(/(?<=[，。；：！？、])/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const c of clauses) {
    if (lines.length >= maxLines) break;
    if ((cur + c).length <= maxChars) { cur += c; continue; }
    if (cur) { lines.push(cur); cur = ''; }
    if (lines.length >= maxLines) break;
    if (c.length <= maxChars) { cur = c; continue; }
    // 分句本身超长：按字数硬切
    for (let i = 0; i < c.length && lines.length < maxLines; i += maxChars) {
      const seg = c.slice(i, i + maxChars);
      if (i + maxChars < c.length) lines.push(seg);
      else cur = seg;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);

  // 行数用完还有剩，末行加省略号
  if (lines.join('').length < t.length) {
    const last = lines[lines.length - 1] || '';
    lines[lines.length - 1] = last.replace(/[，。；：、]$/, '').slice(0, Math.max(1, maxChars - 1)) + '…';
  }
  return lines;
}

/**
 * 把文案切成字幕句。
 * 一条视频只有四屏字幕，所以按「句子」取，每句取前 24 字并在逗号处收口 ——
 * 这样四屏能覆盖整条稿子的四个层次，而不是把头两句讲完就没时间了。
 */
function toCaptions(text, maxLines) {
  const sentences = String(text || '')
    .replace(/[#＃][^#\s]+/g, ' ')
    .replace(/\r/g, '')
    .split(/[。！？!?\n]+/)
    .map(s => s.replace(/^[\s、，,·—\-✅💡⚠️]+/, '').trim())
    .filter(s => s.length >= 6);

  const out = [];
  for (const s of sentences) {
    if (out.length >= maxLines) break;
    if (s.length <= 24) { out.push(s); continue; }
    // 超长句：在 12–24 字之间找最后一个逗号，保住完整语义
    let cut = -1;
    for (let i = Math.min(24, s.length - 1); i >= 12; i--) {
      if (/[，、；]/.test(s[i])) { cut = i; break; }
    }
    out.push(cut > 0 ? s.slice(0, cut).replace(/[，、；]$/, '') : s.slice(0, 23) + '…');
  }
  return out;
}

/**
 * 最近轨道站：优先取显式字段，否则从标题「近15号线金福路站」或描述「最近轨道站：…」里抠。
 * 房源库这两个字段都不一定有，自动写文案时要靠它补位置信息。
 */
function extractStation(listing) {
  const direct = String(listing.station_name || listing.metro_station || '').trim();
  if (direct) return direct;
  const hay = [listing.title, listing.description, listing.disclosure].filter(Boolean).join(' ');
  const m = /([0-9]{1,2}\s*号线[^｜|。，,；;\s]*?站)/.exec(hay) ||
            /近\s*([^｜|。，,；;]{2,12}站)/.exec(hay);
  return m ? m[1].replace(/\s+/g, '') : '';
}

function money(listing) {
  const p = listing.price;
  if (p === null || p === undefined || p === '') return { text: '价格面议', note: '' };
  const n = Number(p);
  if (!isFinite(n)) return { text: String(p), note: '' };
  const unit = listing.price_unit || (listing.vertical === 'sale' ? '万' : '元/月');
  return { text: '￥' + n.toLocaleString('zh-CN'), note: '', unit };
}

/**
 * 没传文案时的默认稿：讲「这套房」的事实，不讲通用租房知识。
 * 四句正好对上四屏字幕：钩子 → 位置 → 户型配套 → 价格口径。
 */
function factsCopy(listing) {
  const l = listing || {};
  const name = String(l.community_name || l.community || '').trim();
  const district = String(l.district || '').trim();
  const station = extractStation(l);
  const rooms = String(l.rooms || '').trim();
  const facilities = String(l.facilities || '').split(/[、,，]/).map(s => s.trim()).filter(Boolean).slice(0, 3).join('、');

  const parts = [];
  parts.push(name ? name + '这套，先看实拍' : '这套房子，先看实拍');
  if (district || station) parts.push('位置在' + (district || '重庆') + (station ? '，最近' + station : ''));
  if (rooms || facilities) parts.push([rooms, facilities].filter(Boolean).join('，'));
  parts.push('价格和户型以实拍和书面合同为准');
  return parts.join('。') + '。';
}

/**
 * 生成分镜计划。给 H5 预览和渲染脚本共用，保证「看到的」和「渲出来的」一致。
 * @param {object} listing 房源（字段兼容库表：community_name / district / rooms / facilities / images / price）
 * @param {object} opts    { copyText, brand, station }
 *   文案留空就用 factsCopy 现生成一份，保证画面里一定有字幕，不会出现三张空图。
 *   片尾不放电话/微信（2026-11-28 定）：短视频平台对导流联系方式查得严，
 *   房源的咨询入口只留在小程序与 H5 详情页里。
 */
function buildFilmPlan(listing, opts) {
  const o = opts || {};
  const l = listing || {};
  const community = String(l.community_name || l.community || l.title || '房源').slice(0, 18);
  const district = String(l.district || l.city || '重庆').slice(0, 10);
  const station = o.station || extractStation(l);
  const price = money(l);

  const rawCopy = String(o.copyText || '').replace(/[#＃][^#\s]+/g, ' ').trim();
  const copy = rawCopy || factsCopy(l);
  const caps = toCaptions(copy, 4);

  const images = (Array.isArray(l.images) ? l.images : []).filter(Boolean);

  return {
    width: W,
    height: H,
    duration: DURATION,
    district,
    community,
    station,
    priceText: price.text,
    captions: caps,
    images: images.slice(0, 3),
    brand: o.brand || '荷包找房',
    // 只保留三个实拍镜头 + 片尾；画面文字只有字幕和片尾
    shots: [
      { key: 'photo1', name: '实拍 1', start: SHOT.photo1.start, dur: SHOT.photo1.dur, text: '实拍画面' },
      { key: 'photo2', name: '实拍 2', start: SHOT.photo2.start, dur: SHOT.photo2.dur, text: '实拍画面' },
      { key: 'photo3', name: '实拍 3', start: SHOT.photo3.start, dur: SHOT.photo3.dur, text: '实拍画面' },
      { key: 'outro', name: '片尾', start: SHOT.outro.start, dur: SHOT.outro.dur, text: '荷包找房 · 你想要的这里都有' }
    ]
  };
}

/**
 * @param {object} plan  buildFilmPlan 的返回值
 * @param {object} opts  { imageNames: ['p1.jpg','p2.jpg','p3.jpg'] 相对 assets/ 的文件名, imageRatios }
 */
function buildComposition(plan, opts) {
  const o = opts || {};
  const p = plan;
  const img = (o.imageNames && o.imageNames.length ? o.imageNames : ['p1.jpg', 'p2.jpg', 'p3.jpg']);
  const pick = i => esc(img[i % img.length]);
  const ratios = o.imageRatios || [];
  // 横图：整张缩进画面（contain）+ 同图压暗铺底，避免裁掉大半张或留大片黑边。
  // 只用透明度，不用 transform / 伪元素 —— 实测那两种写法会让 Chrome 截图卡在第一帧。
  const photo = i => {
    const name = pick(i);
    const land = Number(ratios[i] || 0) > 1.02;
    return `<div class="pwrap${land ? ' land' : ''}" id="p${i + 1}">` +
      (land ? `<img class="pbg" src="assets/${name}" alt="" />` : '') +
      `<img class="pimg" src="assets/${name}" alt="" /></div>`;
  };

  const capHtml = p.captions.map((c, i) => {
    const start = CAP_START + i * CAP_GAP;
    return `<div class="cap clip" id="cap${i + 1}" data-start="${start.toFixed(2)}" data-duration="${CAP_DUR}" data-track-index="5">${esc(c)}</div>`;
  }).join('\n  ');

  const capTl = p.captions.map((c, i) => {
    const st = CAP_START + i * CAP_GAP;
    return `  tl.fromTo('#cap${i + 1}', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: .28, ease: 'power2.out' }, ${st.toFixed(2)});\n` +
           `  tl.to('#cap${i + 1}', { opacity: 0, duration: .26 }, ${(st + CAP_DUR - 0.28).toFixed(2)});`;
  }).join('\n');

  const S = SHOT;

  return `<!doctype html>
<html lang="zh-CN" data-resolution="portrait">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${p.width}, height=${p.height}" />
<script src="gsap.min.js"></script>
<style>
  @font-face { font-family: 'HD Sans'; font-weight: 400; font-style: normal; src: url('assets/fonts/hd-regular.woff2') format('woff2'); }
  @font-face { font-family: 'HD Sans'; font-weight: 700 900; font-style: normal; src: url('assets/fonts/hd-bold.woff2') format('woff2'); }
  :root { --ground: #0b0e11; --ink: #f5f2ec; --accent: #e2703a; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${p.width}px; height: ${p.height}px; overflow: hidden; background: var(--ground);
    font-family: 'HD Sans', sans-serif; -webkit-font-smoothing: antialiased;
  }
  #root { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .scene { position: absolute; inset: 0; }
  .pwrap { position: absolute; inset: 0; overflow: hidden; background: #0b0e11; }
  .pbg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .34; }
  .pimg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .pwrap.land .pimg { object-fit: contain; }
  .shade {
    position: absolute; inset: 0;
    background: linear-gradient(180deg, rgba(11,14,17,.30) 0%, rgba(11,14,17,0) 26%, rgba(11,14,17,.20) 58%, rgba(11,14,17,.86) 100%);
  }
  .cap {
    position: absolute; left: 48px; right: 48px; bottom: 56px;
    font-size: 24px; line-height: 1.4; color: #fff; font-weight: 600;
    text-align: center; text-shadow: 0 2px 12px rgba(0,0,0,.9);
    white-space: nowrap; overflow: hidden;
  }
  #s5 { display: flex; flex-direction: column; align-items: center; justify-content: center; background: var(--ground); }
  .brand { font-size: 46px; font-weight: 800; color: var(--ink); letter-spacing: .1em; }
  .brand span { color: var(--accent); }
  .tagline { font-size: 27px; color: #8d8a83; margin-top: 20px; letter-spacing: .06em; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${p.duration}" data-width="${p.width}" data-height="${p.height}">

  <div id="s2" class="scene clip" data-start="${S.photo1.start}" data-duration="${S.photo1.dur}" data-track-index="0">
    ${photo(0)}
    <div class="shade"></div>
  </div>

  <div id="s3" class="scene clip" data-start="${S.photo2.start}" data-duration="${S.photo2.dur}" data-track-index="0">
    ${photo(1)}
    <div class="shade"></div>
  </div>

  <div id="s4" class="scene clip" data-start="${S.photo3.start}" data-duration="${S.photo3.dur}" data-track-index="0">
    ${photo(2)}
    <div class="shade"></div>
  </div>

  <div id="s5" class="scene clip" data-start="${S.outro.start}" data-duration="${S.outro.dur}" data-track-index="0">
    <div class="brand">${esc(p.brand.slice(0, 2))}<span>${esc(p.brand.slice(2))}</span></div>
    <div class="tagline">你想要的这里都有</div>
  </div>

  ${capHtml}

</div>
<script>
  window.__timelines = window.__timelines || {};
  var tl = gsap.timeline({ paused: true });

  tl.fromTo('#s2', { opacity: 0 }, { opacity: 1, duration: .35 }, ${S.photo1.start});
  tl.fromTo('#p1 .pimg', { scale: 1.06 }, { scale: 1, duration: ${S.photo1.dur + 0.4}, ease: 'none' }, ${S.photo1.start});
  tl.to('#s2', { opacity: 0, duration: .28, ease: 'power1.in' }, ${S.photo1.start + S.photo1.dur - 0.28});

  tl.fromTo('#s3', { opacity: 0 }, { opacity: 1, duration: .35 }, ${S.photo2.start});
  tl.fromTo('#p2 .pimg', { scale: 1.06 }, { scale: 1, duration: ${S.photo2.dur + 0.4}, ease: 'none' }, ${S.photo2.start});
  tl.to('#s3', { opacity: 0, duration: .28, ease: 'power1.in' }, ${S.photo2.start + S.photo2.dur - 0.28});

  tl.fromTo('#s4', { opacity: 0 }, { opacity: 1, duration: .35 }, ${S.photo3.start});
  tl.fromTo('#p3 .pimg', { scale: 1.06 }, { scale: 1, duration: ${S.photo3.dur + 0.4}, ease: 'none' }, ${S.photo3.start});
  tl.to('#s4', { opacity: 0, duration: .28, ease: 'power1.in' }, ${S.photo3.start + S.photo3.dur - 0.28});

  tl.fromTo('#s5', { opacity: 0 }, { opacity: 1, duration: .4 }, ${S.outro.start});
  tl.fromTo('#s5 .brand', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: .6, ease: 'power2.out' }, ${S.outro.start + 0.1});
  tl.fromTo('#s5 .tagline', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: .5, ease: 'power2.out' }, ${S.outro.start + 0.35});

${capTl}

  window.__timelines['main'] = tl;
  tl.seek(0);
</script>
</body>
</html>
`;
}

return {
  WIDTH: W,
  HEIGHT: H,
  DURATION,
  SHOT,
  CAP_START: CAP_START,
  CAP_GAP: CAP_GAP,
  CAP_DUR: CAP_DUR,
  buildFilmPlan: buildFilmPlan,
  buildComposition: buildComposition,
  factsCopy: factsCopy,
  toCaptions: toCaptions,
  extractStation: extractStation,
  splitLines: splitLines
};

});
