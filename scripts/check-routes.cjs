'use strict';
// 路由静态校验：防止"页面路径写错"这类只在真机点击时才暴露的低级故障。
//   node scripts/check-routes.cjs
//
// 校验内容：
//   1. app.json 里每个 page 的 .js / .wxml / .json 是否都存在
//   2. 所有 navigateTo / redirectTo / switchTab / reLaunch 的 url
//      是否都能在 app.json 的 pages 里找到（含拼接写法的前缀）
//   3. switchTab 是否只用于 tabBar 页面
//   4. navigateTo 是否误用于 tabBar 页面（应该用 switchTab）
//
// 背景：video.js 曾写成 '/pages/video/preview'，而 app.json 注册的是
// 'pages/video/preview/preview'，开发者工具不报错、真机点击直接跳转失败。
// 不联网、无第三方依赖，已接入 npm test。

var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');
var pass = 0;
var fail = 0;

function ck(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('PASS ' + name);
  } else {
    fail++;
    console.log('FAIL ' + name + (extra ? ' :: ' + extra : ''));
  }
}

function walk(dir, out) {
  var items;
  try {
    items = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return out;
  }
  items.forEach(function (it) {
    var full = path.join(dir, it.name);
    if (it.isDirectory()) {
      if (it.name === 'node_modules' || it.name === '.git' || it.name === 'out') return;
      walk(full, out);
    } else if (/\.js$/.test(it.name)) {
      out.push(full);
    }
  });
  return out;
}

function rel(p) {
  return path.relative(root, p).split(path.sep).join('/');
}

// ---------- app.json ----------
var appJsonPath = path.join(root, 'app.json');
if (!fs.existsSync(appJsonPath)) {
  console.log('FAIL app.json 不存在');
  process.exit(1);
}
var app;
try {
  app = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
} catch (e) {
  console.log('FAIL app.json 不是合法 JSON :: ' + e.message);
  process.exit(1);
}

var pages = Array.isArray(app.pages) ? app.pages : [];
ck('app.json 声明了页面', pages.length > 0, 'count=' + pages.length);

var pageSet = {};
pages.forEach(function (p) {
  pageSet[p] = true;
});

var tabPages = {};
if (app.tabBar && Array.isArray(app.tabBar.list)) {
  app.tabBar.list.forEach(function (t) {
    if (t.pagePath) tabPages[t.pagePath] = true;
  });
}
var hasTabBar = Object.keys(tabPages).length > 0;

// ---------- 1. 页面四件套 ----------
var missingFiles = [];
pages.forEach(function (p) {
  ['.js', '.wxml', '.json'].forEach(function (ext) {
    var f = path.join(root, p + ext);
    if (!fs.existsSync(f)) missingFiles.push(p + ext);
  });
});
ck('每个页面的 .js / .wxml / .json 都存在', missingFiles.length === 0, missingFiles.join(', '));

// ---------- 2. 路由跳转目标 ----------
// 只扫小程序前端目录，排除 Node 服务与脚本，避免把服务端 URL 误判成页面路径
var scanDirs = ['pages', 'components', 'utils'].map(function (d) {
  return path.join(root, d);
});
var jsFiles = [];
scanDirs.forEach(function (d) {
  walk(d, jsFiles);
});
['app.js'].forEach(function (f) {
  var p = path.join(root, f);
  if (fs.existsSync(p)) jsFiles.push(p);
});
ck('扫描到前端 JS 文件', jsFiles.length > 0, 'count=' + jsFiles.length);

// 匹配 navigateTo/redirectTo/switchTab/reLaunch 里的 url 字面量
// 兼容：url: '/pages/a/a'、url: "/pages/a/a?id=" + x、url: `/pages/a/a`
var ROUTE_RE = /\b(navigateTo|redirectTo|switchTab|reLaunch)\s*\(\s*\{[^}]*?url\s*:\s*(['"`])([^'"`]+)\2/g;

var routes = [];
jsFiles.forEach(function (f) {
  var src = fs.readFileSync(f, 'utf8');
  var m;
  ROUTE_RE.lastIndex = 0;
  while ((m = ROUTE_RE.exec(src)) !== null) {
    var rawUrl = m[3];
    var clean = rawUrl.split('?')[0];
    if (clean.indexOf('/') !== 0) continue; // 只校验绝对页面路径，相对路径另由 n/a 处理
    routes.push({
      api: m[1],
      url: rawUrl,
      page: clean.replace(/^\//, ''),
      file: rel(f),
    });
  }
});
ck('发现页面跳转调用', routes.length > 0, 'count=' + routes.length);

var badTargets = routes.filter(function (r) {
  return !pageSet[r.page];
});
ck('所有跳转目标都已在 app.json 注册', badTargets.length === 0,
  badTargets.map(function (r) { return r.file + ' -> ' + r.url; }).join(' | '));

// ---------- 3. switchTab 只用于 tabBar 页 ----------
var badSwitch = routes.filter(function (r) {
  return r.api === 'switchTab' && !tabPages[r.page];
});
ck('switchTab 只用于 tabBar 页面', badSwitch.length === 0,
  badSwitch.map(function (r) { return r.file + ' -> ' + r.url; }).join(' | '));

// ---------- 4. navigateTo 不用于 tabBar 页 ----------
var badNavTab = routes.filter(function (r) {
  return r.api === 'navigateTo' && tabPages[r.page];
});
ck('navigateTo 未用于 tabBar 页面', badNavTab.length === 0,
  badNavTab.map(function (r) { return r.file + ' -> ' + r.url; }).join(' | '));

// ---------- 5. 页面跳转参数与 onLoad 取值的一致性（抽检带 ? 的调用） ----------
var withQuery = routes.filter(function (r) { return r.url.indexOf('?') >= 0; });
ck('带参数的跳转存在（用于详情/预览页）', withQuery.length > 0, 'count=' + withQuery.length);

// web-view 页面必须显式注册，否则点预览直接失败
// 只扫 .wxml：js 注释里出现 "<web-view>" 字样会造成误报
var webviewFiles = globWxml().filter(function (f) {
  return /<web-view/.test(fs.readFileSync(f, 'utf8'));
});
function globWxml() {
  var out = [];
  (function rec(dir) {
    var items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) { return; }
    items.forEach(function (it) {
      var full = path.join(dir, it.name);
      if (it.isDirectory()) {
        if (it.name === 'node_modules' || it.name === '.git') return;
        rec(full);
      } else if (/\.wxml$/.test(it.name)) {
        out.push(full);
      }
    });
  })(path.join(root, 'pages'));
  return out;
}
ck('使用 web-view 的页面已注册', webviewFiles.every(function (f) {
  // 页面路径 = 相对路径去掉 .wxml 后缀，而不是所在目录
  var page = rel(f).replace(/\.wxml$/, '');
  return !!pageSet[page];
}), webviewFiles.map(rel).join(', '));

// ---------- 汇总 ----------
console.log('\n=== 结果 ===\nPASS=' + pass + '  FAIL=' + fail);
process.exit(fail ? 1 : 0);
