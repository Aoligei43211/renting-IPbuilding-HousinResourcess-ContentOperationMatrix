'use strict';
// 视频成本预算器（纯规则，零依赖，不联网）
// 目标：在提交任务前就算清"这一条要花多少钱"，超预算默认拦截，杜绝账单惊喜。
// 价格是公开报价快照（2026-11），集中在此一处，便于按控制台实际价调整。
//   积分口径：腾讯云数字人 1500 积分 ≈ 1 元（以账户页为准）
//   图片数字人 300 积分/分钟 ≈ 0.2 元/分钟；语音合成 200 积分/分钟 ≈ 0.13 元/分钟

var PRICES = Object.freeze({
  free:           { yuanPerMin: 0,    unit: '程序化合成，零 API 成本' },
  lowcost:        { yuanPerMin: 0.2,  unit: '图片数字人 300积分/分钟 ≈ 0.2元/分钟（不足1分钟按1分钟）' },
  lowcost_tts:    { yuanPerMin: 0.13, unit: '语音合成 200积分/分钟 ≈ 0.13元/分钟' },
  tokenhub:       { yuanPerMin: 72,   unit: '人像驱动 1积分/秒 ≈ 1.2元/秒 = 72元/分钟（逐帧档）' },
  kling1080:      { yuanPerMin: 48,   unit: '可灵3.0 1080p 约0.8元/秒' },
  hailuo:         { yuanPerMin: 30,   unit: '海螺H3 768p 约0.5元/秒' },
  seedance720:    { yuanPerMin: 6,    unit: '即梦720p 促销档 约0.1元/秒' },
});

// 档位→provider 映射：封面/字幕这类确定性产物永远免费，不受付费 provider 影响
function providerFor(type, cfg) {
  if (type === 'script' || type === 'cover') return 'free';
  var p = (cfg && cfg.provider) || 'free';
  if (type === 'talking') return p === 'tokenhub' ? 'tokenhub' : p === 'lowcost' ? 'lowcost' : 'free';
  if (type === 'drama') return p === 'tokenhub' ? 'tokenhub' : 'free'; // 剧情逐帧贵档，低价档不出逐帧画面
  return 'free';
}

// 计费时长：图片数字人不足 1 分钟按 1 分钟；逐帧档按实际秒
function billableMinutes(seconds, provider) {
  var s = Math.max(0, Number(seconds) || 0);
  if (provider === 'lowcost') return Math.ceil(s / 60); // 不足 1 分钟按 1 分钟
  return s / 60;
}

// 估算一条任务成本（元）。含配音：口播类低价/逐帧档通常含配音，这里按开关显式计。
function estimate(type, seconds, provider, opts) {
  var o = opts || {};
  var price = PRICES[provider] || PRICES.free;
  var mins = billableMinutes(seconds, provider);
  var videoCost = +(price.yuanPerMin * mins).toFixed(4);
  var ttsCost = (o.includeTTS && provider !== 'free')
    ? +(PRICES.lowcost_tts.yuanPerMin * Math.max(1, Math.ceil((Number(seconds) || 0) / 60))).toFixed(4)
    : 0;
  return {
    type: type,
    provider: provider,
    seconds: Number(seconds) || 0,
    billableMinutes: mins,
    yuanPerMin: price.yuanPerMin,
    videoCost: videoCost,
    ttsCost: ttsCost,
    total: +(videoCost + ttsCost).toFixed(4),
    priceNote: price.unit,
    withinOneYuan: (videoCost + ttsCost) <= 1,
  };
}

// 预算护栏：超过 maxYuan 时给出拦截建议（默认不强制，由调用方决定）
function guard(est, maxYuan) {
  var cap = maxYuan == null ? 1 : Number(maxYuan);
  if (!isFinite(cap) || cap <= 0) return { ok: true, reason: '未设置预算上限' };
  var ok = est.total <= cap;
  return {
    ok: ok,
    cap: cap,
    over: ok ? 0 : +(est.total - cap).toFixed(4),
    reason: ok
      ? '预算内：' + est.total + ' 元 ≤ ' + cap + ' 元'
      : '超预算：' + est.total + ' 元 > ' + cap + ' 元，建议改用低成本档或零成本分镜骨架',
  };
}

// 给用户看的成本明细文案
function explain(est, g) {
  var lines = [
    '生成方式：' + est.type + ' · 档位：' + est.provider,
    '时长：' + est.seconds + ' 秒（计费 ' + est.billableMinutes + ' 分钟）',
    '单价：' + est.priceNote,
    '画面 ' + est.videoCost + ' 元 + 配音 ' + est.ttsCost + ' 元 = 合计 ' + est.total + ' 元',
  ];
  if (g) lines.push(g.reason);
  if (est.withinOneYuan) lines.push('已达到 1 元/条目标');
  return lines.join('\n');
}

module.exports = {
  PRICES: PRICES,
  providerFor: providerFor,
  billableMinutes: billableMinutes,
  estimate: estimate,
  guard: guard,
  explain: explain,
};
