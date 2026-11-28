/**
 * 手机端出片引擎（浏览器内录制，不依赖云端 / 不花钱）
 * ------------------------------------------------------------------
 * 电脑端用 HyperFrames（Chrome 逐帧截图 + ffmpeg）出高清 mp4；
 * 手机上没有 Chrome、没有 ffmpeg，所以这里换一条路：
 *   Canvas 2D 逐帧绘制 → captureStream → MediaRecorder → mp4（不支持时退 webm）。
 *
 * 两条渲染线共用同一份分镜计划（utils/listing-video.js 的 buildFilmPlan），
 * 所以「手机上看到的」和「电脑上渲出来的」是同一套镜头与文案。
 *
 * 注意：
 *   1. 录制是实时的（14.6 秒就要录 14.6 秒），录的时候不能锁屏、不能切后台，
 *      否则 rAF 被节流会导致掉帧。
 *   2. 输出是无声版。房源短视频平台（抖音/视频号/快手）发布时用自带配乐即可。
 *   3. 画 720×1280，与电脑端一致；1080 宽在双核机与低端安卓上会掉帧。
 */

(function (global) {
  'use strict';

  var W = 720;
  var H = 1280;
  var FPS = 30;

  var GROUND = '#0b0e11';
  var INK = '#f5f2ec';
  var MUTED = '#a9a49a';
  var ACCENT = '#e2703a';
  var ACCENT_SOFT = '#f6d9c8';
  var FONT = '-apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';

  // 字幕节奏（与 listing-video.js 的 CAP_START / CAP_GAP 对齐，可被 opts 覆盖）
  var CAP_START = 3.2;
  var CAP_GAP = 2.3;
  var CAP_DUR = 2.2;

  function f(weight, size) { return weight + ' ' + size + 'px ' + FONT; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function roundRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  // 等比裁切铺满（等价 CSS object-fit: cover），zoom 用于缓慢推近
  function drawCover(ctx, img, dx, dy, dw, dh, zoom) {
    var z = zoom || 1;
    var ir = img.width / img.height;
    var br = dw / dh;
    var sw, sh, sx, sy;
    if (ir > br) { sh = img.height; sw = sh * br; sx = (img.width - sw) / 2; sy = 0; }
    else { sw = img.width; sh = sw / br; sx = 0; sy = (img.height - sh) / 2; }
    var zw = sw / z;
    var zh = sh / z;
    sx += (sw - zw) / 2;
    sy += (sh - zh) / 2;
    ctx.drawImage(img, sx, sy, zw, zh, dx, dy, dw, dh);
  }

  // 中文按字断行；行首不放收尾标点
  function wrapLines(ctx, text, maxWidth, maxLines) {
    var chars = String(text == null ? '' : text).split('');
    var lines = [];
    var cur = '';
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      var test = cur + ch;
      if (cur && ctx.measureText(test).width > maxWidth) {
        if (/[，。、；：！？）》」’”,.!?;:)]/.test(ch)) { cur = test; continue; }
        lines.push(cur);
        cur = ch;
        if (lines.length >= maxLines) { cur = ''; break; }
      } else {
        cur = test;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length >= maxLines) {
      var used = lines.join('').length;
      if (used < chars.length) {
        var last = lines[maxLines - 1] || '';
        lines[maxLines - 1] = last.slice(0, Math.max(1, last.length - 1)) + '…';
      }
    }
    return lines;
  }

  function fitFont(ctx, text, maxWidth, startSize, minSize, weight) {
    var size = startSize;
    while (size > minSize) {
      ctx.font = f(weight || 700, size);
      if (ctx.measureText(text).width <= maxWidth) break;
      size -= 1;
    }
    ctx.font = f(weight || 700, size);
    return size;
  }

  // ---------- 能力检测 ----------
  function mimeCandidates() {
    return [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
  }

  function pickMime() {
    if (!global.MediaRecorder) return '';
    var list = mimeCandidates();
    if (!global.MediaRecorder.isTypeSupported) return 'video/webm';
    for (var i = 0; i < list.length; i++) {
      if (global.MediaRecorder.isTypeSupported(list[i])) return list[i];
    }
    return '';
  }

  function supported() {
    return !!(global.MediaRecorder &&
      global.HTMLCanvasElement &&
      global.HTMLCanvasElement.prototype.captureStream &&
      global.Blob && global.URL && global.URL.createObjectURL);
  }

  function loadImage(url) {
    return new Promise(function (resolve) {
      if (!url) return resolve(null);
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      try { im.src = url; } catch (e) { resolve(null); }
    });
  }

  // ---------- 分镜绘制：房源实拍片 ----------
  function alphaOf(shot, t) {
    var fade = 0.3;
    var a = (t - shot.start) / fade;
    var b = (shot.start + shot.dur - t) / fade;
    if (shot.start <= 0 && t >= 0) a = 1;
    return clamp(Math.min(a, b, 1), 0, 1);
  }

  function drawHook(ctx, plan, lt) {
    var lines = (plan.hookLines && plan.hookLines.length) ? plan.hookLines : [plan.hook || '这套房，实拍先看'];
    var size = Math.max(38, Math.min(66, plan.hookSize || 58));
    var lh = Math.round(size * 1.26);
    var total = 22 + 30 + lines.length * lh + 34 + 5;
    var x = 64;
    var y = Math.round((H - total) / 2);
    var rise = clamp(1 - lt / 0.6, 0, 1) * 22;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.fillStyle = ACCENT;
    ctx.font = f(700, 22);
    ctx.fillText((plan.district || '重庆') + ' · 实拍房源', x, y + rise);

    y += 22 + 30;
    ctx.fillStyle = INK;
    ctx.font = f(800, size);
    for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, y + i * lh + rise);

    y += lines.length * lh + 34;
    ctx.fillStyle = ACCENT;
    roundRect(ctx, x, y + rise, 76, 5, 3);
    ctx.fill();
  }

  function pill(ctx, text, x, y) {
    ctx.font = f(400, 26);
    var w = ctx.measureText(text).width + 40;
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    roundRect(ctx, x, y, w, 50, 25);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.30)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, 50, 25);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 20, y + 26);
    return w;
  }

  function drawPhoto(ctx, plan, shot, idx, imgs, lt) {
    var img = imgs[idx - 1];
    var land = img ? (img.width > img.height * 1.02) : false;
    var ph = land ? 640 : H;

    if (img) {
      var p = clamp(lt / (shot.dur + 0.4), 0, 1);
      // 横图只占上半屏，下半屏用同一张图压暗铺底，避免大片纯黑显得像没加载出来
      if (land) {
        ctx.save();
        ctx.globalAlpha = 0.24;
        drawCover(ctx, img, 0, 0, W, H, 1.06);
        ctx.restore();
      }
      drawCover(ctx, img, 0, 0, W, ph, 1.10 - 0.10 * p);
    }

    var g = ctx.createLinearGradient(0, 0, 0, H);
    if (land) {
      g.addColorStop(0, 'rgba(11,14,17,.34)');
      g.addColorStop(0.30, 'rgba(11,14,17,0)');
      g.addColorStop(0.52, 'rgba(11,14,17,.58)');
      g.addColorStop(1, 'rgba(11,14,17,.97)');
    } else {
      g.addColorStop(0, 'rgba(11,14,17,.66)');
      g.addColorStop(0.30, 'rgba(11,14,17,.06)');
      g.addColorStop(0.62, 'rgba(11,14,17,.42)');
      g.addColorStop(1, 'rgba(11,14,17,.92)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    var baseY = H - 186;
    var rise = clamp(1 - lt / 0.55, 0, 1) * 22;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    if (idx === 1) {
      var hasSub = !!(plan.station || plan.community);
      var blockH = 38 + 16 + 60 + (hasSub ? 12 + 38 : 0);
      var y = baseY - blockH + rise;

      ctx.font = f(700, 20);
      var tagW = ctx.measureText(plan.district || '重庆').width + 30;
      ctx.fillStyle = ACCENT;
      roundRect(ctx, 52, y, tagW, 38, 6);
      ctx.fill();
      ctx.fillStyle = '#1a1207';
      ctx.textBaseline = 'middle';
      ctx.fillText(plan.district || '重庆', 67, y + 20);
      ctx.textBaseline = 'top';

      y += 38 + 16;
      ctx.fillStyle = '#fff';
      ctx.font = f(800, 50);
      ctx.shadowColor = 'rgba(0,0,0,.55)';
      ctx.shadowBlur = 18;
      ctx.fillText(String(plan.community || '房源').slice(0, 12), 52, y);
      ctx.shadowBlur = 0;

      y += 60 + 12;
      if (plan.station) {
        ctx.font = f(400, 27);
        ctx.fillStyle = '#eae5dc';
        ctx.fillText('最近轨道站 ', 52, y);
        var w = ctx.measureText('最近轨道站 ').width;
        ctx.fillStyle = ACCENT_SOFT;
        ctx.font = f(700, 27);
        ctx.fillText(plan.station, 52 + w, y);
      } else {
        ctx.font = f(400, 27);
        ctx.fillStyle = '#eae5dc';
        ctx.fillText(plan.community || '', 52, y);
      }
      return;
    }

    if (idx === 2) {
      var facts = [];
      if (plan.rooms) facts.push(plan.rooms);
      String(plan.facilities || '').split(/[、,，]/).forEach(function (x) {
        var t = String(x || '').trim();
        if (t && facts.length < 4) facts.push(t);
      });
      // 两行排布：先量宽度再决定换行位置
      var rows = [];
      var cur = [];
      var curW = 0;
      var maxW = W - 104;
      facts.forEach(function (t) {
        ctx.font = f(400, 26);
        var w = ctx.measureText(t).width + 40;
        if (curW + w + (cur.length ? 12 : 0) > maxW && cur.length) {
          rows.push(cur); cur = []; curW = 0;
        }
        curW += w + (cur.length ? 12 : 0);
        cur.push({ text: t, w: w });
      });
      if (cur.length) rows.push(cur);
      rows = rows.slice(0, 2);

      var totalH = rows.length * 50 + (rows.length - 1) * 12;
      var fy = baseY - totalH + rise;
      rows.forEach(function (row, ri) {
        var x = 52;
        row.forEach(function (item) {
          pill(ctx, item.text, x, fy + ri * 62);
          x += item.w + 12;
        });
      });
      return;
    }

    // 价格
    var py = baseY - 126 + rise;
    ctx.fillStyle = '#fff';
    ctx.font = f(800, 76);
    ctx.shadowColor = 'rgba(0,0,0,.5)';
    ctx.shadowBlur = 16;
    ctx.fillText(plan.priceText || '价格面议', 52, py);
    ctx.shadowBlur = 0;
    if (plan.priceUnit) {
      var pw = ctx.measureText(plan.priceText || '').width;
      ctx.fillStyle = ACCENT_SOFT;
      ctx.font = f(600, 26);
      ctx.fillText(plan.priceUnit, 52 + pw + 10, py + 48);
    }
    ctx.fillStyle = MUTED;
    ctx.font = f(400, 24);
    ctx.fillText(plan.priceNote || '实拍图 · 看房前可核验', 52, py + 96);
  }

  function drawOutro(ctx, plan) {
    var brand = String(plan.brand || '荷包找房');
    var head = brand.slice(0, 2);
    var tail = brand.slice(2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = f(800, 46);
    var w1 = ctx.measureText(head).width;
    var w2 = ctx.measureText(tail).width;
    var x = (W - (w1 + w2)) / 2;
    var y = H / 2 - 66;
    ctx.fillStyle = INK;
    ctx.fillText(head, x, y);
    ctx.fillStyle = ACCENT;
    ctx.fillText(tail, x + w1, y);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#8d8a83';
    ctx.font = f(400, 27);
    ctx.fillText('你想要的这里都有', W / 2, y + 66);
  }

  function drawCaptions(ctx, plan, t, capStart, capGap, capDur) {
    var caps = plan.captions || [];
    if (!caps.length) return;
    for (var i = 0; i < caps.length; i++) {
      var st = capStart + i * capGap;
      var en = st + capDur;
      if (t < st - 0.02 || t > en) continue;
      var a = clamp(Math.min((t - st) / 0.28, (en - t) / 0.26, 1), 0, 1);
      if (a <= 0) continue;

      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      fitFont(ctx, caps[i], W - 96, 24, 18, 700);
      ctx.shadowColor = 'rgba(0,0,0,.92)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#fff';
      ctx.fillText(caps[i], W / 2, H - 52);
      ctx.restore();
    }
  }

  function drawListingFrame(ctx, plan, imgs, t, timing) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = GROUND;
    ctx.fillRect(0, 0, W, H);

    var shots = plan.shots || [];
    for (var i = 0; i < shots.length; i++) {
      var s = shots[i];
      if (t < s.start - 0.02 || t > s.start + s.dur + 0.02) continue;
      var a = alphaOf(s, t);
      if (a <= 0) continue;
      ctx.save();
      ctx.globalAlpha = a;
      if (i === 0) drawHook(ctx, plan, t - s.start);
      else if (i === shots.length - 1) drawOutro(ctx, plan);
      else drawPhoto(ctx, plan, s, i, imgs, t - s.start);
      ctx.restore();
    }

    drawCaptions(ctx, plan, t, timing.capStart, timing.capGap, timing.capDur);
  }

  // ---------- 分镜字幕卡（script / talking / drama 共用） ----------
  function drawCardFrame(ctx, spec, t) {
    var g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#11161d');
    g.addColorStop(0.55, '#0c1015');
    g.addColorStop(1, '#080a0d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    var shot = null;
    var si = 0;
    var shots = spec.shots || [];
    for (var i = 0; i < shots.length; i++) {
      var s = shots[i];
      if (t >= s.start && t < s.start + s.dur) { shot = s; si = i; break; }
    }
    if (!shot) { shot = shots[shots.length - 1] || { text: '', start: 0, dur: 1 }; si = shots.length - 1; }
    var lt = t - shot.start;

    var img = (shot.img != null && spec.images) ? spec.images[shot.img] : null;
    if (img) {
      var p = clamp(lt / Math.max(1, shot.dur), 0, 1);
      drawCover(ctx, img, 0, 0, W, H, 1.07 - 0.07 * p);
      ctx.fillStyle = 'rgba(8,10,13,.74)';
      ctx.fillRect(0, 0, W, H);
      var gb = ctx.createLinearGradient(0, H * 0.35, 0, H);
      gb.addColorStop(0, 'rgba(8,10,13,.10)');
      gb.addColorStop(1, 'rgba(8,10,13,.92)');
      ctx.fillStyle = gb;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // 顶部标题
    ctx.fillStyle = ACCENT;
    ctx.font = f(700, 22);
    ctx.fillText(spec.title || '分镜字幕卡', 56, 92);
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.fillRect(56, 132, W - 112, 1);

    // 主文案
    var text = String(shot.text || '');
    ctx.font = f(800, 58);
    var lines = wrapLines(ctx, text, W - 128, 5);
    var lh = 74;
    var totalH = lines.length * lh;
    var y = Math.round(H * 0.44 - totalH / 2) + clamp(1 - lt / 0.5, 0, 1) * 18;
    ctx.fillStyle = INK;
    ctx.font = f(800, 58);
    for (var k = 0; k < lines.length; k++) ctx.fillText(lines[k], 64, y + k * lh);

    // 进度与品牌
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.font = f(400, 22);
    ctx.textAlign = 'right';
    ctx.fillText((si + 1) + ' / ' + Math.max(1, shots.length), W - 56, 92);

    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = f(800, 30);
    ctx.fillText('荷包找房', W / 2, H - 176);
    ctx.fillStyle = 'rgba(169,164,154,.85)';
    ctx.font = f(400, 19);
    ctx.fillText(spec.aiLabel || 'AI生成 · 内容仅供房源信息参考', W / 2, H - 132);
  }

  // ---------- 录制 ----------
  function makeCanvas(host) {
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    if (host) {
      // 挂进页面：一是给用户看实时画面，二是部分浏览器对未挂载画布的
      // captureStream 只出黑帧，挂上去最稳。
      c.style.cssText = 'width:100%;max-width:280px;border-radius:12px;background:#000;display:block;margin:10px auto 0';
      host.appendChild(c);
    } else {
      c.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      if (document.body) document.body.appendChild(c);
    }
    return c;
  }

  function record(canvas, durationSec, draw, onProgress) {
    return new Promise(function (resolve, reject) {
      var mime = pickMime();
      if (!mime) return reject(new Error('这台设备的浏览器不支持录制视频（需要 MediaRecorder）'));

      var stream;
      try { stream = canvas.captureStream(FPS); }
      catch (e) { return reject(new Error('画布录制没启动：' + ((e && e.message) || '未知原因'))); }

      var rec;
      try { rec = new global.MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3500000 }); }
      catch (e) {
        try { rec = new global.MediaRecorder(stream); }
        catch (e2) { return reject(new Error('录制器启动失败：' + ((e2 && e2.message) || ''))); }
      }

      var chunks = [];
      var finished = false;
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onerror = function (e) {
        if (finished) return;
        finished = true;
        reject(new Error('录制出错：' + ((e && e.error && e.error.message) || '请重试')));
      };
      rec.onstop = function () {
        if (finished) return;
        finished = true;
        if (!chunks.length) return reject(new Error('没有录到画面，请保持屏幕常亮后重试'));
        var type = mime.split(';')[0];
        var blob = new Blob(chunks, { type: type });
        if (blob.size < 20000) return reject(new Error('录出来的文件异常小，可能被系统中断了，请重试'));
        resolve({ blob: blob, mime: mime, ext: type === 'video/mp4' ? 'mp4' : 'webm' });
      };

      var t0 = 0;
      var stopped = false;
      function loop(now) {
        if (finished) return;
        if (!t0) t0 = now;
        var t = (now - t0) / 1000;
        if (t >= durationSec) {
          draw(durationSec);
          if (!stopped) { stopped = true; try { rec.stop(); } catch (e) { /* 已停 */ } }
          return;
        }
        draw(t);
        if (onProgress) onProgress(clamp(t / durationSec, 0, 1));
        global.requestAnimationFrame(loop);
      }

      draw(0);
      try { rec.start(); } catch (e) { return reject(new Error('录制没开始：' + ((e && e.message) || ''))); }
      global.requestAnimationFrame(loop);
    });
  }

  /**
   * 房源实拍短片：手机端出片
   * @param {object} plan   HDListingVideo.buildFilmPlan 的结果
   * @param {string[]} urls 前 3 张图的 blob/objectURL（必须同源，否则画布被污染无法录制）
   * @param {object} opts   { onProgress(0~1), capStart, capGap, capDur }
   */
  async function renderListing(plan, urls, opts) {
    var o = opts || {};
    var imgs = await Promise.all((urls || []).slice(0, 3).map(loadImage));
    var canvas = makeCanvas(o.canvasHost);
    var ctx = canvas.getContext('2d');
    var timing = {
      capStart: o.capStart != null ? o.capStart : CAP_START,
      capGap: o.capGap != null ? o.capGap : CAP_GAP,
      capDur: o.capDur != null ? o.capDur : CAP_DUR
    };
    var duration = Number(plan.duration) || 14.6;
    return record(canvas, duration, function (t) {
      drawListingFrame(ctx, plan, imgs, t, timing);
    }, o.onProgress);
  }

  /**
   * 分镜字幕卡：手机端出片（script / talking / drama 共用）
   * @param {object} spec { title, aiLabel, shots:[{start,dur,text,img}], images:[Image] }
   */
  async function renderCards(spec, opts) {
    var o = opts || {};
    var canvas = makeCanvas(o.canvasHost);
    var ctx = canvas.getContext('2d');
    var duration = 0;
    (spec.shots || []).forEach(function (s) { duration = Math.max(duration, s.start + s.dur); });
    duration = Math.min(duration, 90) || 6;
    return record(canvas, duration, function (t) {
      drawCardFrame(ctx, spec, Math.min(t, duration - 0.05));
    }, o.onProgress);
  }

  global.HDMobileFilm = {
    supported: supported,
    info: function () { return { supported: supported(), mime: pickMime(), width: W, height: H, fps: FPS }; },
    renderListing: renderListing,
    renderCards: renderCards,
    loadImage: loadImage,
    W: W,
    H: H
  };
})(typeof self !== 'undefined' ? self : this);
