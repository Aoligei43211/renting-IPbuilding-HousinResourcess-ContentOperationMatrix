// 客户线索数据访问层
// 客户匿名提交留资（无需登录）；发布者登录后查看归属自己的线索。
// 归属机制：发布者的 uid 作为 owner_code，编码进留资入口参数，客户提交时带回。

const { cloud } = require('./cloud.js');

// 小程序页面路径：客户留资页。code 为发布者 uid（encodeURIComponent 后）
const LEAD_PAGE = 'pages/lead/lead';

function buildLeadPath(ownerCode, source) {
  var params = [];
  if (ownerCode) params.push('code=' + encodeURIComponent(ownerCode));
  if (source) params.push('src=' + encodeURIComponent(source));
  return '/' + LEAD_PAGE + (params.length ? '?' + params.join('&') : '');
}

// 发布者登录后，获取当前用户的 uid（作为 owner_code）
async function getMyCode() {
  var r = await cloud.auth.getSession();
  if (!r || !r.data) return null;
  return r.data.user && r.data.user.id ? r.data.user.id : null;
}

// 匿名提交线索（客户侧，无需登录）
async function submitLead(payload) {
  var ownerCode = (payload.ownerCode || '').trim();
  var name = (payload.name || '').trim();
  var phone = (payload.phone || '').trim();

  if (!ownerCode) throw new Error('缺少留资入口标识，请从正确的入口进入');
  if (!name) throw new Error('请填写称呼');
  if (!phone) throw new Error('请填写联系方式');
  if (!/^[\d+\-\s()]{6,20}$/.test(phone) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(phone)) {
    throw new Error('联系方式格式不正确（手机号或邮箱）');
  }

  var row = {
    owner_code: ownerCode,
    owner_name: payload.ownerName || null,
    name: name,
    phone: phone,
    demand_type: payload.demandType || null,
    budget: payload.budget || null,
    area: payload.area || null,
    move_in: payload.moveIn || null,
    note: payload.note || null,
    source: payload.source || null,
  };

  var result = await cloud.database.from('leads').insert(row).select();
  if (result.error) {
    var msg = result.error.message || '提交失败';
    if (result.error.code === '42501') msg = '提交权限不足，请稍后重试';
    throw new Error(msg);
  }
  return result.data && result.data[0];
}

// 发布者查询自己的线索（登录后，RLS 只返回 owner_code = 自己 uid 的行）
async function listMyLeads(limit) {
  var uid = await getMyCode();
  if (!uid) throw new Error('请先登录后再查看线索');
  var result = await cloud.database
    .from('leads')
    .select('*')
    .eq('owner_code', uid)
    .order('created_at', { ascending: false })
    .limit(limit || 100);
  if (result.error) throw new Error(result.error.message || '加载线索失败');
  return result.data || [];
}

module.exports = {
  LEAD_PAGE,
  buildLeadPath,
  getMyCode,
  submitLead,
  listMyLeads,
};
