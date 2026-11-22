'use strict';
// 快手私信适配器 —— 走「电商客服开放平台」官方接口（仅企业+电商资质可用）
//
// 官方事实（快手开放平台 / 电商客服开放平台 apifox，2026-11 核对）：
//   - 快手开放平台「移动应用/网站应用管理规范」有《私信自动回复规范》三条硬要求：
//     ① 必须向客户完整披露「配置内容将通过哪个快手账号、发给哪些目标用户」
//     ② 必须展示消息的最终样式
//     ③ 系统必须支持客户随时、便捷地关闭该自动回复功能
//   - 通用私信发送 API 未在上游公开文档给出；只有「电商客服」有发送消息接口：
//     POST {API_BASE}/open/ecom/cs/message/send
//     query: appKey / openId / timestamp / version / requestId / sign / accessToken
//     body : { message:{ messageId, timestamp, type, content, fromUser:{open_user_id,role},
//              toUser:{open_user_id,role} } }   （type 1002=文本，role 0=用户 1=客服）
//   - 演示域名 kwai-gw-staging.test.gifshow.com 仅为 staging；生产域名/签名算法须按自己
//     账号的开放平台资质文档填写，代码里 sign 函数是占位实现，不保证平台接受。
//   - 《快手社区管理规定》第六章：重复、频繁骚扰他人属违规；同一句话反复发 = 机器行为。
//
// 因此本适配器：默认 DRY_RUN=true；强制披露检查；支持 KS_ENABLED=false 一键关闭；
// sign 函数留空占位，拿到官方签名文档后再填。绝不做主动触达、批量、评论区截流。

var crypto = require('crypto');

function enabled(cfg) {
  // 一键关闭开关：KS_ENABLED=false 时，任何消息都只记录不回复
  return String(process.env[cfg.platform.toUpperCase().replace(/-/g, '_') + '_ENABLED'] || 'true').toLowerCase() !== 'false';
}
function assertDisclosure(cfg) {
  // 规范①：必须披露「哪个账号、发给谁」。缺配置则拒绝自动发送。
  if (cfg.dryRun) return { ok: true, note: 'dry-run 无需披露校验' };
  var account = cfg.appKey;
  if (!account) return { ok: false, reason: '未披露发送账号（缺 APP_KEY），依规范不得自动回复' };
  return { ok: true, account: account };
}

