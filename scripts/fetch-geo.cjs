// 抓取站点 / 片区真实坐标（OpenStreetMap Overpass，公开数据，无需 key）
//
// 用途：H5「搜地铁站按距离排序」需要站点坐标。手写坐标等于编数据，
// 所以这里现取现落盘，结果固化到 data/places.js 的 GEO 段。
//
// 运行：
//   node scripts/fetch-geo.cjs          抓取并缓存到 data/geo-cache.json（打印覆盖情况）
//   node scripts/fetch-geo.cjs --write  抓取并改写 data/places.js 的 GEO 段
//
// 说明：
//   - 公共 Overpass 实例经常 502（工位满），所以有 bbox 小查询 + 最多 10 次重试；
//   - 抓到的原始点先落 data/geo-cache.json，重跑先用缓存，避免重复打人家服务器；
//   - 只保留 places.js 词表里出现过的名字，不把 447 个站全打进 hd-core.js。

var fs = require('fs');
var path = require('path');
var https = require('https');

var ROOT = path.join(__dirname, '..');
var CACHE = path.join(ROOT, 'data', 'geo-cache.json');
var PLACES = require(path.join(ROOT, 'data', 'places.js'));

// 城市 → bbox（south,west,north,east）；重庆放宽到主城都市圈，够覆盖词表
var CITIES = [
  { q: '重庆', key: '重庆', bbox: '29.10,105.80,30.20,107.20' },
  { q: '北京', key: '北京', bbox: '39.60,115.90,40.30,117.00' },
  { q: '上海', key: '上海', bbox: '30.90,121.10,31.60,121.90' },
  { q: '深圳', key: '深圳', bbox: '22.40,113.70,22.90,114.40' },
  { q: '成都', key: '成都', bbox: '30.40,103.70,31.00,104.40' },
  { q: '杭州', key: '杭州', bbox: '30.00,119.90,30.60,120.50' }
];

