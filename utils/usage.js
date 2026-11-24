// 文案生成用量记录（本地，不上传）
//
// 目的：让「这条文案花了多少算力」可自测。
//   - 云端增强：优先用网关在流末尾返回的真实 usage（prompt/completion tokens）
//   - 网关没返回（少数兼容实现）：按字符估算，并标记 estimated，避免把估算当实测
//   - 零算力：不产生请求，记录 0
//
// 存储：wx.storage 单键，最多保留 50 条明细；node 环境下自动降级为空操作。

var KEY = 'llmUsageV1';
var MAX_ITEMS = 50;

function hasStorage() {
  return typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function';
}

function empty() {
  return { calls: 0, prompt: 0, completion: 0, items: [] };
}

function load() {
  if (!hasStorage()) return empty();
  try {
    var v = wx.getStorageSync(KEY);
    if (!v || typeof v !== 'object') return empty();
    return {
      calls: Number(v.calls) || 0,
      prompt: Number(v.prompt) || 0,
      completion: Number(v.completion) || 0,
      items: Array.isArray(v.items) ? v.items : [],
    };
  } catch (e) {
    return empty();
  }
}

function save(state) {
  if (!hasStorage()) return;
  try { wx.setStorageSync(KEY, state); } catch (e) {}
}

// token 估算：中文 1 字≈1 token（偏保守），英文 4 字符≈1 token
function estimateTokens(text) {
  var s = String(text == null ? '' : text);
  var cjk = 0, ascii = 0, other = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0x4e00 && c <= 0x9fff) cjk++;
    else if (c < 128) ascii++;
    else other++;
  }
  return Math.ceil(cjk + other + ascii / 4);
}

// 记录一次调用。usage 为网关返回对象（可缺省）
function record(entry) {
  var e = entry || {};
  var prompt = Math.max(0, Number(e.prompt) || 0);
  var completion = Math.max(0, Number(e.completion) || 0);
  var state = load();
  state.calls += 1;
  state.prompt += prompt;
  state.completion += completion;
  state.items.push({
    at: Date.now(),
    kind: e.kind || 'copy',
    prompt: prompt,
    completion: completion,
    estimated: !!e.estimated,
  });
  if (state.items.length > MAX_ITEMS) state.items = state.items.slice(-MAX_ITEMS);
  save(state);
  return state;
}

function last() {
  var items = load().items;
  return items.length ? items[items.length - 1] : null;
}

function summary() {
  var s = load();
  return {
    calls: s.calls,
    prompt: s.prompt,
    completion: s.completion,
    total: s.prompt + s.completion,
  };
}

function reset() {
  save(empty());
}

// 1234 → 1.2k；123456 → 123k
function short(n) {
  var v = Number(n) || 0;
  if (v < 1000) return String(v);
  if (v < 100000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return Math.round(v / 1000) + 'k';
}

// 给页面显示的一行文案
function describe(item, sum) {
  var i = item || last();
  var s = sum || summary();
  if (!i) return s.calls ? '本机累计 ' + s.calls + ' 次 · ' + short(s.total) + ' tokens' : '';
  if (!i.prompt && !i.completion) return '零算力：本次 0 token';
  return '本次 ' + (i.estimated ? '约 ' : '') + short(i.prompt + i.completion) + ' tokens'
    + '（输入 ' + i.prompt + ' / 输出 ' + i.completion + '）'
    + (s.calls > 1 ? ' · 本机累计 ' + s.calls + ' 次 ' + short(s.total) : '');
}

module.exports = {
  record: record,
  last: last,
  summary: summary,
  reset: reset,
  estimateTokens: estimateTokens,
  short: short,
  describe: describe,
};
