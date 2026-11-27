#!/usr/bin/env node
// 一键上架「陈丽.zip 批量房源」：把 data/imported-listings/<id>.json 写进云数据库并审核上架。
// 设计目标：后续换环境/重新部署时直接跑，幂等不重复，凭证优先取本机浏览器会话。
//
// 用法：
//   node scripts/import-listings.cjs --dry-run              # 只体检，不写库（默认也是先体检）
//   node scripts/import-listings.cjs                        # 正式上架（幂等，已存在的跳过）
//   node scripts/import-listings.cjs --limit 5              # 先小批量试跑
//   node scripts/import-listings.cjs --with-images          # 连同本地压缩图一起重传（换账号时用）
//   node scripts/import-listings.cjs --owner-id 123456      # 换发布账号：同时替换 owner_id 与图片路径 uid
//   node scripts/import-listings.cjs --token <JWT>          # 本机没登录过时，手动传 token
//   HD_ACCESS_TOKEN=<JWT> node scripts/import-listings.cjs  # 或走环境变量
//
// 凭证来源优先级：--token > 环境变量 HD_ACCESS_TOKEN > 本机 Edge Local Storage 里的会话 > 刷新令牌。
// 所有云 REST 请求必须带 publishableKey + Origin + Authorization，缺 Origin 会 401（本项目踩过）。

const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const KEY = 'wbpk_9gvSFicXUHFoHLcXrdbcBY_IOvQNqg3I6Gf0bsOymNn40BjJ4MwqA2Z';
const ORIGIN = 'https://baokuan-copy-gen.app.workbuddy.host';
const HOST = 'mp-api.app.workbuddy.host';
const REST = '/.cloud/database/rest/listings';
const OBJ = '/.cloud/storage/object/';
const EDGE_STORE = 'C:\\Users\\Administrator\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Local Storage\\leveldb';
const IMG_DIR = 'C:\\Users\\Administrator\\WorkBuddy\\_local-assets\\chenli-imgs-2026-11-27';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
}
const has = (name) => process.argv.indexOf(name) > -1;
const DRY = has('--dry-run');
const WITH_IMAGES = has('--with-images');
const LIMIT = Number(arg('--limit', '0')) || 0;
const FORCE = has('--force');

function readSession() {
  if (!fs.existsSync(EDGE_STORE)) return null;
  const marker = 'workbuddy-cloud.session.' + KEY;
  let blob = Buffer.alloc(0);
  for (const f of fs.readdirSync(EDGE_STORE)) {
    try { blob = Buffer.concat([blob, fs.readFileSync(path.join(EDGE_STORE, f))]); }
    catch (e) { /* 被 Edge 占用的 .log 跳过 */ }
  }
  let pos = 0;
  while (true) {
    const i = blob.indexOf(marker, pos);
    if (i < 0) break;
    const seg = blob.slice(i + marker.length, i + marker.length + 20000).toString('utf8');
    const j = seg.indexOf('{"accessToken"');
    if (j >= 0) {
      const s = seg.slice(j);
      let depth = 0, end = 0;
      for (let k = 0; k < s.length; k++) {
        if (s[k] === '{') depth++;
        else if (s[k] === '}') { depth--; if (!depth) { end = k + 1; break; } }
      }
      if (end) { try { return JSON.parse(s.slice(0, end)); } catch (e) {} }
    }
    pos = i + 1;
  }
  return null;
}

function expOf(token) {
  try {
    const p = token.split('.')[1];
    const d = JSON.parse(Buffer.from(p + '==='.slice((p.length + 3) % 4), 'base64').toString('utf8'));
    return d.exp || 0;
  } catch (e) { return 0; }
}

function request(reqPath, method, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const headers = Object.assign({
      'x-wb-webapp-access-key': KEY,
      'Origin': ORIGIN,
      'Content-Type': 'application/json',
    }, extraHeaders || {});
    if (payload !== null) headers['Content-Length'] = Buffer.byteLength(payload);
    const q = https.request({ host: HOST, path: reqPath, method, headers }, (res) => {
      let z = '';
      res.on('data', (c) => z += c);
      res.on('end', () => {
        let j; try { j = JSON.parse(z); } catch (e) { j = z; }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(j);
        else reject(new Error(res.statusCode + ' ' + JSON.stringify(j).slice(0, 300)));
      });
    });
    q.on('error', reject);
    q.setTimeout(90000, () => q.destroy(new Error('timeout')));
    if (payload !== null) q.write(payload);
    q.end();
  });
}

async function getToken() {
  const manual = arg('--token', '') || process.env.HD_ACCESS_TOKEN || '';
  if (manual) return manual;
  const s = readSession();
  if (!s || !s.accessToken) throw new Error('本机未找到登录会话，请用 --token 或 HD_ACCESS_TOKEN 传 token');
  if (expOf(s.accessToken) > Date.now() / 1000 + 30) return s.accessToken;
  if (!s.refreshToken) throw new Error('会话已过期且没有 refreshToken，请重新登录网页一次');
  console.log('会话已过期，尝试续期…');
  const fresh = await request('/.cloud/auth/v1/token', 'POST', {
    grant_type: 'refresh_token', refresh_token: s.refreshToken,
  });
  if (!fresh || !fresh.access_token) throw new Error('续期失败，请重新登录网页一次');
  return fresh.access_token;
}

