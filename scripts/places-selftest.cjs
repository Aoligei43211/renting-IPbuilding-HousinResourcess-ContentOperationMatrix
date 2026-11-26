// data/places.js 自测：坐标与距离是「按站排序」的唯一依据，
// 一旦坐标被人手改错、或写入脚本再次吃掉 ALIAS，搜出来的顺序就是假的。
//
// 运行：node scripts/places-selftest.cjs

var assert = require('assert');
var P = require('../data/places.js');

var pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); pass++; console.log('PASS ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + ' :: ' + e.message); }
}

ok('词表结构与别名可用', function () {
  assert.ok(P.forDistrict('重庆', '江北').stations.indexOf('观音桥') >= 0, '江北缺观音桥');
  // 别名（江北区 → 江北）以前被生成脚本吃掉过一次，这里守住
  assert.ok(P.forDistrict('重庆', '江北区').stations.length > 0, '别名映射失效');
  assert.ok(P.forDistrict('重庆', '渝北区').stations.length > 0, '渝北区别名失效');
});

ok('坐标覆盖重庆主要站点', function () {
  var tree = P.PLACES['重庆'];
  var all = [];
  Object.keys(tree).forEach(function (d) { all = all.concat(tree[d].stations || []); });
  var withGeo = all.filter(function (s) { return P.geoOf('重庆', s); });
  assert.ok(withGeo.length >= 40, '重庆只有 ' + withGeo.length + ' 个站有坐标（应 ≥ 40）');
});

ok('坐标落在重庆范围内', function () {
  ['观音桥', '解放碑', '沙坪坝', '南坪', '杨家坪'].forEach(function (n) {
    var g = P.geoOf('重庆', n);
    assert.ok(g, n + ' 没有坐标');
    assert.ok(g.lat > 29.2 && g.lat < 30.1, n + ' 纬度离谱：' + g.lat);
    assert.ok(g.lng > 106.0 && g.lng < 107.0, n + ' 经度离谱：' + g.lng);
  });
});

ok('距离算得对（观音桥 → 江北城 ≈ 3.8 公里）', function () {
  var d = P.distanceM(P.geoOf('重庆', '观音桥'), P.geoOf('重庆', '江北城'));
  assert.ok(d > 3000 && d < 4600, '算出来 ' + d + ' 米');
});

ok('远近关系单调（江北城比解放碑离观音桥近）', function () {
  var base = P.geoOf('重庆', '观音桥');
  var a = P.distanceM(base, P.geoOf('重庆', '江北城'));
  var b = P.distanceM(base, P.geoOf('重庆', '解放碑'));
  assert.ok(a < b, '江北城 ' + a + ' 应小于解放碑 ' + b);
});

ok('缺坐标时返回 null 而不是 0（0 会被当成「就在站台上」）', function () {
  assert.strictEqual(P.geoOf('重庆', '这个站不存在'), null);
  assert.strictEqual(P.distanceM(null, { lat: 29.5, lng: 106.5 }), null);
  assert.strictEqual(P.distanceM({ lat: 29.5, lng: 106.5 }, { lat: 0, lng: 0 }), null);
});

ok('距离文案', function () {
  assert.strictEqual(P.fmtDistance(60), '不到 100 米');
  assert.strictEqual(P.fmtDistance(320), '320 米');
  assert.strictEqual(P.fmtDistance(1520), '1.5 公里');
});

console.log('\n==== places 自测：' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
