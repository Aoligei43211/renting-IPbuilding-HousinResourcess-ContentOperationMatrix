#!/usr/bin/env node
/**
 * 把 utils/listing-video.js 同步到 h5/public/listing-video.js
 * ------------------------------------------------------------------
 * H5 部署时只上传 h5/ 目录，拿不到仓库根目录的 utils/。
 * 所以这里复制一份「浏览器可直接 <script> 引入」的副本。
 * 唯一源仍是 utils/listing-video.js —— 不要手改 h5 里那份，doctor 会比对哈希。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'utils', 'listing-video.js');
const DST = path.join(ROOT, 'h5', 'public', 'listing-video.js');

function hash(s) {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16);
}

function build() {
  const src = fs.readFileSync(SRC, 'utf8');
  const banner = `/* 自动生成，请勿手改 —— 源文件 utils/listing-video.js（sha256:${hash(src)}）\n` +
                 `   同步命令：npm run sync:videolib */\n`;
  return banner + src;
}

const out = build();
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(DST) ? fs.readFileSync(DST, 'utf8') : '';
  if (cur === out) {
    console.log('h5/public/listing-video.js 与源文件一致');
    process.exit(0);
  }
  console.error('h5/public/listing-video.js 已过期，请运行 npm run sync:videolib');
  process.exit(1);
}

fs.writeFileSync(DST, out);
console.log('已同步 h5/public/listing-video.js（' + (out.length / 1024).toFixed(1) + 'KB）');
