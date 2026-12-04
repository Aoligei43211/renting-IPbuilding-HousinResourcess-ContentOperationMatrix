#!/usr/bin/env node
'use strict';
// 房源图片指纹算法自检：SHA-256 标准向量 + dHash 感知稳定性。
// 纳入 npm test，保证双端共用的判重算法不被改坏。

var assert = require('assert');
var fp = require('../utils/image-fingerprint.js');

var pass = 0;
function ok(name) { pass++; console.log('PASS ' + name); }

// ---------- SHA-256 标准向量 ----------
var vectors = [
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['hello world', 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'],
  ['The quick brown fox jumps over the lazy dog', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592']
];
vectors.forEach(function (v, i) {
  assert.strictEqual(fp.sha256Hex(Buffer.from(v[0], 'utf8')), v[1], 'SHA-256 vector #' + i);
});
ok('SHA-256 标准向量（4 组）');

// 二进制输入（模拟图片字节）
var bin = Buffer.from([0, 1, 2, 253, 254, 255, 128, 64, 32]);
assert.strictEqual(fp.sha256Hex(bin.length === 9 && bin instanceof Uint8Array ? bin : new Uint8Array(bin)),
  fp.sha256Hex(new Uint8Array(bin)));
ok('SHA-256 接受二进制/Uint8Array 输入');

// ---------- dHash ----------
var W = 16, H = 9;
function gradient(invert) {
  var a = new Uint8ClampedArray(W * H * 4);
  for (var y = 0; y < H; y++) {
    for (var x = 0; x < W; x++) {
      var i = (y * W + x) * 4;
      var v = Math.round(x / (W - 1) * 255);
      a[i] = a[i + 1] = a[i + 2] = invert ? (255 - v) : v;
      a[i + 3] = 255;
    }
  }
  return a;
}
var dA = fp.dHashFromRGBA(gradient(false), W, H);
var dA2 = fp.dHashFromRGBA(gradient(false), W, H);
var dB = fp.dHashFromRGBA(gradient(true), W, H);
assert.strictEqual(dA.length, 16, 'dHash 为 64bit=16 hex');
assert.strictEqual(fp.hamming(dA, dA2), 0, '同图 dHash 距离 0');
assert.strictEqual(fp.hamming(dA, dB), 64, '反色图 dHash 距离 64');
ok('dHash 同图距离 0 / 反色距离 64');

// 轻微调色（模拟压缩/调色）应远小于「不同图」：把亮度整体 +/-8，比较关系基本不变
var shifted = new Uint8ClampedArray(gradient(false));
for (var i = 0; i < shifted.length; i += 4) {
  shifted[i] = Math.min(255, shifted[i] + 8);
  shifted[i + 1] = Math.min(255, shifted[i + 1] + 8);
  shifted[i + 2] = Math.min(255, shifted[i + 2] + 8);
}
var dS = fp.dHashFromRGBA(shifted, W, H);
assert.ok(fp.hamming(dA, dS) <= 6, '轻微调色的感知距离应 <= 6，实际 ' + fp.hamming(dA, dS));
ok('dHash 对轻微调色稳定（感知判重可用）');

// 尺寸过小返回空（降级信号）
assert.strictEqual(fp.dHashFromRGBA(new Uint8ClampedArray(4), 1, 1), '');
assert.strictEqual(fp.hamming('', 'ffffffffffffffff'), 999);
ok('dHash 小图/空值降级安全');

console.log('\nimage-fingerprint selftest: ' + pass + ' passed');
