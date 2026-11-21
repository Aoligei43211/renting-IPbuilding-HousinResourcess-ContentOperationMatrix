'use strict';
// 视频号私信适配器 —— 走「微信客服」（企业微信接管）官方 API
//
// 官方事实（企业微信开发者中心 document/31152, 94638）：
//   - 视频号中接入微信客服：企业微信管理后台「微信客服应用-在视频号中接入」选已绑定视频号
//   - 发送：POST https://qyapi.weixin.qq.com/cgi-bin/kf/send_msg?access_token=ACCESS_TOKEN
//     body { touser, open_kfid, msgtype:"text", text:{content} }
//   - 窗口：用户主动发消息后 48 小时内最多下发 5 条，用户再发重新计时
//   - 回调：XML，外层 <Encrypt> 用 EncodingAESKey(AES-256-CBC) 解密；
//     msg_signature = sha1(sort(token,timestamp,nonce,encrypt).join(''))
//   - 普通创作者号无此接口，必须视频号小店 + 企业微信 + API 接管
//
// 本适配器只处理用户上行的文本消息；「进入会话/菜单/事件」等非用户文本一律忽略。
// 视图：access_token 通过 corpid+secret 获取并缓存（7200s）。

var crypto = require('crypto');

function sha1(s) { return crypto.createHash('sha1').update(s).digest('hex'); }
function safeEqual(a, b) {
  var x = String(a || ''), y = String(b || '');
  if (x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(x), Buffer.from(y)); } catch (e) { return false; }
}
function xmlField(xml, tag) {
  var m = String(xml || '').match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  return m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();
}
function aesDecrypt(encrypted, aesKey) {
  if (!aesKey) throw new Error('回调已加密但未配置 ENCODING_AES_KEY');
  var k = String(aesKey);
  if (k.length === 43) k += '=';
  var keyBuf = Buffer.from(k, 'base64');
  if (keyBuf.length !== 32) throw new Error('ENCODING_AES_KEY 不是 32 字节');
  var decipher = crypto.createDecipheriv('aes-256-cbc', keyBuf, keyBuf.slice(0, 16));
  var out = Buffer.concat([
    decipher.update(Buffer.from(String(encrypted), 'base64')),
    decipher.final(),
  ]);
  // 微信明文：16字节随机 + 4字节网络序长度 + xml + receiveid
  var len = out.readUInt32BE(16);
  return out.slice(20, 20 + len).toString('utf8');
}

function signatureValid(rawBody, headers, cfg) {
  if (!cfg.verifyStrict) return true;
  var q = (headers && headers.__query) || {};
  var sig = q.msg_signature || headers['msg_signature'] || '';
  var ts = q.timestamp || headers['timestamp'] || '';
  var nonce = q.nonce || headers['nonce'] || '';
  var encrypt = xmlField(rawBody, 'Encrypt') || extractJsonEncrypt(rawBody);
  if (!sig || !ts || !nonce) return false;
  var arr = [cfg.wxToken || '', String(ts), String(nonce), String(encrypt)].sort();
  return safeEqual(sha1(arr.join('')), sig);
}
function extractJsonEncrypt(rawBody) {
  try { var o = JSON.parse(String(rawBody || '{}')); return o.Encrypt || o.encrypt || ''; }
  catch (e) { return ''; }
}

function parseEvent(rawBody, headers, cfg) {
  var encrypt = xmlField(rawBody, 'Encrypt') || extractJsonEncrypt(rawBody);
  var xml = encrypt ? aesDecrypt(encrypt, cfg.wxEncodingAesKey) : String(rawBody || '');
  return {
    ToUserName: xmlField(xml, 'ToUserName'),     // open_kfid（客服账号）
    FromUserName: xmlField(xml, 'FromUserName'), // 客户 external_userid
    MsgType: xmlField(xml, 'MsgType'),
    Content: xmlField(xml, 'Content'),
    MsgId: xmlField(xml, 'MsgId'),
    Event: xmlField(xml, 'Event'),
    CreateTime: xmlField(xml, 'CreateTime'),
  };
}

