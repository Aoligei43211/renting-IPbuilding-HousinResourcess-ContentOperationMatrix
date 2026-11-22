#!/usr/bin/env node
'use strict';
// SQL 迁移台账校验（离线，无依赖）
//   node scripts/sql-manifest.cjs
// 校验四件事：
//   1) server/db 下每个 .sql 都在 server/db/README.md 的执行顺序表里登记；
//   2) 每个脚本都有机器可读头：-- migration: / -- 执行顺序: / -- 幂等:；
//   3) 执行顺序不重复、编号连续（1..N）；
//   4) 没有"看起来能删库"的危险语句：无 WHERE 的 DELETE、无 IF EXISTS 的 DROP TABLE、TRUNCATE。
//
// 目的：对应 README §8 P1-5「云端 SQL 手工执行、无版本记录」——
// 脚本可以不执行，但不能"没人知道有哪些脚本、谁先谁后"。

var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');
var dbDir = path.join(root, 'server', 'db');

var pass = 0, fail = 0;
function ck(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

var files = [];
try {
  files = fs.readdirSync(dbDir).filter(function (f) { return /\.sql$/i.test(f); }).sort();
} catch (e) {
  console.log('FAIL 无法读取 server/db');
  process.exit(1);
}
ck('server/db 至少一个迁移脚本', files.length > 0, 'count=' + files.length);

var ledgerPath = path.join(dbDir, 'README.md');
var ledger = '';
try { ledger = fs.readFileSync(ledgerPath, 'utf8'); } catch (e) { ledger = ''; }
ck('迁移台账 server/db/README.md 存在', !!ledger);

var orders = [];
var missingHeader = [];
var risky = [];
var notInLedger = [];

files.forEach(function (f) {
  var src = fs.readFileSync(path.join(dbDir, f), 'utf8');
  var head = src.split('\n').slice(0, 6).join('\n');
  var mMig = head.match(/^--\s*migration:\s*(\S+)\s*$/m);
  var mOrder = head.match(/^--\s*执行顺序:\s*(\d+)\s*$/m);
  var mIdem = head.match(/^--\s*幂等:\s*(\S+)\s*$/m);
  if (!mMig || !mOrder || !mIdem) missingHeader.push(f + (mMig ? '' : ' 缺 migration') + (mOrder ? '' : ' 缺 执行顺序') + (mIdem ? '' : ' 缺 幂等'));
  else {
    if (mMig[1] !== f) missingHeader.push(f + ' 头内文件名不一致(' + mMig[1] + ')');
    orders.push({ file: f, order: Number(mOrder[1]) });
  }
  if (ledger.indexOf(f) < 0) notInLedger.push(f);

  // 危险语句：只看非注释行
  src.split('\n').forEach(function (line, idx) {
    var l = line.replace(/--.*$/, '').trim();
    if (!l) return;
    if (/^truncate\s/i.test(l)) risky.push(f + ':' + (idx + 1) + ' TRUNCATE');
    if (/^drop\s+table(?!\s+if\s+exists)/i.test(l)) risky.push(f + ':' + (idx + 1) + ' DROP TABLE 无 IF EXISTS');
    if (/^delete\s+from/i.test(l) && !/\bwhere\b/i.test(l)) risky.push(f + ':' + (idx + 1) + ' DELETE 无 WHERE');
  });
});

ck('每个脚本都有机器可读头', missingHeader.length === 0, missingHeader.join('; '));
ck('每个脚本都在台账登记', notInLedger.length === 0, notInLedger.join(', '));
ck('无危险 DDL/DML 语句', risky.length === 0, risky.join('; '));

var nums = orders.map(function (o) { return o.order; }).sort(function (a, b) { return a - b; });
var dup = nums.filter(function (n, i) { return i > 0 && nums[i - 1] === n; });
ck('执行顺序无重复', dup.length === 0, dup.join(','));
var continuous = nums.length > 0 && nums[0] === 1 && nums.every(function (n, i) { return n === i + 1; });
ck('执行顺序从 1 连续', continuous, nums.join(','));

// 台账里的表行数量（粗略）：以 "| 1 |" "| 2 |" 开头的行
var ledgerRows = (ledger.match(/^\|\s*\d+\s*\|/gm) || []).length;
ck('台账顺序表覆盖全部脚本', ledgerRows >= files.length, 'rows=' + ledgerRows + ' files=' + files.length);

console.log('\n==== SQL 台账校验: ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
