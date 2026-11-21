'use strict';
// 真实房源匹配：只从「已核实字段白名单」里取数，没填的字段一律不输出、不推断。
// 这一层落实之前定的原则：房源是事实对象，字段没填就不允许陈述。

var fs = require('fs');

var ALLOWED = [
  'vertical', 'city', 'district', 'community_name', 'title',
  'price', 'price_unit', 'area', 'area_type', 'rooms',
  'floor', 'orientation', 'source_type', 'verify_code', 'status',
];

function loadCatalog(catalogPath) {
  try {
    var data = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    return Array.isArray(data) ? data : (data.listings || []);
  } catch (e) {
    return [];
  }
}

function toQuery(demand, city) {
  var f = (demand && demand.fields) || {};
  var maxPrice = 0;
  var nums = String(f.budget || '').match(/\d+(?:\.\d+)?/);
  if (nums) {
    maxPrice = Number(nums[0]) * (/万/.test(f.budget) ? 10000 : 1);
  }
  var sourceType = '';
  if (/中介/.test(f.sourceType || '')) sourceType = 'agent';
  if (/直售|直租|房东|业主/.test(f.sourceType || '')) sourceType = 'owner';

  return {
    vertical: (demand && demand.vertical) || 'rental',
    city: city || '',
    keyword: f.location || '',
    maxPrice: maxPrice,
    sourceType: sourceType,
  };
}

function sanitize(listing) {
  var out = {};
  ALLOWED.forEach(function (k) {
    var v = listing[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') out[k] = v;
  });
  return out;
}

function relevance(listing, q) {
  var s = 0;
  var hay = [listing.community_name, listing.district, listing.title].filter(Boolean).join('');
  if (q.keyword) {
    var kw = String(q.keyword).replace(/(小区|花园|片区|号线|地铁站|附近|沿线)/g, '').slice(0, 4);
    if (kw && hay.indexOf(kw) >= 0) s += 10;
  }
  if (q.maxPrice && listing.price && Number(listing.price) <= q.maxPrice) s += 6;
  if (q.sourceType && listing.source_type === q.sourceType) s += 4;
  if (q.city && listing.city === q.city) s += 2;
  return s;
}

// 返回 { items, locationMatched }：locationMatched=false 时话术不能声称"完全按位置匹配"
function match(catalog, q, limit) {
  var n = limit || 2;
  var list = (catalog || []).filter(function (l) {
    if (l.status && l.status !== 'published') return false;
    if (q.vertical && l.vertical && l.vertical !== q.vertical) return false;
    if (q.city && l.city && l.city !== q.city) return false;
    if (q.sourceType && l.source_type && l.source_type !== q.sourceType) return false;
    if (q.maxPrice && l.price && Number(l.price) > q.maxPrice * 1.2) return false;
    return true;
  });

  list.sort(function (a, b) { return relevance(b, q) - relevance(a, q); });

  var picked = list.slice(0, n);
  var locationMatched = !q.keyword || picked.some(function (l) { return relevance(l, q) >= 10; });
  return {
    items: picked.map(sanitize),
    locationMatched: locationMatched,
    total: list.length,
  };
}

module.exports = {
  loadCatalog: loadCatalog,
  toQuery: toQuery,
  match: match,
  ALLOWED: ALLOWED,
};
