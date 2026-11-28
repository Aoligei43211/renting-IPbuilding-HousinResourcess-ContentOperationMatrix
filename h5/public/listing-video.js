/* 自动生成，请勿手改 —— 源文件 utils/listing-video.js（sha256:3cec0c5ae1706f43）
   同步命令：npm run sync:videolib */
/**
 * 房源短视频 composition 生成器
 * ------------------------------------------------------------------
 * 只做一件事：把「一套房源 + 一段文案」变成一份可渲染的 HyperFrames HTML。
 * 不依赖云端、不依赖 ffmpeg、不依赖浏览器 —— 纯字符串拼接，两端都能用。
 *
 * 竖屏 720×1280 / 12.6 秒 / 五个镜头：
 *   0.0–2.4  片头钩子
 *   2.4–5.6  实拍图一 + 小区名 + 最近轨道站
 *   5.6–8.8  实拍图二 + 户型 / 配套
 *   8.8–11.2 实拍图三 + 价格 + 核验说明
 *   11.2–12.6 片尾（品牌 + 联系方式）
 *
 * 字幕条覆盖 2.6–11.0，最多四句，来自文案台或本地引擎。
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
  hook: { start: 0, dur: 3.0 },
  photo1: { start: 3.0, dur: 3.4 },
  photo2: { start: 6.4, dur: 3.4 },
  photo3: { start: 9.8, dur: 2.8 },
  outro: { start: 12.6, dur: 2.0 }
};
// 字幕：第一条从实拍图入场后 0.2s 开始，四条均分到价格镜头结束
const CAP_START = SHOT.photo1.start + 0.2;
const CAP_GAP = 2.3;
const CAP_DUR = CAP_GAP - 0.1;
const DURATION = SHOT.outro.start + SHOT.outro.dur; // 12.6s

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
 * 房源库这两个字段都不一定有，视频里缺少位置信息会明显掉档。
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
  if (p === null || p === undefined || p === '') return { text: '价格面议', note: '实拍图 · 看房前可核验' };
  const n = Number(p);
  if (!isFinite(n)) return { text: String(p), note: '实拍图 · 看房前可核验' };
  const unit = listing.price_unit || (listing.vertical === 'sale' ? '万' : '元/月');
  return { text: '￥' + n.toLocaleString('zh-CN'), note: '实拍图 · 看房前可核验', unit };
}

/**
 * 生成分镜计划。给 H5 预览和渲染脚本共用，保证「看到的」和「渲出来的」一致。
 * @param {object} listing 房源（字段兼容库表：community_name / district / rooms / facilities / images / price）
 * @param {object} opts    { copyText, hook, brand, station }
 *   片尾不放电话/微信（2026-11-28 定）：短视频平台对导流联系方式查得严，
 *   房源的咨询入口只留在小程序与 H5 详情页里。
 */
