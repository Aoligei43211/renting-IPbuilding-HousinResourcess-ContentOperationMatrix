// 云端提示词构建与返回解析 —— H5 页面与服务端代理共用同一份（单一数据源）。
// 浏览器：<script src="./prompt.js"> 挂 window.HDPrompt
// Node  ：require('./public/prompt.js')
(function (global) {
  'use strict';

  var PLATFORMS = [
    { key: 'xhs', name: '小红书' },
    { key: 'douyin', name: '抖音' },
    { key: 'sph', name: '视频号' },
    { key: 'kuaishou', name: '快手' }
  ];

  var RED_LINES = [
    '不得出现学区/入学/升学、升值/投资回报/保值、承诺收益、贷款中介、代办资格等表述',
    '不得使用绝对化用词（最、第一、唯一、100%、保证）',
    '不留手机号、微信号、二维码，引导动作只能写「私信」「评论区」',
    '不编造价格、面积、政策口径；不确定的写「以合同/现场为准」'
  ];

  // 平台字数上限：与零算力引擎 data/copy-templates.js 的 PLATFORM_STYLE.maxChars 保持一致，
  // 否则云端出稿会比本地长一截，同一条内容在两个引擎之间没法对比。
  var LIMITS = { xhs: 900, douyin: 220, sph: 600, kuaishou: 200 };
  var LIMIT_TEXT = '抖音 ≤220 字、快手 ≤200 字、小红书 ≤900 字、视频号 ≤600 字（都含话题标签）';

  function names(platforms) {
    var got = PLATFORMS.filter(function (p) { return (platforms || []).indexOf(p.key) >= 0; });
    return (got.length ? got : PLATFORMS).map(function (p) { return p.name; });
  }

  function build(opts) {
    var o = opts || {};
    var vertical = o.vertical === 'property' ? '买房卖房' : '租房';
    var lines = [
      '你是' + vertical + '行业的短视频文案编辑，服务对象是一线经纪人和房东。',
      '赛道：' + vertical,
      '发布平台：' + names(o.platforms).join('、')
    ];
    if (o.mode === 'remix') {
      lines.push('参考爆款文案（只学结构，不要抄句子）：');
      lines.push(String(o.sourceText || '').slice(0, 900));
      if (o.topic) lines.push('我的选题：' + o.topic);
    } else {
      lines.push('选题：' + (o.topic || ''));
    }
    if (o.style) lines.push('骨架偏好：' + String(o.style).split('：')[0]);
    lines.push('');
    lines.push('写作要求：');
    lines.push('1. 每个平台各一条，口语化，第一句必须是钩子');
    lines.push('2. 第一句直接给结论或数字（例如「看了 12 套，只有一套我敢让你签」），不要铺垫、不要自我介绍开头');
    lines.push('3. 一条只讲一个点，不要在一篇里塞三四个话题');
    lines.push('4. 字数严格按平台卡：' + LIMIT_TEXT);
    lines.push('5. 平台差异：小红书分点带 emoji、抖音/快手短句口播、视频号稳重偏叙事');
    lines.push('6. 结尾一句引导（评论区/私信），不写联系方式');
    if (o.persona && o.persona.opener) {
      lines.push('7. 第一条用这个开场：' + String(o.persona.opener).slice(0, 40));
      if (o.persona.closer) lines.push('   收尾用这句：' + String(o.persona.closer).slice(0, 40));
      if (o.persona.interaction) lines.push('   最后一句互动：' + String(o.persona.interaction).slice(0, 40));
    }
    lines.push('硬性红线：');
    RED_LINES.forEach(function (r, i) { lines.push((i + 1) + '. ' + r); });
    lines.push('');
    lines.push('只输出 JSON 数组，不要 markdown 代码块、不要解释：');
    lines.push('[{"platform":"小红书","text":"正文"}]');
    return lines.join('\n');
  }

  function parse(txt) {
    var s = String(txt == null ? '' : txt).trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    var start = s.indexOf('[');
    var end = s.lastIndexOf(']');
    if (start < 0 || end < 0) throw new Error('模型返回格式不对，请重试');
    var arr;
    try { arr = JSON.parse(s.slice(start, end + 1)); } catch (e) { throw new Error('模型返回的 JSON 解析失败，请重试'); }
    if (!Array.isArray(arr) || !arr.length) throw new Error('模型返回为空，请重试');
    var out = [];
    arr.forEach(function (x, i) {
      var key = '';
      PLATFORMS.forEach(function (p) { if (p.name === (x && x.platform)) key = p.key; });
      var text = String((x && x.text) || '').trim();
      if (!text) return;
      out.push({
        platformKey: key || ('cloud' + i),
        platformName: (x && x.platform) || '云端',
        text: text,
        chars: text.length,
        maxChars: LIMITS[key] || 0
      });
    });
    if (!out.length) throw new Error('模型返回内容为空，请重试');
    return out;
  }

  var api = { PLATFORMS: PLATFORMS, LIMITS: LIMITS, build: build, parse: parse };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.HDPrompt = api;
})(typeof window !== 'undefined' ? window : globalThis);
