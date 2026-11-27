// 城市实体 —— 本地垂直赛道的"语境"锚点
// 合规说明：坐标仅为公开城市中心近似值（GCJ-02），用于地图初始视野。
// 房源精确位置由发布者通过 wx.chooseLocation 主动选择，属于其主动公开的房源经营信息；
// 用户当前定位只用于本地地图中心，不上传、不存储、不用于画像。
// 底图使用微信小程序原生 map 组件（腾讯地图，GCJ-02），不引入任何境外地图源，不内嵌任何地图 key。

const CITIES = [
  { key: 'beijing', name: '北京', lat: 39.9042, lng: 116.4074, districts: ['朝阳', '海淀', '东城', '西城', '丰台', '通州', '昌平', '大兴', '顺义', '石景山'] },
  { key: 'shanghai', name: '上海', lat: 31.2304, lng: 121.4737, districts: ['浦东', '徐汇', '静安', '黄浦', '长宁', '普陀', '闵行', '杨浦', '宝山', '松江'] },
  { key: 'guangzhou', name: '广州', lat: 23.1291, lng: 113.2644, districts: ['天河', '越秀', '海珠', '荔湾', '白云', '番禺', '黄埔', '增城', '花都', '南沙'] },
  { key: 'shenzhen', name: '深圳', lat: 22.5431, lng: 114.0579, districts: ['南山', '福田', '罗湖', '宝安', '龙岗', '龙华', '坪山', '光明', '盐田', '大鹏'] },
  { key: 'hangzhou', name: '杭州', lat: 30.2741, lng: 120.1551, districts: ['西湖', '拱墅', '上城', '滨江', '余杭', '萧山', '钱塘', '临平', '富阳'] },
  { key: 'chengdu', name: '成都', lat: 30.5728, lng: 104.0668, districts: ['锦江', '青羊', '武侯', '高新', '成华', '金牛', '天府新区', '双流', '龙泉驿'] },
  { key: 'chongqing', name: '重庆', lat: 29.5630, lng: 106.5516, districts: ['渝中', '两江新区', '沙坪坝', '九龙坡', '南岸', '大渡口', '北碚', '巴南', '重庆高新区'] },
  { key: 'wuhan', name: '武汉', lat: 30.5928, lng: 114.3055, districts: ['武昌', '江汉', '江岸', '洪山', '汉阳', '光谷', '东西湖', '青山'] },
  { key: 'xian', name: '西安', lat: 34.3416, lng: 108.9398, districts: ['雁塔', '碑林', '新城', '莲湖', '未央', '高新', '曲江', '灞桥'] },
  { key: 'nanjing', name: '南京', lat: 32.0603, lng: 118.7969, districts: ['鼓楼', '玄武', '建邺', '秦淮', '江宁', '浦口', '栖霞', '雨花台'] },
  { key: 'suzhou', name: '苏州', lat: 31.2989, lng: 120.5853, districts: ['姑苏', '园区', '新区', '吴中', '相城', '昆山', '常熟', '吴江'] },
  { key: 'changsha', name: '长沙', lat: 28.2282, lng: 112.9388, districts: ['岳麓', '芙蓉', '天心', '开福', '雨花', '望城', '长沙县'] },
  { key: 'zhengzhou', name: '郑州', lat: 34.7466, lng: 113.6254, districts: ['金水', '二七', '中原', '管城', '郑东新区', '高新', '惠济'] },
  { key: 'tianjin', name: '天津', lat: 39.3434, lng: 117.3616, districts: ['和平', '河西', '南开', '河东', '河北', '滨海新区', '西青'] },
  { key: 'qingdao', name: '青岛', lat: 36.0671, lng: 120.3826, districts: ['市南', '市北', '崂山', '李沧', '黄岛', '城阳', '即墨'] },
  { key: 'hefei', name: '合肥', lat: 31.8206, lng: 117.2272, districts: ['蜀山', '包河', '庐阳', '瑶海', '政务', '滨湖', '高新'] },
];

const DEFAULT_CITY = 'beijing';

function listCities() {
  return CITIES.map(function (c) { return { key: c.key, name: c.name }; });
}

function getCity(key) {
  return CITIES.find(function (c) { return c.key === key || c.name === key; }) || CITIES[0];
}

function getCenter(key) {
  var c = getCity(key);
  return { latitude: c.lat, longitude: c.lng };
}

function getDistricts(key) {
  return getCity(key).districts.slice();
}

module.exports = {
  CITIES: CITIES,
  DEFAULT_CITY: DEFAULT_CITY,
  listCities: listCities,
  getCity: getCity,
  getCenter: getCenter,
  getDistricts: getDistricts,
};
