// 客户线索数据访问层（v2）
// 客户匿名提交留资（无需登录）；发布者登录后查看归属自己的线索。
// 归属机制：发布者 uid 作为 owner_code，编码进留资入口参数，客户提交时带回。
// v2 新增：赛道/城市/房源/归因码、状态机、跟进时间线、脱敏、软删除。

const { cloud } = require('./cloud.js');
const intent = require('./intent-score.js');
const roles = require('./roles.js');

const LEAD_PAGE = 'pages/lead/lead';

function buildLeadPath(ownerCode, source, extra) {
  var e = extra || {};
  var params = [];
  if (ownerCode) params.push('code=' + encodeURIComponent(ownerCode));
  if (source) params.push('src=' + encodeURIComponent(source));
  if (e.trackCode) params.push('tk=' + encodeURIComponent(e.trackCode));
  if (e.listingId) params.push('lid=' + encodeURIComponent(String(e.listingId)));
  if (e.vertical) params.push('v=' + encodeURIComponent(e.vertical));
  if (e.city) params.push('city=' + encodeURIComponent(e.city));
  return '/' + LEAD_PAGE + (params.length ? '?' + params.join('&') : '');
}

async function getMyCode() {
  var r = await cloud.auth.getSession();
  if (!r || !r.data) return null;
  return r.data.user && r.data.user.id ? r.data.user.id : null;
}

function unwrap(result) {
  if (result.error) throw new Error(result.error.message || '数据请求失败');
  return result.data;
}

// 纵深防御：RLS 是服务端唯一权限边界，这里再加一层客户端归属过滤。
// 普通用户只能碰本人 owner_code 的线索；管理员放行，由 RLS 按城市收窄。
async function scopedQuery(selectFields) {
  var uid = await getMyCode();
  if (!uid) throw new Error('请先登录后再操作线索');
  var q = cloud.database.from('leads').select(selectFields || '*');
  var isAdmin = false;
  try { isAdmin = roles.isAdmin(await roles.getProfile(true)); } catch (e) {}
  if (!isAdmin) q = q.eq('owner_code', uid);
  return q;
}

function maskPhone(p) {
  var s = String(p || '');
  if (/^1[3-9]\d{9}$/.test(s)) return s.slice(0, 3) + '****' + s.slice(7);
  if (s.indexOf('@') > 0) return s.replace(/^(.{1,2}).*(@.*)$/, '$1***$2');
  return s.length > 6 ? s.slice(0, 3) + '***' : s;
}

