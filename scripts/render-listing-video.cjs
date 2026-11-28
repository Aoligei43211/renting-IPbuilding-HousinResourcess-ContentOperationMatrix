#!/usr/bin/env node
/**
 * 房源短视频 · 本机渲染器
 * ------------------------------------------------------------------
 * 为什么要在本机跑：HyperFrames 用 Chrome 逐帧截图再交给 ffmpeg 编码，
 * 云端那个静态托管沙箱既没有 Chrome 也没有 ffmpeg，跑不了。
 * 所以分工是 —— H5 负责选题和预览，本机负责出片。
 *
 * 用法：
 *   node scripts/render-listing-video.cjs --id 0            渲染第 1 套
 *   node scripts/render-listing-video.cjs --limit 10       渲染前 10 套
 *   node scripts/render-listing-video.cjs --all            全部（323 套，很慢）
 *   node scripts/render-listing-video.cjs --id 0 --copy "自己的文案"
 *   node scripts/render-listing-video.cjs --id 0 --dry     只生成工程，不渲染
 *
 * 依赖：ffmpeg/ffprobe（编码）、Chrome 或 Edge（截图）、hyperframes（npx 自动装）。
 * 三者任一缺失都能在这里看到明确提示。
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const V = require(path.join(ROOT, 'utils', 'listing-video.js'));
const KIT = path.join(ROOT, 'data', 'video-kit');
const OUT_DIR = path.join(ROOT, 'out', 'listing-films');
const WORK_DIR = path.join(ROOT, 'out', 'listing-film-work');

// ---------- 参数 ----------
function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--all') a.all = true;
    else if (k === '--dry') a.dry = true;
    else if (k === '--force') a.force = true;
    else if (k === '--help' || k === '-h') a.help = true;
    else if (k.startsWith('--')) { a[k.slice(2)] = argv[++i]; }
    else a._.push(k);
  }
  return a;
}

function help() {
  console.log(`
房源短视频渲染

  --id <n>        房源在数据包里的序号（从 0 开始）
  --limit <n>     批量渲染前 n 套
  --all           全部渲染
  --json <file>   指定房源数据包（默认 data/imported-listings/chenli-2026-11-27.json）
  --imgs <dir>    本地图片目录（默认 _local-assets/chenli-imgs-2026-11-27）
  --copy <text>   指定文案；不传则用本地文案引擎现生成
  --out <dir>     输出目录（默认 out/listing-films）
  --dry           只生成工程，不渲染
  --force         已存在的视频也重渲
  -h, --help      看这个
`);
}

// ---------- 环境探测 ----------
function firstExisting(list) {
  for (const p of list) {
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

function resolveFfmpeg() {
  const local = firstExisting([
    path.join(KIT, 'bin', 'ffmpeg.exe'),
    path.join(path.dirname(ROOT), '_tools', 'bin', 'ffmpeg.exe'),
    'C:/ffmpeg/bin/ffmpeg.exe',
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg'
  ]);
  if (local) return local;
  const r = cp.spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (!r.error && r.status === 0) return 'ffmpeg';
  return '';
}

function resolveBrowser() {
  return firstExisting([
    process.env.HYPERFRAMES_BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ]);
}

function resolveFfprobe(ff) {
  const guess = path.join(path.dirname(ff), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
  return fs.existsSync(guess) ? guess : '';
}

function checkEnv() {
  const ff = resolveFfmpeg();
  const fp = ff ? resolveFfprobe(ff) : '';
  const br = resolveBrowser();
  const missing = [];
  if (!ff) missing.push('ffmpeg（用于编码；装好后放进 data/video-kit/bin/ 或加入 PATH）');
  if (!fp) missing.push('ffprobe（和 ffmpeg 同目录，用于读取时长）');
  if (!br) missing.push('Chrome 或 Edge（用于逐帧截图）');
  const fonts = fs.existsSync(path.join(KIT, 'hd-regular.woff2'));
  if (!fonts) missing.push('中文字体子集（data/video-kit/hd-regular.woff2）');
  if (!fs.existsSync(path.join(KIT, 'gsap.min.js'))) missing.push('data/video-kit/gsap.min.js');
  return { ff, fp, br, missing };
}

// ---------- 房源与图片 ----------
function loadListings(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const arr = Array.isArray(raw) ? raw : (raw.listings || raw.items || []);
  return arr;
}

/** 云端路径 shared/xxx/listings/image/chenli_000_0.jpg → 本地 000_0.jpg */
function localImageName(remotePath) {
  const base = String(remotePath || '').split('/').pop();
  return base.replace(/^chenli_/, '');
}

function jpegSize(file) {
  const b = fs.readFileSync(file);
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    }
    i += 2 + len;
  }
  return { w: 0, h: 0 };
}

