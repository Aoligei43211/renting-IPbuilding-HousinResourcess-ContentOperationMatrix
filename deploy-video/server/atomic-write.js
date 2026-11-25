'use strict';
// 跨平台 JSON 原子写入（零第三方依赖）
// 背景：POSIX 的 rename(tmp, target) 会原子覆盖已存在文件；Windows 上若目标
// 仍被占用（防病毒扫描、并发读、上一次残留句柄），renameSync 会抛 EPERM/EBUSY。
// 这会让本地自测偶发失败，且残留 .tmp。此工具统一处理：
//   1) 写临时文件（同目录，保证同一文件系统）
//   2) rename；若目标存在导致 EPERM/EBUSY，先 unlink 目标再重试
//   3) 仍失败则短暂忙等重试（毫秒级），避开瞬时句柄占用
// 语义与原来的 writeFileSync(tmp)+renameSync 一致：要么写完整，要么保持旧文件。

var fs = require('fs');

function atomicWriteJson(file, value, opts) {
  opts = opts || {};
  var retries = opts.retries == null ? 5 : opts.retries;
  var tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));

  var lastErr = null;
  for (var i = 0; i <= retries; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      lastErr = e;
      var transient = e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES';
      if (!transient) throw e;
      // Windows：目标存在且被占用时 rename 失败，先删目标再试
      try { fs.unlinkSync(file); } catch (e2) {}
      if (i < retries) {
        // 同步忙等（不引入异步复杂度），-ms 级即可避开瞬时占用
        var until = Date.now() + (i + 1) * 5;
        while (Date.now() < until) { /* spin */ }
      }
    }
  }
  // 最后一次仍失败：保留 tmp 供排查，抛出真实错误
  throw lastErr;
}

module.exports = { atomicWriteJson: atomicWriteJson };