function signatureValid(rawBody, headers, cfg) {
  if (!cfg.verifyStrict) return true;
  var q = (headers && headers.__query) || {};
  var sign = q.sign || headers['x-kuaishou-sign'] || '';
  var ts = q.timestamp || headers['x-kuaishou-timestamp'] || '';
  var token = cfg.verifyToken || cfg.appSecret || '';
  if (!sign || !ts) return false;
  // 占位实现：按官方资质文档替换。默认 HMAC-SHA256(secret, ts + rawBody) 仅用于自测闭环。
  var expected = crypto.createHmac('sha256', token).update(String(ts) + String(rawBody)).digest('hex');
  // 常量时间比对，避免时序侧信道
  try {
    var a = Buffer.from(expected, 'hex');
    var b = Buffer.from(String(sign), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) { return false; }
}

function parseEvent(rawBody, headers, cfg) {
  var obj;
  try { obj = JSON.parse(String(rawBody || '{}')); } catch (e) { obj = {}; }
  return obj;
}

function field(obj, names) {
  for (var i = 0; i < names.length; i++) {
    if (obj && obj[names[i]] !== undefined && obj[names[i]] !== null && String(obj[names[i]]) !== '') {
      return obj[names[i]];
    }
  }
  return '';
}

function extractUserMessage(event, cfg) {
  var e = event || {};
  var data = e.message || e.data || e;
  var type = String(field(data, ['type', 'msgType', 'msg_type']));
  // 只认用户文本私信（文本 type=1002 / 'text'）；订单卡片、系统事件一律忽略
  if (type && !/^(1002|text|1)$/.test(type)) return { ok: false, reason: 'non_text:' + type };
  var text = field(data, ['content', 'text', 'message']);
  if (!text || !String(text).trim()) return { ok: false, reason: 'empty_text' };
  // 客户端只能「回复」，必须带上游用户的 open_user_id；role=0 表示用户上行
  var from = data.fromUser || data.from || {};
  var to = data.toUser || data.to || {};
  var userOpenId = field(from, ['open_user_id', 'openId', 'userId']);
  if (!userOpenId) return { ok: false, reason: 'no_user_open_id' };
  var msgId = field(data, ['messageId', 'msgId', 'MsgId']);
  var textStr = String(text).trim();
  // content 可能是 JSON 字符串（订单卡片里 content 内嵌 JSON），纯文本场景取原串
  try {
    var maybe = JSON.parse(textStr);
    if (maybe && maybe.content) textStr = String(maybe.content);
  } catch (ignore) {}
  return {
    ok: true,
    msgId: String(msgId || (userOpenId + '_' + (data.timestamp || ''))),
    conversationId: String(userOpenId),
    userId: String(userOpenId),
    text: textStr.slice(0, 1000),
    replyMeta: { toUserId: String(userOpenId), fromUserId: String(field(to, ['open_user_id', 'openId']) || cfg.appKey || '') },
  };
}

function buildSign(cfg, query) {
  // 占位：按官方资质文档的签名算法实现。这里用 HMAC-SHA256(secret, 排序参数串)。
  var secret = cfg.appSecret || '';
  var keys = Object.keys(query).filter(function (k) { return k !== 'sign'; }).sort();
  var base = keys.map(function (k) { return k + '=' + query[k]; }).join('&');
  return crypto.createHmac('sha256', secret).update(base).digest('hex');
}

async function sendReply(cfg, payload) {
  if (!enabled(cfg)) return { ok: false, dryRun: false, reason: '自动回复已被 KS_ENABLED=false 关闭' };
  var meta = payload.replyMeta || {};
  var disc = assertDisclosure(cfg);
  if (!disc.ok) return { ok: false, dryRun: false, reason: disc.reason };
  var base = cfg.apiBase || 'https://kwai-gw.test.gifshow.com'; // staging 占位，生产按资质文档替换
  // 生产发送硬门槛：真实发送时禁止使用 staging 占位域名与占位签名，
  // 避免"只改 DRY_RUN=false"就把真实用户消息发到测试环境或签名被拒。
  if (!cfg.dryRun) {
    if (!cfg.apiBase || /test|staging|gifshow\.com/.test(cfg.apiBase)) {
      return { ok: false, dryRun: false, reason: '未配置生产 KUAISHOU_API_BASE（当前为 staging 占位），拒绝真实发送' };
    }
    var signReady = String(process.env.KUAISHOU_SIGN_READY || '').toLowerCase() === 'true';
    if (!signReady) {
      return { ok: false, dryRun: false, reason: '快手签名为占位实现（KUAISHOU_SIGN_READY 未开启），拒绝真实发送' };
    }
  }
  var now = String(Date.now());
  var query = {
    appKey: cfg.appKey || '',
    openId: meta.fromUserId || cfg.appKey || '',
    timestamp: now,
    version: '1.0',
    requestId: 'r_' + crypto.randomBytes(8).toString('hex'),
    locale: 'zh',
    accessToken: cfg.accessToken || '',
  };
  query.sign = buildSign(cfg, query);
  var message = {
    messageId: String(Date.now()) + '_' + Math.floor(Math.random() * 1000),
    timestamp: now,
    type: 1002,
    title: '',
    content: payload.text,
    messageTag: 0,
    notCountUnread: false,
    autoReplyData: true,
    fromUser: { open_user_id: meta.fromUserId || cfg.appKey || '', role: 1 }, // 1=客服
    toUser: { open_user_id: meta.toUserId || payload.conversationId, role: 0 }, // 0=用户
  };
  var body = { message: message };
  if (cfg.dryRun) {
    return { ok: true, dryRun: true, reason: 'DRY_RUN=true（staging 域名/签名占位，不联网）', url: base + '/open/ecom/cs/message/send', query: query, body: body };
  }
  if (!cfg.appKey || !cfg.accessToken) return { ok: false, dryRun: false, reason: '缺 APP_KEY / ACCESS_TOKEN', body: body };
  // 真正联网发送：拿到官方生产域名与签名算法后再启用
  var url = base + '/open/ecom/cs/message/send?' + Object.keys(query).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]);
  }).join('&');
  var res = await fetchJson(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'AccessToken': cfg.accessToken },
    body: JSON.stringify(body),
  });
  return { ok: !!(res && (res.result === 1 || res.code === 0 || res.errcode === 0)), dryRun: false, raw: res };
}

function fetchJson(url, options) {
  if (typeof fetch === 'function') return fetch(url, options).then(function (r) { return r.json(); });
  return new Promise(function (resolve, reject) {
    try {
      var u = new URL(url);
      var lib = require(u.protocol === 'https:' ? 'https' : 'http');
      var req = lib.request(url, { method: (options && options.method) || 'GET', headers: (options && options.headers) || {} }, function (res) {
        var buf = ''; res.on('data', function (c) { buf += c; });
        res.on('end', function () { try { resolve(JSON.parse(buf)); } catch (e) { resolve({}); } });
      });
      req.on('error', reject);
      if (options && options.body) req.write(options.body);
      req.end();
    } catch (e) { reject(e); }
  });
}
function ackBody() { return '{"code":0}'; }

module.exports = {
  name: 'kuaishou',
  label: '快手·电商客服',
  signatureValid: signatureValid,
  parseEvent: parseEvent,
  extractUserMessage: extractUserMessage,
  sendReply: sendReply,
  ackBody: ackBody,
  assertDisclosure: assertDisclosure,
  enabled: enabled,
};
