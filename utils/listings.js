// 房源数据访问层：小区、房源卡片、多媒体、站内联系
// 安全：owner_id 由数据库 DEFAULT auth.uid() 填充，客户端不传；RLS 是唯一权限边界。
// 媒体放 shared/ 前缀（所有登录用户可读），存 path，展示时临时换签名 URL。

const { cloud } = require('./cloud.js');
const video = require('./video.js');
const compliance = require('./compliance.js');
const policy = require('./listing-policy.js');
const SCHEMA = require('../data/listing-schema.js');
const FP = require('./image-fingerprint.js');

// ===== 公开读列白名单（隐私硬边界）=====
// 用户明确要求：找房端隐藏「楼栋号 / 联系方式 / 凭证编号」。RLS 只过滤行、不过滤列，
// 原来的 select('*') 会把这些敏感列一并拉到客户端（即使 WXML 不展示，抓包仍可拿到）。
// 因此公开读一律走显式列白名单；管理端 listManaged/myListings 仍读全列（后台核验需要
// building / evidence_no，且这些行由 RLS 限定为本人或本城管理员可见）。
//
// 【可选根治】云端执行 server/db/2026-11-22-listing-identity-audit.sql 的 Part 6 后，
// 会建 listings_public 视图（列与本白名单完全一致，且 WHERE 限定已核验上架）。
// 把下面的 PUBLIC_TABLE 改成 'listings_public' 即可让恶意客户端直接请求 select=*
// 也拿不到敏感列。默认保持 'listings' 是为了在云端尚未建视图时不致整体不可用。
const PUBLIC_TABLE = 'listings';
const PUBLIC_COLUMNS = [
  'id', 'owner_id', 'city', 'district', 'community_id', 'community_name', 'lat', 'lng',
  'vertical', 'publisher_type', 'publisher_kind', 'source_type',
  'title', 'price', 'price_unit', 'area', 'area_type', 'rooms', 'floor', 'orientation',
  'decoration', 'term_months', 'move_in', 'facilities', 'school_zone',
  // 合规必载事项：依法可公开展示
  'verify_code', 'license_no', 'agency_name', 'agent_name',
  'description', 'disclosure', 'images', 'videos', 'voice',
  'status', 'audit_status', 'compliance_passed', 'price_valid_until',
  'created_at', 'updated_at',
  // 明确排除：building / business_phone / show_phone / evidence_type / evidence_no /
  //           truth_pledged / audit_note / audited_by / audited_at / owner_name / owner_type
].join(',');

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
  // 只公开「已上架 + 真实性核验通过」的房源，未核验/驳回的不会进入找房结果。
  // select 走列白名单：楼栋号/电话/凭证编号根本不进入客户端（隐私硬边界）。
  var b = cloud.database.from(PUBLIC_TABLE).select(PUBLIC_COLUMNS).eq('status', 'published').eq('audit_status', 'approved');
  if (q.vertical) b = b.eq('vertical', q.vertical);
  if (q.city) b = b.eq('city', q.city);
  // 区：选「两江新区」要连历史值「江北 / 渝北」一起查，多值交给客户端过滤，
  // 单值仍然走服务端 eq（与 H5 listListings 同口径）。
  var dv = (q.districts && q.districts.length) ? q.districts : (q.district ? [q.district] : []);
  if (dv.length === 1) b = b.eq('district', dv[0]);
  // 身份：用 publisher_type 精确筛（中介 / 二房东 / 托管机构 / 房东直租…），
  // source_type 只是粗分类（agent/landlord/owner），区分不了二房东和托管，保留给旧调用。
  if (q.publisherType) b = b.eq('publisher_type', q.publisherType);
  if (q.sourceType) b = b.eq('source_type', q.sourceType);
  // 租期在数据库是 term_months 整数，按选项区间做服务端精确过滤（0=可协商，不参与区间比较）。
  if (q.term) {
    var tm = SCHEMA.termMonthsByIndex[SCHEMA.LISTING_FIELDS.termOptions.indexOf(q.term)];
    if (tm > 0) b = b.eq('term_months', tm);
  }
  var rows = unwrap(await b.order('created_at', { ascending: false }).limit(100));
  var list = rows || [];
  if (dv.length > 1) {
    list = list.filter(function (l) { return dv.indexOf(l.district) >= 0; });
  }
  // 合租/整租：房源没有独立字段，按 rooms 取值推导（合租单间/主卧独卫/次卧/厅卧=合租，一室~四室=整租）。
  // 放在客户端过滤，与 maxPrice / keyword 同口径，避免改数据库结构。
  if (q.rentType === '合租' || q.rentType === '整租') {
    var shared = SCHEMA.SHARED_ROOMS || ['合租单间', '主卧独卫', '次卧', '厅卧'];
    list = list.filter(function (l) {
      var isShared = shared.indexOf(l.rooms) >= 0;
      return q.rentType === '合租' ? isShared : !isShared;
    });
  }
  if (q.rooms) list = list.filter(function (l) { return l.rooms === q.rooms; });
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
  // 公开详情同样只取白名单列；页面再用 policy.isPubliclyVisible 二次把关。
  var row = unwrap(await cloud.database.from(PUBLIC_TABLE).select(PUBLIC_COLUMNS).eq('id', id).single());
  return row;
}