function slug(s) {
  // 中文小区名转不出可读英文，就别硬凑（"万悦汇公寓2" 会变成 "2"），统一落到 listing
  const ascii = String(s || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return ascii.length >= 3 ? ascii.slice(0, 32) : 'listing';
}

/**
 * 没传 --copy 时的默认文案。
 * 房源短视频要讲「这套房」，不是讲通用租房知识 —— 用事实稿，四句正好对应四个镜头：
 * 钩子 → 位置 → 户型配套 → 价格口径。
 */
function autoCopy(listing) {
  const name = String(listing.community_name || '').trim();
  const district = String(listing.district || '').trim();
  const station = V.extractStation(listing);
  const rooms = String(listing.rooms || '').trim();
  const facilities = String(listing.facilities || '').split(/[、,，]/).map(s => s.trim()).filter(Boolean).slice(0, 3).join('、');

  const parts = [];
  parts.push(name ? name + '这套，先看实拍' : '这套房子，先看实拍');
  if (district || station) {
    parts.push('位置在' + (district || '重庆') + (station ? '，最近' + station : ''));
  }
  if (rooms || facilities) {
    parts.push([rooms, facilities].filter(Boolean).join('，'));
  }
  parts.push('价格和户型以实拍和书面合同为准');
  return parts.join('。') + '。';
}

/**
 * 片尾只留品牌与一句定位，不放电话/微信 ——
 * 短视频平台对导流联系方式查得严，联系方式只留在小程序和 H5 详情页。
 */

// ---------- 生成工程 ----------
function buildProject(listing, index, opts) {
  const imgDir = opts.imgs;
  const workName = 'f' + String(index).padStart(3, '0');
  const dir = path.join(WORK_DIR, workName);
  fs.mkdirSync(path.join(dir, 'assets', 'fonts'), { recursive: true });

  const copyText = opts.copy || autoCopy(listing);
  const plan = V.buildFilmPlan(listing, {
    copyText: copyText,
    station: listing.station_name || listing.metro_station || ''
  });

  const names = [];
  const ratios = [];
  const remotes = (listing.images || []).slice(0, 3);
  remotes.forEach((p, i) => {
    const src = path.join(imgDir, localImageName(p));
    if (!fs.existsSync(src)) return;
    const name = 'p' + (i + 1) + '.jpg';
    fs.copyFileSync(src, path.join(dir, 'assets', name));
    const s = jpegSize(src);
    names.push(name);
    ratios.push(s.h ? +(s.w / s.h).toFixed(3) : 1);
  });

  if (!names.length) throw new Error('这套房源没有可用图片');

  fs.copyFileSync(path.join(KIT, 'gsap.min.js'), path.join(dir, 'gsap.min.js'));
  fs.copyFileSync(path.join(KIT, 'hd-regular.woff2'), path.join(dir, 'assets/fonts/hd-regular.woff2'));
  fs.copyFileSync(path.join(KIT, 'hd-bold.woff2'), path.join(dir, 'assets/fonts/hd-bold.woff2'));

  const html = V.buildComposition(plan, { imageNames: names, imageRatios: ratios });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  fs.writeFileSync(path.join(dir, 'hyperframes.json'), JSON.stringify({
    $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json',
    paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' },
    media: { autoProxy: true }
  }, null, 2));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2));

  return { dir, plan, copyText };
}

