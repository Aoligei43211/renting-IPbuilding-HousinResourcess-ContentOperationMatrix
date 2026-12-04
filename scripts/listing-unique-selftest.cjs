#!/usr/bin/env node
'use strict';
// 「同一套房源唯一」规则自检（离线，无云依赖）：
//   1) 房源落库时双端共用同一套指纹算法，口径一致（sha256 + dHash）；
//   2) 模拟数据库 listing_image_conflict 的判定口径：s 相同 / p 汉明<=6 / 路径相同；
//   3) 反例：不同图不判重；同图但都未上架不占用（占用只看 published+approved）。
// 与 server/db/2026-12-04-listing-unique-image.sql 的 SQL 判定保持同口径。

var assert = require('assert');
var FP = require('../utils/image-fingerprint.js');

var pass = 0;
function ok(name) { pass++; console.log('PASS ' + name); }

// 模拟一张 16x9 房源图的 RGBA 像素
function pic(seed) {
  var w = 16, h = 9;
  var a = new Uint8ClampedArray(w * h * 4);
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var i = (y * w + x) * 4;
      a[i] = (x * 17 + seed) % 256;
      a[i + 1] = (y * 29 + seed) % 256;
      a[i + 2] = (x * y + seed * 3) % 256;
      a[i + 3] = 255;
    }
  }
  return { rgba: a, w: w, h: h };
}
function fpOf(p) {
  return { s: FP.sha256Hex(p.rgba), p: FP.dHashFromRGBA(p.rgba, p.w, p.h) };
}

// 与 DB 的 listing_image_conflict 同口径
var HAM_THRESHOLD = 6;
function sameImage(a, b) {
  if (a.s && b.s && a.s === b.s) return true;                       // 精确
  if (FP.hamming(a.p, b.p) <= HAM_THRESHOLD) return true;            // 感知
  return false;
}
function conflict(newFps, newPaths, occupied) {
  // 路径完全相同（存量兜底）
  for (var i = 0; i < newPaths.length; i++) {
    if (occupied.paths.indexOf(newPaths[i]) >= 0) return true;
  }
  // 指纹命中
  for (var a = 0; a < newFps.length; a++) {
    for (var b = 0; b < occupied.fps.length; b++) {
      if (sameImage(newFps[a], occupied.fps[b])) return true;
    }
  }
  return false;
}

// ---------- 用例 1：同一张原图（字节一致）必判重 ----------
var p1 = pic(7);
var fp1 = fpOf(p1);
assert.strictEqual(conflict([fp1], ['shared/a/new_1.jpg'], { fps: [fp1], paths: ['shared/b/other_1.jpg'] }), true);
ok('同一原图换路径仍判重（精确指纹命中）');

// ---------- 用例 2：压缩/调色变体（字节不同，感知指纹近）判重 ----------
var shifted = { rgba: new Uint8ClampedArray(p1.rgba), w: p1.w, h: p1.h };
for (var i = 0; i < shifted.rgba.length; i += 4) {
  shifted.rgba[i] = Math.min(255, shifted.rgba[i] + 6);
  shifted.rgba[i + 1] = Math.min(255, shifted.rgba[i + 1] + 6);
  shifted.rgba[i + 2] = Math.min(255, shifted.rgba[i + 2] + 6);
}
var fpShift = fpOf(shifted);
assert.notStrictEqual(fp1.s, fpShift.s, '变体精确指纹应不同');
assert.strictEqual(conflict([fpShift], [], { fps: [fp1], paths: [] }), true);
ok('同一图轻压缩变体判重（感知指纹命中）');

// ---------- 用例 3：完全不同的图不判重 ----------
var p2 = pic(200);
var fp2 = fpOf(p2);
assert.ok(FP.hamming(fp1.p, fp2.p) > HAM_THRESHOLD, '不同图感知距离应超阈值');
assert.strictEqual(conflict([fp2], ['shared/a/x.jpg'], { fps: [fp1], paths: ['shared/b/y.jpg'] }), false);
ok('不同房源图不判重');

// ---------- 用例 4：存量无指纹，靠路径相同判重 ----------
var legacyPath = 'shared/uid/listings/image/chenli_000_0.jpg';
assert.strictEqual(conflict([{ s: '', p: '' }], [legacyPath], { fps: [], paths: [legacyPath] }), true);
assert.strictEqual(conflict([{ s: '', p: '' }], ['shared/uid/other.jpg'], { fps: [], paths: [legacyPath] }), false);
ok('存量房源靠图片路径兜底判重');

// ---------- 用例 5：多图房源任一图命中即同一套 ----------
var fpsMulti = [fpOf(pic(11)), fpOf(pic(22)), fpOf(pic(33))];
assert.strictEqual(conflict(fpsMulti, [], { fps: [fpOf(pic(22))], paths: [] }), true);
ok('同一套房任一房间图命中即判为同一套');

// ---------- 用例 6：占用状态只认 published+approved（下架即释放） ----------
function isOccupied(listing) {
  return listing.status === 'published' && listing.audit_status === 'approved';
}
assert.strictEqual(isOccupied({ status: 'published', audit_status: 'approved' }), true);
assert.strictEqual(isOccupied({ status: 'offline', audit_status: 'approved' }), false);
assert.strictEqual(isOccupied({ status: 'offline', audit_status: 'pending' }), false);
assert.strictEqual(isOccupied({ status: 'published', audit_status: 'pending' }), false);
ok('下架/待审核不占用，释放后可重新发布');

console.log('\nlisting-unique selftest: ' + pass + ' passed');
