#!/usr/bin/env node
'use strict';
// 算力/成本测算报告（离线，不联网、不消耗任何额度）
//
// 做法：把 utils/cloud.js 换成桩，拦下 distill.js 真正要发给大模型的 messages，
// 因此测到的是「线上实际会发出去的提示词」，不是凭感觉估的。
//
//   node scripts/cost-report.cjs          # 人读表格
//   node scripts/cost-report.cjs --md     # 输出 Markdown，可贴进文档
//   node scripts/cost-report.cjs --json   # 机器读
//
// 单价：脚本不预设厂商价格。用 --in-price / --out-price 传「元/百万 token」，
// 不传就只报 token 数，避免拿一个假单价算出一个假金额。

const path = require('path');

// ---------- 1. 用桩替换 cloud，拦请求 ----------
const cloudPath = require.resolve('../utils/cloud.js');
const captured = [];
function fakeStream(text) {
  return (async function* () {
    yield { choices: [{ delta: { content: text } }] };
  })();
}
const fakeCloud = {
  cloud: {
    llm: {
      models: { list: async () => [{ id: 'auto', enabled: true }, { id: 'vision', enabled: true, supportsImages: true }] },
      chat: {
        completions: {
          create: (req) => {
            captured.push(req);
            // 造一段长度接近真实成稿的返回，供解析器走通
            return fakeStream('骨架提炼：钩子—冲突—解法。\n---\n小红书：' + '文案'.repeat(110)
              + '\n---\n抖音：' + '文案'.repeat(80)
              + '\n---\n视频号：' + '文案'.repeat(100)
              + '\n---\n快手：' + '文案'.repeat(75));
          },
        },
      },
    },
  },
};
require.cache[cloudPath] = { id: cloudPath, filename: cloudPath, loaded: true, exports: fakeCloud, children: [], paths: [] };

const distill = require('../utils/distill.js');
const budget = require('../server/video/budget.js');
const storyboard = require('../server/video/providers/storyboard.js');

// ---------- 2. token 估算 ----------
// 中文没有通用分词器可离线调用，这里按字符分类估算：
//   CJK 统一码汉字/标点：默认 1 字 ≈ 1 token（保守上限；主流中文分词器实际 0.6–1.0）
//   英文/数字：约 4 字符 ≈ 1 token
const CJK_RATIO = Number(process.env.CJK_TOKEN_RATIO || 1);
function countChars(s) {
  const str = String(s || '');
  let cjk = 0, ascii = 0, other = 0;
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c >= 0x4e00 && c <= 0x9fff) cjk++;
    else if (c < 128) ascii++;
    else other++;
  }
  return { total: str.length, cjk, ascii, other };
}
function estTokens(s) {
  const c = countChars(s);
  return Math.ceil((c.cjk + c.other) * CJK_RATIO + c.ascii / 4);
}
function messageText(m) {
  if (typeof m.content === 'string') return m.content;
  return (m.content || []).map((p) => (p.type === 'text' ? p.text : '')).join('\n');
}
// 视觉模型的图片按切片计费：720×1280、detail=high 时约 6 片 → 85 + 170×6 ≈ 1.1k token/帧
function estImageTokens(width, height) {
  var w = Math.min(width, 2048), h = Math.min(height, 2048);
  var scale = 768 / Math.min(w, h);
  if (scale < 1) { w = w * scale; h = h * scale; }
  var tiles = Math.ceil(w / 512) * Math.ceil(h / 512);
  return 85 + 170 * tiles;
}
function promptOf(req) {
  const sys = messageText(req.messages.find((m) => m.role === 'system') || {});
  const usr = messageText(req.messages.find((m) => m.role === 'user') || {});
  return { sys, usr, all: sys + '\n' + usr };
}

