#!/usr/bin/env node
'use strict';
// 把小程序里的零算力文案内核（纯 CommonJS 数据 + 纯函数）打成浏览器可直接 <script> 的单文件。
// 单一数据源：H5 与小程序共用 data/*.js 和 utils/local-copy.js，改模板只改一处。
//
//   node scripts/build-h5.cjs
//   产物：h5/public/copy-core.js（勿手改，改源文件后重跑）

var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');
var outFile = path.join(root, 'h5/public/copy-core.js');

var ENTRIES = ['utils/local-copy.js'];
var GLOBAL_NAME = 'HDCopyCore';

function resolveRel(base, spec) {
  var dir = base.split('/').slice(0, -1);
  var parts = dir.concat(spec.split('/'));
  var out = [];
  parts.forEach(function (p) {
    if (!p || p === '.') return;
    if (p === '..') out.pop();
    else out.push(p);
  });
  return out.join('/');
}

var seen = {};
var order = [];

function collect(rel) {
  if (seen[rel]) return;
  seen[rel] = true;
  var abs = path.join(root, rel);
  var code;
  try {
    code = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    throw new Error('读取失败：' + rel);
  }
  var re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  var m;
  while ((m = re.exec(code))) {
    if (m[1].charAt(0) !== '.') throw new Error(rel + ' 引用了非相对模块：' + m[1]);
    collect(resolveRel(rel, m[1]));
  }
  order.push({ rel: rel, code: code });
}

ENTRIES.forEach(collect);

var parts = [];
parts.push('/* 自动生成，勿手改。源：data/*.js + utils/local-copy.js + utils/compliance.js');
parts.push('   构建：node scripts/build-h5.cjs */');
parts.push('(function (global) {');
parts.push('  var __defs = {};');
parts.push('  var __cache = {};');
parts.push('  function __norm(base, spec) {');
parts.push('    var dir = base.split("/").slice(0, -1);');
parts.push('    var parts = dir.concat(String(spec).split("/"));');
parts.push('    var out = [];');
parts.push('    parts.forEach(function (p) {');
parts.push('      if (!p || p === ".") return;');
parts.push('      if (p === "..") out.pop(); else out.push(p);');
parts.push('    });');
parts.push('    return out.join("/");');
parts.push('  }');
parts.push('  function __require(id) {');
parts.push('    if (__cache[id]) return __cache[id].exports;');
parts.push('    var def = __defs[id];');
parts.push('    if (!def) throw new Error("模块缺失: " + id);');
parts.push('    var mod = { exports: {} };');
parts.push('    __cache[id] = mod;');
parts.push('    def.call(mod.exports, mod, mod.exports, function (spec) { return __require(__norm(id, spec)); });');
parts.push('    return mod.exports;');
parts.push('  }');

order.forEach(function (f) {
  parts.push('');
  parts.push('  /* ---- ' + f.rel + ' ---- */');
  parts.push('  __defs["' + f.rel + '"] = function (module, exports, require) {');
  parts.push(f.code.replace(/\r\n/g, '\n'));
  parts.push('  };');
});

parts.push('');
parts.push('  global.' + GLOBAL_NAME + ' = {');
parts.push('    copy: __require("utils/local-copy.js"),');
parts.push('    templates: __require("data/copy-templates.js"),');
parts.push('    compliance: __require("utils/compliance.js")');
parts.push('  };');
parts.push('})(typeof window !== "undefined" ? window : globalThis);');
parts.push('');

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, parts.join('\n'), 'utf8');

var kb = (fs.statSync(outFile).size / 1024).toFixed(1);
console.log('已生成 h5/public/copy-core.js：' + kb + 'KB，' + order.length + ' 个模块');
console.log(order.map(function (f) { return ' · ' + f.rel; }).join('\n'));
