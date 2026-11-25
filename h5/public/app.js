/* 河栋 H5 · 数据层（浏览器版）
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
  var DB = String(C.endpoint || '').replace(/\/+$/, '') + '/.cloud/database/rest/';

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

  function headers(extra) {
    var h = { 'x-wb-webapp-access-key': C.publishableKey, 'Accept': 'application/json' };
    if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    return h;
  }

  function request(pathname, opts) {
    var o = opts || {};
    return fetch(DB + pathname, {
      method: o.method || 'GET',
      headers: headers(o.headers),
      body: o.body ? JSON.stringify(o.body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) {
          var msg = (j && (j.message || j.error_description || j.error)) || ('请求失败 ' + r.status);
          throw new Error(msg);
        }
        return j;
      });
    });
  }

  function q(params) {
    return Object.keys(params).filter(function (k) { return params[k] !== '' && params[k] != null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); })
      .join('&');
  }

  var SHARED_ROOMS = ['主卧独卫', '次卧', '厅卧'];

  // 与 utils/listings.js:listListings 同口径：只出「在架 + 已核验」，
  // 合租/整租、价格、关键词在客户端过滤（价格单位不统一，服务端比不了）。
  function listListings(query) {
    var p = query || {};
    var base = q({
      select: PUBLIC_COLUMNS,
      status: 'eq.published',
      'audit_status': 'eq.approved',
      vertical: p.vertical ? 'eq.' + p.vertical : '',
      city: p.city ? 'eq.' + p.city : '',
      district: p.district ? 'eq.' + p.district : '',
      'source_type': p.sourceType ? 'eq.' + p.sourceType : '',
      order: 'created_at.desc',
      limit: '100'
    });
    return request('listings?' + base).then(function (rows) {
      var list = rows || [];
      if (p.rentType === '合租' || p.rentType === '整租') {
        list = list.filter(function (l) {
          var isShared = SHARED_ROOMS.indexOf(l.rooms) >= 0;
          return p.rentType === '合租' ? isShared : !isShared;
        });
      }
      if (p.rooms) list = list.filter(function (l) { return l.rooms === p.rooms; });
      var maxPrice = Number(p.maxPrice);
      if (maxPrice > 0) {
        list = list.filter(function (l) {
          var v = Number(l.price);
          if (!isFinite(v)) return false;
          var yuan = /万/.test(l.price_unit || '') ? v * 10000 : v;
          return yuan <= maxPrice;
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
      : { score: 0, level: 'C', hits: [], risks: [] };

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

  function tabs(active) {
    var items = [
      { key: 'find', href: './index.html', ico: '🏠', name: '找房' },
      { key: 'studio', href: './studio.html', ico: '✍️', name: '文案' }
    ];
    var html = items.map(function (it) {
      return '<a href="' + it.href + '" class="' + (it.key === active ? 'on' : '') + '">' +
        '<span class="ico">' + it.ico + '</span><span>' + it.name + '</span></a>';
    }).join('');
    var el = document.createElement('nav');
    el.className = 'tabbar';
    el.innerHTML = html;
    document.body.appendChild(el);
  }

  global.HDApi = {
    config: C,
    listListings: listListings,
    getListing: getListing,
    listCommunities: listCommunities,
    submitLead: submitLead,
    esc: esc,
    parseJsonArray: parseJsonArray,
    fmtPrice: fmtPrice,
    yuanOf: yuanOf,
    publisherLabel: publisherLabel,
    qs: qs,
    tabs: tabs
  };
})(window);
