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

  // 平台专属红线：生成前先约束，生成后还有 utils/copy-audit.js 确定性兜底。
  // 规则口径与 data/platform-rules.js 对齐，改词表时两边一起改。
  var PLATFORM_RED_LINES = {
    douyin: [
      '不留微信/电话/二维码，不写「主页有联系方式/粉丝群/评论区扣1」',
      '不用「全网最低/最便宜/第一/唯一/100%/保证」等绝对化用语',
      '不写「零首付/首付贷/返佣/茶水费/号头费」，不承诺学区、落户、升值'
    ],
    kuaishou: [
      '不搞「9块9/免费领/老铁福利/秒杀/仅剩X套」低价逼单',
      '不留站外联系方式，不写「加V/加微信」',
      '不承诺收益、学区、落户；不写零首付/首付贷'
    ],
    xhs: [
      '不用「绝绝子/YYDS/天花板/闭眼入/必买/宝藏」等夸张种草词',
      '不写「戳我/主页店铺/私信发你/评论区蹲」，引导只写评论区或平台内咨询',
      '不承诺学区、落户、投资回报；不写具体利率/首付成数'
    ],
    sph: [
      '不诱导「转发朋友圈/点赞在看/关注领福利/进群」',
      '不往公众号导流，不写「公众号回复领取」',
      '不写绝对化用语、收益承诺、零首付/首付贷'
    ]
  };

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

    var active = PLATFORMS.filter(function (p) { return (o.platforms || []).indexOf(p.key) >= 0; });
    if (!active.length) active = PLATFORMS;
    var extra = [];
    active.forEach(function (p) {
      (PLATFORM_RED_LINES[p.key] || []).forEach(function (r) {
        if (extra.indexOf(r) < 0) extra.push(r);
      });
    });
    if (extra.length) {
      lines.push('平台专属红线：');
      extra.forEach(function (r, i) { lines.push((i + 1) + '. ' + r); });
    }
    lines.push('输出前自检：如果句子里出现以上词，先改成合规表达；不要先写违禁词再解释。');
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
