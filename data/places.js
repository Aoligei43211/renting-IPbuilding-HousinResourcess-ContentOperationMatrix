// 找房筛选用：地铁 / 轻轨站名 + 片区地名
//
// 为什么单独一份：
//   房源表里只有 district（行政区）和 community_name，没有站点字段。
//   筛选「地铁口」实际上是按「站名 / 地名」去匹配小区名、标题、描述、配套，
//   所以这里只需要一份可点选的词表，不需要坐标、不需要地图 key、不联网。
//
// 取数原则：
//   1) 只用公开的站名与片区名，不涉及任何房源或个人信息；
//   2) 重庆做到「区 → 站 / 地名」两级（主战场），其他城市给常用片区，
//      前端始终保留手动输入，词表不全也不会把用户卡死；
//   3) 只增不改语义：新增城市不影响既有筛选结果。

var PLACES = {
  重庆: {
    渝中: {
      stations: ['小什字', '较场口', '大坪', '两路口', '牛角沱', '曾家岩', '石油路', '袁家岗', '鹅岭'],
      places: ['解放碑', '洪崖洞', '大坪', '上清寺', '两路口', '化龙桥', '菜园坝', '朝天门', '大溪沟']
    },
    江北: {
      stations: ['观音桥', '江北城', '五里店', '华新街', '红土地', '大石坝', '石马河', '鲤鱼池'],
      places: ['观音桥', '江北嘴', '五里店', '华新街', '石马河', '大石坝', '北滨路', '寸滩']
    },
    南岸: {
      stations: ['南坪', '工贸', '铜元局', '上新街', '刘家坪', '茶园', '四公里'],
      places: ['南坪', '弹子石', '茶园', '上新街', '学府大道', '南滨路', '海棠溪', '二塘']
    },
    沙坪坝: {
      stations: ['沙坪坝', '磁器口', '大学城', '微电园', '陈家桥', '石井坡'],
      places: ['三峡广场', '磁器口', '大学城', '西永', '双碑', '凤天路', '天星桥']
    },
    九龙坡: {
      stations: ['杨家坪', '石桥铺', '谢家湾', '动物园', '大堰村', '华岩'],
      places: ['杨家坪', '石桥铺', '谢家湾', '二郎', '华岩', '黄桷坪', '巴国城', '科园']
    },
    渝北: {
      stations: ['加州', '郑家院子', '冉家坝', '龙头寺', '鸳鸯', '人和', '回兴', '碧津'],
      places: ['冉家坝', '龙头寺', '鸳鸯', '人和', '照母山', '龙溪', '回兴', '两路']
    },
    巴南: {
      stations: ['鱼洞', '大江', '学堂湾', '花溪'],
      places: ['龙洲湾', '鱼洞', '李家沱', '界石', '花溪', '南彭']
    },
    两江新区: {
      stations: ['礼嘉', '悦来', '蔡家', '光电园', '康庄', '民心佳园'],
      places: ['礼嘉', '悦来', '蔡家', '光电园', '龙兴', '水土', '中央公园', '照母山']
    }
  },
  北京: {
    朝阳: {
      stations: ['国贸', '大望路', '望京', '十里堡', '太阳宫', '双井', '劲松'],
      places: ['国贸', '望京', '三里屯', '朝青', '双井', '太阳宫', '东坝']
    },
    海淀: {
      stations: ['中关村', '五道口', '西二旗', '知春路', '苏州街', '上地'],
      places: ['中关村', '五道口', '上地', '万柳', '学院路', '西二旗']
    },
    通州: {
      stations: ['通州北苑', '果园', '九棵树', '梨园', '北关'],
      places: ['果园', '梨园', '九棵树', '运河核心区', '马驹桥']
    }
  },
  上海: {
    浦东: {
      stations: ['陆家嘴', '世纪大道', '张江高科', '龙阳路', '金桥'],
      places: ['陆家嘴', '世纪公园', '张江', '金桥', '三林', '康桥']
    },
    徐汇: {
      stations: ['徐家汇', '漕河泾', '上海南站', '衡山路'],
      places: ['徐家汇', '漕河泾', '田林', '滨江', '衡山路']
    }
  },
  深圳: {
    南山: {
      stations: ['科技园', '深大', '后海', '前海湾', '世界之窗'],
      places: ['科技园', '后海', '前海', '蛇口', '南头']
    },
    福田: {
      stations: ['福田', '会展中心', '车公庙', '购物公园', '上梅林'],
      places: ['福田中心区', '车公庙', '梅林', '香蜜湖', '皇岗']
    }
  },
  成都: {
    武侯: {
      stations: ['桐梓林', '倪家桥', '省体育馆', '高升桥', '火车南站'],
      places: ['桐梓林', '玉林', '双楠', '簇桥', '火车南站']
    },
    高新: {
      stations: ['天府三街', '天府五街', '世纪城', '金融城', '孵化园'],
      places: ['金融城', '大源', '中和', '世纪城', '软件园']
    }
  },
  杭州: {
    西湖: {
      stations: ['龙翔桥', '凤起路', '武林门', '文三路', '古翠路'],
      places: ['武林', '黄龙', '文三', '西溪', '之江']
    },
    滨江: {
      stations: ['滨和路', '江陵路', '长河', '西兴'],
      places: ['滨江区政府', '长河', '西兴', '白马湖']
    }
  }
};

var ALIAS = {
  河东: '天津',
  两江: '重庆',
  渝北区: '渝北',
  渝中区: '渝中',
  江北区: '江北',
  南岸区: '南岸',
  沙坪坝区: '沙坪坝',
  九龙坡区: '九龙坡',
  巴南区: '巴南'
};

function norm(v) {
  var s = String(v == null ? '' : v).trim();
  return ALIAS[s] || s;
}

// 返回 { stations: [], places: [] }；城市或区没收录时回空数组（前端退化为手动输入）
function forDistrict(city, district) {
  var c = PLACES[norm(city)] || null;
  if (!c) return { stations: [], places: [] };
  var d = c[norm(district)] || null;
  if (!d) return { stations: [], places: [] };
  return { stations: (d.stations || []).slice(), places: (d.places || []).slice() };
}

function stationList(city, district) { return forDistrict(city, district).stations; }
function placeList(city, district) { return forDistrict(city, district).places; }

function cities() { return Object.keys(PLACES); }

// 全部站名（跨区分组时用，比如「不限区域」也要能点站）
function allStations(city) {
  var c = PLACES[norm(city)] || {};
  var out = [];
  Object.keys(c).forEach(function (k) {
    (c[k].stations || []).forEach(function (s) { if (out.indexOf(s) < 0) out.push(s); });
  });
  return out;
}

function allPlaces(city) {
  var c = PLACES[norm(city)] || {};
  var out = [];
  Object.keys(c).forEach(function (k) {
    (c[k].places || []).forEach(function (s) { if (out.indexOf(s) < 0) out.push(s); });
  });
  return out;
}

module.exports = {
  PLACES: PLACES,
  forDistrict: forDistrict,
  stationList: stationList,
  placeList: placeList,
  allStations: allStations,
  allPlaces: allPlaces,
  cities: cities
};
