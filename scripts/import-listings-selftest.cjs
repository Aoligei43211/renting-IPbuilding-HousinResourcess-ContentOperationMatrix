#!/usr/bin/env node
// 房源数据包自检：保证「后续直接跑」的数据包完整、幂等键唯一、标题带站名、身份口径对。
// 不联网、不写库，only 本地文件校验。接入 npm test。

const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const packFile = path.join(root, 'data', 'imported-listings', 'chenli-2026-11-27.json');
let pass = 0, fail = 0;
function ck(name, ok, detail) {
  if (ok) { pass++; console.log('ok ' + name); }
  else { fail++; console.log('NOT OK ' + name + (detail ? ' :: ' + detail : '')); }
}

if (!fs.existsSync(packFile)) {
  console.error('NOT OK 数据包存在 :: ' + packFile);
  process.exit(1);
}
const pack = JSON.parse(fs.readFileSync(packFile, 'utf8'));
const rows = pack.listings || [];
const meta = pack.meta || {};

ck('数据包 323 套房源', rows.length === 323, '实际 ' + rows.length);
ck('meta 数量与明细一致', meta.listings === rows.length, 'meta=' + meta.listings);
ck('图片 2135 张', (meta.images || 0) === 2135, 'meta=' + meta.images);
ck('站点映射 80 条', Object.keys(pack.stations || {}).length === 80, '实际 ' + Object.keys(pack.stations || {}).length);

const ids = new Set();
let dup = 0;
rows.forEach(function (r) { if (ids.has(r.evidence_no)) dup++; ids.add(r.evidence_no); });
ck('evidence_no 唯一（幂等键）', dup === 0 && rows.every(function (r) { return !!r.evidence_no; }), '重复 ' + dup);

const noStation = rows.filter(function (r) { return !/站/.test(r.title || ''); });
ck('标题全带「近 X 号线 XX 站」', noStation.length === 0, noStation.length + ' 条缺站名');
const noImage = rows.filter(function (r) { return !Array.isArray(r.images) || !r.images.length; });
ck('每套都有云端图片路径', noImage.length === 0, noImage.length + ' 条缺图');
const badPath = rows.filter(function (r) {
  return (r.images || []).some(function (p) { return p.indexOf('runtime/shared/' + meta.uid + '/listings/image/') !== 0; });
});
ck('图片路径统一在当前账号下', badPath.length === 0, badPath.length + ' 条路径异常');

const wrongIdentity = rows.filter(function (r) {
  return r.vertical !== 'rental' || r.publisher_type !== 'operator' || r.publisher_kind !== 'org';
});
ck('身份口径统一：出租·托管机构', wrongIdentity.length === 0, wrongIdentity.length + ' 条不符');
const wrongDistrict = rows.filter(function (r) { return r.city !== '重庆' || r.district !== '两江新区'; });
ck('城市/区域统一：重庆·两江新区', wrongDistrict.length === 0, wrongDistrict.length + ' 条不符');
const noPrice = rows.filter(function (r) { return r.price !== undefined && r.price !== null; });
ck('价格留空（页面显示面议）', noPrice.length === 0, noPrice.length + ' 条有价格');

const noTruth = rows.filter(function (r) { return r.truth_pledged !== true || !r.evidence_type || !r.evidence_no; });
ck('真实性承诺 + 凭证齐全', noTruth.length === 0, noTruth.length + ' 条不符');

const script = path.join(root, 'scripts', 'import-listings.cjs');
const src = fs.readFileSync(script, 'utf8');
ck('上架脚本支持 dry-run', src.indexOf('--dry-run') >= 0);
ck('上架脚本按首张图片名幂等', src.indexOf('existing.has(key)') >= 0 && src.indexOf('chenli_(\\d+_\\d+)\\.jpg') >= 0);
ck('上架脚本会审核上架', src.indexOf("audit_status: 'approved'") >= 0);
ck('上架脚本带 Origin 头', src.indexOf("'Origin': ORIGIN") >= 0 || src.indexOf('Origin: ORIGIN') >= 0);

console.log('PASS=' + pass + ' FAIL=' + fail);
process.exit(fail ? 1 : 0);