// ---------- 3. 逐条跑真实入口 ----------
const SAMPLE_TOPIC = '毕业季第一次租房怎么避坑';
const SAMPLE_SOURCE = '我做了八年中介，说句得罪人的话：租房被坑的人，十个有九个是第一步就错了。'
  + '第一，别信照片；第二，合同里没写的都不算；第三，押金退不退，看你怎么问。'
  + '想看更多，评论区打「避坑」。';

async function measure(name, note, fn) {
  const before = captured.length;
  let extra = '';
  try {
    const r = await fn();
    if (r && r.skeleton) extra = r.skeleton;
  } catch (e) {
    return { name, note, error: String(e && e.message || e) };
  }
  const req = captured[captured.length - 1];
  if (captured.length === before || !req) return { name, note, error: '未捕获到模型请求' };
  const p = promptOf(req);
  const content = req.messages.find((m) => m.role === 'user').content;
  const images = Array.isArray(content) ? content.filter((x) => x.type === 'image_url').length : 0;
  const imageTokens = images * estImageTokens(720, 1280);
  return {
    name,
    note: note || '',
    systemChars: p.sys.length,
    userChars: p.usr.length,
    promptChars: p.all.length,
    textTokens: estTokens(p.all),
    imageTokens,
    promptTokens: estTokens(p.all) + imageTokens,
    maxTokens: req.max_tokens || 0,
    images,
  };
}