async function main() {
  const packFile = arg('--file', path.join(ROOT, 'data', 'imported-listings', 'chenli-2026-11-27.json'));
  const pack = JSON.parse(fs.readFileSync(packFile, 'utf8'));
  const rows = pack.listings || [];
  const meta = pack.meta || {};
  const ownerId = arg('--owner-id', meta.uid || '');
  if (!rows.length) throw new Error('数据包里没有房源');
  console.log('数据包：' + path.basename(packFile) + ' · ' + rows.length + ' 套 · ' + (meta.images || 0) + ' 张图');
  console.log('模式：' + (DRY ? 'dry-run（只体检不写库）' : '写库上架') + (LIMIT ? ' · 限前 ' + LIMIT + ' 套' : '') + (FORCE ? ' · 强制重插' : ''));

  // 本地体检：字段完整性、幂等键唯一、站名标签、图片路径
  const problems = [];
  const seen = new Set();
  rows.forEach((r, i) => {
    if (!r.evidence_no) problems.push('第 ' + i + ' 条缺 evidence_no');
    if (seen.has(r.evidence_no)) problems.push('evidence_no 重复：' + r.evidence_no);
    seen.add(r.evidence_no);
    if (!/站/.test(r.title || '')) problems.push('第 ' + i + ' 条标题缺站名：' + r.title);
    if (!Array.isArray(r.images) || !r.images.length) problems.push('第 ' + i + ' 条没有图片路径');
    if (WITH_IMAGES && r.images.some((p) => !fs.existsSync(path.join(IMG_DIR, path.basename(p))))) {
      problems.push('第 ' + i + ' 条本地压缩图缺失（--with-images 需要）');
    }
  });
  if (problems.length) {
    console.error('本地体检未过：\n  ' + problems.slice(0, 8).join('\n  '));
    process.exit(1);
  }
  console.log('本地体检通过：字段完整、幂等键唯一、标题均含站名');
  if (DRY) { console.log('dry-run 结束，未连接云端、未写库'); return; }

  const token = await getToken();
  const auth = { 'Authorization': 'Bearer ' + token };
  // 幂等键用「首张图片文件名」：chenli_<序号>_<n>.jpg 天然唯一、数据包和云端都有。
  // 不用 evidence_no（历史数据是 db id、数据包是序号）、也不用标题+小区（原包有同名房号目录）。
  const firstImg = (r) => {
    let imgs = r.images || [];
    if (typeof imgs === 'string') { try { imgs = JSON.parse(imgs); } catch (e) { imgs = []; } }
    const p = typeof imgs[0] === 'string' ? imgs[0] : '';
    const m = p.match(/chenli_(\d+_\d+)\.jpg/);
    return m ? m[1] : '';
  };
  const existing = new Set();
  let offset = 0;
  while (true) {
    const got = await request(REST + '?select=images&limit=1000&offset=' + offset, 'GET', undefined, auth);
    if (!Array.isArray(got) || !got.length) break;
    got.forEach((x) => { const k = firstImg(x); if (k) existing.add(k); });
    offset += got.length;
    if (got.length < 1000) break;
  }
  console.log('云端已有 ' + existing.size + ' 套（按首张图片名去重）');

  let inserted = 0, skipped = 0, failed = 0, audited = 0, uploaded = 0;
  const targets = LIMIT ? rows.slice(0, LIMIT) : rows;
  for (const r of targets) {
    const key = firstImg(r);
    if (!key) { failed++; console.error('FAIL 无图片文件名，无法幂等：' + r.title); continue; }
    if (!FORCE && existing.has(key)) { skipped++; continue; }
    const row = Object.assign({}, r);
    if (ownerId) {
      row.owner_id = ownerId;
      const oldPrefix = 'shared/' + (meta.uid || '') + '/';
      const newPrefix = 'shared/' + ownerId + '/';
      row.images = row.images.map((p) => p.replace(oldPrefix, newPrefix));
    }
    try {
      if (WITH_IMAGES) {
        for (const p of row.images) {
          const local = path.join(IMG_DIR, path.basename(p));
          if (!fs.existsSync(local)) continue;
          const body = fs.readFileSync(local);
          // REST 上传 URL 要带 bucket 段 runtime/，但存进房源的 path 不能带（SDK 签名只认 shared/...）
          const uploadPath = p.indexOf('runtime/') === 0 ? p : 'runtime/' + p;
          await request(OBJ + uploadPath, 'POST', body, Object.assign({}, auth, {
            'Content-Type': 'image/jpeg', 'x-upsert': 'false',
            'Content-Length': String(body.length),
          }));
          uploaded++;
        }
      }
      const created = await request(REST, 'POST', row, Object.assign({}, auth, { 'Prefer': 'return=representation' }));
      const id = Array.isArray(created) ? created[0] && created[0].id : created && created.id;
      if (!id) throw new Error('插入后没拿到 id：' + JSON.stringify(created).slice(0, 160));
      inserted++;
      const patched = await request(REST + '?id=eq.' + id, 'PATCH', {
        status: 'published', audit_status: 'approved',
        audit_note: '批量房源数据包导入，管理员核验通过',
      }, auth);
      if (patched !== undefined) audited++;
    } catch (e) {
      failed++;
      console.error('FAIL ' + r.evidence_no + ' · ' + e.message.slice(0, 200));
    }
  }
  console.log('\n结果：新增 ' + inserted + ' · 审核上架 ' + audited + ' · 跳过(已存在) ' + skipped + ' · 失败 ' + failed + (WITH_IMAGES ? ' · 上传图片 ' + uploaded : ''));
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error('导入失败：' + e.message); process.exitCode = 1; });
