'use strict';
// 会话状态：一轮一存档，控制频控、话术指纹、需求记忆、转人工。
// 文件持久化（单机版）；多机部署时把 load/save 换成 Redis 即可，接口不变。

var fs = require('fs');
var path = require('path');
var C = require('./config.js');

function createStore(cfg) {
  var file = path.join(cfg.dataDir, 'sessions.json');
  fs.mkdirSync(cfg.dataDir, { recursive: true });

  var all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { all = {}; }

  function persist() {
    fs.writeFileSync(file, JSON.stringify(all, null, 2));
  }

  function getOrCreate(id) {
    if (!all[id]) {
      all[id] = {
        conversationId: id,
        round: 0,
        windowStart: Date.now(),
        sentCount: 0,
        fingerprints: [],
        demand: {},
        level: 'low',
        handoff: false,
        updatedAt: Date.now(),
      };
      persist();
    }
    return all[id];
  }

  function resetWindow(s) {
    s.windowStart = Date.now();
    s.sentCount = 0;
    s.fingerprints = [];
  }

  // 用户又发了一条消息：按平台规则重新计时（收到用户消息后 24 小时内可回 6 条）
  function onUserMessage(s, text, score) {
    resetWindow(s);
    s.round += 1;
    s.lastText = String(text || '').slice(0, 200);
    if (score && score.level) s.level = score.level;
    s.handoff = false; // 用户重新开口，允许人工/自动重新介入
    s.updatedAt = Date.now();
    persist();
  }

  function canReply(s) {
    if (!s) return false;
    if (s.handoff) return false;
    if (Date.now() - s.windowStart > C.REPLY_WINDOW_MS) {
      resetWindow(s);
      persist();
    }
    return s.sentCount < C.MAX_REPLIES_PER_WINDOW;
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

  function setDemand(s, fields) {
    Object.assign(s.demand, fields || {});
    s.updatedAt = Date.now();
    persist();
  }

  function stats() {
    var ids = Object.keys(all);
    return {
      sessions: ids.length,
      handoff: ids.filter(function (k) { return all[k].handoff; }).length,
      replies: ids.reduce(function (n, k) { return n + (all[k].sentCount || 0); }, 0),
    };
  }

  return {
    getOrCreate: getOrCreate,
    onUserMessage: onUserMessage,
    canReply: canReply,
    onAutoReply: onAutoReply,
    markHandoff: markHandoff,
    setDemand: setDemand,
    stats: stats,
    all: all,
  };
}

module.exports = { createStore: createStore };