function overpass(ql) {
  var body = 'data=' + encodeURIComponent(ql);
  return new Promise(function (resolve, reject) {
    var req = https.request({
      host: 'overpass-api.de',
      path: '/api/interpreter',
      method: 'POST',
      headers: {
        'User-Agent': 'hedong-find-home/1.0 (station geo cache; one-off build step)',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body)
      }
    }, function (res) {
      var buf = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { buf += c; });
      res.on('end', function () {
        if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
        try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(90000, function () { req.destroy(new Error('timeout')); });
    req.write(body);
    req.end();
  });
}

function attempt(tries) {
  var n = 0;
  function once() {
    n++;
    return overpass(tries.ql).catch(function (e) {
      if (n >= tries.max) throw e;
      process.stdout.write('(' + e.message + ' 重试' + n + ') ');
      return new Promise(function (r) { setTimeout(r, 4000); }).then(once);
    });
  }
  return once();
}

function normName(s) {
  return String(s || '')
    .replace(/[\(（].*?[\)）]/g, '')
    .replace(/(地铁|轻轨|轨道|轨道交通)?站$/, '')
    .replace(/\s+/g, '')
    .trim();
}

function stationQuery(bbox) {
  return '[out:json][timeout:120];(' +
    'node["railway"="station"](' + bbox + ');' +
    'node["station"="subway"](' + bbox + ');' +
    'node["public_transport"="station"]["subway"="yes"](' + bbox + ');' +
    'node["subway"="yes"](' + bbox + ');' +
    ');out body;';
}

function placeQuery(bbox) {
  return '[out:json][timeout:120];' +
    'node["place"~"suburb|quarter|neighbourhood|city_district"](' + bbox + ');out body;';
}

function readCache() {
  try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch (e) { return {}; }
}

function main() {
  var want = {};
  CITIES.forEach(function (c) {
    var tree = PLACES.PLACES[c.key] || {};
    want[c.key] = {};
    Object.keys(tree).forEach(function (d) {
      (tree[d].stations || []).forEach(function (s) {
        var k = normName(s);
        want[c.key][k] = want[c.key][k] || {};
        want[c.key][k].station = true;
      });
      (tree[d].places || []).forEach(function (p) {
        var k = normName(p);
        want[c.key][k] = want[c.key][k] || {};
        want[c.key][k].place = true;
      });
    });
    // 2026-11-27：站点词表搬到 LINES（线路 → 站），这里一并纳入。
    // 只认「线路上的站」，别把片区名当站去抓，否则会拿商场的点算距离。
    ((PLACES.LINES && PLACES.LINES[c.key]) || []).forEach(function (line) {
      (line.stations || []).forEach(function (s) {
        var k = normName(s);
        want[c.key][k] = want[c.key][k] || {};
        want[c.key][k].station = true;
      });
    });
  });

  var cache = readCache();
  var GEO = {};
  Object.keys(want).forEach(function (city) {
    Object.keys(want[city]).forEach(function (name) {
      var g = cache[city + '|' + name];
      if (g) GEO[city + '|' + name] = g;
    });
  });

  var only = null;
  process.argv.forEach(function (a) {
    if (a.indexOf('--only=') === 0) only = a.slice(7).split(',').map(function (x) { return x.trim(); });
  });

  var seq = Promise.resolve();
  var offline = process.argv.indexOf('--offline') > -1;   // 只把已有缓存写进 places.js，不联网
  CITIES.forEach(function (c) {
    if (offline) return;
    if (only && only.indexOf(c.q) < 0 && only.indexOf(c.key) < 0) return;
    [['station', stationQuery], ['place', placeQuery]].forEach(function (pair) {
      var kind = pair[0];
      seq = seq.then(function () {
        console.log('fetching', c.q, kind);
        return attempt({ ql: pair[1](c.bbox), max: 4 }).then(function (data) {
          var els = (data.elements || []).filter(function (e) { return e.lat && e.lon; });
          var byName = {};
          els.forEach(function (e) {
            var name = normName(e.tags['name:zh'] || e.tags.name || '');
            if (!name) return;
            var isStation = e.tags.station === 'subway' || e.tags.railway === 'station' ||
              e.tags.public_transport === 'station';
            if (!byName[name] || (isStation && !byName[name].isStation)) {
              byName[name] = { lat: Number(e.lat.toFixed(6)), lng: Number(e.lon.toFixed(6)), isStation: isStation };
            }
          });
          var hit = 0;
          Object.keys(want[c.key] || {}).forEach(function (name) {
            var w = want[c.key][name];
            if (kind === 'station' ? !w.station : !w.place) return;
            var g = byName[name];
            if (!g) return;
            if (GEO[c.key + '|' + name]) return;
            GEO[c.key + '|' + name] = [g.lat, g.lng];
            hit++;
          });
          console.log('  ' + c.key + '/' + kind + '：点 ' + els.length + '，补上 ' + hit);
          fs.writeFileSync(CACHE, JSON.stringify(GEO, null, 1), 'utf8');
        }).catch(function (e) {
          console.log('  放弃 ' + c.q + '/' + kind + '：' + e.message);
        });
      });
    });
  });

  seq.then(function () {
    fs.writeFileSync(CACHE, JSON.stringify(GEO, null, 1), 'utf8');

    var missing = [];
    CITIES.forEach(function (c) {
      Object.keys(want[c.key] || {}).forEach(function (n) {
        if (!GEO[c.key + '|' + n]) missing.push(c.key + '|' + n);
      });
    });
    console.log('\n共 ' + Object.keys(GEO).length + ' 条坐标；缺 ' + missing.length + ' 条');
    if (missing.length) console.log('缺：' + missing.join(', '));

    if (process.argv.indexOf('--write') > -1) {
      writeGeo(GEO);
      console.log('已写入 data/places.js 的 GEO 段');
    } else {
      console.log('加 --write 落盘到 places.js');
    }
  }).catch(function (e) {
    console.error('失败：', e.message);
    process.exit(1);
  });
}

function writeGeo(GEO) {
  var file = path.join(ROOT, 'data', 'places.js');
  var src = fs.readFileSync(file, 'utf8');
  var keys = Object.keys(GEO).sort();
  var body = keys.map(function (k) {
    return "  '" + k + "': [" + GEO[k][0] + ', ' + GEO[k][1] + ']';
  }).join(',\n');
  var block = '// >>> GEO-START（脚本生成，勿手改）\nvar GEO = {\n' + body +
    '\n};\n// <<< GEO-END';

  // 用显式边界标记替换：早先按「下一个 };」找结尾，结果把后面的 ALIAS 整段吃掉了。
  var START = '// >>> GEO-START（脚本生成，勿手改）';
  var END = '// <<< GEO-END';
  var i = src.indexOf(START);
  var j = src.indexOf(END);
  if (i >= 0 && j > i) {
    src = src.slice(0, i) + block + src.slice(j + END.length);
  } else if (src.indexOf('var GEO = {};') >= 0) {
    src = src.replace('var GEO = {};', block);
  } else {
    throw new Error('places.js 里找不到 GEO 段，先手工加一行 var GEO = {};');
  }
  fs.writeFileSync(file, src, 'utf8');
}

main();
