#!/usr/bin/env node
'use strict';
// 修应用卡 localDir（`npm run card:fix`）。
//
// 为什么需要：应用卡（.wbapp_<appId>.genie）的 localDir 决定预览/编译哪个目录。
// 用同一个 appId 发布网页（h5）时，平台会把 localDir 改写成发布目录，
// 于是小程序预览立刻报「未找到 app.json」——h5 是网页工程，本来就没有 app.json。
// 2026-11-25 指到 deploy-video、11-26 指到 h5，两次同一类问题，所以做成一条命令。

var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');
var cards = fs.readdirSync(root).filter(function (n) { return /^\.wbapp_.*\.genie$/.test(n); });

if (!cards.length) {
  console.log('没有找到应用卡（.wbapp_*.genie），本机可能还没绑定 WorkBuddy 应用。');
  process.exit(0);
}

var changed = 0;
cards.forEach(function (name) {
  var file = path.join(root, name);
  var txt = fs.readFileSync(file, 'utf8');
  var m = /^localDir:[ \t]*(.+)$/m.exec(txt);
  var cur = m ? m[1].trim() : '';
  if (cur && path.resolve(cur) === root) {
    console.log('无需修改：' + name + ' 已指向工程根目录');
    return;
  }
  if (m) {
    txt = txt.replace(/^localDir:[ \t]*.*$/m, 'localDir: ' + root);
  } else {
    txt = txt.replace(/\s*$/, '\n') + 'localDir: ' + root + '\n';
  }
  fs.writeFileSync(file, txt, 'utf8');
  changed++;
  console.log('已修正：' + name);
  console.log('  ' + (cur || '(空)') + '  ->  ' + root);
});

if (changed) {
  console.log('\n现在回开发者工具重新编译即可。注意：再次发布 h5 会把它改回去，发布后要重跑一次这条命令。');
}