function render(dir, outFile, env, opts) {
  const envVars = Object.assign({}, process.env);
  // Windows 上环境变量键名可能是 Path 而不是 PATH，混着写会有两个键，子进程取到哪个不确定
  const pathKey = Object.keys(envVars).find(k => k.toLowerCase() === 'path') || 'PATH';
  envVars[pathKey] = path.dirname(env.ff) + path.delimiter + (envVars[pathKey] || '');
  envVars.HYPERFRAMES_FFMPEG_PATH = env.ff;
  if (env.fp) envVars.HYPERFRAMES_FFPROBE_PATH = env.fp;
  envVars.HYPERFRAMES_BROWSER_PATH = env.br;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });

  // 8GB 以下必须锁低内存模式：自动选路会挑到非截图捕获，在这类机器上卡死（实测 4 分钟 0 帧）
  const lowMem = require('os').totalmem() <= 9 * 1024 * 1024 * 1024;
  const cmd = ['--yes', 'hyperframes@0.9.104', 'render', '-o', outFile];
  if (lowMem) cmd.push('--low-memory-mode', '--workers=1');
  if (opts.fps) cmd.push('--fps', String(opts.fps));

  // 优先用项目里装好的 hyperframes 入口，用 node 直接跑 ——
  // Windows 下既不能 spawn .cmd（EINVAL），走 npx 又会被路径空格和中文坑。
  const localBin = path.join(ROOT, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
  const useLocal = fs.existsSync(localBin);
  const bin = useLocal ? process.execPath : 'npx';
  const argv = useLocal ? [localBin].concat(cmd.slice(2)) : cmd;

  // 输出直接落盘：同步 spawn 拿到的是结束后的一次性缓冲，
  // 一旦卡住就完全看不到进度；写成文件可以随时 tail。
  const logPath = path.join(dir, 'render.log');
  const fd = fs.openSync(logPath, 'w');
  const r = cp.spawnSync(bin, argv, { cwd: dir, env: envVars, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);

  const ok = fs.existsSync(outFile) && fs.statSync(outFile).size > 10000;
  let log = '';
  try { log = fs.readFileSync(logPath, 'utf8'); } catch (e) { /* 忽略 */ }
  const err = r.error ? ('spawn 失败：' + r.error.message + '\n') : '';
  return { ok, log: err + log, status: r.status };
}

// ---------- 主流程 ----------
function main() {
  const args = parseArgs(process.argv);
  if (args.help) return help();

  const env = checkEnv();
  if (env.missing.length) {
    console.error('环境不完整，先补齐：');
    env.missing.forEach(m => console.error('  ✗ ' + m));
    console.error('\n提示：ffmpeg 可以从 https://www.gyan.dev/ffmpeg/builds/ 下载，解压后把 bin 目录里的 ffmpeg.exe/ffprobe.exe 放进 data/video-kit/bin/。');
    process.exit(1);
  }

  const dataFile = args.json ? path.resolve(args.json) : path.join(ROOT, 'data/imported-listings/chenli-2026-11-27.json');
  const imgDir = args.imgs ? path.resolve(args.imgs) : path.join(ROOT, '..', '_local-assets', 'chenli-imgs-2026-11-27');
  const outDir = args.out ? path.resolve(args.out) : OUT_DIR;

  if (!fs.existsSync(dataFile)) {
    console.error('找不到房源数据包：' + dataFile);
    process.exit(1);
  }
  if (!fs.existsSync(imgDir)) {
    console.error('找不到本地图片目录：' + imgDir + '\n（第一次用请把陈丽图片包解压到该目录）');
    process.exit(1);
  }

  const all = loadListings(dataFile);
  let picked;
  if (args.all) picked = all.map((l, i) => ({ l, i }));
  else if (args.limit) picked = all.slice(0, Number(args.limit)).map((l, i) => ({ l, i }));
  else if (args.id != null) {
    const i = Number(args.id);
    if (!all[i]) { console.error('没有第 ' + i + ' 套，数据包共 ' + all.length + ' 套'); process.exit(1); }
    picked = [{ l: all[i], i }];
  } else {
    help();
    console.error('\n至少给一个 --id / --limit / --all');
    process.exit(1);
  }

  console.log('房源 ' + all.length + ' 套，本次处理 ' + picked.length + ' 套');
  console.log('ffmpeg : ' + env.ff);
  console.log('ffprobe: ' + (env.fp || '—'));
  console.log('browser: ' + env.br);

  const t0 = Date.now();
  let done = 0, skipped = 0, failed = 0;

  for (const item of picked) {
    const label = '[' + (done + skipped + failed + 1) + '/' + picked.length + '] #' + item.i + ' ' +
      (item.l.community_name || item.l.title || '');
    let proj;
    try {
      proj = buildProject(item.l, item.i, { imgs: imgDir, copy: args.copy });
    } catch (e) {
      failed++;
      console.log(label + ' → 生成失败：' + e.message);
      continue;
    }

    const outFile = path.join(outDir, String(item.i).padStart(3, '0') + '-' + slug(item.l.community_name) + '.mp4');
    if (!args.force && fs.existsSync(outFile)) {
      skipped++;
      console.log(label + ' → 已存在，跳过');
      continue;
    }
    if (args.dry) {
      done++;
      console.log(label + ' → 工程已生成 ' + proj.dir + '（--dry，不渲染）');
      continue;
    }

    const started = Date.now();
    const r = render(proj.dir, outFile, env, { fps: args.fps });
    const sec = ((Date.now() - started) / 1000).toFixed(0);
    if (r.ok) {
      done++;
      const mb = (fs.statSync(outFile).size / 1048576).toFixed(1);
      console.log(label + ' → 完成 ' + mb + 'MB / ' + sec + 's');
    } else {
      failed++;
      console.log(label + ' → 渲染失败（' + sec + 's）');
      const tail = (r.log || '').split('\n').filter(Boolean).slice(-6).join('\n    ');
      if (tail) console.log('    ' + tail);
    }
  }

  const mins = ((Date.now() - t0) / 60000).toFixed(1);
  console.log('\n完成 ' + done + ' 条，跳过 ' + skipped + '，失败 ' + failed + '，总耗时 ' + mins + ' 分钟');
  console.log('输出目录：' + outDir);
  if (failed) process.exit(1);
}

main();
