// 房源管理指令解析：语音或文字 → 下架 / 上架 / 改价
// 策略：先做确定性规则匹配（零成本、可复现）；匹配不到再调 LLM 做结构化抽取。
// 任何解析结果都只是"预览"，必须用户在页面上确认后才真正执行。

const { cloud } = require('./cloud.js');

let cachedModel = '';

async function pickModel() {
  if (cachedModel) return cachedModel;
  var list = await cloud.llm.models.list();
  var usable = (list || []).filter(function (m) { return m.disabled !== true && m.enabled !== false; });
  var hit = usable.find(function (m) { return m.id === 'auto'; }) || usable[0];
  if (!hit) throw new Error('暂无可用模型');
  cachedModel = hit.id;
  return cachedModel;
}

async function callModel(system, user) {
  var model = await pickModel();
  var content = '';
  for await (const chunk of cloud.llm.chat.completions.create({
    model: model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    stream: true,
    temperature: 0.1,
  })) {
    var d = chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
    if (d && d.content) content += d.content;
  }
  return content.trim();
}

function safeJSON(raw) {
  var s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  var a = s.indexOf('{');
  var b = s.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('指令解析失败');
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return JSON.parse(s.slice(a, b + 1).replace(/,\s*}/g, '}')); }
}

function detectAction(text) {
  if (/(下架|撤下|下掉|不再出租|不再出售|已出租|已卖出|已成交|成交了|租掉了|卖掉了|退租了)/.test(text)) return 'offline';
  if (/(上架|重新上架|恢复发布|继续出租|继续出售|再挂出来)/.test(text)) return 'online';
  if (/(改价|调到|调整为|改成|降价|涨价|租金改为|价格改为)/.test(text)) return 'price';
  return '';
}

function extractPrice(text) {
  var all = String(text).match(/\d+(?:\.\d+)?/g) || [];
  if (!all.length) return null;
  return Number(all[all.length - 1]);
}

function matchTargets(text, listings) {
  var list = listings || [];
  var idHit = String(text).match(/(?:编号|#|ID)\s*(\d{1,9})/i);
  if (idHit) {
    var id = Number(idHit[1]);
    var byId = list.filter(function (l) { return Number(l.id) === id; });
    if (byId.length) return byId;
  }
  // 语音里也常直接说编号，例如「把 12 上架」
  var nums = String(text).match(/\d{1,9}/g) || [];
  for (var i = 0; i < nums.length; i++) {
    var n = Number(nums[i]);
    var byN = list.filter(function (l) { return Number(l.id) === n; });
    if (byN.length) return byN;
  }
  var hits = list.filter(function (l) {
    var parts = [l.community_name, l.title, l.district].filter(function (x) { return x && String(x).length >= 2; });
    var hit = parts.some(function (p) {
      var s = String(p);
      // 语音里常说「国贸那套」而不是全名「国贸小区」，用前缀做宽松匹配
      return String(text).indexOf(s) >= 0 || String(text).indexOf(s.slice(0, 2)) >= 0;
    });
    if (hit) return true;
    if (l.price && String(text).indexOf(String(l.price)) >= 0) return true;
    if (l.rooms && String(text).indexOf(String(l.rooms)) >= 0 && parts.length === 0) return true;
    return false;
  });
  return hits;
}

function brief(l) {
  return {
    id: Number(l.id),
    title: l.title || '',
    community: l.community_name || '',
    district: l.district || '',
    city: l.city || '',
    price: l.price || null,
    status: l.status || 'published',
  };
}

function describe(action, listing, price) {
  var name = (listing.community_name || '') + (listing.title ? ' · ' + listing.title : '');
  if (action === 'offline') return '把【' + name + '】（编号 ' + listing.id + '）下架，客户将不再看到这套房源';
  if (action === 'online') return '把【' + name + '】（编号 ' + listing.id + '）重新上架发布';
  if (action === 'price') return '把【' + name + '】（编号 ' + listing.id + '）价格改为 ' + price;
  return '';
}

// 主入口
async function parse(text, listings) {
  var raw = String(text || '').trim();
  if (!raw) return { ok: false, reply: '先说一下要操作哪套房源' };
  var list = listings || [];
  if (!list.length) return { ok: false, reply: '你目前没有可管理的房源' };

  var action = detectAction(raw);
  var targets = matchTargets(raw, list);
  var price = extractPrice(raw);

  // 确定性路径：动作 + 唯一房源
  if (action && targets.length === 1) {
    if (action === 'price' && !price) return { ok: false, reply: '没识别到新价格，请说清楚改成多少' };
    return {
      ok: true,
      action: action,
      listing: targets[0],
      price: action === 'price' ? price : null,
      reply: describe(action, targets[0], price),
      source: 'rule',
    };
  }
  if (targets.length > 1) {
    return {
      ok: false,
      needChoice: true,
      candidates: targets.slice(0, 8).map(brief),
      reply: '匹配到 ' + targets.length + ' 套房源，点选一下具体是哪套',
      action: action || 'offline',
      price: action === 'price' ? price : null,
    };
  }

  // LLM 兜底：只做结构化抽取，不执行任何动作
  try {
    var system = [
      '你是房源管理指令解析器，只输出 JSON，不输出解释。',
      '只能输出三种动作：offline(下架/撤下)、online(上架/重新发布)、price(改价)。',
      '用户没说清房源编号时，用 title/community 关键词匹配列表里的 id；匹配不到就把 id 设为 null。',
      '改价时必须给出 price 数字；否则设 null。绝不猜测房源或价格。',
    ].join('\n');
    var user = [
      '可管理房源：' + JSON.stringify(list.map(brief)),
      '用户指令：' + raw,
      '输出：{"action":"offline|online|price","id":null,"price":null}',
    ].join('\n');
    var obj = safeJSON(await callModel(system, user));
    var a = ['offline', 'online', 'price'].indexOf(obj.action) >= 0 ? obj.action : '';
    var hit = obj.id ? list.find(function (l) { return Number(l.id) === Number(obj.id); }) : null;
    if (a && hit) {
      var p = obj.price ? Number(obj.price) : null;
      if (a === 'price' && !p) return { ok: false, reply: '没识别到新价格，请说清楚改成多少' };
      return { ok: true, action: a, listing: hit, price: p, reply: describe(a, hit, p), source: 'llm' };
    }
  } catch (e) {
    // 解析失败给出可操作的提示，不抛异常打断页面
  }
  return {
    ok: false,
    needChoice: !action,
    candidates: list.slice(0, 8).map(brief),
    reply: action ? '听懂了要「' + (action === 'offline' ? '下架' : action === 'online' ? '上架' : '改价') + '」，但没确定是哪套，请点选' : '没听清要做什么，可以说「把国贸那套下架」',
    action: action || 'offline',
    price: action === 'price' ? price : null,
  };
}

module.exports = { parse: parse, detectAction: detectAction };
