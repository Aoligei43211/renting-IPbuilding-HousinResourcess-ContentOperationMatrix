// data/places.js 自测：线路 / 区 / 地名是首页筛选的唯一词表，
// 坐标是「按站排序」的唯一依据。词表被写坏或坐标被手改，筛选结果就是假的。
//
// 运行：node scripts/places-selftest.cjs

var assert = require('assert');
var P = require('../data/places.js');

var pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); pass++; console.log('PASS ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + ' :: ' + e.message); }
}

ok('重庆 9 个区，且地名去掉了「街道」二字', function () {
  var ds = P.districtsOf('重庆');
  assert.deepStrictEqual(ds, ['渝中', '两江新区', '沙坪坝', '九龙坡', '南岸', '大渡口', '北碚', '巴南', '重庆高新区']);
  var all = P.allPlaces('重庆');
  var badSuffix = all.filter(function (n) { return /街道$/.test(n); });
  assert.strictEqual(badSuffix.length, 0, '还有带「街道」的地名：' + badSuffix.slice(0, 5).join(','));
  assert.ok(P.placesOf('重庆', '渝中').indexOf('解放碑') >= 0, '渝中缺解放碑');
  assert.ok(P.placesOf('重庆', '渝中').indexOf('七星岗') >= 0, '渝中缺七星岗（街道去后缀）');
});

ok('点区才展开：没选区域时没有二级地名', function () {
  assert.strictEqual(P.placesOf('重庆', '').length, 0);
  assert.ok(P.placesOf('重庆', '两江新区').length >= 20);
});

ok('两江新区要连历史区名一起查', function () {
  var vs = P.districtValues('两江新区');
  assert.ok(vs.indexOf('江北') >= 0 && vs.indexOf('渝北') >= 0, '别名组缺江北/渝北：' + vs.join(','));
  // 「江北区」这种带区字的写法也要归到两江新区
  assert.ok(P.placesOf('重庆', '江北区').length > 0, '江北区 别名失效');
});

ok('14 条线路，站数与官方口径一致', function () {
  var lines = P.linesOf('重庆');
  assert.strictEqual(lines.length, 14);
  var byName = {};
  lines.forEach(function (l) { byName[l.name] = l.stations.length; });
  assert.strictEqual(byName['1号线'], 25);
  assert.strictEqual(byName['3号线'], 45, '3 号线应为主线 39 + 空港支线 7 - 碧津重复 1');
  assert.strictEqual(byName['6号线'], 31, '6 号线应为主线 28 + 东站段 4 - 刘家坪重复 1');
  assert.strictEqual(byName['环线'], 33);
});

ok('点线路才展开：没选线路时没有二级站点', function () {
  assert.deepStrictEqual(P.stationsOfLine('重庆', ''), []);
  assert.ok(P.stationsOfLine('重庆', '3号线').indexOf('观音桥') >= 0);
  assert.ok(P.stationsOfLine('重庆', '1号线').indexOf('杨公桥') >= 0, '1 号线站名应为杨公桥（不是杨家桥）');
});

ok('全部线路站点都有坐标（否则按距离排序会漏站）', function () {
  var miss = [];
  P.linesOf('重庆').forEach(function (l) {
    l.stations.forEach(function (s) { if (!P.geoOf('重庆', s)) miss.push(l.name + ':' + s); });
  });
  assert.strictEqual(miss.length, 0, '缺坐标：' + miss.join(','));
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
