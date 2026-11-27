// 每方向 100 条选题（人物 IP 的「拍什么」清单）
//
// 与 data/ip-framework.js 的分工：
//   ip-framework.js  → 方法论（6 大方向、8 大钩子、6 大模型、5 组垂直选题、90 天节奏）
//   ip-topics.js     → 素材（每个方向 3 个「重庆本地母题」+ 7 个「通用户型母题」，各 × 10 个主角 = 100 条）
// 不重复定义方向/模型/钩子，一律从 framework 取，避免两套口径漂移。
//
// 组合规则：事件（themes）× 主角（axes），确定性展开，不随机 —— 同一方向每次都是同样 100 条，
// 方便排期，也避免「昨天刷到过今天又刷到」。
//
// 2026-11-27 调整：每个方向前 30 条换成带重庆板块 / 地铁站 / 价格带的本地题。
// 行业通用题拍不出私信，租房号的转化来自「这个片区多少钱」；本地题排在前面，先拍先见效。

const fw = require('./ip-framework.js');

// 方向 → 推荐的结构模型（2026-11-27 起一一对应，模型五/六分别给尬段子、递温度）
const DIR_MODEL = {
  story: 'story',
  process: 'process',
  product: 'product',
  knowledge: 'knowledge',
  fun: 'fun',
  warmth: 'warmth',
};

// 方向 → 适配的爆款钩子（按顺序轮换分配给 100 条，避免整个方向都用同一种钩子）
const DIR_BOOM = {
  story: ['crowd', 'nostalgia', 'contrast'],
  process: ['contrast', 'curiosity', 'worst'],
  product: ['top', 'contrast', 'hormone'],
  knowledge: ['cost', 'worst', 'curiosity'],
  fun: ['hormone', 'top', 'worst'],
  warmth: ['crowd', 'nostalgia', 'hormone'],
};

// ============ 重庆本地母题（3 条 × 10 主角 = 每方向 30 条本地题）============
// 只用真实板块 / 地铁站 / 线路，价格写成问句不写成承诺；不点具体小区名，避免变成房源广告。
const LOCAL_THEMES = {
  story: [
    '观音桥那套老房，房东留着一张 1998 年的水电单',
    '在光电园上班的姑娘，最后把家安在了蔡家',
    '照母山带看第 11 套，客户在阳台站了很久',
  ],
  process: [
    '从红旗河沟到鱼洞，一天跑了 6 个小区',
    '帮客户在礼嘉谈价，来回改了 5 版',
    '两江新区这套房，我拍了 200 张照片才敢上架',
  ],
  product: [
    '1500 在两江新区能租到什么',
    '光电园步行 15 分钟，这套房贵在哪',
    '大学城这套合租，我为什么劝你别急着签',
  ],
  knowledge: [
    '在重庆租房，先搞懂环线和 3 号线的差别',
    '江北和渝北合并后，租房该看哪几个片区',
    '重庆的「一室一厅」和「单配」差在哪',
  ],
  fun: [
    '带客户爬完十八梯的坡，他说再考虑一下',
    '重庆的坡，是租房的第一道门槛',
    '看房第一句「有电梯吗」，我的回答让他沉默了',
  ],
  warmth: [
    '退租那天，嬢嬢塞给我一袋涪陵榨菜',
    '解放碑加班到十点的姑娘，每次都给我带一杯咖啡',
    '房东说「你这个娃儿实在」，房租三年没涨',
  ],
};

