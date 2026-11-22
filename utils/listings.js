// 房源数据访问层：小区、房源卡片、多媒体、站内联系
// 安全：owner_id 由数据库 DEFAULT auth.uid() 填充，客户端不传；RLS 是唯一权限边界。
// 媒体放 shared/ 前缀（所有登录用户可读），存 path，展示时临时换签名 URL。

const { cloud } = require('./cloud.js');
const video = require('./video.js');
const compliance = require('./compliance.js');

function unwrap(result) {
  if (result.error) throw new Error(result.error.message || '数据请求失败');
  return result.data;
}

async function ensureLogin() {
  return video.ensureLogin();
}

async function currentUid() {
  var s = await cloud.auth.getSession();
  return s && s.data && s.data.user ? s.data.user.id : null;
}

async function currentName() {
  var s = await cloud.auth.getSession();
  return s && s.data && s.data.user && s.data.user.name ? s.data.user.name : null;
}

// ===== 小区 =====
async function listCommunities(city) {
  var q = cloud.database.from('communities').select('*');
  if (city) q = q.eq('city', city);
  var rows = unwrap(await q.order('name', { ascending: true }).limit(300));
  return rows || [];
}

async function createCommunity(payload) {
  await ensureLogin();
  var row = {
    city: payload.city,
    district: payload.district || '',
    name: payload.name,
    address: payload.address || '',
    lat: payload.lat || null,
    lng: payload.lng || null,
  };
  var rows = unwrap(await cloud.database.from('communities').insert(row).select());
  return rows && rows[0];
}

// ===== 房源 =====
async function listListings(query) {
  var q = query || {};
  var b = cloud.database.from('listings').select('*').eq('status', 'published');
  if (q.vertical) b = b.eq('vertical', q.vertical);
  if (q.city) b = b.eq('city', q.city);
  if (q.district) b = b.eq('district', q.district);
  if (q.sourceType) b = b.eq('source_type', q.sourceType);
  var rows = unwrap(await b.order('created_at', { ascending: false }).limit(100));
  var list = rows || [];
  // 价格筛选在客户端按每条房源的单位换算成"元"后比较。
  // 原因：租房 price 存"元/月"、买房 price 存"万元"，数据库里没有统一单位，
  // 直接 .lte('price', 元值) 会让买房预算完全失效。maxPrice 约定一律为"元"。
  var maxPrice = Number(q.maxPrice);
  if (maxPrice > 0) {
    list = list.filter(function (l) {
      var p = Number(l.price);
      if (!isFinite(p)) return false;
      var yuan = /万/.test(l.price_unit || '') ? p * 10000 : p;
      return yuan <= maxPrice;
    });
  }
  // 关键词在客户端做（避免 PostgREST or/ilike 的特殊字符转义问题）
  var kw = (q.keyword || '').trim();
  if (kw) {
    var words = kw.split(/[\s,，、]+/).filter(Boolean);
    list = list.filter(function (l) {
      var hay = [l.title, l.community_name, l.district, l.facilities, l.description].filter(Boolean).join(' ');
      return words.some(function (w) { return hay.indexOf(w) >= 0; });
    });
  }
  return list;
}

async function getListing(id) {
  var row = unwrap(await cloud.database.from('listings').select('*').eq('id', id).single());
  return row;
}

async function myListings() {
  var uid = await currentUid();
  if (!uid) throw new Error('请先登录');
  var rows = unwrap(await cloud.database.from('listings').select('*').order('created_at', { ascending: false }).limit(100));
  return (rows || []).filter(function (l) { return l.owner_id === uid; });
}

async function setListingStatus(id, status) {
  var rows = unwrap(await cloud.database.from('listings').update({ status: status, updated_at: new Date().toISOString() }).eq('id', id).select());
  if (!rows || !rows.length) throw new Error('房源不存在或不是你发布的');
  return rows[0];
}

// 管理视角：RLS 决定可见行（主管理员全国、城市管理员本城、房东本人），
// 这里再按角色做一次客户端收窄，避免公开可读的已发布房源混进管理列表。
async function listManaged(profile) {
  var p = profile || null;
  var uid = await currentUid();
  if (!uid) throw new Error('请先登录');
  var rows = unwrap(await cloud.database.from('listings').select('*').order('created_at', { ascending: false }).limit(200));
  rows = rows || [];
  if (p && p.role === 'owner') return rows;
  if (p && p.role === 'city_admin') {
    var cs = p.city_keys || [];
    return rows.filter(function (l) { return l.owner_id === uid || cs.indexOf(l.city) >= 0; });
  }
  return rows.filter(function (l) { return l.owner_id === uid; });
}

async function updatePrice(id, price, priceUnit) {
  var patch = { price: Number(price), updated_at: new Date().toISOString() };
  if (priceUnit) patch.price_unit = priceUnit;
  var rows = unwrap(await cloud.database.from('listings').update(patch).eq('id', id).select());
  if (!rows || !rows.length) throw new Error('房源不存在或无权修改');
  return rows[0];
}

