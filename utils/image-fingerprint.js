// 房源图片内容指纹（双端共用纯算法，无平台 API）
// 用途：判断「同一套房源」——两张房源只要有任意一张图片相同/近似，即视为同一套。
//   s = SHA-256（精确）：图片字节完全一致时相同，换账号/换时间再传也逃不掉。
//   p = dHash 64bit（感知）：压缩、改尺寸、轻微调色后仍相同，识别同一张图的变体。
// 数据库按「任一图片 s 相同 或 p 汉明距离<=阈值」判重，见 server/db/2026-12-04-listing-unique-image.sql。
// 设计约束：本文件必须能在小程序与浏览器里以同一份代码运行，禁止 require 任何平台模块。

// ---------- SHA-256（纯 JS，避免依赖 crypto.subtle / wx 无 Web Crypto 的差异） ----------
var K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

function sha256Hex(input) {
  var bytes = (input instanceof Uint8Array) ? input : new Uint8Array(input || []);
  var len = bytes.length;
  // 长度按 64 位大端写入末尾；房源图片几 MB 量级，hi/lo 拆分不会丢精度
  var total = ((len + 9 + 63) >> 6) << 6;
  var msg = new Uint8Array(total);
  msg.set(bytes);
  msg[len] = 0x80;
  var bitLen = len * 8;
  var hi = Math.floor(bitLen / 0x100000000);
  var lo = bitLen >>> 0;
  msg[total - 8] = (hi >>> 24) & 255;
  msg[total - 7] = (hi >>> 16) & 255;
  msg[total - 6] = (hi >>> 8) & 255;
  msg[total - 5] = hi & 255;
  msg[total - 4] = (lo >>> 24) & 255;
  msg[total - 3] = (lo >>> 16) & 255;
  msg[total - 2] = (lo >>> 8) & 255;
  msg[total - 1] = lo & 255;

  var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  var w = new Int32Array(64);
  for (var off = 0; off < total; off += 64) {
    for (var t = 0; t < 16; t++) {
      var j = off + t * 4;
      w[t] = (msg[j] << 24) | (msg[j + 1] << 16) | (msg[j + 2] << 8) | msg[j + 3];
    }
    for (t = 16; t < 64; t++) {
      var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (t = 0; t < 64; t++) {
      var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      var ch = (e & f) ^ (~e & g);
      var t1 = (h + S1 + ch + K256[t] + w[t]) | 0;
      var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  var out = '';
  for (var k = 0; k < 8; k++) {
    var v = H[k] >>> 0;
    out += ('00000000' + v.toString(16)).slice(-8);
  }
  return out;
}

// ---------- dHash 64bit（感知指纹） ----------
// 输入 RGBA 像素数组 + 宽高（至少 9x8），输出 16 位 hex（64 bit）。
// 做法：取左上 9x8 灰度，逐行比较相邻两像素，左亮于右记 1，共 8x8=64 bit。
function dHashFromRGBA(rgba, w, h) {
  if (!rgba || !w || !h || w < 9 || h < 8) return '';
  var gray = new Uint8Array(w * h);
  for (var i = 0; i < w * h; i++) {
    var p = i * 4;
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  var out = '';
  var nibble = 0, cnt = 0;
  for (var y = 0; y < 8; y++) {
    for (var x = 0; x < 8; x++) {
      var a = gray[y * w + x], b = gray[y * w + x + 1];
      nibble = (nibble << 1) | (a > b ? 1 : 0);
      cnt++;
      if (cnt === 4) { out += nibble.toString(16); nibble = 0; cnt = 0; }
    }
  }
  return out;
}

// 两个 hex 指纹的汉明距离；长度不等/空值返回一个大于阈值的值（视为不同）
function hamming(a, b) {
  if (!a || !b || a.length !== b.length) return 999;
  var d = 0;
  for (var i = 0; i < a.length; i++) {
    var x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

module.exports = {
  sha256Hex: sha256Hex,
  dHashFromRGBA: dHashFromRGBA,
  hamming: hamming
};