// ============ 通用母题（7 条 × 10 主角 = 每方向 70 条）============
const THEMES = {
  story: {
    themes: [
      '入行第一单，客户是个刚毕业的姑娘',
      '带看第 37 套才签下的那一单',
      '客户把我拉黑三年，又回来找我',
      '跑完 200 个小区才敢开口报价',
      '房东阿姨交钥匙时说的那句话',
      '那个说「随便看看」的人租了三年',
      '我自己租房被坑的那一次',
    ],
    axes: [
      '一个预算 1500 的应届生',
      '一对刚领证的小夫妻',
      '一位带娃的单亲妈妈',
      '一个返乡回渝的年轻人',
      '一位外派来渝的白领',
      '一对陪读的退休老人',
      '一个创业失败的老板',
      '一位要分居的太太',
      '一户刚拆迁的人家',
      '一个留学回来的姑娘',
    ],
  },
  process: {
    themes: [
      '从接到电话到交房，我跑了 11 趟',
      '一套房拍完照到上架，改了几版文案',
      '带看前我先替客户查了这三件事',
      '房东临时涨价，我在中间谈了两小时',
      '交付那天，我把每个插座都试了一遍',
      '凌晨处理漏水，从报修到关阀',
      '退租验房，我拍了一百多张照片',
    ],
    axes: [
      '遇到一个特别较真的客户',
      '遇到一个完全不懂行的房东',
      '遇到一套问题很多的房子',
      '赶上下雨天看房',
      '赶在开学前一周',
      '碰上隔壁在装修',
      '碰上物业不配合',
      '客户临时改预算',
      '房号写错了一层',
      '钥匙只剩一把',
    ],
  },
  product: {
    themes: [
      '这套房只适合一种人',
      '同样预算，为什么我推荐你看这一套',
      '我把这套房的缺点先说了',
      '这套房最大的卖点不在房子里',
      '它贵的那两百块，花在哪了',
      '这套房不好卖，但我还是接了',
      '一套房三种租法，差价在哪',
    ],
    axes: [
      '在光电园上班的单身女生',
      '要在家办公的自由职业者',
      '养两只猫的情侣',
      '每天开车通勤的家庭',
      '要接父母来住的中年人',
      '准备考研的学生',
      '经常出差的销售',
      '刚生完孩子的小两口',
      '在附近开店的小老板',
      '周末才回重庆的人',
    ],
  },
  knowledge: {
    themes: [
      '看房时把这几个插座都插一遍',
      '合同里这几行字，签之前逐字读',
      '怎么判断一个二房东靠不靠谱',
      '水电费怎么算才不会被坑',
      '押金能不能退，看这三条',
      '同一个小区，为什么价格差 800',
      '租房前先查这一件事，能省几千',
    ],
    axes: [
      '第一次租房的人',
      '刚来重庆的外地人',
      '预算 2000 以内的',
      '要合租的年轻人',
      '带孩子的家庭',
      '要短租三个月的人',
      '准备买首套房的人',
      '要转租的人',
      '刚毕业的学生',
      '给父母租房的人',
    ],
  },
  fun: {
    themes: [
      '客户说「随便看看」，然后看了三小时',
      '带看时最怕听到的一句话',
      '房东的装修审美，我实在夸不出口',
      '租房版的「你以为 vs 实际」',
      '中介的嘴，骗人的鬼（自嘲版）',
      '看房时遇到的奇葩室友',
      '我用重庆话给客户讲户型',
    ],
    axes: [
      '碰上一个大爷',
      '碰上一个特别热情的中介',
      '碰上一个社恐客户',
      '碰上一对吵架的情侣',
      '碰上一个带狗看房的',
      '碰上一个全程不说话的',
      '碰上一个砍价砍到脚脖子的',
      '碰上一个要试住一晚的',
      '碰上一个先问 WiFi 密码的',
      '碰上一个带卷尺来的',
    ],
  },
  warmth: {
    themes: [
      '同事替我顶了一个投诉',
      '我妈第一次来我租的房子',
      '客户结婚，请我去喝喜酒',
      '房东把租金退了一半，因为这事',
      '搬走那天，室友给我留了张纸条',
      '我帮一个客户垫了押金',
      '那对情侣分手后，房子我一个人收的',
    ],
    axes: [
      '一个刚失恋的姑娘',
      '一对异地恋情侣',
      '一个独自带娃的父亲',
      '一对刚退休的父母',
      '一个刚失去老伴的老人',
      '一对合租三年的室友',
      '一个总加班的程序员',
      '一个在外地打工的母亲',
      '一对准备结婚的年轻人',
      '一个不会用手机的爷爷',
    ],
  },
};

function listDirections() {
  return fw.CONTENT_DIRECTIONS.map(function (d) {
    return {
      key: d.key,
      name: d.name,
      purpose: d.purpose,
      subtypes: d.subtypes,
      count: 100,
    };
  });
}

