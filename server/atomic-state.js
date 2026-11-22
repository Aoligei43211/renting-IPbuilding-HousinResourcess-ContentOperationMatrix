'use strict';
// 跨进程原子状态原语（零第三方依赖）
// 说明：文件系统 mkdir 在单机/共享文件系统上是原子的，用它实现 SETNX 语义。
// 这解决了"同机多进程"的去重竞态；跨主机部署仍需 Redis 等共享存储（见 README）。

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

function hashId(id) {
  return crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 40);
}

// 一次性声明（SETNX）：同一 id 只返回一次 true。带 TTL 淘汰，过期后允许重新认领。
function createClaimStore(dir, ttlMs, name) {
  var root = path.join(dir, name || 'processed');
  fs.mkdirSync(root, { recursive: true });
  var lastSweep = 0;

  function dropDir(d) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {}
  }
  function stampOf(d) {
    try { return Number(fs.readFileSync(path.join(d, 't'), 'utf8')) || 0; }
    catch (e) { return 0; }
  }
  function sweep(now) {
    if (now - lastSweep < 30 * 60 * 1000) return; // 每 30 分钟扫一次
    lastSweep = now;
    var entries;
    try { entries = fs.readdirSync(root); } catch (e) { return; }
    entries.forEach(function (n) {
      var d = path.join(root, n);
      if (now - stampOf(d) > ttlMs) dropDir(d);
    });
  }

  function claim(id) {
    if (!id) return false;
    var now = Date.now();
    sweep(now);
    var d = path.join(root, hashId(id));
    try {
      fs.mkdirSync(d); // 原子：已存在抛 EEXIST
      fs.writeFileSync(path.join(d, 't'), String(now));
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // 已存在：若已过期则接管（删旧建新），否则判为重复
      if (now - stampOf(d) > ttlMs) {
        dropDir(d);
        try {
          fs.mkdirSync(d);
          fs.writeFileSync(path.join(d, 't'), String(now));
          return true;
        } catch (e2) { return false; }
      }
      return false;
    }
  }

  // 是否已声明且未过期（不写入、不续期）。用于重放时判断"已发送"。
  function has(id) {
    if (!id) return false;
    var stamp = stampOf(path.join(root, hashId(id)));
    return stamp > 0 && Date.now() - stamp <= ttlMs;
  }

  // 主动释放声明（发送最终失败时允许重放重试）。
  function release(id) {
    if (id) dropDir(path.join(root, hashId(id)));
  }

  return { claim: claim, has: has, release: release, root: root };
}

module.exports = { createClaimStore: createClaimStore, hashId: hashId };
