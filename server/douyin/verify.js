'use strict';
// 回调网关：验签、解密、事件解析、只挑出「用户主动发来的文本私信」
//
// 验签函数集中在这里，是因为各应用的验签规则可能不同：
//   默认 token_timestamp_nonce = HMAC-SHA256(token, timestamp + nonce + rawBody)
//   若你的开放平台后台给出的是 body_hmac = HMAC-SHA256(secret, rawBody)，
//   设置 DOUYIN_SIGN_MODE=body_hmac 即可。
//   任何情况下都不建议在生产把 DOUYIN_VERIFY_STRICT 关掉——
//   关掉等于把自动回复接口裸奔在公网上，别人可以伪造私信刷你的回复。

var crypto = require('crypto');

function safeEqual(a, b) {
  var x = String(a || '');
  var y = String(b || '');
  if (x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(x), Buffer.from(y)); } catch (e) { return false; }
}

function header(headers, name) {
  return headers[name.toLowerCase()] || headers[name] || '';
}

function signatureValid(rawBody, headers, cfg) {
  if (!cfg.verifyStrict) return true;
  var sig = header(headers, 'x-douyin-signature');
  if (!sig) return false;

  if (cfg.signMode === 'body_hmac') {
    var expectedBody = crypto.createHmac('sha256', cfg.appSecret || cfg.webhookToken)
      .update(String(rawBody)).digest('hex');
    return safeEqual(expectedBody, sig);
  }

  var ts = header(headers, 'x-douyin-timestamp');
  var nonce = header(headers, 'x-douyin-nonce');
  var expected = crypto.createHmac('sha256', cfg.webhookToken || cfg.appSecret)
    .update(String(ts) + String(nonce) + String(rawBody)).digest('hex');
  return safeEqual(expected, sig);
}

function aesDecrypt(encrypted, key) {
  if (!key) throw new Error('回调内容已加密，但未配置 DOUYIN_ENCODING_AES_KEY');
  var k = String(key);
  if (k.length === 43) k += '=';
  var keyBuf = Buffer.from(k, 'base64');
  if (keyBuf.length !== 32) throw new Error('DOUYIN_ENCODING_AES_KEY 不是 32 字节');
  var decipher = crypto.createDecipheriv('aes-256-cbc', keyBuf, keyBuf.slice(0, 16));
  var out = Buffer.concat([
    decipher.update(Buffer.from(String(encrypted), 'base64')),
    decipher.final(),
  ]);
  return out.toString('utf8');
}

function parseEvent(rawBody, cfg) {
  var obj = JSON.parse(String(rawBody || '{}'));
  if (obj && obj.Encrypt) {
    obj = JSON.parse(aesDecrypt(obj.Encrypt, cfg.encodingAesKey));
  }
  return obj || {};
}

function field(obj, names) {
  for (var i = 0; i < names.length; i++) {
    if (obj && obj[names[i]] !== undefined && obj[names[i]] !== null && String(obj[names[i]]) !== '') {
      return obj[names[i]];
    }
  }
  return '';
}

// 只接受「接收私信消息」事件；进入会话页 / B2B / 主动授权事件一律忽略
function extractUserMessage(event, cfg) {
  var e = event || {};
  var name = String(field(e, ['event', 'Event', 'event_type', 'type'])).toLowerCase();
  if (!name) return { ok: false, reason: 'no_event' };

  var forbidden = ['enter', 'b2b', 'authorize', 'leave', 'unsubscribe'];
  if (forbidden.some(function (x) { return name.indexOf(x) >= 0; })) {
    return { ok: false, reason: 'forbidden_event:' + name };
  }
  if (!/im|message|msg|private|direct/.test(name)) {
    return { ok: false, reason: 'not_im_event:' + name };
  }

  var c = e.content || e.Content || e.data || e;
  var msgType = String(field(c, ['msg_type', 'message_type', 'type'])).toLowerCase();
  if (msgType && !/^(text|1|0)$/.test(msgType)) {
    return { ok: false, reason: 'non_text_message' };
  }

  var text = field(c, ['text', 'content', 'message', 'msg_content', 'msg']);
  if (!text || !String(text).trim()) return { ok: false, reason: 'empty_text' };

  // 回复场景必须用 server_message_id（24 小时有效），msg_id 作为兼容兜底
  var msgId = field(c, ['server_message_id', 'msg_id', 'MsgId', 'message_id']);
  if (!msgId) return { ok: false, reason: 'no_msg_id' };

  var conversationId = field(c, ['conversation_short_id', 'conversation_id']);
  if (!conversationId) return { ok: false, reason: 'no_conversation_id' };

  return {
    ok: true,
    eventName: name,
    msgId: String(msgId),
    conversationId: String(conversationId),
    userId: String(field(c, ['from_user_id', 'from_open_id', 'open_id', 'user_id'])),
    text: String(text).trim().slice(0, 1000),
    receivedAt: Date.now(),
  };
}

module.exports = {
  signatureValid: signatureValid,
  parseEvent: parseEvent,
  extractUserMessage: extractUserMessage,
  aesDecrypt: aesDecrypt,
};