// 固定随机种子，保证同一份代码反复测算得到同一组数字（报告里不会今天 1487、明天 1523）
function seedRandom(seed) {
  let x = seed >>> 0;
  const orig = Math.random;
  Math.random = function () {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
  return function () { Math.random = orig; };
}

async function main() {
  const restoreRandom = seedRandom(20261124);
  const rows = [];
  rows.push(await measure('选题 → 四平台文案', '最常用的一条路径',
    () => distill.generateFromTopic({ vertical: 'rental', topic: SAMPLE_TOPIC, hotKeywords: ['毕业季租房季'], platformKeys: ['xhs', 'douyin', 'sph', 'kuaishou'] })));
  rows.push(await measure('爆款文案蒸馏翻拍', '粘贴一段别人爆款',
    () => distill.distillFromText({ vertical: 'rental', sourceText: SAMPLE_SOURCE, topic: SAMPLE_TOPIC, platformKeys: ['xhs', 'douyin', 'sph', 'kuaishou'] })));
  rows.push(await measure('视频蒸馏（手动描述）', '填画面+字幕',
    () => distill.distillFromVideo({ vertical: 'rental', sceneDesc: '手持镜头拍出租屋客厅，字幕逐条浮现，口播语速快', subtitle: '租房这三个字，坑了多少刚毕业的人', platformKeys: ['xhs', 'douyin', 'sph', 'kuaishou'] })));
  rows.push(await measure('视频蒸馏（自动抽帧）', '6 帧图片走视觉模型',
    () => distill.distillFromFrames({ vertical: 'rental', imageUrls: Array.from({ length: 6 }, (_, i) => 'https://example.com/f' + i + '.jpg'), platformKeys: ['xhs', 'douyin', 'sph', 'kuaishou'] })));
  rows.push(await measure('IP 框架单条', '四维框架出 1 条',
    () => distill.generateByFramework({ vertical: 'rental', directionKey: 'story', modelKey: 'story', hookKey: 'cost', topicKey: 'share-avoid', subtopic: '押金被扣' })));
  rows.push(await measure('IP 框架批量 ×5', '同一框架 5 个角度（5 次调用）',
    () => distill.generateFrameworkBatch({ vertical: 'rental', directionKey: 'story', modelKey: 'story', hookKey: 'cost', topicKey: 'share-avoid', count: 5 })));

  // 抓到最后一条请求即可；批量是 N 条并发，按条数乘
  const batchRow = rows[rows.length - 1];
  if (!batchRow.error) batchRow.calls = 5;

  // ---------- 4. 输出侧：按平台篇幅要求折算 ----------
  // 不拿本地引擎成稿量（它的字数随机、且比云端短），改用固定口径：
  // 每个平台按 200 字成稿估算，四平台 800 字。这是「上限口径」，
  // 实际云端输出常见 500–900 字，按此算不会低估。
  const avgOutChars = 200;
  const FOUR_PLATFORM_CHARS = 800;
  const fourOutTokens = estTokens('字'.repeat(FOUR_PLATFORM_CHARS));

  // ---------- 5. 视频成本（本地规则，不联网） ----------
  const videoRows = ['free', 'lowcost', 'tokenhub'].map((p) => {
    const out = [15, 30, 60].map((sec) => {
      const est = budget.estimate('talking', sec, p, { includeTTS: true });
      return { sec, total: est.total, billableMinutes: est.billableMinutes };
    });
    return { provider: p, priceNote: budget.PRICES[p].unit, rows: out };
  });
  // 一条视频要先有文案：按 300 字口播算分镜时长
  const sampleText = '字'.repeat(300);
  const board = storyboard.buildStoryboard({ text: sampleText, cfg: { aiLabel: 'AI' }, vertical: 'rental' });

  restoreRandom();

  const payload = {
    generatedAt: new Date().toISOString(),
    cjkRatio: CJK_RATIO,
    totalCallsCaptured: captured.length,
    text: rows,
    output: { avgCharsPerCopy: avgOutChars, fourCopyTokens: fourOutTokens },
    video: { storyboardSecondsFor300Chars: board.totalDurationSec, tiers: videoRows },
  };

  const args = process.argv.slice(2);
  if (args.includes('--json')) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  const inPrice = numArg(args, '--in-price');   // 元/百万 token
  const outPrice = numArg(args, '--out-price');
  const money = (tokens, price) => (price == null ? '—' : '¥' + (tokens * price / 1e6).toFixed(4));

  if (args.includes('--md')) {
    printMarkdown(payload, inPrice, outPrice, money);
    return;
  }
  printHuman(payload, inPrice, outPrice, money);
}

function numArg(args, flag) {
  const i = args.indexOf(flag);
  if (i < 0) return null;
  const v = Number(args[i + 1]);
  return isFinite(v) && v > 0 ? v : null;
}

function printHuman(p, inPrice, outPrice, money) {
  console.log('\n文案：单次调用真实提示词（离线抓取，未消耗额度）');
  console.log('─'.repeat(96));
  console.log(pad('路径', 24) + pad('输入字符', 12) + pad('输入token', 12) + pad('图片token', 12) + pad('输出token', 12) + pad('次数', 6) + '合计token');
  p.text.forEach((r) => {
    if (r.error) { console.log(pad(r.name, 22) + 'ERR ' + r.error); return; }
    const calls = r.calls || 1;
    const out = r.name.indexOf('四平台') >= 0 || r.name.indexOf('蒸馏') >= 0 ? p.output.fourCopyTokens : estTokens('字'.repeat(p.output.avgCharsPerCopy));
    console.log(pad(r.name, 24) + pad(String(r.promptChars), 12) + pad(String(r.textTokens), 12) + pad(String(r.imageTokens || 0), 12) + pad(String(out), 12) + pad(String(calls), 6) + ((r.promptTokens + out) * calls));
  });
  console.log('─'.repeat(96));
  console.log('输出侧按平台篇幅折算：每条 200 字，四平台 800 字 ≈ ' + p.output.fourCopyTokens + ' token（上限口径）');
  console.log('零算力路径（本地模板引擎）：输入 0 / 输出 0 token，断网可用\n');

  console.log('视频：按档位与实际时长计费');
  console.log('─'.repeat(96));
  p.video.tiers.forEach((t) => {
    console.log(pad(t.provider, 12) + pad(t.priceNote, 46) + t.rows.map((r) => r.sec + 's=¥' + r.total).join('  '));
  });
  console.log('300 字口播分镜时长约 ' + p.video.storyboardSecondsFor300Chars + ' 秒（中文约 4 字/秒）');
  console.log('分镜脚本/封面/字幕 = 纯本地规则，0 元 0 token');
  console.log('注：视频自动解析（抽帧）走的是文案模型的视觉通道，6 帧约 6.6k 输入 token，见上表\n');

  if (inPrice != null || outPrice != null) {
    console.log('按 输入 ¥' + (inPrice || 0) + '/百万 + 输出 ¥' + (outPrice || 0) + '/百万 折算：');
    p.text.forEach((r) => {
      if (r.error) return;
      const calls = r.calls || 1;
      const out = (r.name.indexOf('四平台') >= 0 || r.name.indexOf('蒸馏') >= 0) ? p.output.fourCopyTokens : estTokens('字'.repeat(p.output.avgCharsPerCopy));
      console.log('  ' + pad(r.name, 24) + money((r.promptTokens * (inPrice || 0) + out * (outPrice || 0)) * calls, 1));
    });
    console.log('');
  } else {
    console.log('想知道金额：加 --in-price 2 --out-price 8（单位：元/百万 token，按你控制台实际价填）\n');
  }
}

function printMarkdown(p, inPrice, outPrice, money) {
  const L = [];
  L.push('## 一、文案：单次调用的真实用量');
  L.push('');
  L.push('| 路径 | 输入字符 | 文字 token | 图片 token | 输出 token | 调用次数 | 合计 token |');
  L.push('|---|---:|---:|---:|---:|---:|---:|');
  p.text.forEach((r) => {
    if (r.error) return;
    const calls = r.calls || 1;
    const out = (r.name.indexOf('四平台') >= 0 || r.name.indexOf('蒸馏') >= 0) ? p.output.fourCopyTokens : estTokens('字'.repeat(p.output.avgCharsPerCopy));
    L.push('| ' + r.name + ' | ' + r.promptChars + ' | ' + r.textTokens + ' | ' + (r.imageTokens || 0) + ' | ' + out + ' | ' + calls + ' | ' + ((r.promptTokens + out) * calls) + ' |');
  });
  L.push('');
  L.push('输出侧按平台篇幅折算：每条 200 字，四平台 800 字 ≈ ' + p.output.fourCopyTokens + ' token（上限口径，实际云端常见 500–900 字）。');
  L.push('');
  L.push('## 二、视频：按档位计费，不按 token');
  L.push('');
  L.push('| 档位 | 单价 | 15 秒 | 30 秒 | 60 秒 |');
  L.push('|---|---|---:|---:|---:|');
  p.video.tiers.forEach((t) => {
    L.push('| ' + t.provider + ' | ' + t.priceNote + ' | ' + t.rows.map((r) => '¥' + r.total).join(' | ') + ' |');
  });
  L.push('');
  L.push('300 字口播分镜约 ' + p.video.storyboardSecondsFor300Chars + ' 秒；分镜/封面/字幕为本地规则，0 元 0 token。');
  if (inPrice != null || outPrice != null) {
    L.push('');
    L.push('## 三、按 输入 ¥' + (inPrice || 0) + ' / 输出 ¥' + (outPrice || 0) + ' 每百万 token 折算');
    L.push('');
    p.text.forEach((r) => {
      if (r.error) return;
      const calls = r.calls || 1;
      const out = (r.name.indexOf('四平台') >= 0 || r.name.indexOf('蒸馏') >= 0) ? p.output.fourCopyTokens : estTokens('字'.repeat(p.output.avgCharsPerCopy));
      L.push('- ' + r.name + '：' + money((r.promptTokens * (inPrice || 0) + out * (outPrice || 0)) * calls, 1));
    });
  }
  console.log(L.join('\n'));
}

function pad(s, n) {
  const str = String(s);
  let w = 0;
  for (const ch of str) w += ch.codePointAt(0) > 127 ? 2 : 1;
  return str + ' '.repeat(Math.max(0, n - w));
}

main().catch((e) => {
  console.error('测算失败：' + (e && e.stack || e));
  process.exit(1);
});
