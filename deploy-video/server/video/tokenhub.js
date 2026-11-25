'use strict';
// 腾讯云 TokenHub / 混元生视频 适配器（付费档）
// 默认 dryRun=true、无凭证不联网；有凭证且显式开启才发真实请求。
// 官方能力（2026-11 核对）：
//   - 人像驱动：上传参考图 + 音频 → 2~60s 口型匹配视频（yt-video-humanactor）
//   - 文生/图生视频：HY-Video-1.5 / YT-Video-2.0
//   - 计费：720p 约 1 积分/秒（1 积分≈1.2 元），失败不计费
// 签名采用腾讯云 TC3-HMAC-SHA256（secretId/secretKey）；端点与 action 按控制台实际值配。
// 注意：本文件是"接口骨架 + 护栏"，真实上线需按你账号的控制台参数补齐 action/version/region。

var crypto = require('crypto');
var https = require('https');

function sha256(msg) { return crypto.createHash('sha256').update(msg).digest('hex'); }
function hmac(key, msg) { return crypto.createHmac('sha256', key).update(msg).digest(); }

// TC3-HMAC-SHA256 签名（标准实现，参数化便于按实际 action 复用）
function signRequest(cfg, payload, action) {
  var now = Math.floor(Date.now() / 1000);
  var date = new Date(now * 1000).toISOString().slice(0, 10);
  var service = 'tokenhub';
  var host = new URL(cfg.tokenhubEndpoint).host;
  var body = JSON.stringify(payload);
  var canonical = [
    'POST', '/', '',
    'content-type:application/json; charset=utf-8\nhost:' + host + '\n',
    'content-type;host', sha256(body),
  ].join('\n');
  var credentialScope = date + '/' + service + '/tc3_request';
  var stringToSign = ['TC3-HMAC-SHA256', now, credentialScope, sha256(canonical)].join('\n');
  var secretDate = hmac('TC3' + cfg.tokenhubSecretKey, date);
  var secretService = hmac(secretDate, service);
  var secretSigning = hmac(secretService, 'tc3_request');
  var signature = crypto.createHmac('sha256', secretSigning).update(stringToSign).digest('hex');
  return {
    authorization: 'TC3-HMAC-SHA256 Credential=' + cfg.tokenhubSecretId + '/' + credentialScope +
      ', SignedHeaders=content-type;host, Signature=' + signature,
    timestamp: now,
    body: body,
    host: host,
  };
}

function post(cfg, payload, action, version) {
  return new Promise(function (resolve, reject) {
    var s = signRequest(cfg, payload, action);
    var u = new URL(cfg.tokenhubEndpoint);
    var data = Buffer.from(s.body, 'utf8');
    var req = https.request({
      hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Host': s.host,
        'Authorization': s.authorization,
        'X-TC-Action': action,
        'X-TC-Timestamp': String(s.timestamp),
        'X-TC-Version': version || '2024-01-01',
      },
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var raw = Buffer.concat(chunks).toString('utf8');
        try { resolve(JSON.parse(raw)); } catch (e) { resolve({ raw: raw, status: res.statusCode }); }
      });
    });
    req.setTimeout(30000, function () { req.destroy(new Error('TokenHub 请求超时')); });
    req.on('error', reject);
    req.write(data); req.end();
  });
}

function dryRunResult(cfg, kind, detail) {
  return {
    type: kind || 'video', provider: 'tokenhub', mode: 'dry-run',
    reason: cfg.dryRun ? 'VIDEO_DRY_RUN=true' : '缺少 TokenHub 凭证',
    request: detail, costHint: '720p 约 1 积分/秒（1 积分≈1.2 元），以控制台结算为准',
    createdAt: new Date().toISOString(),
  };
}

async function renderTalking(cfg, input) {
  var detail = {
    model: cfg.tokenhubModel,
    kind: 'avatar_driven',
    avatarSource: input.avatarSource,
    referenceImage: input.avatarSource === 'public' ? '(平台公模)' : '(需上传授权照片)',
    audioUrl: input.audioUrl || '(需先合成口播音频)',
    shots: (input.board.shots || []).length,
    aiLabel: cfg.aiLabel,
  };
  if (cfg.dryRun || !cfg.tokenhubEndpoint || !cfg.tokenhubSecretId || !cfg.tokenhubSecretKey) {
    return dryRunResult(cfg, 'talking', detail);
  }
  var resp = await post(cfg, {
    Model: cfg.tokenhubModel,
    ImageUrl: detail.referenceImage === '(平台公模)' ? '' : input.referenceImage,
    AudioUrl: input.audioUrl,
    Duration: Math.round(input.board.totalDurationSec),
    Watermark: cfg.aiLabel,
  }, 'CreateAvatarVideo');
  return { type: 'talking', provider: 'tokenhub', mode: 'live', response: resp, createdAt: new Date().toISOString() };
}

async function renderDrama(cfg, input) {
  var detail = {
    model: cfg.tokenhubModel, kind: 'multi_shot', roles: input.roles,
    shots: (input.board.shots || []).length,
    sceneLabel: cfg.sceneLabel, aiLabel: cfg.aiLabel,
  };
  if (cfg.dryRun || !cfg.tokenhubEndpoint || !cfg.tokenhubSecretId || !cfg.tokenhubSecretKey) {
    return dryRunResult(cfg, 'drama', detail);
  }
  // 逐镜头提交（真实生产需按官方任务轮询 + 拼接接口补齐）
  var tasks = [];
  for (var i = 0; i < (input.board.shots || []).length; i++) {
    var sh = input.board.shots[i];
    tasks.push(await post(cfg, {
      Model: cfg.tokenhubModel, Prompt: sh.narration, Duration: Math.round(sh.durationSec),
      Role: input.roles[i % input.roles.length], Watermark: cfg.sceneLabel,
    }, 'CreateVideo'));
  }
  return { type: 'drama', provider: 'tokenhub', mode: 'live', tasks: tasks, note: '需按官方接口轮询任务并用剪辑/合成接口拼接', createdAt: new Date().toISOString() };
}

module.exports = {
  renderTalking: renderTalking, renderDrama: renderDrama,
  signRequest: signRequest,
  // 供低成本通道复用同一套 TC3 签名与 HTTP 客户端（端点/凭证由调用方注入）
  postWithConfig: function (signingCfg, payload, action, version) { return post(signingCfg, payload, action, version); },
};
