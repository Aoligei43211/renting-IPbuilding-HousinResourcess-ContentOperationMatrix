'use strict';
// 小红书适配器 —— 半自动：只生成话术，绝不自动发私信
//
// 为什么不做自动发送（2026-11 核对的事实）：
//   - 小红书开放平台（xiaohongshu.apifox.cn）公开 API 类目是「商品/订单/售后/库存/素材」，
//     面向电商 ERP，没有面向普通私信的收发 API；消息推送权限只有商品/订单/售后消息。
//   - 市面「小红书私信机器人」走的是聚光平台企业专业号官方授权 + 第三方客服中台，
//     属于付费 SaaS 的私有通道，不是公开可直连的官方 API。
//   - 2026 新规把获客收窄到官方组件：聚光「私信通」/留资卡片，用户主动点卡片提交。
//   - 普通号每天最多主动私信 5 位陌生人，对方不回复无法继续；主动批量私信=机器行为封号。
//
// 因此本适配器定位为「话术副驾」：
//   运营把用户主动发来的私信/评论原话粘进来 → 打分 → 生成差异化合规话术 →
//   写入 outbox.jsonl 待发队列 → 人工在小红书专业号/聚光后台一对一复制发送。
//   sendReply 永不联网，autoSend=false 写死；不提供任何 webhook 主动触达能力。

var fs = require('fs');
var path = require('path');

function signatureValid(rawBody, headers, cfg) {
  // 半自动模式：输入来自运营手动粘贴，没有平台回调签名。
  // 但 webhook 暴露在公网时，任何人都可 POST 污染 outbox。故要求共享密钥：
  // 配置 XIAOHONGSHU_VERIFY_TOKEN 后，必须带 X-HS-Token 头且常量时间相等。
  var token = cfg.verifyToken || '';
  if (!token) {
    // 未配置密钥时：严格模式拒绝公网触发（防止outbox被任意污染）；调试模式放行
    return !cfg.verifyStrict;
  }
  var provided = (headers && (headers['x-hs-token'] || headers['X-HS-Token'])) || '';
  var crypto = require('crypto');
  var a = Buffer.from(String(token));
  var b = Buffer.from(String(provided));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function parseEvent(rawBody, headers, cfg) {
  var obj;
  try { obj = JSON.parse(String(rawBody || '{}')); } catch (e) { obj = {}; }
  return obj;
}
function extractUserMessage(event, cfg) {
  var e = event || {};
  // 半自动：一行一条用户原话，或 {text, sessionId}
  var text = e.text || (typeof e === 'string' ? e : (e.content || e.message));
  if (!text || !String(text).trim()) return { ok: false, reason: 'empty_text' };
  var sessionId = e.sessionId || e.conversationId || String(text).slice(0, 12);
  return {
    ok: true,
    msgId: String(e.msgId || (sessionId + '_' + Date.now())),
    conversationId: String(sessionId),
    userId: String(e.userId || sessionId),
    text: String(text).trim().slice(0, 1000),
    replyMeta: { manual: true },
  };
}

// 不联网；把话术写入本地待发队列，由人工复制发送
async function sendReply(cfg, payload) {
  var file = path.join(cfg.dataDir, 'outbox.jsonl');
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  var row = {
    at: new Date().toISOString(),
    platform: 'xiaohongshu',
    conversationId: payload.conversationId,
    userText: payload.userText || '',
    reply: payload.reply || '',
    stage: payload.stage || '',
    compliance: payload.compliance || '',
    note: '需人工在小红书专业号/聚光后台一对一复制发送；本服务不自动私信',
  };
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
  return { ok: true, dryRun: true, autoSend: false, outbox: file, reason: '半自动：仅生成话术，人工发送' };
}
function ackBody() { return '{"ok":true,"autoSend":false}'; }

module.exports = {
  name: 'xiaohongshu',
  label: '小红书·半自动话术',
  autoSend: false,
  signatureValid: signatureValid,
  parseEvent: parseEvent,
  extractUserMessage: extractUserMessage,
  sendReply: sendReply,
  ackBody: ackBody,
};