function extractUserMessage(event, cfg) {
  var e = event || {};
  if (e.Event) return { ok: false, reason: 'event_not_user_text' };
  if (String(e.MsgType || '').toLowerCase() !== 'text') return { ok: false, reason: 'non_text' };
  var text = String(e.Content || '').trim();
  if (!text) return { ok: false, reason: 'empty_text' };
  if (!e.FromUserName) return { ok: false, reason: 'no_from' };
  return {
    ok: true,
    msgId: String(e.MsgId || (e.FromUserName + '_' + e.CreateTime)),
    conversationId: String(e.FromUserName), // 客户 external_userid 即会话主键
    userId: String(e.FromUserName),
    text: text.slice(0, 1000),
    replyMeta: { touser: String(e.FromUserName), open_kfid: String(e.ToUserName || cfg.wxOpenKfId || '') },
  };
}

var tokenCache = { token: '', expire: 0 };
async function getAccessToken(cfg) {
  if (tokenCache.token && Date.now() < tokenCache.expire) return tokenCache.token;
  if (!cfg.wxCorpId || !cfg.wxSecret) throw new Error('未配置 CORP_ID / SECRET');
  var url = 'https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=' +
    encodeURIComponent(cfg.wxCorpId) + '&corpsecret=' + encodeURIComponent(cfg.wxSecret);
  var res = await fetchJson(url);
  if (!res || !res.access_token) throw new Error('获取 access_token 失败: ' + JSON.stringify(res));
  tokenCache.token = res.access_token;
  tokenCache.expire = Date.now() + Math.max(60, (res.expires_in || 7200) - 200) * 1000;
  return tokenCache.token;
}
function fetchJson(url, options) {
  if (typeof fetch === 'function') {
    return fetch(url, options).then(function (r) { return r.json(); });
  }
  return new Promise(function (resolve, reject) {
    try {
      var u = new URL(url);
      var lib = require(u.protocol === 'https:' ? 'https' : 'http');
      var req = lib.request(url, {
        method: (options && options.method) || 'GET',
        headers: (options && options.headers) || {},
      }, function (res) {
        var buf = ''; res.on('data', function (c) { buf += c; });
        res.on('end', function () { try { resolve(JSON.parse(buf)); } catch (e) { resolve({}); } });
      });
      req.on('error', reject);
      if (options && options.body) req.write(options.body);
      req.end();
    } catch (e) { reject(e); }
  });
}

async function sendReply(cfg, payload) {
  var meta = payload.replyMeta || {};
  var body = {
    touser: meta.touser || payload.conversationId,
    open_kfid: meta.open_kfid || cfg.wxOpenKfId,
    msgtype: 'text',
    text: { content: payload.text },
  };
  if (cfg.dryRun || !cfg.wxCorpId) {
    return { ok: true, dryRun: true, reason: cfg.dryRun ? 'DRY_RUN=true' : '未配置 CORP_ID/SECRET', body: body };
  }
  if (!body.open_kfid) return { ok: false, dryRun: false, reason: '缺少 OPEN_KF_ID', body: body };
  var token = await getAccessToken(cfg);
  var res = await fetchJson('https://qyapi.weixin.qq.com/cgi-bin/kf/send_msg?access_token=' + encodeURIComponent(token), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return {
    ok: !!(res && res.errcode === 0),
    dryRun: false,
    errcode: res && res.errcode,
    errmsg: res && res.errmsg,
    body: body,
  };
}

function ackBody() { return 'success'; }

module.exports = {
  name: 'wechat_kf',
  label: '视频号·微信客服',
  signatureValid: signatureValid,
  parseEvent: parseEvent,
  extractUserMessage: extractUserMessage,
  sendReply: sendReply,
  ackBody: ackBody,
  aesDecrypt: aesDecrypt,
};
