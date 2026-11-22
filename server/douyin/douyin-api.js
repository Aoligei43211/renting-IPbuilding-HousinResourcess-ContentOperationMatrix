'use strict';
// 抖音官方「发送私信消息」客户端
//
// 只实现回复场景：scene = im_reply_msg
//   POST https://open.douyin.com/im/send/msg/
//   Header: Content-Type: application/json, access-token: <BusinessToken>
//   必传：scene / msg_id（webhook 的 server_message_id，24h 有效）/
//         conversation_id（webhook 的 conversation_short_id）/ content
//   频控：用户未发下一条消息前，24 小时内最多回复 6 条
//
// content 的实际结构以你账号开放平台文档为准；如结构不同，只改 buildTextContent()。
// 没有 BusinessToken 或 DOUYIN_DRY_RUN=true 时，不调用接口，写入本地待发队列供人工核对。

var fs = require('fs');
var path = require('path');
var https = require('https');
var C = require('./config.js');

var SEND_URL = 'https://open.douyin.com/im/send/msg/';

function appendJsonl(file, row) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n');
}

function postJson(url, headers, body) {
  return new Promise(function (resolve, reject) {
    var u = new URL(url);
    var data = Buffer.from(JSON.stringify(body), 'utf8');
    var req = https.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method: 'POST',
      headers: Object.assign({
        'Content-Type': 'application/json',
        'Content-Length': data.length,
      }, headers),
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var raw = Buffer.concat(chunks).toString('utf8');
        var parsed = raw;
        try { parsed = JSON.parse(raw); } catch (e) { /* 保留原文供排查 */ }
        resolve({ status: res.statusCode, body: parsed, raw: raw });
      });
    });
    req.setTimeout(10000, function () { req.destroy(new Error('抖音接口超时')); });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function buildTextContent(cfg, text) {
  if (cfg.contentMode === 'wrapped') return { type: 'text', text: text };
  return { text: text };
}

function errorCode(body) {
  if (!body || typeof body !== 'object') return undefined;
  if (body.errcode !== undefined) return body.errcode;
  if (body.code !== undefined) return body.code;
  if (body.err_no !== undefined) return body.err_no;
  return undefined;
}

async function sendReply(cfg, payload) {
  C.assertScene(payload.scene);
  if (!payload.msgId || !payload.conversationId) {
    throw new Error('回复场景必须同时提供 msg_id 与 conversation_id');
  }
  if (!payload.text || !String(payload.text).trim()) {
    throw new Error('回复内容为空');
  }

  var record = {
    at: new Date().toISOString(),
    scene: payload.scene,
    msg_id: payload.msgId,
    conversation_id: payload.conversationId,
    text: payload.text,
    stage: payload.stage || '',
  };

  if (cfg.dryRun || !cfg.businessToken) {
    record.mode = 'dry-run';
    record.reason = cfg.dryRun ? 'DOUYIN_DRY_RUN=true' : '未配置 DOUYIN_BUSINESS_TOKEN';
    appendJsonl(path.join(cfg.dataDir, 'reply-queue.jsonl'), record);
    return { ok: true, dryRun: true, record: record };
  }

  var body = {
    scene: payload.scene,
    msg_id: payload.msgId,
    conversation_id: payload.conversationId,
    content: buildTextContent(cfg, payload.text),
  };
  var res = await postJson(SEND_URL, { 'access-token': cfg.businessToken }, body);
  var code = errorCode(res.body);
  // 成功必须是 2xx 且响应是合法 JSON 对象且 errcode/code 明确为 0。
  // 非 JSON 的 200（网关错误页/HTML）code 为 undefined，绝不能算成功。
  var hasJsonObject = !!res.body && typeof res.body === 'object';
  var ok = res.status >= 200 && res.status < 300 && hasJsonObject && Number(code) === 0;

  record.mode = 'live';
  record.status = res.status;
  record.response = res.body;
  appendJsonl(path.join(cfg.dataDir, 'reply-log.jsonl'), record);

  return { ok: ok, dryRun: false, status: res.status, response: res.body, record: record };
}

module.exports = {
  sendReply: sendReply,
  buildTextContent: buildTextContent,
  SEND_URL: SEND_URL,
};
