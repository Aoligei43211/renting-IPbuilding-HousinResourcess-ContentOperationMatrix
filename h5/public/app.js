/* 荷包找房 H5 · 数据层（浏览器版）
 *
 * 与小程序共用同一个云数据库：请求头 x-wb-webapp-access-key = publishableKey，
 * 由 RLS 决定能读哪些行。公开读一律走 PUBLIC_COLUMNS 白名单，
 * 与 utils/listings.js 保持一致 —— 楼栋号 / 电话 / 凭证编号根本不进浏览器。
 *
 * 不依赖任何第三方库，也不依赖 SDK：云服务的数据库是 PostgREST 风格，
 * 匿名读 + leads 匿名写都在同一套 REST 上完成（已验证）。
 */
(function (global) {
  'use strict';

  var C = global.HD_CONFIG || {};
  // browserEndpoint 为空串 = 走本域名同源代理（h5/server.js 的 /.cloud/* 转发）
  var EP = (C.browserEndpoint === undefined) ? String(C.endpoint || '') : String(C.browserEndpoint || '');
  var DB = String(EP || '').replace(/\/+$/, '') + '/.cloud/database/rest/';

  // 与 utils/listings.js 的 PUBLIC_COLUMNS 完全一致（隐私硬边界，别在这里加列）
  var PUBLIC_COLUMNS = [
    'id', 'owner_id', 'city', 'district', 'community_id', 'community_name', 'lat', 'lng',
    'vertical', 'publisher_type', 'publisher_kind', 'source_type',
    'title', 'price', 'price_unit', 'area', 'area_type', 'rooms', 'floor', 'orientation',
    'decoration', 'term_months', 'move_in', 'facilities', 'school_zone',
    'verify_code', 'license_no', 'agency_name', 'agent_name',
    'description', 'disclosure', 'images', 'videos', 'voice',
    'status', 'audit_status', 'compliance_passed', 'price_valid_until',
    'created_at', 'updated_at'
  ].join(',');

  // 与 SDK 完全一致的鉴权：publishableKey 走 x-wb-webapp-access-key，
  // 登录后的身份走 x-hd-token（由 h5/server.js 的 /api/cloud 代理还原成 Authorization：
  // 发布平台网关会给每个请求塞自己的 Authorization，直传会被它覆盖成 invalid_grant）。
  var tokenCache = { value: '', at: 0 };
  var TOKEN_TTL = 60000;

  function authToken(force, waited) {
    if (!global.HDAuth) return Promise.resolve('');
    // 页面刚打开时 SDK 还在异步恢复会话：此时 signedIn=false、getToken() 拿不到令牌。
    // 曾因此把「已登录的管理员」误判为不能发布/不能编辑，图片签名也静默失败。
    // 必须先等 ready（只等一次，避免递归），再做权限判定和签名。
    if (!waited && global.HDAuth.ready) return Promise.resolve(global.HDAuth.ready)
      .catch(function () {})
      .then(function () { return authToken(force, true); });
    var st = global.HDAuth.getState();
    if (!st || !st.signedIn) { tokenCache = { value: '', at: 0 }; return Promise.resolve(''); }
    if (!force && tokenCache.value && Date.now() - tokenCache.at < TOKEN_TTL) {
      return Promise.resolve(tokenCache.value);
    }
    return Promise.resolve(global.HDAuth.getToken()).then(function (t) {
      tokenCache = { value: t || '', at: Date.now() };
      return tokenCache.value;
    }).catch(function () { return ''; });
  }

  function headers(extra, token) {
    var h = { 'x-wb-webapp-access-key': C.publishableKey, 'Accept': 'application/json' };
    if (token) h['x-hd-token'] = token;
    if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    return h;
  }

  async function request(pathname, opts) {
    var o = opts || {};
    var token = o.anon ? '' : await authToken();
    var r = await fetch(DB + pathname, {
      method: o.method || 'GET',
      headers: headers(o.headers, token),
      body: o.body ? JSON.stringify(o.body) : undefined,
      cache: 'no-store'
    });
    var text = await r.text();
    var json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }

    // 令牌过期：清缓存后重试一次（只重试一次，避免死循环）
    if (r.status === 401 && token && !o._retried) {
      tokenCache = { value: '', at: 0 };
      var again = {};
      Object.keys(o).forEach(function (k) { again[k] = o[k]; });
      again._retried = true;
      return request(pathname, again);
    }
    if (!r.ok) {
      var msg = (json && (json.message || json.error_description || json.error)) || ('请求失败 ' + r.status);
      var err = new Error(friendly(msg, r.status));
      err.status = r.status;
      err.code = json && (json.code || json.hint);
      throw err;
    }
    return json;
  }

  // 把数据库原始报错翻成人话，避免把 RLS 术语直接甩给用户
  function friendly(msg, status) {
    var s = String(msg || '');
    if (/row-level security|42501|permission denied/i.test(s)) {
      return status === 403 || status === 401
        ? '没有权限执行这次操作：请先登录，或确认账号角色是否够用'
        : '数据库拒绝写入：请先登录后重试';
    }
    if (/duplicate key|unique constraint/i.test(s)) return '已经存在同样的记录，不用重复提交';
    return s;
  }

  function q(params) {
    return Object.keys(params).filter(function (k) { return params[k] !== '' && params[k] != null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); })
      .join('&');
  }

  // 合租口径：单间/隔间类都算合租（2026-11-29 补「合租单间」，
  // 批量导入的 323 套就是这个值，早先漏了它 → 筛「合租」筛不出、筛「整租」全返回）。
  var SHARED_ROOMS = ['合租单间', '主卧独卫', '次卧', '厅卧'];

  // 与 utils/listings.js:listListings 同口径：只出「在架 + 已核验」，
  // 合租/整租、价格、关键词在客户端过滤（价格单位不统一，服务端比不了）。
  function listListings(query) {
    var p = query || {};
    // 区域口径：选「两江新区」时要连历史值「江北 / 渝北」一起查，
    // 所以多值不交给 PostgREST（in.() 在不同网关版本上行为不一致），改前端过滤，
    // 单值仍然走 eq，省一次全量拉取。
    var dv = (p.districts && p.districts.length) ? p.districts
      : (p.district ? [p.district] : []);
    var base = q({
      select: PUBLIC_COLUMNS,
      status: 'eq.published',
      'audit_status': 'eq.approved',
      vertical: p.vertical ? 'eq.' + p.vertical : '',
      city: p.city ? 'eq.' + p.city : '',
      district: dv.length === 1 ? 'eq.' + dv[0] : '',
      'publisher_type': p.publisherType ? 'eq.' + p.publisherType : '',
      'source_type': p.sourceType ? 'eq.' + p.sourceType : '',
      order: 'created_at.desc',
      limit: '100'
    });
    return request('listings?' + base).then(function (rows) {
      var list = rows || [];
      if (dv.length > 1) {
        list = list.filter(function (l) { return dv.indexOf(l.district) >= 0; });
      }
      if (p.rentType === '合租' || p.rentType === '整租') {
        list = list.filter(function (l) {
          var isShared = SHARED_ROOMS.indexOf(l.rooms) >= 0;
          return p.rentType === '合租' ? isShared : !isShared;
        });
      }
      if (p.rooms) list = list.filter(function (l) { return l.rooms === p.rooms; });

      // 预算：前端按「元」比，租房是 元/月、买房是 万元（乘 10000 后比）。
      var minYuan = Number(p.minPrice);
      var maxYuan = Number(p.maxPrice);
      if (minYuan > 0) {
        list = list.filter(function (l) {
          var y = yuanOf(l);
          return !isFinite(y) ? false : y >= minYuan;
        });
      }
      if (maxYuan > 0) {
        list = list.filter(function (l) {
          var y = yuanOf(l);
          return !isFinite(y) ? false : y <= maxYuan;
        });
      }

      // 站名 / 地名：房源表没有站点列，按「小区名 + 标题 + 描述 + 配套 + 区域」做命中。
      // 没写进标题/描述的房源就是搜不到——这是文本筛选，不是坐标筛选，别假装。
      var spot = String(p.spot || '').trim();
      if (spot) {
        var s = spot.toLowerCase();
        list = list.filter(function (l) {
          var hay = [l.community_name, l.title, l.description, l.facilities, l.district, l.city]
            .filter(Boolean).join(' ').toLowerCase();
          return hay.indexOf(s) >= 0;
        });
      }

      var kw = (p.keyword || '').trim();
      if (kw) {
        var words = kw.split(/[\s,，、]+/).filter(Boolean);
        list = list.filter(function (l) {
          var hay = [l.title, l.community_name, l.district, l.facilities, l.description].filter(Boolean).join(' ');
          return words.some(function (w) { return hay.indexOf(w) >= 0; });
        });
      }

      // 按距离排：只在「选了站/片区 且 有它的坐标」时启用。
      // 房源自己没有 lat/lng（H5 发布的没定位、老房源也没）就算不出距离，
      // 这类放到后面并标出来，而不是丢进结果里假装一样近。
      var near = p.near;
      if (near && HD.places && HD.places.distanceM) {
        list.forEach(function (l) {
          l._dist = HD.places.distanceM({ lat: l.lat, lng: l.lng }, near);
        });
        list.sort(function (a, b) {
          var da = a._dist, db = b._dist;
          if (da == null && db == null) return 0;
          if (da == null) return 1;
          if (db == null) return -1;
          return da - db;
        });
      }
      return list;
    });
  }

  function getListing(id) {
    var n = Number(id);
    if (!n) return Promise.reject(new Error('房源编号无效'));
    return request('listings?' + q({ select: PUBLIC_COLUMNS, id: 'eq.' + n, limit: '1' })).then(function (rows) {
      if (!rows || !rows.length) throw new Error('房源不存在或已下架');
      return rows[0];
    });
  }

  function listCommunities(city) {
    return request('communities?' + q({ select: '*', city: city ? 'eq.' + city : '', order: 'name.asc', limit: '300' }));
  }

  // 留资：leads 表对 anon 开放 INSERT（server/db 里 GRANT ... TO anon），
  // 字段与 utils/leads.js:buildLeadRow 对齐；意向打分复用打包进来的 intent 模块。
  function submitLead(payload) {
    var p = payload || {};
    var name = String(p.name || '').trim();
    var phone = String(p.phone || '').trim();
    var ownerCode = String(p.ownerCode || '').trim();
    if (!ownerCode) throw new Error('缺少留资入口标识，请从房源页进入');
    if (!name) throw new Error('请填写称呼');
    if (name.length > 30) throw new Error('称呼过长');
    if (!phone) throw new Error('请填写联系方式');
    if (!/^[\d+\-\s()]{6,20}$/.test(phone) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(phone)) {
      throw new Error('联系方式格式不正确（手机号或邮箱）');
    }
    var note = String(p.note || '').slice(0, 500);
    if (/\u0000|[\u0000-\u001f]/.test(name + phone + note)) throw new Error('输入含非法字符');

    var demandText = [p.demandType, p.budget, p.area, p.moveIn, note].filter(Boolean).join(' ');
    var scored = 'undefined' !== typeof HD && HD.intent
      ? HD.intent.scoreText(demandText, { vertical: p.vertical || 'rental', source: p.source || '' })
      : { score: 0, level: 'low', hits: [], risks: [] };

    var row = {
      owner_code: ownerCode,
      owner_name: p.ownerName || null,
      name: name,
      phone: phone,
      demand_type: p.demandType || null,
      budget: p.budget || null,
      area: p.area || null,
      move_in: p.moveIn || null,
      note: note || null,
      source: p.source || null,
      vertical: p.vertical || 'rental',
      city: p.city || null,
      listing_id: p.listingId || null,
      track_code: p.trackCode || null,
      status: 'new',
      demand_detail: p.demandDetail || null,
      consent_version: 'v2-2026-11-21',
      intent_score: scored.score,
      intent_level: scored.level,
      intent_signals: scored.hits && scored.hits.length ? JSON.stringify(scored.hits.map(function (h) { return h.key; })) : null,
      intent_risk: scored.risks && scored.risks.length ? JSON.stringify(scored.risks.map(function (r) { return r.key; })) : null
    };

    return request('leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
      body: row
    });
  }

  // ---------- 通用增删改（写操作一律带登录身份） ----------
  function insert(table, row) {
    return request(table, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
      body: row
    });
  }

  function patch(table, filter, body) {
    return request(table + '?' + filter, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
      body: body
    });
  }

  // 删除：PostgREST 在 RLS 把行全过滤掉时照样返回 204（空），不报错。
  // 之前只发一条 DELETE 就当成功 → 页面提示「已删除」，刷新后房源还在（2026-12-02）。
  // 现在由 deleteListing 做「删前在、删后没」的终态确认，这里只负责发请求。
  function del(table, filter) {
    return request(table + '?' + filter, {
      method: 'DELETE',
      headers: { 'Prefer': 'return=representation' }
    });
  }

  function currentUser() {
    var st = global.HDAuth && global.HDAuth.getState();
    return st && st.signedIn ? st.user : null;
  }

  // 自己的档案（角色决定能看到什么）。没有行就按 consumer 处理，不报错。
  async function me(force) {
    var u = currentUser();
    if (!u || !u.id) return null;
    var rows = await request('profiles?' + q({ select: '*', uid: 'eq.' + u.id, limit: '1' }));
    var p = (rows && rows[0]) || { uid: u.id, role: 'consumer', display_name: u.name || '', city_keys: [] };
    p.uid = p.uid || u.id;
    p.display_name = p.display_name || u.name || '';
    // 2026-11-28：被停用的账号即使档案里还是 city_admin，也不再算管理员
    p.status = p.status || 'active';
    p.isDisabled = p.status !== 'active';
    p.isAdmin = !p.isDisabled && (p.role === 'city_admin' || p.role === 'admin' || p.role === 'owner');
    p.isOwner = !p.isDisabled && p.role === 'owner';
    return p;
  }

  // 我的房源：含未上架/待核验，发布管理要用全量。
  // 必须分页拉全：曾固定 limit=100，名下有 323 套时页面永远只显示 100 条 ——
  // 删掉一套，第 101 套立刻补上来，「全部」还是 100，看起来就像「删了还在」（2026-12-02）。
  var MY_LISTING_COLUMNS = [
    'id', 'title', 'city', 'district', 'community_name', 'rooms', 'area', 'floor',
    'price', 'price_unit', 'vertical', 'status', 'audit_status', 'audit_note', 'updated_at'
  ].join(',');
  var MY_LISTING_PAGE = 200;
  var MY_LISTING_MAX = 2000;

  function myListings() {
    var u = currentUser();
    if (!u) return Promise.resolve([]);
    var out = [];
    function page(offset) {
      return request('listings?' + q({
        select: MY_LISTING_COLUMNS,
        owner_id: 'eq.' + u.id,
        order: 'updated_at.desc',
        limit: String(MY_LISTING_PAGE),
        offset: String(offset)
      })).then(function (rows) {
        rows = rows || [];
        out = out.concat(rows);
        if (rows.length === MY_LISTING_PAGE && out.length < MY_LISTING_MAX) {
          return page(offset + MY_LISTING_PAGE);
        }
        return out;
      });
    }
    return page(0);
  }

  // 我收到的咨询：个人房东的线索挂在 adm:城市 上，管理员要一起看
  function myLeads(profile) {
    var u = currentUser();
    if (!u) return Promise.resolve([]);
    var filter = 'owner_code.eq.' + u.id;
    if (profile && profile.isAdmin) filter += ',owner_code.like.adm:*';
    return request('leads?' + q({
      select: '*',
      or: '(' + filter + ')',
      'deleted_at': 'is.null',
      order: 'created_at.desc',
      limit: '100'
    })).then(function (r) { return r || []; });
  }

  function updateLead(id, body) {
    return patch('leads', 'id=eq.' + encodeURIComponent(id), body);
  }

  function createListing(row) {
    return insert('listings', row);
  }

  function updateListing(id, body) {
    return patch('listings', 'id=eq.' + encodeURIComponent(id), body);
  }

  // 批量改同一组字段。网关对 PostgREST 的 in.() 支持不一致（区域筛选已踩过坑），
  // 所以这里逐条 PATCH + 限量并发；单条失败不影响其余，页面可汇总成功/失败清单。
  async function batchUpdateListings(ids, body) {
    var list = (ids || []).map(function (x) { return String(x); })
      .filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var out = { ok: [], failed: [] };
    var CHUNK = 6;
    for (var i = 0; i < list.length; i += CHUNK) {
      var chunk = list.slice(i, i + CHUNK);
      var settled = await Promise.all(chunk.map(async function (id) {
        try {
          await updateListing(id, body);
          return { id: id, ok: true };
        } catch (e) {
          return { id: id, ok: false, message: (e && e.message) || '更新失败' };
        }
      }));
      settled.forEach(function (r) {
        if (r.ok) out.ok.push(r.id);
        else out.failed.push(r);
      });
    }
    return out;
  }

  // 删除房源：删前确认存在 → 发删除 → 删后确认真的查不到。
  // 只信「终态」而不是接口返回：接口回 204 也算不上成功，行还在就是没删掉。
  // 返回被删的那一行（列表提示用）；没删成抛错，绝不静默。
  async function deleteListing(id) {
    var one = 'listings?' + q({ select: MY_LISTING_COLUMNS, id: 'eq.' + id, limit: '1' });
    var before = await request(one);
    if (!before || !before.length) {
      var e1 = new Error('这套房源不存在，或不属于当前账号，没法删除');
      e1.code = 'LISTING_NOT_FOUND';
      throw e1;
    }
    await del('listings', 'id=eq.' + encodeURIComponent(id));
    var after = await request('listings?' + q({ select: 'id', id: 'eq.' + id, limit: '1' }));
    if (after && after.length) {
      var e2 = new Error('删除没有生效：数据库拒绝了这次操作（缺少删除权限）。请刷新后重试，仍不行请联系管理员');
      e2.code = 'NO_ROWS_DELETED';
      throw e2;
    }
    return before;
  }

  // 核验：只有管理员能改，服务端 RLS 会再挡一次
  function pendingListings() {
    return request('listings?' + q({ select: '*', audit_status: 'eq.pending', order: 'created_at.asc', limit: '60' }))
      .then(function (r) { return r || []; });
  }

  // 管理员看全部房源（含已上架/已下架），按状态筛选，用来核验与改内容
  function adminListings(status) {
    var qs = { select: '*', order: 'updated_at.desc', limit: '200' };
    if (status === 'pending') qs.audit_status = 'eq.pending';
    else if (status === 'approved') qs.audit_status = 'eq.approved';
    else if (status === 'online') { qs.status = 'eq.published'; qs.audit_status = 'eq.approved'; }
    else if (status === 'offline') qs.status = 'eq.offline';
    return request('listings?' + q(qs)).then(function (r) { return r || []; });
  }

  function auditListing(id, pass, note) {
    var u = currentUser() || {};
    var body = {
      audit_status: pass ? 'approved' : 'rejected',
      audit_note: note || '',
      audited_by: u.id || '',
      audited_at: new Date().toISOString()
    };
    if (pass) body.status = 'published';
    return updateListing(id, body);
  }

  // 积分与流水
  // points_accounts / points_ledger 被脚本 9 revoke 掉客户端权限（RLS 全开 0 policy），
  // 直接查表必然空白。统一走 my_growth() RPC，它按 auth.uid() 只回自己的数。
  function myGrowth() {
    var u = currentUser();
    if (!u) return Promise.resolve(null);
    return request('rpc/my_growth', { method: 'POST', body: {} }).catch(function () { return null; });
  }

  function myPoints() {
    return myGrowth().then(function (r) { return { balance: (r && r.points) || 0 }; });
  }

  function myLedger() {
    return myGrowth().then(function (r) { return (r && r.pointsLog) || []; });
  }

  // ---------- 主管理员：给用户加 / 减积分 ----------
  // 只有 owner 能用（服务端 admin_adjust_points 里再校验一次，前端改不动）。
  // 为什么会有一条「按手机号」的路径：owner 手里只有对方手机号，
  // 让他在一百个 uid 里翻不现实，所以加了 owner_adjust_points_by_phone。
  function ownerLookup(query) {
    var q = String(query || '').trim();
    if (!q) return Promise.reject(new Error('请填写手机号或用户编号'));
    return request('rpc/owner_points_lookup', { method: 'POST', body: { p_query: q } });
  }

  function adjustPoints(opt) {
    var o = opt || {};
    return request('rpc/owner_adjust_points', {
      method: 'POST',
      body: {
        p_phone: String(o.phone || '').replace(/\D/g, ''),
        p_uid: String(o.uid || ''),
        p_delta: Number(o.delta) || 0,
        p_reason: String(o.reason || 'manual'),
        p_note: String(o.note || '')
      }
    });
  }

  function adjustPointsAll(delta, reason, note) {
    return request('rpc/admin_adjust_points', {
      method: 'POST',
      body: { p_uids: [], p_delta: Number(delta) || 0, p_reason: String(reason || 'manual'), p_note: String(note || '') }
    });
  }

  // 发布准入：服务端 can_publish() 是唯一判定。
  // 前端只用来决定「显示表单还是显示提示」，绕不过去。
  // 2026-11-27：把失败原因留下来 —— 之前一律 catch 成 false，任何一次网络抖动
  // 都会显示成「当前账号不能发布」，看起来像账号被停用。
  var lastPublishError = '';
  function canPublish() {
    var u = currentUser();
    if (!u) return Promise.resolve(false);
    lastPublishError = '';
    return request('rpc/can_publish', { method: 'POST', body: {} })
      .then(function (r) {
        var ok = r === true || (r && r.can_publish === true);
        if (ok) return true;
        // 被拒时补一句人话：到底是「停用了」还是「没登录」，别只显示一个锁
        return request('profiles?' + q({ select: 'status', uid: 'eq.' + u.id, limit: '1' }))
          .then(function (rows) {
            var st = rows && rows[0] && rows[0].status;
            lastPublishError = (st && st !== 'active') ? '该账号已被主管理员停用，启用后才能发布' : '';
            return false;
          })
          .catch(function () { return false; });
      })
      .catch(function (e) {
        var m = (e && e.message) || '';
        // 2026-11-28：网关的 PostgREST schema 缓存偶尔会丢掉这个 RPC，
        // 报「Could not find the function public.can_publish in the schema cache」。
        // 那是服务端缓存问题，不是账号被停用 —— 退回读自己的档案判断，
        // 别把一句英文报错当成「不能发布」拦在门口。真写库仍由 RLS 里的
        // listings_owner_insert（WITH CHECK ... AND can_publish()）兜底。
        if (/schema cache|PGRST202|Could not find the function/i.test(m)) {
          return canPublishFallback();
        }
        lastPublishError = m || '准入校验请求失败';
        return false;
      });
  }
  function canPublishFallback() {
    var u = currentUser();
    return request('profiles?' + q({ select: 'status', uid: 'eq.' + u.id, limit: '1' }))
      .then(function (rows) {
        var st = rows && rows[0] && rows[0].status;
        if (st && st !== 'active') {
          lastPublishError = '账号已被停用，请联系主管理员启用';
          return false;
        }
        lastPublishError = '';
        return true;
      })
      .catch(function () {
        lastPublishError = '准入校验暂时不可用，请稍后点「重新校验」';
        return false;
      });
  }
  function canPublishError() { return lastPublishError; }

  // ---------- 账号管理（仅主管理员） ----------
  // 以 auth.users 为主表：手机号登录过就有行，不会再出现「后台看不见人、也停用不了」。
  function adminAccounts(query) {
    return request('rpc/admin_list_accounts', {
      method: 'POST',
      body: { p_query: String(query || '') }
    }).then(function (r) { return r || []; });
  }
  function setAccountStatus(uid, status) {
    return request('rpc/set_user_status', {
      method: 'POST',
      body: { p_uid: String(uid), p_status: String(status) }
    });
  }
  function setAccountRole(uid, role, cityKeys) {
    return request('rpc/set_user_role', {
      method: 'POST',
      body: { p_uid: String(uid), p_role: String(role), p_city_keys: cityKeys || [] }
    });
  }

  // 邀请码与成员
  function myInviteCodes() {
    var u = currentUser();
    if (!u) return Promise.resolve([]);
    return request('invite_codes?' + q({ select: '*', created_by: 'eq.' + u.id, order: 'created_at.desc', limit: '50' }))
      .then(function (r) { return r || []; });
  }

  function createInviteCode(opt) {
    var o = opt || {};
    var u = currentUser() || {};
    var days = Number(o.days || 7);
    return insert('invite_codes', {
      code: makeCode(),
      role: o.role || 'consumer',
      city_keys: o.cityKeys || [],
      created_by: u.id || '',
      max_uses: Number(o.maxUses || 5),
      expires_at: new Date(Date.now() + days * 86400000).toISOString(),
      status: 'active',
      note: o.note || ''
    });
  }

  function disableInviteCode(code) {
    return patch('invite_codes', 'code=eq.' + encodeURIComponent(code), { status: 'disabled' });
  }

  function teamMembers(profile) {
    if (!profile) return Promise.resolve([]);
    var filter = profile.isAdmin
      ? q({ select: 'uid,display_name,role,city_keys,status,share_code,invited_by,created_at', order: 'created_at.desc', limit: '100' })
      : q({ select: 'uid,display_name,role,city_keys,status,created_at', invited_by: 'eq.' + profile.uid, order: 'created_at.desc', limit: '100' });
    return request('profiles?' + filter).then(function (r) { return r || []; });
  }

  function makeCode() {
    var ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    for (var i = 0; i < 6; i++) out += ABC[Math.floor(Math.random() * ABC.length)];
    return out;
  }

  // ---------- 视频服务（同源，走 h5/server.js 挂载的那套接口） ----------
  var VIDEO_TOKEN = (C.video && C.video.apiToken) || '';
  var SHARE = '';
  try { SHARE = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) { SHARE = ''; }
  if (!SHARE) SHARE = (C.video && C.video.shareCode) || '';

  function videoCall(pathname, opts) {
    var o = opts || {};
    var url = pathname + (SHARE ? (pathname.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(SHARE) : '');
    var h = { 'Accept': 'application/json' };
    if (VIDEO_TOKEN) h['x-video-token'] = VIDEO_TOKEN;
    if (o.body) h['Content-Type'] = 'application/json';
    return fetch(url, {
      method: o.method || 'GET',
      headers: h,
      body: o.body ? JSON.stringify(o.body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) throw new Error((j && (j.message || j.error)) || ('视频服务返回 ' + r.status));
        return j;
      });
    });
  }

  function videoTypes() { return videoCall('/types'); }
  function videoQuote(payload) { return videoCall('/quote', { method: 'POST', body: payload }); }
  function videoCreate(payload) { return videoCall('/job', { method: 'POST', body: payload }); }
  function videoJob(id) { return videoCall('/job/' + encodeURIComponent(id)); }

  // ---------- 图片：上传与签名链接 ----------
  // 存储桶是私有的，路径不能直接当 URL 用；展示前必须换签名链接（默认 1 小时）。
  //
  // 2026-11-27 二次修复（线上仍然无图）：
  //   ① 不再依赖返回体里的 path 去建映射 —— 不同后端会加/去 `runtime/` 前缀，
  //      键对不上就是「签名成功但一张都不显示」。改为按请求顺序对齐（SDK 保序）。
  //   ② 批量签名失败或个别条目缺失时，回落到「带 token 直接取对象」，拿到 blob 再转 objectURL。
  //      存储权限是 application_authenticated，登录用户本来就有读权限，这条路一定能通。
  //   ③ 把失败原因暴露到 lastImageError，页面不再只显示一排灰块。
  var lastImageError = '';
  var blobCache = {};

  function normPath(p) {
    return String(p || '').replace(/^\/+/, '').replace(/^runtime\//, '');
  }

  async function objectUrlOf(path) {
    var key = normPath(path);
    if (blobCache[key]) return blobCache[key];
    var token = await authToken();
    if (!token) { lastImageError = '需要登录后才能查看房源图片'; return ''; }
    var base = String(EP || '').replace(/\/+$/, '');
    var url = base + '/.cloud/storage/object/runtime/' + key.split('/').map(encodeURIComponent).join('/');
    try {
      var r = await fetch(url, {
        headers: { 'x-wb-webapp-access-key': C.publishableKey || '', 'x-hd-token': token },
        cache: 'force-cache'
      });
      if (!r.ok) {
        lastImageError = '图片读取失败（HTTP ' + r.status + '）';
        return '';
      }
      var obj = URL.createObjectURL(await r.blob());
      blobCache[key] = obj;
      return obj;
    } catch (e) {
      lastImageError = '图片读取失败：' + ((e && e.message) || '网络异常');
      return '';
    }
  }

  async function signedUrls(paths, ttl) {
    // 与 authToken 同理：会话没恢复完就签名，SDK 没带令牌会静默失败，图片全空。
    if (global.HDAuth && global.HDAuth.ready) {
      try { await global.HDAuth.ready; } catch (e) { /* 恢复失败时仍按未登录处理 */ }
    }
    lastImageError = '';
    var c = global.HDAuth && global.HDAuth.getCloud ? global.HDAuth.getCloud() : null;
    var list = (paths || []).filter(Boolean).map(String);
    var map = {};
    if (!list.length) return map;
    list.forEach(function (p) { if (blobCache[normPath(p)]) map[p] = blobCache[normPath(p)]; });

    var missing = list.filter(function (p) { return !map[p]; });
    if (!missing.length) return map;

    // ① SDK 批量签名
    if (c) {
      try {
        var r = await c.storage.createSignedUrls(missing, ttl || 3600);
        var arr = (r && (r.data || r)) || [];
        if (Array.isArray(arr)) {
          arr.forEach(function (x, i) {
            var u = x && (x.signedUrl || x.signedURL || x.url);
            if (!u) return;
            // 顺序对齐（最可靠）
            if (i < missing.length) map[missing[i]] = u;
            // 再按返回的 path 兜一层（两边都归一化后再比）
            var p = x && (x.path || x.signedPath);
            if (p) {
              list.forEach(function (orig) { if (normPath(orig) === normPath(p)) map[orig] = u; });
            }
          });
        } else if (r && r.error) {
          lastImageError = (r.error && (r.error.message || r.error)) || '签名失败';
        }
      } catch (e) {
        lastImageError = (e && e.message) || '签名请求失败';
      }
    }

    // ② 还缺的，直接带 token 取对象（不依赖签名接口）
    var still = list.filter(function (p) { return !map[p]; });
    if (still.length) {
      var got = await Promise.all(still.slice(0, 12).map(async function (p) {
        return [p, await objectUrlOf(p)];
      }));
      got.forEach(function (pair) { if (pair[1]) map[pair[0]] = pair[1]; });
    }

    return map;
  }

  function imageError() { return lastImageError; }

  async function uploadImage(file, uid, idx) {
    var c = global.HDAuth && global.HDAuth.getCloud ? global.HDAuth.getCloud() : null;
    if (!c) throw new Error('云端 SDK 未就绪，无法上传图片');
    var name = String(file && file.name || '');
    var ext = (name.split('.').pop() || 'jpg').toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    if (['jpg', 'png', 'webp', 'gif'].indexOf(ext) < 0) ext = 'jpg';
    var path = c.storage.sharedPath(uid, 'listings/image/' + Date.now() + '_' + (idx || 0) + '.' + ext);
    var r = await c.storage.upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
    if (r && r.error) throw new Error(r.error.message || '图片上传失败');
    return path;
  }

  // 图片内容指纹：{s: SHA-256, p: dHash16}，与图片顺序一一对应，随房源提交用于「同一套房源」判重。
  // 精确指纹读文件字节；感知指纹用 canvas 解码到 9x8 灰度。任一步失败都降级为空串，
  // 由数据库退回到「图片路径」判重，绝不让指纹计算失败挡住发布。
  async function imageFingerprint(file) {
    var out = { s: '', p: '' };
    if (!file) return out;
    var fp = global.HD && global.HD.fingerprint ? global.HD.fingerprint : null;
    if (!fp) return out;
    try {
      var buf = await file.arrayBuffer();
      out.s = fp.sha256Hex(new Uint8Array(buf));
    } catch (e) { /* 读字节失败：只退感知指纹 */ }
    try {
      var bmp = await createImageBitmap(file);
      var cv = document.createElement('canvas');
      cv.width = 9; cv.height = 8;
      var ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, 9, 8);
      var data = ctx.getImageData(0, 0, 9, 8).data;
      out.p = fp.dHashFromRGBA(data, 9, 8);
      if (bmp.close) bmp.close();
    } catch (e) { /* 某些浏览器禁 canvas：只退精确指纹 */ }
    return out;
  }

  // 行数统计（上限 1000，够看概览；需要精确计数应走数据库聚合）
  async function count(table, filter) {
    var rows = await request(table + '?select=id&limit=1000' + (filter ? '&' + filter : ''));
    return Array.isArray(rows) ? rows.length : 0;
  }

  // ---------- 展示工具 ----------
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function parseJsonArray(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    try { var a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function fmtPrice(l) {
    if (!l) return '';
    if (l.price === null || l.price === undefined || l.price === '') return '面议';
    var p = Number(l.price);
    if (!isFinite(p)) return '面议';
    var unit = l.price_unit || (l.vertical === 'property' ? '万元' : '元/月');
    return p + '<small>' + esc(unit) + '</small>';
  }

  function yuanOf(l) {
    var p = Number(l && l.price);
    if (!isFinite(p)) return Infinity;
    return /万/.test((l && l.price_unit) || '') ? p * 10000 : p;
  }

  function publisherLabel(l) {
    if (!l) return '';
    if ('undefined' !== typeof HD && HD.schema) {
      var t = HD.schema.getPublisherType ? HD.schema.getPublisherType(l.publisher_type) : null;
      if (t && t.name) return t.name;
    }
    return l.source_type === 'agent' ? '中介' : '房东';
  }

  function qs(name) {
    try { return new URLSearchParams(location.search).get(name) || ''; } catch (e) { return ''; }
  }

  // ---------- 顶部导航（2026-11-26：撤掉底部页签，改成小程序式返回栏） ----------
  // 小程序没有 tabBar，全靠首页入口 + 页面返回；H5 之前是四页签底栏，跟小程序对不上。
  // 现在每页顶部一条「‹ 返回 + 页面标题」，首页不显示；入口统一收到首页的快捷区。
  // 参数 active 保留只为兼容历史调用点（A.tabs('me')），不参与渲染。
  function currentPage() {
    return (location.pathname.split('/').pop() || 'index.html');
  }

  function pageTitle() {
    var el = document.querySelector('.brand b');
    var t = el ? String(el.textContent || '').trim() : '';
    if (t) return t;
    return String(document.title || '').split('·')[0].trim();
  }

  function tabs(active) {
    document.body.classList.add('no-tabbar');
    var here = currentPage();
    if (here === '' || here === 'index.html') return;

    var el = document.createElement('nav');
    el.className = 'navbar';
    el.innerHTML = '<a class="back" href="./index.html" aria-label="返回">‹</a>' +
      '<span class="nav-title">' + esc(pageTitle()) + '</span>' +
      '<span class="nav-slot"></span>';
    document.body.insertBefore(el, document.body.firstChild);

    // 从站内跳过来的走浏览器后退（保留上一页的筛选条件与滚动位置），
    // 直接打开 / 分享链接进来时没有站内来路，退回首页。
    el.querySelector('.back').addEventListener('click', function (e) {
      var ref = document.referrer || '';
      if (ref.indexOf(location.origin) === 0 && history.length > 1) {
        e.preventDefault();
        history.back();
      }
    });
  }

  // ---------- 分享码不能丢（2026-12-06） ----------
  // 发布平台对**还没有 __wb_rsc cookie** 的请求逐个校验 sharecode：无痕窗口、微信内打开、
  // 清过缓存、换浏览器，这几种情况下站内 <a href="./x.html"> 不带码就 403，用户会以为
  // 「文案台和主页不在一个链接里」。这里统一补齐：链接、脚本跳转、动态渲染出来的都覆盖。
  function shareHref(href) {
    if (!SHARE) return href;
    try {
      var u = new URL(href, location.href);
      if (u.origin !== location.origin) return href;
      if (!/\.html?$/i.test(u.pathname)) return href;
      if (u.searchParams.get('sharecode')) return href;
      u.searchParams.set('sharecode', SHARE);
      return u.pathname + u.search + u.hash;
    } catch (e) { return href; }
  }

  function installShareGuard() {
    // 1) 点击时兜底（覆盖 renderQuick 之类后渲染出来的链接）
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      var a = t && t.closest ? t.closest('a[href]') : null;
      if (!a) return;
      var h = a.getAttribute('href') || '';
      if (!/\.html?(\?|#|$)/i.test(h) || h.indexOf('sharecode=') >= 0) return;
      a.setAttribute('href', shareHref(h));
    }, true);

    // 2) 渲染时就补好（中键新标签页、右键复制链接也拿得到带码地址）
    var pending = false;
    function fixAll() {
      var list = document.querySelectorAll('a[href]');
      for (var i = 0; i < list.length; i++) {
        var h = list[i].getAttribute('href') || '';
        if (!/\.html?(\?|#|$)/i.test(h) || h.indexOf('sharecode=') >= 0) continue;
        list[i].setAttribute('href', shareHref(h));
      }
    }
    function schedule() {
      if (pending) return;
      pending = true;
      (global.requestAnimationFrame || function (fn) { setTimeout(fn, 16); })(function () {
        pending = false;
        fixAll();
      });
    }
    fixAll();
    if (global.MutationObserver) {
      new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installShareGuard);
  } else {
    installShareGuard();
  }

  global.HDApi = {
    config: C,
    listListings: listListings,
    getListing: getListing,
    listCommunities: listCommunities,
    submitLead: submitLead,
    insert: insert,
    patch: patch,
    del: del,
    currentUser: currentUser,
    me: me,
    myListings: myListings,
    myLeads: myLeads,
    updateLead: updateLead,
    createListing: createListing,
    updateListing: updateListing,
    batchUpdateListings: batchUpdateListings,
    deleteListing: deleteListing,
    pendingListings: pendingListings,
    adminListings: adminListings,
    auditListing: auditListing,
    myPoints: myPoints,
    myLedger: myLedger,
    myGrowth: myGrowth,
    ownerLookup: ownerLookup,
    adjustPoints: adjustPoints,
    adjustPointsAll: adjustPointsAll,
    canPublish: canPublish,
    canPublishError: canPublishError,
    myInviteCodes: myInviteCodes,
    createInviteCode: createInviteCode,
    disableInviteCode: disableInviteCode,
    teamMembers: teamMembers,
    adminAccounts: adminAccounts,
    setAccountStatus: setAccountStatus,
    setAccountRole: setAccountRole,
    videoTypes: videoTypes,
    videoQuote: videoQuote,
    videoCreate: videoCreate,
    videoJob: videoJob,
    signedUrls: signedUrls,
    // 手机端出片要把图喂给 canvas：必须同源 blob（objectURL），
    // 直接 drawImage 跨域签名链接会污染画布，captureStream 直接失败。
    imageBlobUrl: objectUrlOf,
    imageError: imageError,
    uploadImage: uploadImage,
    imageFingerprint: imageFingerprint,
    count: count,
    esc: esc,
    parseJsonArray: parseJsonArray,
    fmtPrice: fmtPrice,
    yuanOf: yuanOf,
    publisherLabel: publisherLabel,
    qs: qs,
    tabs: tabs,
    shareHref: shareHref
  };
})(window);
