// 一键打包存档：把整个项目（含 .git 历史与 .workbuddy/memory）压成一个 zip
// 用途：每次改动推完 Gitee 后跑一次，再覆盖到 WorkBuddy 资料库的同一个条目，云端始终是最新快照。
// 用法：npm run archive  [-- --out <目录>]
// 说明：不引第三方依赖；zip 用系统 python 的 zipfile 生成。当前固定为「资料库 → 荷包找房小程序-源码存档」节点 pJrYPSafR4RCHtDAO55rBD。

const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NODE_ID = 'pJrYPSafR4RCHtDAO55rBD';

function sh(cmd) {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) {
    return '';
  }
}

function two(n) { return n < 10 ? '0' + n : String(n); }

function stamp() {
  const d = new Date();
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
}

function argValue(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i > -1 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

const ZIPPER = [
  'import os, sys, zipfile',
  'root, out = sys.argv[1], sys.argv[2]',
  "skip = {'node_modules', 'logs', 'tmp', '.cache', 'trash'}",
  'n = 0',
  "with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:",
  '    for dp, dns, fns in os.walk(root):',
  '        dns[:] = [d for d in dns if d not in skip]',
  '        for fn in fns:',
  "            if fn.endswith(('.log', '.zip')) or fn.startswith('~$'):",
  '                continue',
  '            # 本地密钥文件不入档（.env / .env.local 等；.env.example 保留）',
  "            if fn == '.env' or (fn.startswith('.env.') and not fn.endswith('.example')):",
  '                continue',
  '            p = os.path.join(dp, fn)',
  '            rel = os.path.relpath(p, root).replace(os.sep, "/")',
  '            try:',
  '                z.write(p, rel)',
  '                n += 1',
  '            except OSError:',
  '                pass',
  "print(n, round(os.path.getsize(out) / 1024 / 1024, 2))",
].join('\n');

function runPython(args) {
  const bins = ['python3', 'python'];
  let lastErr = null;
  for (const bin of bins) {
    try {
      return execFileSync(bin, args, { cwd: ROOT, encoding: 'utf8' }).trim();
    } catch (e) {
      if (e && e.code === 'ENOENT') { lastErr = e; continue; }
      throw e;
    }
  }
  throw lastErr || new Error('找不到 python');
}

const sha = sh('git rev-parse --short HEAD') || 'nogit';
const dirty = sh('git status --porcelain');
const outDir = path.resolve(argValue('--out', path.join(ROOT, '..', '_archives')));
const outFile = path.join(outDir, 'hedong-src-' + stamp() + '-' + sha + '.zip');
const tmpPy = path.join(os.tmpdir(), 'hedong-pack-' + process.pid + '.py');

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(tmpPy, ZIPPER, 'utf8');

let printed = '';
try {
  printed = runPython([tmpPy, ROOT, outFile]);
} catch (e) {
  console.error('打包失败：' + ((e && e.message) || '需要系统 python 可用'));
  process.exit(1);
} finally {
  try { fs.unlinkSync(tmpPy); } catch (e) {}
}

const parts = printed.split(/\s+/);
console.log('存档：' + outFile);
console.log('文件数：' + (parts[0] || '?') + ' · 体积：' + (parts[1] || '?') + ' MB · 提交：' + sha);
console.log('含 .git 历史与 .workbuddy/memory；已排除 node_modules / 日志 / 旧 zip / .workbuddy/trash（含临时登录凭证）');
if (dirty) {
  console.log('⚠ 工作区有未提交改动：本次快照含这些改动，建议先提交再打包，快照才和提交号对得上。');
}
console.log('下一步：覆盖资料库同一节点 ' + NODE_ID + '（链接不变），再把标题改成新提交号');
