// 文案归因闭环：每次生成落库 → 生成归因码 → 留资带回 → 统计 → 升级建议
// 目标不是"哪条文案阅读高"，而是"哪条文案带来的意向客户愿意留资"。

const { cloud } = require('./cloud.js');
const video = require('./video.js');
const compliance = require('./compliance.js');
const cities = require('../data/cities.js');

function makeTrackCode() {
  var t = Date.now().toString(36).toUpperCase();
  var r = Math.floor(Math.random() * 46656).toString(36).toUpperCase().padStart(3, '0');
  return 'T' + t + r;
}

async function ensureLogin() {
  return video.ensureLogin();
}

function unwrap(result) {
  if (result.error) throw new Error(result.error.message || '数据请求失败');
  return result.data;
}

// 保存一条生成记录（登录后）。失败返回 null，不阻塞文案展示。
async function saveGeneration(payload) {
  try {
    await ensureLogin();
  } catch (e) {
    return null;
  }
  var scan = compliance.scanText(payload.copyText || '', { vertical: payload.vertical });
  // 二次防线：任何入口漏过来的违规原文都不入库，替换为保守话术并保留审计留痕。
  var safeText = payload.copyText || '';
  var override = payload.complianceOverride || '';
  if (!scan.passed) {
    safeText = compliance.safeFallback({ vertical: payload.vertical });
    override = compliance.toAudit(scan);
  }
  var cityName = payload.city || '';
  if (!cityName) {
    try {
      var g = getApp();
      var key = g && g.globalData && g.globalData.city;
      if (key) cityName = cities.getCity(key).name;
    } catch (e) {}
  }
  var row = {
    track_code: payload.trackCode || makeTrackCode(),
    city: cityName,
    vertical: payload.vertical || 'rental',
    platform: payload.platform || '',
    mode: payload.mode || '',
    topic: payload.topic || '',
    direction: payload.direction || '',
    hook: payload.hook || '',
    model: payload.model || '',
    listing_id: payload.listingId || null,
    copy_text: safeText,
    compliance_passed: scan.passed,
    compliance_hits: compliance.toAudit(scan),
    compliance_override: override || null,
  };
  var rows = unwrap(await cloud.database.from('generation_records').insert(row).select());
  return rows && rows[0];
}

async function listGenerations(limit) {
  var rows = unwrap(await cloud.database.from('generation_records').select('*').order('created_at', { ascending: false }).limit(limit || 100));
  return rows || [];
}

async function markPublished(trackCode) {
  if (!trackCode) return;
  await cloud.database.from('generation_records').update({ published_at: new Date().toISOString() }).eq('track_code', trackCode).select();
}

// 拉取某条文案的线索（发布者视角，RLS 已限定 owner）
async function leadsOfTrack(trackCode) {
  if (!trackCode) return [];
  var rows = unwrap(await cloud.database.from('leads').select('*').eq('track_code', trackCode).order('created_at', { ascending: false }).limit(200));
  return rows || [];
}

// 全量归因汇总：把生成记录与线索按 track_code 对齐
async function getSummary() {
  var gens = await listGenerations(200);
  var leads = unwrap(await cloud.database.from('leads').select('track_code,status,created_at,listing_id').limit(500)) || [];
  var byTrack = {};
  leads.forEach(function (l) {
    if (!l.track_code) return;
    if (!byTrack[l.track_code]) byTrack[l.track_code] = { leads: 0, tours: 0, deals: 0, latest: '' };
    var b = byTrack[l.track_code];
    b.leads += 1;
    if (l.status === 'toured' || l.status === 'deal') b.tours += 1;
    if (l.status === 'deal') b.deals += 1;
    if (!b.latest || l.created_at > b.latest) b.latest = l.created_at;
  });
  var records = gens.map(function (g) {
    var s = byTrack[g.track_code] || { leads: 0, tours: 0, deals: 0, latest: '' };
    var score = s.leads * 10 + s.tours * 25 + s.deals * 100;
    return {
      trackCode: g.track_code,
      topic: g.topic,
      platform: g.platform,
      direction: g.direction,
      hook: g.hook,
      mode: g.mode,
      vertical: g.vertical,
      copyText: g.copy_text,
      compliancePassed: g.compliance_passed,
      createdAt: g.created_at,
      leads: s.leads,
      tours: s.tours,
      deals: s.deals,
      latest: s.latest,
      score: score,
    };
  });
  records.sort(function (a, b) { return b.score - a.score || (a.createdAt < b.createdAt ? 1 : -1); });
  var totalLeads = leads.filter(function (l) { return !!l.track_code; }).length;
  var withLead = records.filter(function (r) { return r.leads > 0; });
  return { records: records, totalRecords: records.length, attributedLeads: totalLeads, effectiveRecords: withLead.length };
}

// 确定性升级建议（不编数据，只基于已回流的线索）
function getUpgradeAdvice(summary) {
  var rs = summary.records || [];
  var advice = [];
  if (!rs.length) {
    advice.push('还没有生成记录。先在文案工作台生成并发布，客户留资时会自动带回归因码。');
    return advice;
  }
  if (summary.attributedLeads === 0) {
    advice.push('目前还没有客户通过归因码留资。请确认短视频/主页挂载的入口带有 track_code，且线索页能看到"来源文案"。');
  }
  var top = rs.filter(function (r) { return r.leads > 0; }).slice(0, 5);
  var zero = rs.filter(function (r) { return r.leads === 0; });
  if (top.length) {
    var hooks = {};
    var dirs = {};
    var plats = {};
    top.forEach(function (r) {
      if (r.hook) hooks[r.hook] = (hooks[r.hook] || 0) + r.leads;
      if (r.direction) dirs[r.direction] = (dirs[r.direction] || 0) + r.leads;
      if (r.platform) plats[r.platform] = (plats[r.platform] || 0) + r.leads;
    });
    function best(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; })[0]; }
    advice.push('高留资共性：钩子「' + (best(hooks) || '待观察') + '」、内容方向「' + (best(dirs) || '待观察') + '」、平台「' + (best(plats) || '待观察') + '」——下批文案优先复用这组组合。');
    advice.push('把表现最好的文案（' + (top[0].topic || top[0].trackCode) + '）用蒸馏功能翻拍成同结构新选题，保持钩子不变、只换房源与切入点。');
  }
  if (zero.length) {
    advice.push('有 ' + zero.length + ' 条文案零留资：优先改开头 3 秒（换钩子）、把泛泛而谈换成具体房源卡片（户型/面积/价格/位置），并在结尾给出明确的看房动作。');
  }
  var blocked = rs.filter(function (r) { return !r.compliancePassed; });
  if (blocked.length) advice.push('有 ' + blocked.length + ' 条文案合规扫描未通过，发布前请先按替换建议改写，避免违规表述。');
  advice.push('指标口径：留资数 → 带看数 → 成交数，不用粉丝量。每条文案至少积累 3 次发布再判断优劣。');
  return advice;
}

module.exports = {
  makeTrackCode: makeTrackCode,
  saveGeneration: saveGeneration,
  listGenerations: listGenerations,
  markPublished: markPublished,
  leadsOfTrack: leadsOfTrack,
  getSummary: getSummary,
  getUpgradeAdvice: getUpgradeAdvice,
};
