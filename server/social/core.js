'use strict';
// 平台无关的会话状态（多平台版）
// 与抖音版的区别：窗口与条数从 cfg.limit 取，不再写死；数据目录按平台隔离。

var fs = require('fs');
var path = require('path');
var atomicWriteJson = require('../atomic-write.js').atomicWriteJson;

// 会话 TTL：超过 7 天未更新即淘汰，防止伪造会话撑爆磁盘（大于最长回复窗口即可）
var SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
var MAX_SESSIONS = 5000;

function createStore(cfg) {
  if (!cfg || !cfg.dataDir || !cfg.limit) throw new Error('createStore 需要 cfg.dataDir 与 cfg.limit');
  var file = path.join(cfg.dataDir, 'sessions.json');
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  var all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { all = {}; }

  // 原子写入，避免进程被 kill 时截断 JSON（跨平台，含 Windows EPERM 重试）
  function persist() {
    atomicWriteJson(file, all);
  }
  function evict() {
    var now = Date.now();
    var changed = false;
    Object.keys(all).forEach(function (k) {
      var s = all[k];
      if (!s || !s.updatedAt || now - s.updatedAt > SESSION_TTL_MS) { delete all[k]; changed = true; }
    });
    var keys = Object.keys(all);
    if (keys.length > MAX_SESSIONS) {
      keys.sort(function (a, b) { return (all[a].updatedAt || 0) - (all[b].updatedAt || 0); });
      keys.slice(0, keys.length - MAX_SESSIONS).forEach(function (k) { delete all[k]; changed = true; });
    }
    return changed;
  }
  evict();
  function windowMs() { return cfg.limit.windowMs; }
  function maxReplies() { return cfg.limit.maxReplies; }

  function getOrCreate(id) {
    if (!all[id]) {
      all[id] = {
        conversationId: id,
        round: 0, windowStart: Date.now(), sentCount: 0,
        fingerprints: [], demand: {}, level: 'low', handoff: false,
        updatedAt: Date.now(),
      };
      persist();
    }
    return all[id];
  }
  function resetWindow(s) { s.windowStart = Date.now(); s.sentCount = 0; s.fingerprints = []; }
  function onUserMessage(s, text, score) {
    resetWindow(s);
    s.round += 1;
    s.lastText = String(text || '').slice(0, 200);
    if (score && score.level) s.level = score.level;
    s.handoff = false;
    s.updatedAt = Date.now();
    persist();
  }
  function canReply(s) {
    if (!s || s.handoff) return false;
    if (Date.now() - s.windowStart > windowMs()) { resetWindow(s); persist(); }
    return s.sentCount < maxReplies();
  }
  function onAutoReply(s, text, fingerprint) {
    s.sentCount += 1;
    if (fingerprint) {
      s.fingerprints.push(String(fingerprint));
      if (s.fingerprints.length > 5) s.fingerprints = s.fingerprints.slice(-5);
    }
    s.updatedAt = Date.now();
    persist();
  }
  function markHandoff(s, reason) {
    s.handoff = true;
    s.handoffReason = String(reason || '').slice(0, 200);
    s.updatedAt = Date.now();
    persist();
  }
  function stats() {
    var ids = Object.keys(all);
    return {
      platform: cfg.platform,
      sessions: ids.length,
      handoff: ids.filter(function (k) { return all[k].handoff; }).length,
      replies: ids.reduce(function (n, k) { return n + (all[k].sentCount || 0); }, 0),
    };
  }
  return {
    getOrCreate: getOrCreate, onUserMessage: onUserMessage, canReply: canReply,
    onAutoReply: onAutoReply, markHandoff: markHandoff, stats: stats, all: all,
  };
}

module.exports = { createStore: createStore };
