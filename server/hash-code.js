'use strict';
// 激活码哈希核对工具（零第三方依赖）
//
// 目的：本地不再保存任何明文激活码。明文只从安全渠道（云端 bootstrap_codes 表 /
// 密码管理器）临时读取，经本工具转成 SHA-256 指纹后落盘，供人工核对"手里的码是否一致"。
//
// 用法（推荐 stdin，避免明文进入命令行历史与进程列表）：
//   node server/hash-code.js                 # 从 stdin 读明文，输出 sha256
//   node server/hash-code.js --save          # 从 stdin 读明文，把哈希写入 data/code-fingerprints.json
//   node server/hash-code.js --check <hex>   # 校验某个明文是否匹配给定指纹（只回 yes/no）
//
// 注意：哈希是"核对"用途，绝不可当作凭据本身；claim_owner 仍需服务端按受控方式校验。
// 云端 bootstrap_codes 表建议同步改为存哈希，并让 claim_owner 以哈希比对（见交付说明）。

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}
function readStdin() {
  return new Promise(function (resolve) {
    var buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', function (c) { buf += c; });
    process.stdin.on('end', function () { resolve(buf.trim()); });
    if (process.stdin.isTTY) {
      // 交互场景：提示后仍从 stdin 读（用户可粘贴），不回显由终端负责。
      process.stderr.write('请输入明文激活码（回车后 Ctrl+D 结束）：\n');
    }
  });
}

(async function () {
  var args = process.argv.slice(2);
  var checkIdx = args.indexOf('--check');
  var plain = await readStdin();
  if (!plain) { console.error('未读取到明文'); process.exitCode = 1; return; }
  var digest = sha256(plain);

  if (checkIdx >= 0) {
    var want = String(args[checkIdx + 1] || '').toLowerCase();
    var ok = /^[a-f0-9]{64}$/.test(want) && want === digest;
    console.log(ok ? 'MATCH' : 'NO_MATCH');
    process.exitCode = ok ? 0 : 1;
    return;
  }
  if (args.indexOf('--save') >= 0) {
    var file = path.join(__dirname, 'data', 'code-fingerprints.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    var list = [];
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')) || []; } catch (e) { list = []; }
    if (list.indexOf(digest) < 0) list.push(digest);
    fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n');
    console.log('已保存哈希指纹（不含明文）：' + file);
  }
  console.log('SHA256=' + digest);
})().catch(function (e) { console.error('ERROR', e && e.message || e); process.exitCode = 1; });