function getDirection(key) {
  for (var i = 0; i < fw.CONTENT_DIRECTIONS.length; i++) {
    if (fw.CONTENT_DIRECTIONS[i].key === key) return fw.CONTENT_DIRECTIONS[i];
  }
  return null;
}

// 3 条本地母题在前 + 7 条通用母题 = 10 母题 × 10 主角 = 100 条。
// title 用「事件｜主角」，界面上分行展示。
function themesOf(dirKey) {
  var local = (LOCAL_THEMES[dirKey] || []).map(function (t) {
    return { text: t, local: true };
  });
  var cfg = THEMES[dirKey];
  var common = ((cfg && cfg.themes) || []).map(function (t) {
    return { text: t, local: false };
  });
  return local.concat(common);
}

function topicsOf(dirKey) {
  var d = getDirection(dirKey);
  var cfg = THEMES[dirKey];
  if (!d || !cfg) return [];
  var booms = DIR_BOOM[dirKey] || ['cost'];
  var themes = themesOf(dirKey);
  var out = [];
  for (var t = 0; t < themes.length; t++) {
    for (var a = 0; a < cfg.axes.length; a++) {
      out.push({
        id: dirKey + '-' + (t + 1) + '-' + (a + 1),
        dir: dirKey,
        dirName: d.name,
        model: DIR_MODEL[dirKey],
        boom: booms[a % booms.length],
        title: themes[t].text + '｜' + cfg.axes[a],
        theme: themes[t].text,
        axis: cfg.axes[a],
        local: themes[t].local,
      });
    }
  }
  return out;
}

function getBoom(key) {
  for (var i = 0; i < fw.HOOKS.length; i++) {
    if (fw.HOOKS[i].key === key) return fw.HOOKS[i];
  }
  return null;
}

function getModel(key) {
  var k = DIR_MODEL[key] || key;
  for (var i = 0; i < fw.MODELS.length; i++) {
    if (fw.MODELS[i].key === k) return fw.MODELS[i];
  }
  return null;
}

function getTopicSet(key) {
  for (var i = 0; i < fw.TOPIC_BANK.length; i++) {
    if (fw.TOPIC_BANK[i].key === key) return fw.TOPIC_BANK[i];
  }
  return null;
}

// 选题 → 一段可直接喂给文案引擎的口径说明
function briefOf(topic) {
  if (!topic) return '';
  var m = getModel(topic.model);
  var b = getBoom(topic.boom);
  return [
    topic.title,
    m ? '结构：' + m.name + '（' + m.structure + '）' : '',
    b ? '钩子：' + b.name + ' —— ' + b.essence : '',
  ].filter(Boolean).join('\n');
}

// ============ 周排期：把 100 条按「哪天发哪类」摊成 4 周 ============
// 节奏比数量重要。固定周结构后，选题库不再是「躺着的 100 条」，而是「这周该发什么」。
function planOf(dirKey, weeks) {
  var n = Math.max(1, Math.min(8, Number(weeks) || 4));
  var rhythm = fw.WEEK_RHYTHM || [];
  var pool = topicsOf(dirKey).filter(function (t) { return t.local; })
    .concat(topicsOf(dirKey).filter(function (t) { return !t.local; }));
  var out = [];
  var cursor = 0;
  for (var w = 0; w < n; w++) {
    for (var r = 0; r < rhythm.length; r++) {
      if (cursor >= pool.length) break;
      out.push({
        week: w + 1,
        day: rhythm[r].day,
        why: rhythm[r].why,
        topic: pool[cursor],
      });
      cursor++;
    }
  }
  return out;
}

module.exports = {
  DIRECTIONS: fw.CONTENT_DIRECTIONS,
  BOOM_TYPES: fw.HOOKS,
  MODELS: fw.MODELS,
  TOPIC_SETS: fw.TOPIC_BANK,
  LOCAL_THEMES: LOCAL_THEMES,
  listDirections: listDirections,
  getDirection: getDirection,
  themesOf: themesOf,
  topicsOf: topicsOf,
  getBoom: getBoom,
  getModel: getModel,
  getTopicSet: getTopicSet,
  briefOf: briefOf,
  planOf: planOf,
};
