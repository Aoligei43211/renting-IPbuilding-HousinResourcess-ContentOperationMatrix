// 每方向 100 条选题（人物 IP 的「拍什么」清单）
//
// 与 data/ip-framework.js 的分工：
//   ip-framework.js  → 方法论（6 大方向、8 大钩子、4 大模型、5 组垂直选题、90 天节奏）
//   ip-topics.js     → 素材（每个方向 10 个「事件母题」× 10 个「主角」= 100 条具体选题）
// 不重复定义方向/模型/钩子，一律从 framework 取，避免两套口径漂移。
//
// 组合规则：事件（themes）× 主角（axes），确定性展开，不随机 —— 同一方向每次都是同样 100 条，
// 方便排期，也避免「昨天刷到过今天又刷到」。

const fw = require('./ip-framework.js');

// 方向 → 推荐的结构模型（与 pages/studio 现有映射一致：fun/warmth 都走讲故事）
const DIR_MODEL = {
  story: 'story',
  process: 'process',
  product: 'product',
  knowledge: 'knowledge',
  fun: 'story',
  warmth: 'story',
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
      '退租时他把房子打扫得比来时干净',
      '从销售转租赁的第一年，我亏了两万',
      '凌晨一个电话，说房子漏水了',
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
      '把一个隔断间恢复成原样的全过程',
      '帮客户砍价，我先做了张对比表',
      '新小区踩盘，我走了三公里',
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
      '我把服务拆成四步来卖',
      '为什么我不接这种房',
      '我这个人能帮你做什么',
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
      '中介报价的套路，一次讲透',
      '搬家前一周该做的五件事',
      '怎么用一句话问出房子的真实情况',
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
      '客户砍价的十种方式',
      '那些年我发错的房源照片',
      '交房当天最离谱的事',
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
      '客户把钥匙留给我，说交给你我放心',
      '我爸至今不知道我做什么工作',
      '一个客户每年过年都给我发消息',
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

// 10 事件 × 10 主角 = 100 条。title 用「事件｜主角」，界面上分行展示。
function topicsOf(dirKey) {
  var d = getDirection(dirKey);
  var cfg = THEMES[dirKey];
  if (!d || !cfg) return [];
  var booms = DIR_BOOM[dirKey] || ['cost'];
  var out = [];
  for (var t = 0; t < cfg.themes.length; t++) {
    for (var a = 0; a < cfg.axes.length; a++) {
      out.push({
        id: dirKey + '-' + (t + 1) + '-' + (a + 1),
        dir: dirKey,
        dirName: d.name,
        model: DIR_MODEL[dirKey],
        boom: booms[a % booms.length],
        title: cfg.themes[t] + '｜' + cfg.axes[a],
        theme: cfg.themes[t],
        axis: cfg.axes[a],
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

module.exports = {
  DIRECTIONS: fw.CONTENT_DIRECTIONS,
  BOOM_TYPES: fw.HOOKS,
  MODELS: fw.MODELS,
  TOPIC_SETS: fw.TOPIC_BANK,
  listDirections: listDirections,
  getDirection: getDirection,
  topicsOf: topicsOf,
  getBoom: getBoom,
  getModel: getModel,
  getTopicSet: getTopicSet,
  briefOf: briefOf,
};