// 管理端：需要 building / evidence_no 等敏感列用于后台核验，故读全列。
// 安全性由 RLS 保证（本人 / 本城管理员），不依赖前端白名单。
// 分页拉全：曾固定 limit(100)，名下有 323 套时永远只看到 100 条，
// 删掉一套第 101 套立刻补上 —— 用户会以为「删了还在」（2026-12-02 修）。
async function myListings() {
  var uid = await currentUid();
  if (!uid) throw new Error('请先登录');
  var PAGE = 200;
  var MAX_PAGES = 10;
  var out = [];
  for (var i = 0; i < MAX_PAGES; i++) {
    var rows = unwrap(await cloud.database.from('listings').select('*')
      .eq('owner_id', uid)
      .order('updated_at', { ascending: false })
      .range(i * PAGE, i * PAGE + PAGE - 1));
    rows = rows || [];
    out = out.concat(rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

// 上下架：任何登录用户均可操作本人房源（归属由 RLS 兜底，客户端只按 id 更新）。
// 重新上架不改变真实性核验结果（无需重复审核），仅下架/上架状态切换。
async function setListingStatus(id, status) {
  var next = status === 'published' ? 'published' : 'offline';
  var rows = unwrap(await cloud.database.from('listings').update({ status: next, updated_at: new Date().toISOString() }).eq('id', id).select());
  if (!rows || !rows.length) throw new Error('房源不存在或无权操作');
  return rows[0];
}

// 管理员核验房源真实性：approved 通过（可公开），rejected 驳回（不可公开）。
// 仅管理员可调用：依赖 RLS 的 profiles 角色判断 + 城市收窄。
async function auditListing(id, decision, note) {
  var d = decision === 'approved' ? 'approved' : decision === 'rejected' ? 'rejected' : null;
  if (!d) throw new Error('审核结论无效');
  var p = await cloud.auth.getSession();
  var uid = p && p.data && p.data.user ? p.data.user.id : '';
  var patch = {
    audit_status: d,
    audit_note: String(note || '').slice(0, 300),
    audited_by: uid,
    audited_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  var rows = unwrap(await cloud.database.from('listings').update(patch).eq('id', id).select());
  if (!rows || !rows.length) throw new Error('房源不存在或无权审核');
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

// 管理端读单条全字段（含 building / evidence_no / evidence_images 等敏感列）。
// 权限仍由 RLS 兜底：主管理员全国、城市管理员本城、房东仅本人；前端不做安全判定。
async function getListingFull(id) {
  var n = Number(id);
  if (!n) throw new Error('房源编号无效');
  var row = unwrap(await cloud.database.from('listings').select('*').eq('id', n).single());
  if (!row) throw new Error('房源不存在或无权查看');
  return row;
}

// 管理员修改房源任意字段（含图片/视频）。
// RLS 的 listings_admin_update 允许管理员改本城范围内房源的任意列；
// 客户端只按 id 更新，归属 id / owner_id 不放入 patch，避免被改写到管辖范围外。
// 文本字段过合规扫描，避免管理员编辑时写入违禁表述。
async function updateListingFull(id, patch, opts) {
  var n = Number(id);
  if (!n) throw new Error('房源编号无效');
  var o = opts || {};
  var p = patch || {};
  // 禁止改归属与主键；这些列一旦变化会绕过 RLS 的 WITH CHECK（city 变更亦受限，由 UI 隐藏 city 编辑）。
  var forbidden = { id: 1, owner_id: 1, created_at: 1, audited_by: 1, audited_at: 1 };
  var clean = {};
  Object.keys(p).forEach(function (k) {
    if (!forbidden[k] && p[k] !== undefined) clean[k] = p[k];
  });
  if (clean.title || clean.description) {
    var text = [clean.title || '', clean.description || ''].filter(Boolean).join('\n');
    var scan = compliance.scanText(text);
    if (!scan.passed) throw new Error('编辑内容含违禁表述，已阻止保存：' + compliance.summarize(scan));
  }
  if (clean.term_months !== undefined) {
    clean.term_months = SCHEMA.normalizeTermMonths(clean.term_months);
  }
  clean.updated_at = new Date().toISOString();
  // 管理员改内容后回到待核验：避免"先通过再改内容"绕过真实性核验。
  // 审核动作的字段（audit_status/audit_note）由 auditListing 单独写，不在这里混入。
  if (!o.keepAudit) {
    clean.audit_status = 'pending';
    clean.audit_note = '管理员修改房源内容，待重新核验';
  }
  var rows = unwrap(await cloud.database.from('listings').update(clean).eq('id', n).select());
  if (!rows || !rows.length) throw new Error('房源不存在或无权修改');
  return rows[0];
}

// 改价：任何登录用户均可改本人房源价格。价格是真实性的一部分，改价后真实性核验作废，
// 需管理员重新核验（audit_status 回到 pending）后才继续公开，避免"低价引流、高价成交"。
async function updatePrice(id, price, priceUnit) {
  var patch = {
    price: Number(price),
    audit_status: 'pending',
    audit_note: '价格已修改，待重新核验',
    updated_at: new Date().toISOString(),
  };
  if (priceUnit) patch.price_unit = priceUnit;
  var rows = unwrap(await cloud.database.from('listings').update(patch).eq('id', id).select());
  if (!rows || !rows.length) throw new Error('房源不存在或无权修改');
  return rows[0];
}

// 图片内容指纹：{s: SHA-256, p: dHash16}，与图片顺序一一对应，随房源提交用于「同一套房源」判重。
// 精确指纹读本地文件字节；感知指纹用离屏 canvas 解码到 9x8。任何一步失败都降级为空串，
// 由数据库退回「图片路径」判重，绝不让指纹计算挡住发布（老机型/基础库低版本也能发）。
async function fingerprintImages(tempPaths) {
  var out = [];
  if (!tempPaths || !tempPaths.length) return out;
  var fs = wx.getFileSystemManager();
  for (var i = 0; i < tempPaths.length; i++) {
    var fp = { s: '', p: '' };
    var p = tempPaths[i];
    try {
      var ab = fs.readFileSync(p);
      fp.s = FP.sha256Hex(ab instanceof Uint8Array ? ab : new Uint8Array(ab));
    } catch (e) { /* 读字节失败：只退感知指纹 */ }
    try {
      if (wx.createOffscreenCanvas) {
        var cv = wx.createOffscreenCanvas({ type: '2d', width: 9, height: 8 });
        var img = cv.createImage();
        await new Promise(function (resolve, reject) {
          img.onload = resolve;
          img.onerror = reject;
          img.src = p;
        });
        var ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, 9, 8);
        fp.p = FP.dHashFromRGBA(ctx.getImageData(0, 0, 9, 8).data, 9, 8);
      }
    } catch (e) { /* 离屏 canvas 不可用：只退精确指纹 */ }
    out.push(fp);
  }
  return out;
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
  // 真实性闸门：承诺 + 凭证 + 价格有效期必须齐全（用户要求"真实房源真实价格"）。
  var truth = policy.truthCheck(payload);
  if (!truth.passed) throw new Error('真实性信息不完整：请提供' + truth.missing.join('、'));

  var pt = SCHEMA.getPublisherType(payload.publisher_type || payload.source_type || '');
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
    // 身份：publisher_type 是四类口径（含售房扩展），source_type 保留给旧筛选器
    publisher_type: pt.key,
    publisher_kind: pt.kind,
    source_type: payload.source_type || pt.sourceType || '',
    title: payload.title,
    price: payload.price || null,
    price_unit: payload.price_unit || '',
    area: payload.area || null,
    area_type: payload.area_type || '建筑面积',
    rooms: payload.rooms || '',
    floor: payload.floor || '',
    // 楼栋号/门牌仅发布时留存、后台核验用；找房端不展示
    building: String(payload.building || '').slice(0, 60),
    orientation: payload.orientation || '',
    decoration: payload.decoration || '',
    // 最后一道闸门：无论调用方传「3个月」还是 3，都归一化成 integer 月数；
    // 数据库 term_months 是 integer，直接写文案会报 invalid input syntax for type integer。
    term_months: SCHEMA.normalizeTermMonths(payload.term_months),
    move_in: payload.move_in || '',
    facilities: payload.facilities || '',
    school_zone: payload.school_zone || '',
    verify_code: payload.verify_code || '',
    license_no: payload.license_no || '',
    agency_name: payload.agency_name || '',
    agent_name: payload.agent_name || '',
    business_phone: payload.business_phone || '',
    show_phone: false, // 永不公开展示电话：联系一律走站内分流
    // 真实性凭证
    truth_pledged: true,
    evidence_type: payload.evidence_type || '',
    evidence_no: String(payload.evidence_no || '').slice(0, 80),
    description: fullDescription,
    disclosure: check.disclosure,
    images: JSON.stringify(payload.images || []),
    // 图片内容指纹，与 images 顺序一一对应；无指纹项 {s:'',p:''} 由数据库退回路径判重
    image_fps: JSON.stringify(payload.image_fps || []),
    videos: JSON.stringify(payload.videos || []),
    voice: payload.voice || '',
    // 发布先进待核验，管理员通过后才公开（status + audit_status 双门槛）
    status: 'offline',
    audit_status: 'pending',
    audit_note: '',
    // 审核留痕由数据库触发器强制置空；必须传 null——audited_at 是 timestamptz，
    // 传 '' 会在元组构建阶段就被 PostgreSQL 拒绝（触发器来不及兜底）。
    audited_by: null,
    audited_at: null,
    compliance_passed: true,
    compliance_note: compliance.toAudit(check.textScan),
    price_valid_until: payload.price_valid_until || '',
  };
  // 凭证图片：仅当有图时才写该列。列由 server/db/2026-11-24-evidence-images.sql 创建，
  // 尚未执行迁移时，不传图的用户仍可正常发布（向后兼容）；传了图但列不存在则给出明确提示。
  if (payload.evidence_images && payload.evidence_images.length) {
    row.evidence_images = JSON.stringify(payload.evidence_images);
  }
  var rows;
  try {
    rows = unwrap(await cloud.database.from('listings').insert(row).select());
  } catch (e) {
    if (payload.evidence_images && payload.evidence_images.length &&
        /evidence_images|column/i.test((e && e.message) || '')) {
      throw new Error('凭证图片字段尚未就绪：请先在 WorkBuddy 云服务执行 server/db/2026-11-24-evidence-images.sql 迁移后再发布（本次请先移除凭证图片）');
    }
    throw e;
  }
  return rows && rows[0];
}

// ===== 多媒体上传 =====
function parsePaths(json) {
  try { var a = JSON.parse(json || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

// 上传通道说明（关键）：
// 真机上 SDK 的 miniProgramFetch 走 wx.request，把 ArrayBuffer 塞进 data 会被微信网络层
// 以 net::ERR_FAILED 拒绝，且对大小/格式都有隐性限制。为支持任意大小、保留原始格式，
// 已在 utils/workbuddy-cloud-diagnostics.js 的适配层把「POST + ArrayBuffer」请求自动转成
// 微信原生 wx.uploadFile（multipart/form-data，Supabase Storage 的标准上传协议），
// SDK 上层（这里）无需改动调用方式，仍然 cloud.storage.upload(path, ab, opts)。
// 因此这里不再压缩图片——原图原样上传，PNG/JPEG/HEIC/视频都按真实扩展名与 MIME 保存。

// 单次上传：先按真实 MIME；若上层降级到 wx.request 通道且被拒，再用 octet-stream 重试一次。
// 正常真机走 uploadFile 通道，第一次即成功，不会触发重试。
async function uploadOne(path, ab, ct, bytes) {
  var r = await cloud.storage.upload(path, ab, { contentType: ct, upsert: false });
  if (!r.error) return;
  var msg = (r.error && r.error.message) || '未知错误';
  if (!/ERR_FAILED|request:fail|net::|network/i.test(msg)) throw new Error('上传失败：' + msg);
  console.warn('[uploadMedia] 上传失败，改用 octet-stream 重试', bytes, ct, msg);
  var r2 = await cloud.storage.upload(path, ab, { contentType: 'application/octet-stream', upsert: false });
  if (r2.error) throw new Error('上传失败：' + ((r2.error && r2.error.message) || msg));
}

// 按真实扩展名推断 MIME；未知类型按 kind 兜底。让 PNG/HEIC/webm 等原格式都能正确存储与展示。
function mimeForExt(ext, kind) {
  var map = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif',
    webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp',
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4v: 'video/mp4',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  };
  if (map[ext]) return map[ext];
  return kind === 'video' ? 'video/mp4' : kind === 'voice' ? 'audio/mpeg' : 'image/jpeg';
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
    // 原样上传，不压缩：保留原始格式与清晰度，大小不受 wx.request 限制（走 uploadFile 通道）。
    var ext = (p.split('.').pop() || '').toLowerCase();
    if (!ext || ext.length > 5 || !/^[a-z0-9]+$/.test(ext)) {
      ext = kind === 'video' ? 'mp4' : kind === 'voice' ? 'm4a' : 'jpg';
    }
    var ab = fs.readFileSync(p);
    var bytes = (ab && ab.byteLength) || 0;
    var path = cloud.storage.sharedPath(uid, 'listings/' + kind + '/' + stamp + '_' + i + '.' + ext);
    var ct = mimeForExt(ext, kind);
    console.info('[uploadMedia] 上传', { kind: kind, index: i, bytes: bytes, contentType: ct, ext: ext, path: path });
    try {
      await uploadOne(path, ab, ct, bytes);
    } catch (e) {
      throw new Error('第 ' + (i + 1) + ' 个' + (kind === 'evidence' ? '凭证图' : kind === 'image' ? '房源图片' : kind === 'video' ? '视频' : '语音') +
        '上传失败（' + bytes + ' 字节）：' + (e && e.message) + '。请确认手机网络正常，且微信公众平台已把 mp-api.app.workbuddy.host 加入 uploadFile 合法域名后重试。');
    }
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
// 详情表单与匿名留资页共用同一套校验+打分：手机号格式、note 截断、控制字符过滤、
// trackCode 白名单、意向打分与 consent 版本，避免详情入口绕过校验污染归因与线索库。
async function contactPublisher(payload) {
  // 联系分流由服务端按房源身份决定，不信任前端传来的 ownerCode：
  // 机构类 → 推送者本人；个人房东 → ADMIN::城市（城市/主管理员受理）。
  var l = payload.listing || null;
  var routedOwner = l ? policy.contactOwnerCode(l) : payload.ownerCode;
  var route = l ? policy.contactRoute(l) : 'publisher';
  var leadRow = require('./leads.js').buildLeadRow({
    ownerCode: routedOwner,
    ownerName: payload.ownerName,
    name: payload.name,
    phone: payload.phone,
    demandType: payload.vertical === 'property' ? '买房' : '租房',
    budget: payload.budget,
    area: payload.area,
    moveIn: payload.bookTime,
    note: payload.message,
    source: payload.source || '小程序房源详情',
    vertical: payload.vertical,
    city: payload.city,
    listingId: payload.listingId,
    trackCode: payload.trackCode,
    demandDetail: payload.demand,
  }, { strictOwner: false });
  // 记录分流路由，便于管理员后台按"待受理"筛选个人房源咨询。
  leadRow.contact_route = route;
  // 校验不通过时 buildLeadRow 抛错，两条表都不会写入，避免半截数据。
  var row = {
    listing_id: payload.listingId,
    owner_code: leadRow.owner_code,
    contact_route: route,
    from_name: leadRow.name,
    from_phone: leadRow.phone,
    from_demand: payload.demand || '',
    intent: payload.intent || 'consult',
    message: leadRow.note || '',
    book_time: payload.bookTime || '',
    track_code: leadRow.track_code || '',
    city: payload.city || '',
    status: 'new',
  };
  var inquiry = unwrap(await cloud.database.from('inquiries').insert(row).select());
  unwrap(await cloud.database.from('leads').insert(leadRow).select());
  return inquiry && inquiry[0];
}

async function myInquiries() {
  var rows = unwrap(await cloud.database.from('inquiries').select('*').order('created_at', { ascending: false }).limit(200));
  return rows || [];
}

module.exports = {
  PUBLIC_TABLE: PUBLIC_TABLE,
  PUBLIC_COLUMNS: PUBLIC_COLUMNS,
  ensureLogin: ensureLogin,
  currentUid: currentUid,
  listCommunities: listCommunities,
  createCommunity: createCommunity,
  listListings: listListings,
  getListing: getListing,
  myListings: myListings,
  listManaged: listManaged,
  getListingFull: getListingFull,
  setListingStatus: setListingStatus,
  updatePrice: updatePrice,
  updateListingFull: updateListingFull,
  auditListing: auditListing,
  createListing: createListing,
  uploadMedia: uploadMedia,
  fingerprintImages: fingerprintImages,
  resolveMedia: resolveMedia,
  parsePaths: parsePaths,
  contactPublisher: contactPublisher,
  myInquiries: myInquiries,
};