function parseKeys(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  try {
    var a = JSON.parse(v);
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}

// 线索自述文本：客户自己说的话，才是判断意向的唯一依据
function leadText(r) {
  return [r.demand_type, r.budget, r.area, r.move_in, r.demand_detail, r.note]
    .filter(function (x) { return x && String(x).trim(); })
    .join(' ');
}

// 把一条线索补上 ABCD 意向等级、判定依据与建议动作。
// 打分是确定性规则，不调模型、不消耗算力；历史线索没落库分数时按同样规则现算，
// 保证列表里每条都有等级，可按 A→D 排序跟进。
function decorateLead(r) {
  if (!r) return r;
  var scored = intent.scoreText(leadText(r), {
    vertical: r.vertical || 'rental',
    source: r.source || '',
  });
  var storedScore = Number(r.intent_score || 0);
  var score = storedScore > 0 ? storedScore : scored.score;
  var riskKeys = parseKeys(r.intent_risk);
  var storedHighRisk = riskKeys.some(function (k) { return k === 'offsite' || k === 'peer'; });
  var highRisk = storedHighRisk || scored.highRisk;
  var g = intent.gradeOf(score, highRisk);

  r.intentScore = score;
  r.intentGrade = g.key;
  r.intentGradeName = g.short;
  r.intentGradeFull = g.name;
  r.intentGradeTone = g.tone;
  r.intentHint = g.hint;
  r.intentWhy = intent.explain(scored);
  r.intentRisk = highRisk;
  r.maskedPhone = maskPhone(r.phone);
  return r;
}

// A/B/C/D 人数分布（线索页筛选与总览用）
function gradeSummary(items) {
  var out = { total: 0, A: 0, B: 0, C: 0, D: 0 };
  (items || []).forEach(function (x) {
    var k = x && x.intentGrade ? x.intentGrade : 'D';
    out[k] = (out[k] || 0) + 1;
    out.total++;
  });
  return out;
}

// 构造并校验一条线索记录（不落库）。匿名留资页 submitLead 与房源详情 contactPublisher 共用，
// 保证两条入口的字段校验、长度截断、控制字符过滤与意向打分完全一致，杜绝详情表单绕过。
// strictOwner：URL 参数入口需白名单防伪造；房源详情的 ownerCode 来自 DB 记录，可跳过该检查。
function buildLeadRow(payload, opts) {
  var o = opts || {};
  var ownerCode = (payload.ownerCode || '').trim();
  var name = (payload.name || '').trim();
  var phone = (payload.phone || '').trim();

  if (!ownerCode) throw new Error('缺少留资入口标识，请从正确的入口进入');
  if (o.strictOwner !== false && !/^[A-Za-z0-9_\-]{8,64}$/.test(ownerCode)) throw new Error('留资入口标识格式不正确');
  var tk = (payload.trackCode || '').trim();
  if (tk && !/^[A-Za-z0-9_\-]{4,32}$/.test(tk)) throw new Error('归因码格式不正确');
  if (!name) throw new Error('请填写称呼');
  if (name.length > 30) throw new Error('称呼过长');
  if (!phone) throw new Error('请填写联系方式');
  if (!/^[\d+\-\s()]{6,20}$/.test(phone) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(phone)) {
    throw new Error('联系方式格式不正确（手机号或邮箱）');
  }
  var noteText = String(payload.note || '').slice(0, 500);
  if (/\u0000|[\u0000-\u001f]/.test(name + phone + noteText)) throw new Error('输入含非法字符');

  // 意向打分：纯确定性规则，不消耗算力。用客户自述的需求文本判断强弱与风险。
  var demandText = [payload.demandType, payload.budget, payload.area, payload.moveIn, payload.note]
    .filter(Boolean).join(' ');
  var scored = intent.scoreText(demandText, { vertical: payload.vertical || 'rental', source: payload.source || '' });

  return {
    owner_code: ownerCode,
    owner_name: payload.ownerName || null,
    name: name,
    phone: phone,
    demand_type: payload.demandType || null,
    budget: payload.budget || null,
    area: payload.area || null,
    move_in: payload.moveIn || null,
    note: noteText || null,
    source: payload.source || null,
    vertical: payload.vertical || 'rental',
    city: payload.city || null,
    listing_id: payload.listingId || null,
    track_code: tk || null,
    status: 'new',
    demand_detail: payload.demandDetail || null,
    consent_version: payload.consentVersion || 'v2-2026-11-21',
    intent_score: scored.score,
    intent_level: scored.level,
    intent_signals: scored.hits.length ? JSON.stringify(scored.hits.map(function (h) { return h.key; })) : null,
    intent_risk: scored.risks.length ? JSON.stringify(scored.risks.map(function (r) { return r.key; })) : null,
  };
}

async function submitLead(payload) {
  var row = buildLeadRow(payload, { strictOwner: true });
  var result = await cloud.database.from('leads').insert(row).select();
  if (result.error) {
    var msg = result.error.message || '提交失败';
    if (result.error.code === '42501') msg = '提交权限不足，请稍后重试';
    throw new Error(msg);
  }
  return result.data && result.data[0];
}

async function listMyLeads(limit, status) {
  var uid = await getMyCode();
  if (!uid) throw new Error('请先登录后再查看线索');
  var q = cloud.database.from('leads').select('*').eq('owner_code', uid).is('deleted_at', null);
  if (status && status !== 'all') q = q.eq('status', status);
  var rows = unwrap(await q.order('created_at', { ascending: false }).limit(limit || 200));
  return (rows || []).map(decorateLead);
}

// 管理后台视角：RLS 已按角色和城市收窄，这里统一排除软删除并补状态过滤
async function listVisibleLeads(limit, status) {
  var q = cloud.database.from('leads').select('*').is('deleted_at', null);
  if (status && status !== 'all') q = q.eq('status', status);
  var rows = unwrap(await q.order('created_at', { ascending: false }).limit(limit || 200));
  return (rows || []).map(decorateLead);
}

async function getLead(id) {
  var q = await scopedQuery('*');
  var rows = unwrap(await q.eq('id', id).is('deleted_at', null).limit(1));
  return rows && rows[0] ? decorateLead(rows[0]) : null;
}

async function updateLeadStatus(id, status, note) {
  var patch = { status: status };
  if (status === 'contacted') patch.first_contact_at = new Date().toISOString();
  if (note) patch.follow_up_note = note;
  var isAdmin = false;
  try { isAdmin = roles.isAdmin(await roles.getProfile(true)); } catch (e) {}
  var uid = await getMyCode();
  if (!uid) throw new Error('请先登录后再操作线索');
  var q = cloud.database.from('leads').update(patch).eq('id', id).is('deleted_at', null);
  if (!isAdmin) q = q.eq('owner_code', uid);
  var rows = unwrap(await q.select());
  if (!rows || !rows.length) throw new Error('线索不存在或不是你的');
  await addEvent(id, rows[0].track_code, 'status:' + status, note || '状态更新为 ' + status);
  return rows[0];
}

async function saveNote(id, note) {
  var isAdmin = false;
  try { isAdmin = roles.isAdmin(await roles.getProfile(true)); } catch (e) {}
  var uid = await getMyCode();
  if (!uid) throw new Error('请先登录后再操作线索');
  var q = cloud.database.from('leads').update({ follow_up_note: note }).eq('id', id).is('deleted_at', null);
  if (!isAdmin) q = q.eq('owner_code', uid);
  var rows = unwrap(await q.select());
  if (!rows || !rows.length) throw new Error('线索不存在或不是你的');
  await addEvent(id, rows[0].track_code, 'note', note);
  return rows[0];
}

async function addEvent(leadId, trackCode, action, note) {
  var city = '';
  try {
    var rows = unwrap(await cloud.database.from('leads').select('city').eq('id', leadId).limit(1));
    city = (rows && rows[0] && rows[0].city) || '';
  } catch (e) {}
  await cloud.database.from('lead_events').insert({
    lead_id: leadId,
    track_code: trackCode || null,
    action: action,
    note: note || '',
    city: city,
  }).select();
}

async function listEvents(leadId) {
  // 先确认当前用户有权访问该线索，再读其时间线
  var lead = await getLead(leadId);
  if (!lead) return [];
  var rows = unwrap(await cloud.database.from('lead_events').select('*').eq('lead_id', leadId).order('created_at', { ascending: false }).limit(100));
  return rows || [];
}

async function softDeleteLead(id) {
  var isAdmin = false;
  try { isAdmin = roles.isAdmin(await roles.getProfile(true)); } catch (e) {}
  var uid = await getMyCode();
  if (!uid) throw new Error('请先登录后再操作线索');
  var q = cloud.database.from('leads').update({ deleted_at: new Date().toISOString() }).eq('id', id).is('deleted_at', null);
  if (!isAdmin) q = q.eq('owner_code', uid);
  var rows = unwrap(await q.select());
  return rows && rows.length > 0;
}

function summarizeStats(items) {
  var byStatus = {};
  var byTrack = {};
  items.forEach(function (l) {
    byStatus[l.status || 'new'] = (byStatus[l.status || 'new'] || 0) + 1;
    if (l.track_code) byTrack[l.track_code] = (byTrack[l.track_code] || 0) + 1;
  });
  return {
    total: items.length,
    byStatus: byStatus,
    byTrack: byTrack,
    attributed: items.filter(function (l) { return !!l.track_code; }).length,
    conversion: items.length ? Math.round(items.filter(function (l) { return l.status === 'toured' || l.status === 'deal'; }).length / items.length * 100) : 0,
  };
}

module.exports = {
  LEAD_PAGE: LEAD_PAGE,
  buildLeadPath: buildLeadPath,
  getMyCode: getMyCode,
  buildLeadRow: buildLeadRow,
  submitLead: submitLead,
  listMyLeads: listMyLeads,
  listVisibleLeads: listVisibleLeads,
  getLead: getLead,
  updateLeadStatus: updateLeadStatus,
  saveNote: saveNote,
  addEvent: addEvent,
  listEvents: listEvents,
  softDeleteLead: softDeleteLead,
  maskPhone: maskPhone,
  decorateLead: decorateLead,
  gradeSummary: gradeSummary,
  summarizeStats: summarizeStats,
  scoreDemand: function (text, ctx) { return intent.scoreText(text, ctx); },
  gradeNames: function () { return intent.ABCD.map(function (g) { return { key: g.key, name: g.short }; }); },
};