function buildFilmPlan(listing, opts) {
  const o = opts || {};
  const l = listing || {};
  const community = String(l.community_name || l.community || l.title || '房源').slice(0, 18);
  const district = String(l.district || l.city || '重庆').slice(0, 10);
  const station = o.station || extractStation(l);
  const rooms = String(l.rooms || l.layout || '').slice(0, 12);
  const facilities = String(l.facilities || '').slice(0, 30);
  const price = money(l);

  const copy = String(o.copyText || '').replace(/[#＃][^#\s]+/g, ' ').trim();
  const caps = o.copyText ? toCaptions(o.copyText, 4) : [];
  // 片头钩子：取文案的第一句（到第一个逗号为止），太短就再带一个分句
  const firstClause = copy.split(/[，,。！？!?\n]/)[0].trim();
  const secondClause = (copy.split(/[，,。！？!?\n]/)[1] || '').trim();
  let hook = o.hook || '';
  if (!hook) {
    if (!firstClause) hook = '这套房，实拍先给你看';
    else if (firstClause.length >= 7) hook = firstClause.slice(0, 16);
    else hook = (firstClause + '，' + secondClause).slice(0, 16) || firstClause;
  }

  var images = (Array.isArray(l.images) ? l.images : []).filter(Boolean);

  // 片头字号自适应：一行最多 10 个汉字，字太大就会顶到画布边缘
  let hookLines = splitLines(hook, 10, 3);
  // 两行时若第二行只剩 1–3 个字（「…公寓2」被切成「寓2」），改为按字数对半分，
  // 别把词拆断 —— 手机上这是第一眼看到的东西，断词很明显。
  if (hookLines.length === 2 && hookLines[1].length <= 3) {
    const total = hook.length;
    let half = Math.ceil(total / 2);
    if (/[0-9A-Za-z]/.test(hook[half] || '')) half += 1;
    if (half > 1 && half < total) hookLines = [hook.slice(0, half), hook.slice(half)];
  }
  const hookLen = Math.max.apply(null, hookLines.map(s => s.length).concat([1]));
  const hookSize = Math.max(38, Math.min(66, Math.floor(552 / hookLen)));

  return {
    width: W,
    height: H,
    duration: DURATION,
    district,
    community,
    station,
    rooms,
    facilities,
    priceText: price.text,
    priceNote: price.note,
    priceUnit: price.unit || '',
    hook,
    hookLines: hookLines,
    hookSize: hookSize,
    captions: caps,
    images: images.slice(0, 3),
    brand: o.brand || '荷包找房',
    shots: [
      { key: 'hook', name: '片头钩子', start: SHOT.hook.start, dur: SHOT.hook.dur, text: hook },
      { key: 'photo1', name: '小区与位置', start: SHOT.photo1.start, dur: SHOT.photo1.dur, text: community + (station ? ' · 近' + station : '') },
      { key: 'photo2', name: '户型与配套', start: SHOT.photo2.start, dur: SHOT.photo2.dur, text: [rooms, facilities].filter(Boolean).join(' · ') },
      { key: 'photo3', name: '价格与核验', start: SHOT.photo3.start, dur: SHOT.photo3.dur, text: price.text },
      { key: 'outro', name: '片尾', start: SHOT.outro.start, dur: SHOT.outro.dur, text: '荷包找房 · 你想要的这里都有' }
    ]
  };
}

/**
 * @param {object} plan  buildFilmPlan 的返回值
 * @param {object} opts  { imageNames: ['p1.jpg','p2.jpg','p3.jpg'] 相对 assets/ 的文件名 }
 */
function buildComposition(plan, opts) {
  const o = opts || {};
  const p = plan;
  const img = (o.imageNames && o.imageNames.length ? o.imageNames : ['p1.jpg', 'p2.jpg', 'p3.jpg']);
  const pick = i => esc(img[i % img.length]);
  const ratios = o.imageRatios || [];
  // 横图（宽>高）走「模糊底 + 等比完整」，竖图直接铺满
  const photo = i => {
    const name = pick(i);
    const land = Number(ratios[i] || 0) > 1.02;
    return `<div class="pwrap${land ? ' land' : ''}" id="p${i + 1}">` +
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
  :root { --ground: #0b0e11; --ink: #f5f2ec; --muted: #a9a49a; --accent: #e2703a; --accent-soft: #f6d9c8; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${p.width}px; height: ${p.height}px; overflow: hidden; background: var(--ground);
    font-family: 'HD Sans', sans-serif; -webkit-font-smoothing: antialiased;
  }
  #root { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .scene { position: absolute; inset: 0; }
  /* 图片容器：横图等比完整显示 + 深色边，避免把 1080×810 裁成竖版后放大发虚。
     不用 blur 铺底——双核机器上每帧重算模糊会把截图流程拖死（实测 4 分钟 0 帧）。 */
  .pwrap { position: absolute; inset: 0; overflow: hidden; background: #0b0e11; }
  .pimg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  /* 横图：容器压到上部 640px 再 cover，只裁掉左右约 6%，原图 1080 宽仍是缩小，不发虚。
     不要在这里加 transform / 伪元素 —— 实测会让 Chrome 截图卡在第一帧。 */
  .pwrap.land { height: 640px; bottom: auto; }
  .pwrap.land .pimg { object-fit: cover; }
  .shade {
    position: absolute; inset: 0;
    background: linear-gradient(180deg, rgba(11,14,17,.66) 0%, rgba(11,14,17,.06) 30%, rgba(11,14,17,.42) 62%, rgba(11,14,17,.92) 100%);
  }
  #s1 { display: flex; align-items: center; justify-content: center; background: var(--ground); }
  #s1 .wrap { width: 78%; }
  .kicker { font-size: 22px; letter-spacing: .18em; color: var(--accent); margin-bottom: 26px; font-weight: 700; }
  .hook { font-size: ${p.hookSize || 58}px; line-height: 1.26; font-weight: 800; color: var(--ink); letter-spacing: -.01em; }
  .rule { width: 76px; height: 5px; background: var(--accent); margin-top: 34px; border-radius: 3px; }
  .card { position: absolute; left: 52px; right: 52px; bottom: 186px; }
  .tag {
    display: inline-block; font-size: 20px; font-weight: 700; color: #1a1207;
    background: var(--accent); padding: 7px 15px; border-radius: 6px; margin-bottom: 16px;
  }
  .name { font-size: 50px; line-height: 1.2; font-weight: 800; color: #fff; text-shadow: 0 2px 18px rgba(0,0,0,.55); }
  .sub { font-size: 27px; color: #eae5dc; margin-top: 14px; line-height: 1.45; text-shadow: 0 1px 12px rgba(0,0,0,.6); }
  .sub b { color: var(--accent-soft); font-weight: 700; }
  .facts { position: absolute; left: 52px; right: 52px; bottom: 196px; display: flex; flex-wrap: wrap; gap: 12px; }
  .fact {
    font-size: 26px; color: #fff; background: rgba(255,255,255,.13);
    border: 1.5px solid rgba(255,255,255,.3); border-radius: 999px; padding: 10px 20px;
  }
  .pricebox { position: absolute; left: 52px; right: 52px; bottom: 186px; }
  .price { font-size: 76px; font-weight: 800; color: #fff; line-height: 1; letter-spacing: -.02em; }
  .price small { font-size: 26px; font-weight: 600; color: var(--accent-soft); margin-left: 10px; letter-spacing: 0; }
  .note { font-size: 24px; color: var(--muted); margin-top: 16px; }
  .cap {
    position: absolute; left: 48px; right: 48px; bottom: 40px;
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

  <div id="s1" class="scene clip" data-start="0" data-duration="${S.hook.dur}" data-track-index="0">
    <div class="wrap">
      <div class="kicker">${esc(p.district)} · 实拍房源</div>
      <div class="hook">${p.hookLines.map(esc).join('<br>')}</div>
      <div class="rule"></div>
    </div>
  </div>

  <div id="s2" class="scene clip" data-start="${S.photo1.start}" data-duration="${S.photo1.dur}" data-track-index="0">
    ${photo(0)}
    <div class="shade"></div>
    <div class="card">
      <div class="tag">${esc(p.district)}</div>
      <div class="name">${esc(p.community)}</div>
      <div class="sub">${p.station ? '最近轨道站 <b>' + esc(p.station) + '</b>' : ''}</div>
    </div>
  </div>

  <div id="s3" class="scene clip" data-start="${S.photo2.start}" data-duration="${S.photo2.dur}" data-track-index="0">
    ${photo(1)}
    <div class="shade"></div>
    <div class="facts">
      ${p.rooms ? '<div class="fact">' + esc(p.rooms) + '</div>' : ''}
      ${p.facilities.split(/[、,，]/).filter(Boolean).slice(0, 3).map(f => '<div class="fact">' + esc(f.trim()) + '</div>').join('')}
    </div>
  </div>

  <div id="s4" class="scene clip" data-start="${S.photo3.start}" data-duration="${S.photo3.dur}" data-track-index="0">
    ${photo(2)}
    <div class="shade"></div>
    <div class="pricebox">
      <div class="price">${esc(p.priceText)}${p.priceUnit ? '<small>' + esc(p.priceUnit) + '</small>' : ''}</div>
      <div class="note">${esc(p.priceNote)}</div>
    </div>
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

  tl.fromTo('#s1 .kicker', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: .45, ease: 'power2.out' }, 0.1);
  tl.fromTo('#s1 .hook', { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: .7, ease: 'power3.out' }, 0.24);
  tl.fromTo('#s1 .rule', { scaleX: 0, transformOrigin: 'left center' }, { scaleX: 1, duration: .5, ease: 'power3.out' }, 0.75);
  tl.to('#s1', { opacity: 0, duration: .3, ease: 'power1.in' }, ${S.hook.dur - 0.3});

  tl.fromTo('#s2', { opacity: 0 }, { opacity: 1, duration: .35 }, ${S.photo1.start});
  tl.fromTo('#p1', { scale: 1.12 }, { scale: 1, duration: ${S.photo1.dur + 0.4}, ease: 'none' }, ${S.photo1.start});
  tl.fromTo('#s2 .card', { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: .55, ease: 'power2.out' }, ${S.photo1.start + 0.35});
  tl.to('#s2', { opacity: 0, duration: .3, ease: 'power1.in' }, ${S.photo1.start + S.photo1.dur - 0.3});

  tl.fromTo('#s3', { opacity: 0 }, { opacity: 1, duration: .35 }, ${S.photo2.start});
  tl.fromTo('#p2', { scale: 1.12 }, { scale: 1, duration: ${S.photo2.dur + 0.4}, ease: 'none' }, ${S.photo2.start});
  tl.fromTo('#s3 .fact', { opacity: 0, y: 18, scale: .94 }, { opacity: 1, y: 0, scale: 1, duration: .45, stagger: .16, ease: 'back.out(1.4)' }, ${S.photo2.start + 0.3});
  tl.to('#s3', { opacity: 0, duration: .3, ease: 'power1.in' }, ${S.photo2.start + S.photo2.dur - 0.3});

  tl.fromTo('#s4', { opacity: 0 }, { opacity: 1, duration: .35 }, ${S.photo3.start});
  tl.fromTo('#p3', { scale: 1.14 }, { scale: 1, duration: ${S.photo3.dur + 0.4}, ease: 'none' }, ${S.photo3.start});
  tl.fromTo('#s4 .pricebox', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: .5, ease: 'power2.out' }, ${S.photo3.start + 0.3});
  tl.to('#s4', { opacity: 0, duration: .3, ease: 'power1.in' }, ${S.photo3.start + S.photo3.dur - 0.3});

  tl.fromTo('#s5', { opacity: 0 }, { opacity: 1, duration: .4 }, ${S.outro.start});
  tl.fromTo('#s5 .brand', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: .6, ease: 'power2.out' }, ${S.outro.start + 0.1});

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
  buildFilmPlan: buildFilmPlan,
  buildComposition: buildComposition,
  toCaptions: toCaptions,
  extractStation: extractStation,
  splitLines: splitLines
};

});
