#!/usr/bin/env node
'use strict';
/**
 * 手机端出片引擎自测（零依赖、无浏览器）
 * ------------------------------------------------------------------
 * h5/public/mobile-film.js 是跑在手机浏览器里的 Canvas + MediaRecorder 渲染线，
 * 线上没法用 node 直接跑，所以这里用一套最小 DOM 桩把它跑起来，验证四件事：
 *   ① 两条渲染线（房源实拍 / 分镜字幕卡）都能从头跑到尾，不抛异常；
 *   ② 像素层真的被画满了整段时间（帧数、绘制调用），不是只出一张静帧；
 *   ③ 片尾只画「荷包找房 · 你想要的这里都有」，画面里不许出现手机号/微信/联系管理员；
 *   ④ 字幕、价格、站点这些事实真的进了画面（不然成片是空壳）。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'h5', 'public', 'mobile-film.js');
const LIB = path.join(ROOT, 'utils', 'listing-video.js');

let pass = 0, fail = 0;
function ok(name, extra) { pass++; console.log('  ✓ ' + name + (extra ? ' — ' + extra : '')); }
function bad(name, why) { fail++; console.log('  ✗ ' + name + ' — ' + why); }
function assert(cond, name, why) { if (cond) ok(name); else bad(name, why || '断言失败'); }

// ---------- 最小 DOM / 录制桩 ----------
function makeHarness() {
  const texts = [];      // 所有 fillText 的字符串（用来查合规与事实）
  let drawCalls = 0;

  function ctxStub() {
    const ctx = {
      font: '400 16px sans-serif',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'top',
      shadowColor: '',
      shadowBlur: 0,
      globalAlpha: 1,
      clearRect() { drawCalls++; },
      fillRect() { drawCalls++; },
      save() { },
      restore() { },
      beginPath() { },
      moveTo() { },
      lineTo() { },
      quadraticCurveTo() { },
      closePath() { },
      fill() { drawCalls++; },
      stroke() { drawCalls++; },
      drawImage() { drawCalls++; },
      createLinearGradient() { return { addColorStop() { } }; },
      createRadialGradient() { return { addColorStop() { } }; },
      measureText(t) {
        const m = /(\d+(?:\.\d+)?)px/.exec(ctx.font);
        const size = m ? Number(m[1]) : 16;
        return { width: String(t).length * size * 0.62 };
      },
      fillText(t) { drawCalls++; texts.push(String(t)); }
    };
    return ctx;
  }

  const ctx = ctxStub();

  function makeCanvas() {
    return {
      width: 0,
      height: 0,
      style: {},
      getContext() { return ctx; },
      captureStream() { return { kind: 'stream' }; }
    };
  }

  function ImageStub() {
    this.width = 1080;
    this.height = 810; // 横图：走「压到上半屏」分支
    this.onload = null;
    this.onerror = null;
  }
  Object.defineProperty(ImageStub.prototype, 'src', {
    set(v) {
      const self = this;
      // 异步一点点，模拟真实解码
      Promise.resolve().then(() => { if (self.onload) self.onload(); });
    }
  });

  function BlobStub(parts, opts) {
    this.parts = parts || [];
    // 真实一条 4Mbps / 14.6s ≈ 7MB；这里按分片累加，让「文件异常小」的护栏不误触发
    this.size = this.parts.reduce((a, x) => a + ((x && x.size) || 0), 0);
    this.type = (opts && opts.type) || '';
  }

  function MediaRecorderStub(stream, opts) {
    this.mimeType = (opts && opts.mimeType) || '';
    this.ondataavailable = null;
    this.onstop = null;
    this.onerror = null;
    this._stream = stream;
  }
  MediaRecorderStub.prototype.start = function () { this._started = true; };
  MediaRecorderStub.prototype.stop = function () {
    if (this.ondataavailable) this.ondataavailable({ data: { size: 2000000 } });
    if (this.onstop) this.onstop();
  };
  MediaRecorderStub.isTypeSupported = function (m) { return String(m).indexOf('video/mp4') === 0; };

  const rafQueue = [];
  const sandbox = {
    console,
    Promise,
    Date,
    Math,
    Number,
    String,
    Object,
    Array,
    JSON,
    document: {
      createElement(tag) {
        if (tag !== 'canvas') throw new Error('只支持创建 canvas，收到：' + tag);
        return makeCanvas();
      },
      body: { appendChild() { } }
    },
    Image: ImageStub,
    Blob: BlobStub,
    MediaRecorder: MediaRecorderStub,
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() { } },
    requestAnimationFrame(cb) { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame() { },
    HTMLCanvasElement: function () { },
    navigator: {}
  };
  sandbox.HTMLCanvasElement.prototype.captureStream = function () { return {}; };
  // URL / Blob 需要在沙箱里当构造器用
  sandbox.URL = sandbox.URL;
  vm.createContext(sandbox);

  // 驱动 rAF 队列跑完（每帧 33ms，上限 120 秒虚拟时间）
  function pump(maxMs) {
    let t = 0;
    const cap = maxMs || 120000;
    while (rafQueue.length && t < cap) {
      const cb = rafQueue.shift();
      t += 33;
      cb(t);
    }
    return t;
  }

  // 等微任务把「图片解码」推完，再开始驱动帧循环
  function flush() { return new Promise(r => setTimeout(r, 8)); }

  return { sandbox, ctx, texts, pump, flush, drawCalls: () => drawCalls, rafQueue };
}

function loadEngine(sandbox) {
  const code = fs.readFileSync(SRC, 'utf8');
  vm.runInContext(code, sandbox, { filename: 'mobile-film.js' });
  return sandbox.HDMobileFilm;
}

async function main() {
  console.log('手机端出片引擎自测');

  if (!fs.existsSync(SRC)) {
    bad('引擎文件存在', SRC + ' 不存在');
    summary();
    return;
  }

  // 引擎本身：语法 + 导出
  const h1 = makeHarness();
  let MF;
  try {
    MF = loadEngine(h1.sandbox);
  } catch (e) {
    bad('脚本可加载', e.message);
    summary();
    return;
  }
  assert(MF && typeof MF.renderListing === 'function' && typeof MF.renderCards === 'function',
    '导出 renderListing / renderCards');

  const info = MF.info();
  assert(info.width === 720 && info.height === 1280, '画布规格 720×1280', JSON.stringify(info));
  assert(/mp4/.test(info.mime), '优先选 MP4 容器（不支持才退 WebM）', info.mime || '(空)');

  // ---------- ① 房源实拍片 ----------
  const V = require(LIB);
  const listing = {
    id: 1,
    title: '万悦汇公寓2 精装两居 近15号线金福路站',
    community_name: '万悦汇公寓2',
    district: '两江新区',
    rooms: '2室1厅',
    facilities: '空调、洗衣机、宽带',
    price: 1800,
    price_unit: '元/月',
    station_name: '',
    images: ['runtime/a.jpg', 'runtime/b.jpg', 'runtime/c.jpg']
  };
  const plan = V.buildFilmPlan(listing, {
    copyText: '这套两居室在万悦汇公寓2，楼下就是金福路站，走三分钟。家电齐全，拎包入住。租金一千八，押一付一。，看房前可以核验产权。'
  });

  const h2 = makeHarness();
  const MF2 = loadEngine(h2.sandbox);

  let out = null;
  let progressSeen = [];
  try {
    const p = MF2.renderListing(plan, ['blob:1', 'blob:2', 'blob:3'], {
      capStart: V.CAP_START,
      capGap: V.CAP_GAP,
      onProgress(x) { progressSeen.push(x); }
    });
    await h2.flush();
    h2.pump(60000);
    out = await p;
  } catch (e) {
    bad('房源实拍片可渲染', e.message);
  }
  if (out) {
    ok('房源实拍片可渲染', out.ext + ' / ' + Math.round(plan.duration * 1000) / 1000 + 's');
    assert(out.ext === 'mp4', '输出扩展名 mp4', out.ext);
    assert(Math.abs(plan.duration - 11.8) < 0.01, '时长 11.8s', String(plan.duration));
    assert(plan.captions.length === 4, '文案切成 4 条字幕', String(plan.captions.length));
    assert(h2.drawCalls() > 500, '整条片都画了（绘制调用 > 500）', '实际 ' + h2.drawCalls());
    assert(progressSeen.length > 10 && progressSeen[progressSeen.length - 1] > 0.5, '进度回调覆盖中途', progressSeen.length + ' 次');
  }

  const t2 = h2.texts.join('\n');
  assert(/荷包/.test(t2) && /找房/.test(t2), '片尾品牌按两段绘制（荷包 / 找房）');
  assert(t2.indexOf('你想要的这里都有') >= 0, '片尾画了「你想要的这里都有」');
  // 2026-11-29 用户要求：画面只留「文案字幕 + 片尾字幕」，其它字卡全删
  assert(plan.shots.length === 4, '镜头为 3 实拍 + 片尾', '实际 ' + plan.shots.length);
  assert(t2.indexOf('实拍房源') < 0, '片头钩子卡已删除');
  assert(t2.indexOf('最近轨道站') < 0, '小区位置卡已删除');
  assert(t2.indexOf('￥') < 0, '价格大字卡已删除');
  assert(t2.indexOf('元/月') < 0, '价格单位没画进画面');

  // 字幕：至少 3 条真的上了画面
  const capHits = plan.captions.filter(c => t2.indexOf(c) >= 0).length;
  assert(capHits >= Math.min(3, plan.captions.length), '字幕进画面', capHits + '/' + plan.captions.length);

  // ---------- ③ 合规：画面里不许有联系方式 ----------
  const phoneHit = /(?<!\d)1[3-9]\d{9}(?!\d)/.exec(t2);
  assert(!phoneHit, '画面无手机号', phoneHit ? phoneHit[0] : '');
  assert(t2.indexOf('联系管理员') < 0 && t2.indexOf('加微信') < 0 && t2.indexOf('微信') < 0,
    '画面无「联系管理员 / 加微信 / 微信」字样');

  // ---------- ② 分镜字幕卡 ----------
  const h3 = makeHarness();
  const MF3 = loadEngine(h3.sandbox);
  const spec = {
    title: '单人口播数字人',
    aiLabel: 'AI生成 · 内容仅供房源信息参考',
    shots: [
      { start: 0, dur: 4, text: '这套房在万悦汇公寓2，实拍先给你看。' },
      { start: 4, dur: 5, text: '两室一厅，家电齐全，拎包入住。' },
      { start: 9, dur: 4, text: '租金一千八，看房前可核验。' }
    ]
  };
  let out3 = null;
  try {
    const p3 = MF3.renderCards(spec, {});
    await h3.flush();
    h3.pump(60000);
    out3 = await p3;
  } catch (e) {
    bad('分镜字幕卡可渲染', e.message);
  }
  if (out3) {
    ok('分镜字幕卡可渲染', out3.ext + ' / 13s');
    assert(h3.drawCalls() > 300, '字幕卡逐帧绘制', '实际 ' + h3.drawCalls());
  }
  const t3 = h3.texts.join('\n');
  assert(t3.indexOf('万悦汇公寓2') >= 0, '字幕卡出现分镜文案');
  assert(t3.indexOf('AI生成') >= 0, '字幕卡带 AI 生成显式标识（合规）');
  assert(t3.indexOf('荷包找房') >= 0, '字幕卡带品牌');
  assert(t3.indexOf('1 / 3') >= 0, '字幕卡有分镜进度');

  // ---------- ④ 空素材与坏链接的兜底 ----------
  const h4 = makeHarness();
  const MF4 = loadEngine(h4.sandbox);
  let out4 = null;
  try {
    const p4 = MF4.renderListing(plan, [''], {});
    await h4.flush();
    h4.pump(60000);
    out4 = await p4;
  } catch (e) {
    bad('无图也能出片（纯文字卡兜底）', e.message);
  }
  assert(!!out4, '无图也能出片（纯文字卡兜底）');

  summary();
}

function summary() {
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  if (fail) process.exitCode = 1;
}

main().catch(e => {
  console.error('自测本身出错：', e);
  process.exitCode = 1;
});