// 发布房源：发布前必须过确定性合规扫描，硬红线直接阻断
async function createListing(payload) {
  await ensureLogin();
  var check = compliance.scanListing(payload);
  if (!check.passed) {
    var reasons = [];
    (check.missing || []).forEach(function (m) { reasons.push('缺少必载事项：' + m.label + '（' + m.law + '）'); });
    if (!check.textScan.passed) reasons.push('文案含违禁表述：' + compliance.summarize(check.textScan));
    throw new Error(reasons.join('\n') || '合规校验未通过');
  }
  // 合规尾板强制随房源正文落库：任何读取 description 的入口（卡片/地图/分享）都自带声明。
  // 注意扫描在拼接前完成，避免尾板中的"不作升学承诺"等否定式表述被规则误命中。
  var fullDescription = [payload.description || '', check.disclosure].filter(Boolean).join('\n\n');
  var row = {
    owner_name: await currentName(),
    owner_type: payload.owner_type || '',
    city: payload.city,
    district: payload.district || '',
    community_id: payload.community_id || null,
    community_name: payload.community_name || '',
    lat: payload.lat || null,
    lng: payload.lng || null,
    vertical: payload.vertical,
    source_type: payload.source_type || '',
    title: payload.title,
    price: payload.price || null,
    price_unit: payload.price_unit || '',
    area: payload.area || null,
    area_type: payload.area_type || '建筑面积',
    rooms: payload.rooms || '',
    floor: payload.floor || '',
    orientation: payload.orientation || '',
    decoration: payload.decoration || '',
    term_months: payload.term_months || null,
    move_in: payload.move_in || '',
    facilities: payload.facilities || '',
    school_zone: payload.school_zone || '',
    verify_code: payload.verify_code || '',
    license_no: payload.license_no || '',
    agency_name: payload.agency_name || '',
    agent_name: payload.agent_name || '',
    business_phone: payload.business_phone || '',
    show_phone: !!payload.show_phone,
    description: fullDescription,
    disclosure: check.disclosure,
    images: JSON.stringify(payload.images || []),
    videos: JSON.stringify(payload.videos || []),
    voice: payload.voice || '',
    status: 'published',
    compliance_passed: true,
    compliance_note: compliance.toAudit(check.textScan),
    price_valid_until: payload.price_valid_until || '',
  };
  var rows = unwrap(await cloud.database.from('listings').insert(row).select());
  return rows && rows[0];
}

// ===== 多媒体上传 =====
function parsePaths(json) {
  try { var a = JSON.parse(json || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

async function uploadMedia(tempPaths, kind) {
  if (!tempPaths || !tempPaths.length) return [];
  await ensureLogin();
  var uid = await currentUid();
  var fs = wx.getFileSystemManager();
  var out = [];
  var stamp = Date.now();
  for (var i = 0; i < tempPaths.length; i++) {
    var p = tempPaths[i];
    var ext = (p.split('.').pop() || 'jpg').toLowerCase();
    if (ext.length > 5) ext = kind === 'video' ? 'mp4' : kind === 'voice' ? 'mp3' : 'jpg';
    var ab = fs.readFileSync(p);
    var path = cloud.storage.sharedPath(uid, 'listings/' + kind + '/' + stamp + '_' + i + '.' + ext);
    var ct = kind === 'video' ? 'video/mp4' : kind === 'voice' ? 'audio/mpeg' : 'image/jpeg';
    var r = await cloud.storage.upload(path, ab, { contentType: ct, upsert: false });
    if (r.error) throw new Error('上传失败：' + r.error.message);
    out.push(path);
  }
  return out;
}

// 展示时换取短时签名 URL（1 小时）
async function resolveMedia(jsonPaths, ttl) {
  var paths = parsePaths(jsonPaths);
  if (!paths.length) return [];
  var r = await cloud.storage.createSignedUrls(paths, ttl || 3600);
  if (r.error || !r.data) return [];
  return r.data.map(function (x) { return x.signedUrl || x.signedURL; }).filter(Boolean);
}

// ===== 联系房源发布者（站内，不向站外导流）=====
async function contactPublisher(payload) {
  var row = {
    listing_id: payload.listingId,
    owner_code: payload.ownerCode,
    from_name: payload.name || '',
    from_phone: payload.phone || '',
    from_demand: payload.demand || '',
    intent: payload.intent || 'consult',
    message: payload.message || '',
    book_time: payload.bookTime || '',
    track_code: payload.trackCode || '',
    city: payload.city || '',
    status: 'new',
  };
  var inquiry = unwrap(await cloud.database.from('inquiries').insert(row).select());

  // 同步落一条线索，打通归因闭环
  var leadRow = {
    owner_code: payload.ownerCode,
    owner_name: payload.ownerName || '',
    name: payload.name || '',
    phone: payload.phone || '',
    demand_type: payload.vertical === 'property' ? '买房' : '租房',
    budget: payload.budget || '',
    area: payload.area || '',
    move_in: payload.bookTime || '',
    note: payload.message || '',
    source: payload.source || '小程序房源详情',
    vertical: payload.vertical || 'rental',
    city: payload.city || '',
    listing_id: payload.listingId,
    track_code: payload.trackCode || '',
    status: 'new',
    demand_detail: payload.demand || '',
  };
  unwrap(await cloud.database.from('leads').insert(leadRow).select());
  return inquiry && inquiry[0];
}

async function myInquiries() {
  var rows = unwrap(await cloud.database.from('inquiries').select('*').order('created_at', { ascending: false }).limit(200));
  return rows || [];
}

module.exports = {
  ensureLogin: ensureLogin,
  currentUid: currentUid,
  listCommunities: listCommunities,
  createCommunity: createCommunity,
  listListings: listListings,
  getListing: getListing,
  myListings: myListings,
  listManaged: listManaged,
  setListingStatus: setListingStatus,
  updatePrice: updatePrice,
  createListing: createListing,
  uploadMedia: uploadMedia,
  resolveMedia: resolveMedia,
  parsePaths: parsePaths,
  contactPublisher: contactPublisher,
  myInquiries: myInquiries,
};
