/* 自动生成，勿手改。源：data/*.js + utils/local-copy.js + utils/compliance.js
   构建：node scripts/build-h5.cjs */
(function (global) {
  var __defs = {};
  var __cache = {};
  function __norm(base, spec) {
    var dir = base.split("/").slice(0, -1);
    var parts = dir.concat(String(spec).split("/"));
    var out = [];
    parts.forEach(function (p) {
      if (!p || p === ".") return;
      if (p === "..") out.pop(); else out.push(p);
    });
    return out.join("/");
  }
  function __require(id) {
    if (__cache[id]) return __cache[id].exports;
    var def = __defs[id];
    if (!def) throw new Error("模块缺失: " + id);
    var mod = { exports: {} };
    __cache[id] = mod;
    def.call(mod.exports, mod, mod.exports, function (spec) { return __require(__norm(id, spec)); });
    return mod.exports;
  }

  /* ---- data/copy-templates.js ---- */
  __defs["data/copy-templates.js"] = function (module, exports, require) {
// 零算力文案模板库
// 设计原则：
// 1) 全部是本地句式池 + 槽位填充，不联网、不调用大模型、不消耗 token；
// 2) 每一句都必须能通过 utils/compliance.js 的硬红线扫描（学区/收益/金融/导流等）；
// 3) 同一骨架给多条句式，批量生成时轮换骨架与切入点，避免一批文案长得一样。
//
// 槽位说明：
//   {topic} 本次选题/切入点    {field} 租房/买房      {verb} 租/买
//   {doc} 租赁合同/买卖合同    {owner} 房东/业主      {deal} 签合同前/交定金前
//   {audience} 目标人群        {pain} 痛点            {sell} 卖点
//   {tips1..3} 必须问清楚的事  {num} 小数字

const LANGS = {
  rental: {
    field: '租房',
    verb: '租房',
    doc: '租赁合同',
    owner: '房东',
    who: '租客',
    deal: '签合同前',
    unit: '房子',
    moveIn: '搬进去',
    tags: ['#租房', '#租房避坑', '#租房攻略', '#打工人租房', '#毕业租房', '#第一次租房', '#找房', '#租房日常'],
  },
  property: {
    field: '买房',
    verb: '买房',
    doc: '买卖合同',
    owner: '业主',
    who: '买家',
    deal: '交定金前',
    unit: '房子',
    moveIn: '交房',
    tags: ['#买房', '#二手房', '#买房避坑', '#首次置业', '#买房攻略', '#看房', '#二手房交易', '#刚需买房'],
  },
};

// 每个赛道「必须问清楚的事」——这是零算力文案的专业度来源
const TIPS = {
  rental: [
    '押付方式和押金退还条件',
    '水电燃气是民用价还是商用价',
    '家电坏了谁负责维修',
    '能不能做饭、能不能养宠物',
    '隔断墙是不是实体墙',
    '签约方是房东本人还是二房东',
    '续租时租金怎么调整',
    '提前退租怎么处理',
    '实际面积和公摊怎么算',
    '物业费和取暖费由谁承担',
  ],
  property: [
    '产权是否清晰、有没有抵押查封',
    '税费由谁承担、房子满几年',
    '房本面积和实际面积差多少',
    '物业费、供暖费有没有欠缴',
    '有没有漏水、空鼓、隔音问题',
    '户口有没有迁出',
    '付款节点和资金监管怎么走',
    '交房标准和家具家电清单',
    '贷款审批不通过怎么约定',
    '小区物业和周边配套的实际情况',
    '学位有没有被占用、几年内只能用一次',
    '户口迁出和落户的时间要求',
    '贷款审批周期和放款节点',
    '车位怎么算、物业费的实际情况',
  ],
};

// 七种爆款骨架：hooks 里的 t 表示语气偏好（平台 key），空数组表示通用
const SKELETONS = [
  {
    key: 'avoid',
    name: '避坑警告式',
    essence: '用损失厌恶驱动完播',
    hooks: [
      { s: '说句不好听的，{tt}这件事，很多人第一步就做错了。', t: ['douyin', 'xhs'] },
      { s: '{deal}先别急，{tt}里有几个地方，对方不会主动告诉你。', t: ['douyin', 'kuaishou'] },
      { s: '我见过太多{audience}，栽在{pain}这种事上，最后只能自己认。', t: ['xhs', 'sph'] },
      { s: '这条可能会让同行不舒服，但{tt}的坑，我必须说清楚。', t: ['douyin', 'kuaishou'] },
      { s: '如果你正准备{verb}，把这条看完，能少走半年弯路。', t: ['sph', 'xhs'] },
    ],
    bodies: [
      [
        '最常见的坑，是{pain}。',
        '当时看着是小事，真出了状况，扯皮的成本比省下的钱多得多。',
        '所以{deal}，把{tips1}问清楚，让对方给个书面答复，别只听口头说法。',
      ],
      [
        '最容易出问题的，往往是细节——{pain}。',
        '很多人当场没注意，等{moveIn}、等交完钱才发现，悔都来不及。',
        '{tips2}，这几项一定要写进{doc}，白纸黑字才算数。',
      ],
      [
        '最气人的是这一种：{pain}。',
        '对方一句「行业都这样」，很多人就不吭声了。',
        '其实你可以直接问：{tips3}，出了问题谁负责，把答案留下来。',
      ],
    ],
  },
  {
    key: 'pain',
    name: '痛点直击式',
    essence: '一句话戳中目标人群',
    hooks: [
      { s: '{audience}最怕的不是贵，是{pain}。', t: ['xhs', 'douyin'] },
      { s: '你有没有算过，{pain}这件事，一年下来让你多花了多少冤枉钱？', t: ['douyin', 'xhs'] },
      { s: '{tt}不难，难的是没人跟你讲实话。', t: ['sph', 'kuaishou'] },
      { s: '钱花了，罪也受了——{pain}，太多人正在经历。', t: ['sph', 'xhs'] },
    ],
    bodies: [
      [
        '{pain}，说到底不是运气差，是信息不对称。',
        '你多问一句，可能就少花一大笔。',
        '{deal}，先看{tips1}，再看{tips2}，顺序别反。',
      ],
      [
        '很多人以为{field}最贵的是钱，其实是时间。',
        '{pain}这件事，来回折腾两三个月，机会成本比差价高。',
        '把{tips3}提前确认，能省掉大半来回。',
      ],
    ],
  },
  {
    key: 'list',
    name: '数字清单式',
    essence: '用具体数字增强可信度',
    hooks: [
      { s: '{topic}，我总结了 {num} 条，条条都是踩过坑换来的。', t: [] },
      { s: '干这行这些年，{topic}我就记住 {num} 句话。', t: ['sph', 'kuaishou'] },
      { s: '别背攻略了，{topic}记住这 {num} 点就够用。', t: ['douyin', 'xhs'] },
    ],
    bodies: [
      [
        '说三条最实际的：',
        '① {tips1}；\n② {tips2}；\n③ {tips3}。',
        '这三条问清楚，{field}这件事就稳了一大半。',
      ],
      [
        '直接说重点：',
        '① {tips1}\n② {tips2}\n③ {tips3}',
        '不用全记住，把这三条存下来就够。',
      ],
    ],
  },
  {
    key: 'contrast',
    name: '对比反差式',
    essence: '前后/真假对比制造冲击',
    hooks: [
      { s: '同样是{tt}，有人省下几千块，有人多花好几万，差别就在这几步。', t: ['xhs', 'douyin'] },
      { s: '第一次{verb}和第三次{verb}，看的根本不是同一件事。', t: ['douyin', 'sph'] },
      { s: '别人踩过的坑，和你正在踩的坑，其实一模一样。', t: ['kuaishou', 'sph'] },
    ],
    bodies: [
      [
        '顺利的人，{deal}只做一件事：把{tips1}确认清楚。',
        '踩坑的人，往往先看价格、先看照片，最后才发现{pain}。',
        '顺序一换，结果差很远。',
      ],
      [
        '以前我也觉得{field}靠运气，后来发现靠流程。',
        '{tips2}、{tips3}，这两步做了，{pain}基本能避开。',
        '所谓经验，就是把该问的先问完。',
      ],
    ],
  },
  {
    key: 'story',
    name: '故事经历式',
    essence: '第一人称真实经历代入',
    hooks: [
      { s: '前年有个{audience}找我，一坐下就说：{pain}，我实在扛不住了。', t: ['xhs', 'sph'] },
      { s: '我自己第一次{verb}的时候，也被{pain}这种事坑过一次。', t: [] },
      { s: '有个客户跟我说过一句话，我记到现在：{topic}这事，早有人教我就好了。', t: ['sph', 'xhs'] },
    ],
    bodies: [
      [
        '他预算不多，看了十几套，越看越慌，最后差点为了省事，在{pain}这种事上妥协。',
        '我让他先停下来，把{tips1}和{tips2}列成清单，一条条去问。',
        '两周后他定下了，没多花钱，也没留后患。',
      ],
      [
        '那会儿我什么都不懂，{doc}看都没看完就签了，结果卡在{pain}上。',
        '后来我才明白，{tips3}这种事，问清楚比事后讲道理有用得多。',
        '现在带客户，我都会先让他们把这几项确认一遍。',
      ],
    ],
  },
  {
    key: 'identity',
    name: '身份代入式',
    essence: '点名某类人群对号入座',
    hooks: [
      { s: '如果你是{audience}，{topic}这条一定要看完。', t: [] },
      { s: '专门说给{audience}听：{topic}，别照别人的经验来。', t: ['xhs', 'douyin'] },
      { s: '{audience}最容易吃亏的地方，就在{topic}上。', t: ['kuaishou', 'douyin'] },
    ],
    bodies: [
      [
        '{audience}最容易犯的错，是拿别人的经验套自己的情况。',
        '你的预算、通勤、居住习惯不一样，{tips1}的答案就不一样。',
        '先把{tips2}定下来，再去看房，效率高很多。',
      ],
      [
        '你们的处境我懂：预算紧、时间赶、信息还不对称。',
        '所以{doc}里这几项，尤其是{tips3}，一定要自己看一遍。',
        '别嫌麻烦，这一步省下的可能是好几个月的工资。',
      ],
    ],
  },
  {
    key: 'suspense',
    name: '悬念钩子式',
    essence: '抛出反常现象引发好奇',
    hooks: [
      { s: '为什么同样是{verb}，有人顺顺利利，有人处处是坑？', t: ['douyin', 'sph'] },
      { s: '{tt}真正的关键，不在价格，在另外一件事上。', t: ['xhs', 'douyin'] },
      { s: '我一直没说的是，{tt}最贵的其实不是钱。', t: ['sph', 'xhs'] },
    ],
    bodies: [
      [
        '答案其实很简单：{pain}。',
        '大多数人在{deal}只盯着价格，忽略了{tips1}。',
        '把这一项问清楚，你就已经比大部分人稳了。',
      ],
      [
        '不是钱，是信息差。',
        '同一套房子，懂的人问{tips2}，不懂的人只问能不能便宜。',
        '差的不是运气，是问对问题。',
      ],
    ],
  },
];

// 结尾软引导：只做站内引导，不碰「加微信/私信发你」这类红线
const CTAS = [
  { s: '有拿不准的，评论区说一句，我看到会回。', t: [] },
  { s: '想看更多{topic}的实在话，点个关注，后面慢慢讲。', t: ['xhs', 'sph', 'kuaishou'] },
  { s: '具体情况不一样，可以在平台内问我，我按你的情况说。', t: [] },
  { s: '这条先收藏，{deal}翻出来对着问一遍。', t: ['xhs', 'douyin'] },
  { s: '转给正在{verb}的朋友，能帮他少踩一个坑。', t: ['sph', 'kuaishou'] },
  { s: '你们{field}时最担心什么？评论区聊聊，我挑几个细讲。', t: ['douyin', 'kuaishou', 'xhs'] },
];

// IP 矩阵八个爆款钩子的本地句式（{topic} 通常填本次子话题）
const HOOK_LINES = {
  cost: [
    '花一顿饭的钱，把{tt}这件事弄明白，值。',
    '{tt}这件事，省下的不是一点钱，是几个月的弯路。',
    '{tt}最省钱的做法，其实是先问清楚这三件事。',
  ],
  curiosity: [
    '{tt}里有个细节，我第一次知道的时候也愣了一下。',
    '很多人做了几年{field}，都没注意过{tt}这件事。',
    '这条不说出来，你可能一直不知道。',
  ],
  crowd: [
    '{audience}，这条就是拍给你的。',
    '如果是{audience}，{tt}千万别照别人的来。',
    '专门讲给{audience}：{tt}怎么少走弯路。',
  ],
  contrast: [
    '同样是{tt}，结果能差出一大截。',
    '别人以为{tt}靠运气，其实靠的是顺序。',
    '以前我也觉得贵就是好，后来才发现不是。',
  ],
  top: [
    '{tt}里最容易被忽略的一项，往往最要命。',
    '做了这么多年，{tt}我只推荐一种做法。',
    '真正懂行的人，{tt}只看一件事。',
  ],
  hormone: [
    '{tt}做对了，进门那一刻的心情都不一样。',
    '住得舒服不舒服，{tt}这一步就定了。',
    '谁不想回到家就松一口气呢。',
  ],
  nostalgia: [
    '第一次{verb}的那种慌张，我到现在还记得。',
    '以前{field}靠熟人，现在得靠自己会问。',
    '有些经验，是吃了亏才换来的。',
  ],
  worst: [
    '{tt}最差的做法，是只听一句「没问题」。',
    '这个坑我见得太多了，今天必须说。',
    '{tt}里最不该省的一步，偏偏最多人省。',
  ],
};

// 四个创作模型的分段配方：结构来自 data/ip-framework*.js 的 MODELS
const MODEL_RECIPES = {
  story: ['background', 'conflict', 'turn', 'result', 'cta'],
  process: ['cause', 'steps', 'result', 'cta'],
  product: ['pain', 'offer', 'proof', 'cta'],
  knowledge: ['question', 'cause', 'steps', 'cta'],
};

const SEGMENTS = {
  background: [
    '做{field}这些年，我遇到过太多{audience}。',
    '有个{audience}找到我的时候，情况挺典型：{pain}。',
    '我入行第 {num} 年才想明白一件事：{tt}，急不来。',
    '很多人第一次{verb}，都是从这个状态开始的：{pain}。',
  ],
  conflict: [
    '预算就那么多，能看的{unit}越来越少，越看越没底。',
    '最难受的不是被拒绝，是明明觉得不对劲，又说不清哪里不对。',
    '他跑了 {num} 个小区，报价越问越乱，差点就随便定一套。',
    '中间还遇到一次麻烦：{pain}，当场就懵了。',
  ],
  turn: [
    '我让他先别急着定，把{tips1}、{tips2}这两件事确认清楚。',
    '后来我们换了个思路：先定需求，再筛房源，最后才谈价格。',
    '关键的一步，是把{tips3}这一项白纸黑字写进{doc}。',
    '真正解决问题的不是什么技巧，是把该问的问完。',
  ],
  result: [
    '两周后他定下了，预算没超，住得也踏实。',
    '最后定下的那套不算完美，但每一项都清清楚楚，心里就有数了。',
    '有客户说了一句话我印象很深：早知道这么问，就不至于慌那么久。',
    '过程没多复杂，只是把顺序做对了。',
  ],
  cause: [
    '问题往往出在{pain}，但根子不在价格，在信息差。',
    '很多人不是不会挑，是不知道该问什么。',
    '{owner}和中介没有义务把{tips1}讲透，你得自己问。',
  ],
  steps: [
    '第一步，把{tips1}问清楚，让对方给个书面答复。',
    '第二步，{tips2}，现场确认一遍，别只看照片。',
    '第三步，{tips3}，写进{doc}，签字前再读一遍。',
  ],
  pain: [
    '说到{tt}，最绕不开的就是{pain}。',
    '很多人找到我时，已经被{pain}折腾了不止一轮。',
    '{pain}这件事，光靠感觉是判断不出来的。',
  ],
  offer: [
    '我们这边的做法很笨：每套房子都把{tips1}提前核实，能说清楚的说清楚，说不清楚的不往外推。',
    '我不承诺{tt}有多完美，但{tips1}、{tips2}这些，我一定提前告诉你。',
    '看房之前，我会先把{tips3}发给你，觉得合适再约时间。',
  ],
  proof: [
    '上个月有个{audience}，就是靠这一条避开了一个大坑。',
    '你可以不信我说的，自己去问一遍，答案会告诉你。',
    '这些不是话术，是每天在看房里反复确认的事。',
  ],
  question: [
    '{tt}到底难在哪？',
    '为什么明知道{pain}，还是有那么多人踩进去？',
    '很多人问我：{tt}有没有捷径？',
  ],
};

// 平台装饰：同一个骨架在不同平台要长得不一样
const PLATFORM_STYLE = {
  xhs: { emoji: ['✅', '💡', '⚠️', '📌'], split: false, tags: 5, extraTag: '#干货分享' },
  douyin: { emoji: [], split: true, tags: 3, extraTag: '#涨知识' },
  sph: { emoji: [], split: false, tags: 3, extraTag: '#生活感悟' },
  kuaishou: { emoji: [], split: true, tags: 3, extraTag: '#实在人' },
};

// 合规软化表：命中硬红线时先替换再重扫，避免整条被兜底话术覆盖
const SOFTEN = [
  ['学区房', '学位对口的房子'],
  ['学位房', '学位对口的房子'],
  ['对口名校', '周边学校'],
  ['学区', '入学'],
  ['保证入学', '按政策入学'],
  ['包入学', '按政策入学'],
  ['稳赚', '长期看更稳'],
  ['必涨', '会有波动'],
  ['保值增值', '居住价值'],
  ['投资回报', '持有成本'],
  ['升值空间', '长期表现'],
  ['买到就是赚到', '买对更重要'],
  ['翻倍', '变化较大'],
  ['零首付', '低门槛方案'],
  ['首付贷', '资金安排'],
  ['垫资', '资金周转'],
  ['包贷款', '贷款方案'],
  ['包批贷', '贷款方案'],
  ['加微信', '平台内咨询'],
  ['加V', '平台内咨询'],
  ['私信发你', '在评论区回你'],
  ['扫码加', '平台内咨询'],
  ['站外', '平台内'],
  ['私下转账', '平台内交易'],
  ['线下付款', '按合同付款'],
  ['风水', '居住体验'],
  ['旺宅', '居住体验好'],
  ['聚财', '住得舒服'],
  ['招财', '住得舒服'],
  ['化煞', '居住体验'],
  ['财位', '采光位置'],
  ['认房不认贷', '近期购房政策'],
  ['限购取消', '购房资格变化'],
  ['限购放开', '购房资格变化'],
  ['房贷利率下调', '贷款成本变化'],
  ['首付比例调整', '首付安排'],
  ['暴涨', '变化明显'],
  ['暴跌', '变化明显'],
  ['崩盘', '波动'],
  ['最后机会', '值得留意'],
];

// 本地骨架识别关键词（蒸馏用，替代模型判断）
const SKELETON_SIGNALS = [
  { key: 'list', label: '数字清单式', words: ['条', '点', '步', '清单', '总结', '第一', '第二', '第三'], regex: /\d/, weight: 1.6 },
  { key: 'avoid', label: '避坑警告式', words: ['别', '千万', '不要', '避坑', '坑', '后悔', '注意', '警惕'], weight: 2 },
  { key: 'contrast', label: '对比反差式', words: ['对比', '以前', '现在', '反而', '却', '差别', '不同', 'vs'], weight: 1.7 },
  { key: 'story', label: '故事经历式', words: ['我', '那年', '当时', '客户', '朋友', '后来', '一次'], weight: 1.6 },
  { key: 'identity', label: '身份代入式', words: ['的人', '你们', '如果你', '新手', '毕业生', '宝妈', '打工人'], weight: 1.7 },
  { key: 'suspense', label: '悬念钩子式', words: ['为什么', '竟然', '居然', '真相', '秘密', '关键', '原来'], weight: 1.7 },
  { key: 'pain', label: '痛点直击式', words: ['累', '贵', '难', '怕', '愁', '焦虑', '压力', '后悔'], weight: 1.4 },
];

module.exports = {
  LANGS,
  TIPS,
  SKELETONS,
  CTAS,
  HOOK_LINES,
  MODEL_RECIPES,
  SEGMENTS,
  PLATFORM_STYLE,
  SOFTEN,
  SKELETON_SIGNALS,
};

  };

  /* ---- data/rental.js ---- */
  __defs["data/rental.js"] = function (module, exports, require) {
// 租房行业素材库 —— 蒸馏翻拍时的行业锚点，防止 AI 跑偏
// 这些是结构化提示素材，不是最终文案；最终文案由云端大模型实时生成

const PAIN_POINTS = [
  '押一付三一次性掏空钱包',
  '隔断房、群租房被坑',
  '房东临时涨租、乱扣押金',
  '图片天花乱坠，实房完全两样',
  '通勤一小时起步，每天挤地铁',
  '隔音差，楼上冲马桶都听得见',
  '中介费一个月房租，还没谈下来',
  '合同里藏霸王条款',
  '说好包水电，入住后各种另算',
  '退租时找各种理由不退押金',
  '采光差，白天也要开灯',
  '家电老化，空调制冷像摆设',
];

const SELLING_POINTS = [
  '真房源实拍，视频里啥样到店啥样',
  '押一付一，压力小一半',
  '免中介费，直接跟房东签',
  '地铁步行十分钟，通勤省心',
  '朝南主卧，采光全天在线',
  '家电全新，空调热水器都好用',
  '独立卫浴，不用跟人抢',
  '合同写清楚，押金退还有保障',
  '拎包入住，被褥厨房都配齐',
  '小区安静，安保到位',
];

const AUDIENCES = [
  '刚毕业的应届生',
  '一线城市打工人',
  '合租转整租的情侣',
  '带娃租房的年轻父母',
  '异地换工作的跳槽族',
  '预算有限的租房小白',
  '考研考公备考族',
  '自由职业者',
];

const SCENES = [
  '第一次看房',
  '租房避坑',
  '看房话术',
  '签约砍价',
  '退租维权',
  '改造出租屋',
  '通勤选址',
  '预算规划',
  '真假房源辨别',
  '押金纠纷',
];

// 各平台调性：蒸馏时作为风格锚点
const PLATFORM_TONE = {
  xhs: {
    name: '小红书',
    traits: '真诚分享口吻、emoji 点缀、分点清单、强调个人经历和干货、结尾引导收藏评论',
    hookStyle: '痛点共鸣或反常识开头，第一句抓眼球',
    length: '中等偏长，信息密度高',
  },
  douyin: {
    name: '抖音',
    traits: '强冲突强节奏、短句、黄金3秒钩子、口语化、引导互动',
    hookStyle: '悬念/冲突/数字冲击开头',
    length: '短促有力',
  },
  sph: {
    name: '视频号',
    traits: '共鸣感悟、真诚踏实、偏成熟受众、强调价值和信任',
    hookStyle: '生活感悟或过来人经验开头',
    length: '中等，温和叙事',
  },
  kuaishou: {
    name: '快手',
    traits: '接地气、老铁式真诚、直白不绕弯、实在话',
    hookStyle: '掏心窝子的大实话开头',
    length: '短平快',
  },
};

// 爆款骨架类型：蒸馏时识别参考文案属于哪种，再套用
const SKELETON_TYPES = [
  '悬念钩子式：抛出反常现象引发好奇',
  '痛点直击式：一句话戳中目标人群',
  '数字清单式：用具体数字增强可信度',
  '对比反差式：前后/真假对比制造冲击',
  '故事经历式：第一人称真实经历代入',
  '避坑警告式：用损失厌恶驱动完播',
  '身份代入式：点名某类人群对号入座',
];

// 租房垂类热点选题方向（开发期固化，运行时可叠加用户输入的当日热点词）
const HOT_TOPIC_SEEDS = [
  '毕业季租房季',
  '押一付一免中介',
  '出租屋改造',
  '租房避坑指南',
  '地铁房通勤',
  '真假房源辨别',
  '退押金攻略',
  '租房合同陷阱',
  '独居女生安全',
  '租房砍价技巧',
];

module.exports = {
  PAIN_POINTS,
  SELLING_POINTS,
  AUDIENCES,
  SCENES,
  PLATFORM_TONE,
  SKELETON_TYPES,
  HOT_TOPIC_SEEDS,
};

  };

  /* ---- data/property.js ---- */
  __defs["data/property.js"] = function (module, exports, require) {
// 房产买卖行业素材库 —— 蒸馏翻拍时的行业锚点，防止 AI 跑偏
// 这些是结构化提示素材，不是最终文案；最终文案由云端大模型实时生成
// 与 rental.js 结构一致，便于引擎按赛道切换

const PAIN_POINTS = [
  '首付凑不齐，掏空六个钱包',
  '房贷月供压得喘不过气，不敢辞职',
  '买到烂尾楼，钱房两空',
  '二手房隐藏瑕疵，漏水、凶宅、噪音房',
  '房价高位买入，转手就贬值几十万',
  '中介费高，买卖两头吃',
  '产权不清、有抵押查封，过不了户',
  '学区政策变动，学位被占用白买',
  '房东临时反价、跳单毁约',
  '合同藏霸王条款，定金不退',
  '贷款批不下来，首付打了水漂',
  '交房货不对板，精装变"惊装"',
];

const SELLING_POINTS = [
  '产权清晰满五唯一，税费省一大笔',
  '真房源实拍，价格透明可谈',
  '地铁步行十分钟，通勤省心',
  '优质学区对口，学位未占用',
  '南北通透，采光全天在线',
  '房东诚售，付款方式灵活',
  '次新房次新小区，物业到位',
  '周边配套成熟，医院商超齐全',
  '全程代办过户，资金监管安全',
  '可拎包入住，家电家具齐全',
];

const AUDIENCES = [
  '攒够首付的刚需首套族',
  '改善换房的三口之家',
  '为孩子上学置业的家长',
  '想套现置换的房东',
  '异地落户安家的家庭',
  '犹豫要不要上车的观望者',
  '投资收租的房产配置者',
  '临近退休考虑养老房的人群',
];

const SCENES = [
  '首次置业选房',
  '二手房砍价',
  '验房收房',
  '学区房挑选',
  '房贷规划',
  '卖房挂牌定价',
  '过户交易流程',
  '辨别真假房源',
  '谈判签约',
  '装修翻新预算',
];

// 各平台调性：蒸馏时作为风格锚点（与租房赛道通用）
const PLATFORM_TONE = {
  xhs: {
    name: '小红书',
    traits: '真诚分享口吻、emoji 点缀、分点清单、强调个人经历和干货、结尾引导收藏评论',
    hookStyle: '痛点共鸣或反常识开头，第一句抓眼球',
    length: '中等偏长，信息密度高',
  },
  douyin: {
    name: '抖音',
    traits: '强冲突强节奏、短句、黄金3秒钩子、口语化、引导互动',
    hookStyle: '悬念/冲突/数字冲击开头',
    length: '短促有力',
  },
  sph: {
    name: '视频号',
    traits: '共鸣感悟、真诚踏实、偏成熟受众、强调价值和信任',
    hookStyle: '生活感悟或过来人经验开头',
    length: '中等，温和叙事',
  },
  kuaishou: {
    name: '快手',
    traits: '接地气、老铁式真诚、直白不绕弯、实在话',
    hookStyle: '掏心窝子的大实话开头',
    length: '短平快',
  },
};

// 爆款骨架类型（与租房赛道通用）
const SKELETON_TYPES = [
  '悬念钩子式：抛出反常现象引发好奇',
  '痛点直击式：一句话戳中目标人群',
  '数字清单式：用具体数字增强可信度',
  '对比反差式：前后/真假对比制造冲击',
  '故事经历式：第一人称真实经历代入',
  '避坑警告式：用损失厌恶驱动完播',
  '身份代入式：点名某类人群对号入座',
];

// 房产买卖垂类热点选题方向（开发期固化，运行时可叠加用户输入的当日热点词）
const HOT_TOPIC_SEEDS = [
  '房贷利率下调',
  '首付比例调整',
  '现房销售',
  '二手房挂牌量',
  '学区房政策',
  '以旧换新',
  '认房不认贷',
  '公积金新政',
  '房价走势',
  '买房最佳时机',
];

module.exports = {
  PAIN_POINTS,
  SELLING_POINTS,
  AUDIENCES,
  SCENES,
  PLATFORM_TONE,
  SKELETON_TYPES,
  HOT_TOPIC_SEEDS,
};

  };

  /* ---- data/ip-framework.js ---- */
  __defs["data/ip-framework.js"] = function (module, exports, require) {
// 租房IP内容方法论 —— 完整固化进代码包，运行时只做组合与提示词注入
// 来源：用户提供的「人物IP内容6大方向 / 8大爆款选题 / 4大创作模型 / 租房垂直选题库」
// 这些是结构化提示素材，最终文案由云端大模型按框架实时生成

// ============ 一、人物IP内容 6 大方向 ============
const CONTENT_DIRECTIONS = [
  {
    key: 'story',
    name: '讲故事',
    purpose: '建立共鸣与背景',
    desc: '用从业故事、人生经历、客户故事，让观众认识你、信任你',
    subtypes: ['从业故事', '人生经历', '客户故事'],
    rentalAngle: '我是怎么做租房中介的/一个客户的故事/我从租客变成中介的经历',
  },
  {
    key: 'process',
    name: '晒过程',
    purpose: '展现真实与专业',
    desc: '接待沟通、看房带看、成交服务全过程，用真实感建立专业信任',
    subtypes: ['接待沟通', '带看过程', '成交服务', '卖货过程'],
    rentalAngle: '真实带看一天/怎么帮客户谈下租金/从看房到签约全过程',
  },
  {
    key: 'product',
    name: '说产品',
    purpose: '传递价值与特色',
    desc: '讲清房源/服务/个人特色，让客户知道选你的理由',
    subtypes: ['产品特色', '服务特色', '人物特色'],
    rentalAngle: '我的房源有什么不一样/我的服务承诺/为什么找我租房',
  },
  {
    key: 'knowledge',
    name: '教知识',
    purpose: '提供干货与方案',
    desc: '行业内幕、购买建议、使用技巧，用干货建立专业权威',
    subtypes: ['行业内幕', '购买建议', '使用技巧', '避坑指南'],
    rentalAngle: '合租避坑/签合同技巧/退押金攻略/二房东内幕',
  },
  {
    key: 'fun',
    name: '尬段子',
    purpose: '增加趣味与传播',
    desc: '热点段子、沙雕模仿、顾客趣闻，用娱乐性撬动转发',
    subtypes: ['热点段子', '沙雕模仿', '顾客趣闻'],
    rentalAngle: '奇葩客户/租房遇到的离谱事/中介的一天搞笑日常',
  },
  {
    key: 'warmth',
    name: '递温度',
    purpose: '塑造人品与信任',
    desc: '同事友谊、父母温暖、情侣关心，用情感塑造人设温度',
    subtypes: ['同事友谊', '父母温暖', '情侣关心', '人情味'],
    rentalAngle: '帮客户搬家/过年给租客送温暖/客户成了朋友',
  },
];

// ============ 二、8 大爆款选题钩子 ============
const HOOKS = [
  {
    key: 'cost',
    name: '成本',
    pattern: '花小钱办大事 / 省时 / 省事',
    essence: '用极低成本获得高价值，制造"占便宜"的爽感',
    rentalExample: '在重庆花一杯奶茶钱，就能获得租房中介的十年经验',
  },
  {
    key: 'curiosity',
    name: '猎奇',
    pattern: '外行不知道 / 黑心内幕 / 揭秘神奇操作',
    essence: '满足窥探欲，用信息差制造"原来如此"的顿悟',
    rentalExample: '租房中介绝对不会告诉你的5个内幕',
  },
  {
    key: 'crowd',
    name: '人群',
    pattern: '弱势群体 / 第一次体验 / 从未见过世面',
    essence: '点名特定人群对号入座，激发代入与讨论',
    rentalExample: '第一次租房的应届生，这3个坑千万别踩',
  },
  {
    key: 'contrast',
    name: '反差对比',
    pattern: '对立 / 扎心 / 颠覆认知',
    essence: '制造认知冲突，用反常识留住观众',
    rentalExample: '同样2000块，有人租到精装有人住进隔断房',
  },
  {
    key: 'top',
    name: '头牌',
    pattern: '名人 / 名企 / 极致好物',
    essence: '借权威与极致案例背书，制造向往',
    rentalExample: '这套房东亲自装修的房，细节做到什么程度',
  },
  {
    key: 'hormone',
    name: '荷尔蒙',
    pattern: '两性 / 社交 / 吸引力 / 好找对象 / 一秒下头',
    essence: '用情感与社交话题撬动高互动，注意分寸不低俗',
    rentalExample: '独居女生租房，这几个细节让安全感拉满',
  },
  {
    key: 'nostalgia',
    name: '怀旧',
    pattern: '古代 / 二十年前 / 小时候',
    essence: '用时代记忆唤起情绪共鸣，适合递温度类内容',
    rentalExample: '二十年前租房和现在，差别大到想哭',
  },
  {
    key: 'worst',
    name: '最差',
    pattern: '避坑 / 吐槽 / 负向榜单 / 贬值最快 / 评价最低',
    essence: '用损失厌恶驱动完播，吐槽类天然高转发',
    rentalExample: '租房最亏的5件事，第3件90%的人都干过',
  },
];

// ============ 三、4 大内容创作模型 ============
const MODELS = [
  {
    key: 'story',
    name: '模型一 · 讲故事',
    structure: '人物背景 → 故事冲突 → 美好走向 → 软性引导',
    principles: '注入灵魂：理想情怀、未来愿景、旧时光、老物件、年代感、亲情、爱情、同情心',
    rentalExample: '客户用极少的预算租到精装的房子',
    promptHint: '先交代人物与背景，再设置冲突/困难，随后给出温暖或满意的走向，最后软性引导（不硬广）',
  },
  {
    key: 'process',
    name: '模型二 · 晒过程',
    structure: '起因 → 经过 → 结果（或 结果 → 起因 → 经过）',
    principles: '脚本4步法：确认场景点 → 提炼步骤点 → 抛出难题点 → 展现专业点',
    rentalExample: '带客户看房到签约的全过程，中途遇到难题如何用专业解决',
    promptHint: '按4步法展开，场景真实、步骤清晰、难题具体、专业点有说服力',
  },
  {
    key: 'product',
    name: '模型三 · 说产品',
    structure: '谁需要 → 他有什么痛 → 怎么解决 → 为什么现在买',
    principles: '把房源/服务的价值讲到客户心坎，给出明确的行动理由',
    rentalExample: '这套房适合谁、解决什么痛点、为什么现在要来看',
    promptHint: '先点名目标人群，再戳痛点，给出解决方案，最后给出现在就行动的紧迫理由',
  },
  {
    key: 'knowledge',
    name: '模型四 · 教知识',
    structure: '教作品 / 教省事 / 教决策 / 教预防',
    principles: '给可立即使用的干货，具体到步骤和清单，让观众收藏',
    rentalExample: '合租房避坑指南：独立电表、商住公寓、群租房、租房贷都怎么辨别',
    promptHint: '输出可执行的分点干货，步骤具体、清单清晰、结尾引导收藏',
  },
];

// ============ 四、租房垂直选题库（5 组，每组含细分话题）============
const TOPIC_BANK = [
  {
    key: 'share-avoid',
    name: '合租房避坑指南',
    subtopics: [
      '独立电表怎么查', '商住公寓的坑', '维修赔偿条款', '合租室友卫生情况',
      '群租房识别', '租房贷套路', '先付定金或看房费的骗局', '低价引流房源真相',
    ],
  },
  {
    key: 'landlord-notes',
    name: '二房东运营手记',
    subtopics: [
      '维修成本', '空置率', '竞品分析', '季节调价', '房源改造预算',
      '新房成本', '出租周期', '租客满意度', '操盘成绩单',
    ],
  },
  {
    key: 'find-share',
    name: '如何找到靠谱合租房',
    subtopics: [
      '看位置', '公交距离', '周边配套', '室友情况', '公区卫生值日',
      '靠谱中介或平台', '门锁安全', '周边噪音', '身份核实',
    ],
  },
  {
    key: 'contract',
    name: '签合同谈价注意事项',
    subtopics: [
      '费用明细', '水电气物业费', '维修费', '退租和转租条款',
      '看空置时间谈价', '月底或月末看房', '接受现状不添物品',
    ],
  },
  {
    key: 'dispute',
    name: '如何处理合租房纠纷',
    subtopics: [
      '卫生轮值', '休息时间噪音', '多住人未告知', '公区物品摆放',
      '私自占用房间储物', '财物破坏丢失', '水电分摊不均',
      '人身威胁', '暴力行为', '骚扰', '吸毒', '二房东被查无法居住', '房东清退',
    ],
    summary: '控制情绪 → 保留证据 → 制定规则 → 矛盾升级处理',
  },
];

// ============ 五、IP增长作战：3 个月 90 天内容节奏 ============
// 说明：粉丝量是结果不可保证；这套节奏的目标是把"稳定日更+内容矩阵覆盖"变成可执行机器
const GROWTH_PHASES = [
  {
    phase: '第 1 月 · 起号期',
    goal: '立人设、测方向，找到有反应的内容类型',
    daily: '每天 1-2 条，重点铺「讲故事/教知识」建立信任',
    mix: '讲故事 30% · 教知识 30% · 说产品 20% · 晒过程 20%',
    note: '前30天不追求爆款，用高频覆盖测出你的号对哪类内容有反应',
  },
  {
    phase: '第 2 月 · 放大期',
    goal: '把测出有反应的方向加倍投入，复制爆款结构',
    daily: '每天 2-3 条，围绕已验证的高互动选题做系列化',
    mix: '爆款钩子方向加倍 · 尬段子/递温度拉动传播与互动',
    note: '用「8大钩子」批量翻拍同一选题，找到钩子和内容的化学反应',
  },
  {
    phase: '第 3 月 · 收割期',
    goal: '系列化+矩阵化，把流量导进留资页转化',
    daily: '每天 2-3 条，系列专栏化，评论区引导+留资页承接',
    mix: '教知识/说产品建立专业 · 递温度/尬段子维持粘性 · 全内容挂留资入口',
    note: '每条视频的文案结尾都带软性引导，配合留资页把流量变成线索',
  },
];

const DAILY_RHYTHM = [
  '固定发布时间：中午12点 / 晚上7-9点各一条',
  '每周至少1条「递温度」或「尬段子」拉互动',
  '每周复盘：哪条数据好，用蒸馏功能翻拍成同结构新文案',
  '爆款出现后48小时内，用8大钩子批量做5-10条同类内容',
  '所有视频结尾软性引导，主页挂留资入口',
];

module.exports = {
  CONTENT_DIRECTIONS,
  HOOKS,
  MODELS,
  TOPIC_BANK,
  GROWTH_PHASES,
  DAILY_RHYTHM,
};

  };

  /* ---- data/ip-framework-property.js ---- */
  __defs["data/ip-framework-property.js"] = function (module, exports, require) {
// 房产买卖IP内容方法论 —— 完整固化进代码包，运行时只做组合与提示词注入
// 框架（6大方向/8大钩子/4大模型）与租房版通用，落地角度/示例/垂直选题库换成房产买卖
// 这些是结构化提示素材，最终文案由云端大模型按框架实时生成

// ============ 一、人物IP内容 6 大方向 ============
const CONTENT_DIRECTIONS = [
  {
    key: 'story',
    name: '讲故事',
    purpose: '建立共鸣与背景',
    desc: '用从业故事、人生经历、客户故事，让观众认识你、信任你',
    subtypes: ['从业故事', '人生经历', '客户故事'],
    rentalAngle: '我是怎么做房产经纪的/一个刚需客户上车的故事/我从租客到买房的经历',
  },
  {
    key: 'process',
    name: '晒过程',
    purpose: '展现真实与专业',
    desc: '接待沟通、带看谈判、过户交割全过程，用真实感建立专业信任',
    subtypes: ['接待沟通', '带看过程', '成交服务', '卖货过程'],
    rentalAngle: '真实带看一天/怎么帮客户砍下20万/从看房到过户全过程',
  },
  {
    key: 'product',
    name: '说产品',
    purpose: '传递价值与特色',
    desc: '讲清房源/服务/个人特色，让客户知道选你的理由',
    subtypes: ['房源特色', '服务特色', '人物特色'],
    rentalAngle: '这套房凭什么贵/我的服务承诺/为什么找我买房',
  },
  {
    key: 'knowledge',
    name: '教知识',
    purpose: '提供干货与方案',
    desc: '行业内幕、购买建议、使用技巧，用干货建立专业权威',
    subtypes: ['行业内幕', '购买建议', '使用技巧', '避坑指南'],
    rentalAngle: '买房避坑/房贷规划/砍价技巧/二手房内幕',
  },
  {
    key: 'fun',
    name: '尬段子',
    purpose: '增加趣味与传播',
    desc: '热点段子、沙雕模仿、顾客趣闻，用娱乐性撬动转发',
    subtypes: ['热点段子', '沙雕模仿', '顾客趣闻'],
    rentalAngle: '奇葩客户/看房遇到的离谱事/房产经纪的一天搞笑日常',
  },
  {
    key: 'warmth',
    name: '递温度',
    purpose: '塑造人品与信任',
    desc: '同事友谊、父母温暖、情侣关心，用情感塑造人设温度',
    subtypes: ['同事友谊', '父母温暖', '情侣关心', '人情味'],
    rentalAngle: '帮客户安家/父母掏首付的故事/客户成了朋友',
  },
];

// ============ 二、8 大爆款选题钩子 ============
const HOOKS = [
  {
    key: 'cost',
    name: '成本',
    pattern: '花小钱办大事 / 省时 / 省事',
    essence: '用极低成本获得高价值，制造"占便宜"的爽感',
    rentalExample: '花一杯奶茶钱，学到一个房产经纪十年的砍价经验',
  },
  {
    key: 'curiosity',
    name: '猎奇',
    pattern: '外行不知道 / 黑心内幕 / 揭秘神奇操作',
    essence: '满足窥探欲，用信息差制造"原来如此"的顿悟',
    rentalExample: '房产中介绝对不会告诉你的5个内幕',
  },
  {
    key: 'crowd',
    name: '人群',
    pattern: '弱势群体 / 第一次体验 / 从未见过世面',
    essence: '点名特定人群对号入座，激发代入与讨论',
    rentalExample: '第一次买房的刚需族，这3个坑千万别踩',
  },
  {
    key: 'contrast',
    name: '反差对比',
    pattern: '对立 / 扎心 / 颠覆认知',
    essence: '制造认知冲突，用反常识留住观众',
    rentalExample: '同样300万，有人买到通透三居，有人住进"锥子楼"',
  },
  {
    key: 'top',
    name: '头牌',
    pattern: '名人 / 名企 / 极致好物',
    essence: '借权威与极致案例背书，制造向往',
    rentalExample: '这套业主亲自装修的房，细节做到什么程度',
  },
  {
    key: 'hormone',
    name: '荷尔蒙',
    pattern: '两性 / 社交 / 吸引力 / 好找对象 / 一秒下头',
    essence: '用情感与社交话题撬动高互动，注意分寸不低俗',
    rentalExample: '婚前买房写谁的名字？这个细节决定安全感',
  },
  {
    key: 'nostalgia',
    name: '怀旧',
    pattern: '古代 / 二十年前 / 小时候',
    essence: '用时代记忆唤起情绪共鸣，适合递温度类内容',
    rentalExample: '二十年前买房和现在，差别大到想哭',
  },
  {
    key: 'worst',
    name: '最差',
    pattern: '避坑 / 吐槽 / 负向榜单 / 贬值最快 / 评价最低',
    essence: '用损失厌恶驱动完播，吐槽类天然高转发',
    rentalExample: '买房最亏的5件事，第3件90%的人都干过',
  },
];

// ============ 三、4 大内容创作模型 ============
const MODELS = [
  {
    key: 'story',
    name: '模型一 · 讲故事',
    structure: '人物背景 → 故事冲突 → 美好走向 → 软性引导',
    principles: '注入灵魂：理想情怀、未来愿景、旧时光、老物件、年代感、亲情、爱情、同情心',
    rentalExample: '一个刚需家庭用有限预算买到心仪的学区房',
    promptHint: '先交代人物与背景，再设置冲突/困难，随后给出温暖或满意的走向，最后软性引导（不硬广）',
  },
  {
    key: 'process',
    name: '模型二 · 晒过程',
    structure: '起因 → 经过 → 结果（或 结果 → 起因 → 经过）',
    principles: '脚本4步法：确认场景点 → 提炼步骤点 → 抛出难题点 → 展现专业点',
    rentalExample: '带客户看房到过户的全过程，中途遇到难题如何用专业解决',
    promptHint: '按4步法展开，场景真实、步骤清晰、难题具体、专业点有说服力',
  },
  {
    key: 'product',
    name: '模型三 · 说产品',
    structure: '谁需要 → 他有什么痛 → 怎么解决 → 为什么现在买',
    principles: '把房源/服务的价值讲到客户心坎，给出明确的行动理由',
    rentalExample: '这套房适合谁、解决什么痛点、为什么现在该出手',
    promptHint: '先点名目标人群，再戳痛点，给出解决方案，最后给出现在就行动的紧迫理由',
  },
  {
    key: 'knowledge',
    name: '模型四 · 教知识',
    structure: '教作品 / 教省事 / 教决策 / 教预防',
    principles: '给可立即使用的干货，具体到步骤和清单，让观众收藏',
    rentalExample: '首次置业避坑指南：首付、房贷、产权、烂尾房怎么辨别',
    promptHint: '输出可执行的分点干货，步骤具体、清单清晰、结尾引导收藏',
  },
];

// ============ 四、房产买卖垂直选题库（5 组，每组含细分话题）============
const TOPIC_BANK = [
  {
    key: 'first-home',
    name: '首次置业避坑指南',
    subtopics: [
      '首付比例怎么算', '房贷利率怎么选', '等额本息还是等额本金', '二手房产权核查',
      '烂尾房怎么辨别', '凶宅/瑕疵房排查', '定金陷阱', '阴阳合同风险', '交房标准核对',
    ],
  },
  {
    key: 'secondhand-deal',
    name: '二手房交易谈判',
    subtopics: [
      '看挂牌时长议价', '房东反价怎么应对', '中介费能不能砍', '税费谁承担',
      '付款方式博弈', '市场行情判断', '资金监管', '签约条款避坑',
    ],
  },
  {
    key: 'sell-home',
    name: '卖房变现与挂牌',
    subtopics: [
      '挂牌价怎么定', '如何快速出手', '带看话术', '装修加分项',
      '中介怎么选', '买家压价应对', '税费筹划', '置换顺序',
    ],
  },
  {
    key: 'school-hukou',
    name: '学区房与落户',
    subtopics: [
      '学区政策解读', '学位占用核查', '落户时间要求', '学区溢价值不值',
      '名校对口', '多校划片风险', '租购同权', '孩子入学材料',
    ],
  },
  {
    key: 'inspection',
    name: '验房收房与维权',
    subtopics: [
      '毛坯房验收', '精装房验房', '漏水空鼓检测', '面积实测',
      '配套设施核对', '质量问题维权', '物业费交割', '收房话术',
    ],
    summary: '控制情绪 → 保留证据 → 逐项核对 → 依法维权',
  },
];

// ============ 五、IP增长作战：3 个月 90 天内容节奏（与租房版通用）============
const GROWTH_PHASES = [
  {
    phase: '第 1 月 · 起号期',
    goal: '立人设、测方向，找到有反应的内容类型',
    daily: '每天 1-2 条，重点铺「讲故事/教知识」建立信任',
    mix: '讲故事 30% · 教知识 30% · 说产品 20% · 晒过程 20%',
    note: '前30天不追求爆款，用高频覆盖测出你的号对哪类内容有反应',
  },
  {
    phase: '第 2 月 · 放大期',
    goal: '把测出有反应的方向加倍投入，复制爆款结构',
    daily: '每天 2-3 条，围绕已验证的高互动选题做系列化',
    mix: '爆款钩子方向加倍 · 尬段子/递温度拉动传播与互动',
    note: '用「8大钩子」批量翻拍同一选题，找到钩子和内容的化学反应',
  },
  {
    phase: '第 3 月 · 收割期',
    goal: '系列化+矩阵化，把流量导进留资页转化',
    daily: '每天 2-3 条，系列专栏化，评论区引导+留资页承接',
    mix: '教知识/说产品建立专业 · 递温度/尬段子维持粘性 · 全内容挂留资入口',
    note: '每条视频的文案结尾都带软性引导，配合留资页把流量变成线索',
  },
];

const DAILY_RHYTHM = [
  '固定发布时间：中午12点 / 晚上7-9点各一条',
  '每周至少1条「递温度」或「尬段子」拉互动',
  '每周复盘：哪条数据好，用蒸馏功能翻拍成同结构新文案',
  '爆款出现后48小时内，用8大钩子批量做5-10条同类内容',
  '所有视频结尾软性引导，主页挂留资入口',
];

module.exports = {
  CONTENT_DIRECTIONS,
  HOOKS,
  MODELS,
  TOPIC_BANK,
  GROWTH_PHASES,
  DAILY_RHYTHM,
};

  };

  /* ---- data/compliance-rules.js ---- */
  __defs["data/compliance-rules.js"] = function (module, exports, require) {
// 合规规则表 —— 确定性后置扫描的依据，不依赖大模型自觉
// 法规依据：《广告法》第26条、《房地产广告发布规定》第4/7/10/12/16/17/18/20条、
// 《房地产经纪管理办法》、住建部《关于规范房地产经纪服务的意见》(2023)、
// 2026 年各地《关于规范房地产领域网络信息传播秩序的通知》。
// level: block=禁止发布（硬红线）/ replace=建议改写 / warn=提示确认

// 文本归一化：把常见的绕过写法（繁体、全角、空格插入、零宽字符）还原成简体紧凑串。
// 扫描一律基于归一化文本进行，返回给用户的命中词仍取自原文，便于举证。
// 注意：这不是"看懂语义"，只是提高规则匹配对伪装写法的覆盖，仍有同音字等固有局限。
const TRAD_TO_SIMP = {
  '學': '学', '區': '区', '書': '书', '對': '对', '簽': '签', '約': '约', '證': '证',
  '戶': '户', '諾': '诺', '穩': '稳', '賺': '赚', '漲': '涨', '資': '资', '報': '报',
  '間': '间', '買': '买', '養': '养', '貸': '贷', '壓': '压', '網': '网', '級': '级',
  '頂': '顶', '絕': '绝', '僅': '仅', '險': '险', '獨': '独', '選': '选', '擇': '择',
  '墊': '垫', '傭': '佣', '點': '点', '認': '认', '購': '购', '馬': '马', '實': '实',
  '調': '调', '現': '现', '盤': '盘', '機': '机', '錯': '错', '過': '过', '無': '无',
  '虧': '亏', '價': '价', '編': '编', '劇': '剧', '繹': '绎', '擺': '摆', '虛': '虚',
  '構': '构', '隨': '随', '風': '风', '財': '财', '龍': '龙', '脈': '脉', '掃': '扫',
  '碼': '码', '維': '维', '轉': '转', '賬': '账', '線': '线', '臺': '台', '萬': '万',
  '樓': '楼', '園': '园', '產': '产', '權': '权', '賠': '赔', '賭': '赌', '競': '竞',
  '長': '长', '門': '门', '開': '开', '關': '关', '餘': '余', '萬': '万',
};

function normalizeText(text) {
  var s = text == null ? '' : String(text);
  try {
    if (typeof s.normalize === 'function') s = s.normalize('NFKC'); // 全角字母数字 → 半角
  } catch (e) {}
  s = s.replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, ''); // 零宽字符/软连字符
  // 剥离 emoji 与装饰符号：辅助平面 emoji 用代理对匹配（兼容不支持 u flag 的运行环境），
  // BMP 段的杂项符号/装饰/选择符单列。否则 "学😀区房" 这类插表情写法会绕过规则匹配。
  s = s.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''); // 辅助平面（绝大多数 emoji）
  s = s.replace(/[\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u20E3]/g, ''); // BMP 符号/装饰/变体选择符/keycap
  s = s.replace(/\s+/g, ''); // 空格插入（含全角空格）
  s = s.replace(/[\u3400-\u9fff]/g, function (ch) { return TRAD_TO_SIMP[ch] || ch; });
  return s;
}

const RULES = [
  {
    id: 'school_promise', level: 'block', group: '教育承诺',
    law: '《广告法》第26条 / 《房地产广告发布规定》第18条：不得承诺办理户口、就业、升学',
    reason: '不得使用"学区房/对口/保证入学"等明示或暗示入学资格的表述',
    suggestion: '改为"周边有 XX 学校（教育资源以教育主管部门当年公布为准，不作入学承诺）"',
    patterns: ['学区房', '学位房', '书包房', '对口名校', '签约入学', '保证入学', '包入学', '包上学', '必上', '直升', '名校对口', '学位未占用', '落户承诺', '包落户'],
  },
  {
    id: 'appreciation', level: 'block', group: '收益承诺',
    law: '《广告法》第26条 / 《房地产广告发布规定》第4条：不得含升值或投资回报承诺',
    reason: '不得承诺升值、投资回报、稳赚',
    suggestion: '改为客观描述房屋本身条件，价格以实际成交与合同为准',
    patterns: ['稳赚', '必涨', '保值增值', '投资回报', '升值空间', '买到就是赚到', '翻倍', '包升值', '只涨不跌', '抄底', '躺赚', '收益率', '租金回报率', '以租养贷无压力'],
  },
  {
    id: 'time_distance', level: 'replace', group: '位置表述',
    law: '《广告法》第26条 / 《房地产广告发布规定》第4条：不得以到达具体参照物所需时间表示项目位置',
    reason: '"X分钟到地铁/XX"属禁止性位置表述',
    suggestion: '改为"距 XX 约 X 米"（以实测距离为准），或删除',
    patterns: [/步行\s*\d+\s*分钟/, /\d+\s*分钟(到|直达|抵达)(地铁|商圈|学校|医院|XX)/, /地铁(步行)?\s*\d+\s*分钟/, /十分钟(到|直达)/, /\d+\s*分钟生活圈/],
  },
  {
    id: 'absolute_terms', level: 'replace', group: '绝对化用语',
    law: '《广告法》第9条 / 市场监管提醒告诫书：不得使用国家级、最高级、最佳等绝对化用语',
    reason: '绝对化与最低价表述易构成虚假宣传',
    suggestion: '改为具体、可验证的描述，价格须明码标价并明示有效期',
    patterns: ['最低价', '最便宜', '全网最低', '最高级', '最佳', '第一', '顶级', '绝无仅有', '零风险', '百分百', '100%', '史上最', '独一份', '唯一选择'],
  },
  {
    id: 'loan_finance', level: 'block', group: '金融与价格',
    law: '《房地产广告发布规定》第10/16/17条：价格须明示有效期；不得含融资或变相融资；贷款须载明银行名称及额度年期',
    reason: '零首付/包贷款/具体利率数字均属高危，且利率与首付政策随时变化',
    suggestion: '删除具体利率与首付数字；改为"贷款条件以银行审批为准"，如涉贷款须注明银行名称、额度、年期',
    patterns: ['零首付', '首付贷', '垫资', '包贷款', '包批贷', '利率降到', '利率下调至', '首付降至', '一成首付', '返佣', '返点', /\d+(\.\d+)?%\s*(利率|房贷)/, /首付\s*\d+\s*成/],
  },
  {
    id: 'policy_claim', level: 'block', group: '政策信息',
    law: '2026 年各地《规范房地产领域网络信息传播秩序的通知》：禁传播未经核实的政策调整信息',
    reason: '静态政策词极易过期，把过期政策当当日热点即构成不实信息',
    suggestion: '政策一律不写具体数字与结论，改为"以当地主管部门最新公布为准"',
    patterns: ['认房不认贷已落地', '限购取消', '限购放开', '马上涨价', '政策马上出', '新政已实施', '利率已下调', '首付已降至', '买房最佳时机', '现在是入手最好时机'],
  },
  {
    id: 'market_anxiety', level: 'replace', group: '市场情绪',
    law: '2026 年各地通知：禁"唱衰/崩盘"等极端片面表述、禁刻意制造市场焦虑',
    reason: '制造焦虑与极端预测属重点整治对象',
    suggestion: '改为中性、客观、可核实的信息陈述',
    patterns: ['崩盘', '暴涨', '暴跌', '再不买就晚了', '最后机会', '错过再无', '血亏', '房价要涨', '房价要跌', '抄底窗口', '高位接盘'],
  },
  {
    id: 'false_scene', level: 'warn', group: '内容真实性',
    law: '2026 年各地通知：禁"移花接木、虚假特价、虚构情节、剧情演绎"误导购房群众',
    reason: '案例/客户故事须真实、脱敏并获授权；演绎内容须显著标注',
    suggestion: '确认素材真实并已获当事人同意；如为演绎，须在显著位置标注"情景演绎"',
    patterns: ['剧情演绎', '摆拍', '虚构案例', '编的故事', '随便编', '客户原名', '真实姓名'],
  },
  {
    id: 'superstition', level: 'block', group: '封建迷信',
    law: '《房地产广告发布规定》第8条：不得含风水、占卜等封建迷信内容',
    reason: '风水类表述禁止',
    suggestion: '删除',
    patterns: ['风水', '旺宅', '聚财', '招财', '龙脉', '化煞', '财位'],
  },
  {
    id: 'privacy_leak', level: 'block', group: '个人信息',
    law: '《个人信息保护法》：不得违规泄露客户个人信息',
    reason: '文案中不得出现客户手机号、姓名等个人信息',
    suggestion: '删除并改用脱敏称呼（如"一位客户"）',
    patterns: [/1[3-9]\d{9}/, /微信号?\s*[:：]?\s*[a-zA-Z0-9_-]{6,}/],
  },
  {
    id: 'offsite_contact', level: 'block', group: '站外导流',
    law: '四平台社区规范：个人号不得在内容中留联系方式引导站外交易',
    reason: '短视频文案内不得放微信/电话/二维码/外链',
    suggestion: '改用"平台内咨询 / 主页官方组件"；联系方式只在小程序站内由客户主动发起时展示',
    patterns: ['加微信', '加V', '私信发你', '扫码加', '二维码领取', '站外', '私下转账', '线下付款', '平台外成交'],
  },
];

// 房源发布前的必载事项检查（对结构化字段，不是对文案）
const REQUIRED_DISCLOSURES = [
  { key: 'areaType', label: '面积口径', law: '《房地产广告发布规定》第4条：面积应表明为建筑面积或套内建筑面积', check: function (l) { return !!(l.area_type || l.areaType) && !!l.area; } },
  { key: 'priceValid', label: '价格有效期', law: '《房地产广告发布规定》第10条：价格应明示有效期限', check: function (l) { return !!l.price_valid_until; } },
  { key: 'verifyCode', label: '房源核验 / 业主委托', law: '《房地产经纪管理办法》：经委托人书面同意并核验后方可发布', check: function (l) { return !!l.verify_code || l.source_type === 'landlord' || l.source_type === 'owner'; } },
  { key: 'agency', label: '机构备案与从业人员', law: '住建部 2023 意见：线上宣传应主动公示机构备案信息与从业人员信息', check: function (l) { return l.source_type !== 'agent' || (!!l.agency_name && !!l.agent_name); } },
  {
    key: 'planning', label: '规划中设施标注', law: '《房地产广告发布规定》第12条：规划/建设中设施须注明',
    check: function (l) {
      // 组合配套/描述/学区文本：出现规划或在建类设施描述，必须显式带"规划中/建设中"标注。
      var s = normalizeText([l.facilities, l.description, l.school_zone].filter(Boolean).join(' '));
      // 只拦截"用未来兑现口吻宣传配套却未标注状态"的情形；
      // 已经写了"规划中/建设中/尚未开通"的，本身即完成标注，不再要求。
      var hasFuture = /待建|在建|拟建|即将开通|未来开通|规划待开通/.test(s);
      var hasMark = /规划中|建设中|尚未建成|尚未开通|规划待建/.test(s);
      return !hasFuture || hasMark;
    },
  },
];

// 合规尾板：按赛道与房源来源生成必须随文案附带的说明
function buildDisclosure(ctx) {
  var lines = [];
  var v = ctx && ctx.vertical === 'property' ? 'property' : 'rental';
  var src = ctx && ctx.sourceType;
  lines.push('本内容仅作房源信息介绍，不构成要约或承诺，具体以现场核验与书面合同为准。');
  if (v === 'property') {
    lines.push('面积按' + (ctx && ctx.areaType ? ctx.areaType : '建筑面积') + '表述；价格有效期以公示为准。');
  } else {
    lines.push('租金、押付方式、租期与退租条款以租赁合同为准。');
  }
  if (src === 'agent') {
    lines.push('发布主体：' + (ctx && ctx.agencyName ? ctx.agencyName : '（经纪机构名称待填）') + '；从业人员：' + (ctx && ctx.agentName ? ctx.agentName : '（待填）') + '；房源核验码：' + (ctx && ctx.verifyCode ? ctx.verifyCode : '（待填）') + '。');
  }
  lines.push('周边交通、商业、教育等配套以政府主管部门及现场实际为准；规划或建设中设施已注明，不作入学、落户、升学承诺，不作升值或投资回报承诺。');
  lines.push('贷款条件以银行审批为准；政策以当地主管部门最新公布为准。');
  return lines.join('\n');
}

module.exports = {
  RULES: RULES,
  REQUIRED_DISCLOSURES: REQUIRED_DISCLOSURES,
  buildDisclosure: buildDisclosure,
  normalizeText: normalizeText,
};

  };

  /* ---- utils/compliance.js ---- */
  __defs["utils/compliance.js"] = function (module, exports, require) {
// 合规后置层 —— 生成之后、发布之前的确定性校验
// 关键原则：不依赖提示词、不依赖模型自觉。扫描是规则匹配，结果可复现、可举证。

const R = require('../data/compliance-rules.js');

function matchRule(rule, text) {
  var hits = [];
  // 归一化文本用于匹配（覆盖繁体/空格/全角/零宽绕过）；原文仅用于回显命中词。
  var norm = R.normalizeText(text);
  rule.patterns.forEach(function (p) {
    if (p instanceof RegExp) {
      // 正则也走归一化文本，确保 \s* 等空白写法与去空格后仍能匹配
      var m = norm.match(p);
      if (m) hits.push(m[0]);
    } else if (norm.indexOf(R.normalizeText(p)) >= 0) {
      // 命中词优先回显原文中的对应片段（若有），否则回显归一化词，便于用户定位
      hits.push(text.indexOf(p) >= 0 ? p : R.normalizeText(p));
    }
  });
  return hits;
}

// 扫描文案：返回命中项、是否可发布、合规尾板
function scanText(text, ctx) {
  var t = String(text || '');
  var hits = [];
  R.RULES.forEach(function (rule) {
    var matched = matchRule(rule, t);
    if (matched.length) {
      hits.push({
        id: rule.id,
        level: rule.level,
        group: rule.group,
        matched: matched.slice(0, 3),
        reason: rule.reason,
        suggestion: rule.suggestion,
        law: rule.law,
      });
    }
  });
  var blocked = hits.filter(function (h) { return h.level === 'block'; });
  return {
    passed: blocked.length === 0,
    blocked: blocked,
    hits: hits,
    disclosure: R.buildDisclosure(ctx || {}),
    scannedAt: new Date().toISOString(),
    ruleVersion: '2026-11-21',
  };
}

// 房源结构化字段的必载事项检查
function scanListing(listing) {
  var missing = [];
  R.REQUIRED_DISCLOSURES.forEach(function (d) {
    var ok = false;
    try { ok = d.check(listing || {}); } catch (e) { ok = false; }
    if (!ok) missing.push({ key: d.key, label: d.label, law: d.law });
  });
  var textHits = scanText(
    [listing.title, listing.description, listing.facilities, listing.school_zone].filter(Boolean).join('\n'),
    { vertical: listing.vertical, sourceType: listing.source_type, areaType: listing.area_type }
  );
  return {
    passed: missing.length === 0 && textHits.passed,
    missing: missing,
    textScan: textHits,
    disclosure: R.buildDisclosure({
      vertical: listing.vertical,
      sourceType: listing.source_type,
      areaType: listing.area_type,
      agencyName: listing.agency_name,
      agentName: listing.agent_name,
      verifyCode: listing.verify_code,
    }),
  };
}

// 把扫描结果序列化成可存库的留痕（不存全文，只存命中摘要）
function toAudit(result) {
  return JSON.stringify({
    v: result.ruleVersion,
    at: result.scannedAt,
    passed: result.passed,
    hits: result.hits.map(function (h) { return { id: h.id, level: h.level, m: h.matched }; }),
  });
}

// 合规兜底话术：命中硬红线时替换违规文本，保证出网与落库的都是安全内容。
function safeFallback(ctx) {
  var v = ctx && ctx.vertical === 'property' ? 'property' : 'rental';
  var base = v === 'property'
    ? '这套房源的具体情况，以现场核验和书面合同为准。价格、面积与配套信息以证照及主管部门公布为准，欢迎通过平台内咨询了解详情。'
    : '这套房源的具体情况，以现场核验和租赁合同为准。租金、押付方式与租期以合同约定为准，欢迎通过平台内咨询了解详情。';
  return base;
}

// 人性化提示（给前端展示）
function summarize(result) {
  if (result.passed && !result.hits.length) return '合规扫描通过，未发现违禁表述。';
  var parts = result.hits.map(function (h) {
    return (h.level === 'block' ? '【禁止】' : h.level === 'replace' ? '【建议改写】' : '【请确认】') + h.group + '：' + h.matched.join('、') + ' → ' + h.suggestion;
  });
  return parts.join('\n');
}

module.exports = {
  scanText: scanText,
  scanListing: scanListing,
  toAudit: toAudit,
  summarize: summarize,
  safeFallback: safeFallback,
  buildDisclosure: R.buildDisclosure,
  RULES: R.RULES,
};

  };

  /* ---- utils/local-copy.js ---- */
  __defs["utils/local-copy.js"] = function (module, exports, require) {
// 零算力文案引擎
// 纯本地：模板槽位填充 + 选题相关性排序 + 确定性合规自愈。
// 全程不发起网络请求、不调用大模型、不消耗 token —— 断网也能出稿。
//
// 输出结构与 utils/distill.js 保持一致，页面可以在「零算力 / 云端增强」之间无缝切换。

const T = require('../data/copy-templates.js');
const RENTAL = require('../data/rental.js');
const PROPERTY = require('../data/property.js');
const IP_RENTAL = require('../data/ip-framework.js');
const IP_PROPERTY = require('../data/ip-framework-property.js');
const compliance = require('./compliance.js');

const SRC = {
  rental: { industry: RENTAL, ip: IP_RENTAL },
  property: { industry: PROPERTY, ip: IP_PROPERTY },
};

const DEFAULT_PLATFORMS = ['xhs', 'douyin', 'sph', 'kuaishou'];

// ===== 随机：可复现的种子随机，避免「同一批四条一模一样」 =====
function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  if (!arr || !arr.length) return '';
  return arr[Math.floor(rng() * arr.length)];
}

function pickMany(rng, arr, n) {
  const copy = (arr || []).slice();
  const out = [];
  while (copy.length && out.length < n) {
    out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0]);
  }
  return out;
}

function fill(tpl, vars) {
  let s = String(tpl || '');
  Object.keys(vars).forEach(function (k) {
    s = s.split('{' + k + '}').join(vars[k] == null ? '' : String(vars[k]));
  });
  return s;
}

// ===== 语义相关性：用 2-gram 交集给素材打分，让文案贴题 =====
function bigrams(text) {
  const s = String(text || '').replace(/[\s，。、！？,.!?「」【】（）()]/g, '');
  const out = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

function score(text, topic) {
  if (!topic) return 0;
  const tb = bigrams(topic);
  if (!tb.length) return 0;
  const s = String(text || '');
  let hit = 0;
  tb.forEach(function (g) {
    if (s.indexOf(g) >= 0) hit += 1;
  });
  return hit;
}

// 相关度高的排前面，其余随机补充，保证「贴题」又「不重复」
function pool(list, topic, rng, topN) {
  const scored = list.map(function (s, i) {
    return { s: s, i: i, sc: score(s, topic) };
  });
  scored.sort(function (a, b) {
    return b.sc - a.sc || a.i - b.i;
  });
  const head = scored
    .slice(0, topN)
    .filter(function (x) { return x.sc > 0; })
    .map(function (x) { return x.s; });
  if (head.length >= 2) {
    const rest = list.filter(function (x) { return head.indexOf(x) < 0; });
    return head.concat(pickMany(rng, rest, Math.min(rest.length, 3)));
  }
  return pickMany(rng, list, Math.min(list.length, topN));
}

// ===== 合规：软化 + 自愈 =====
function softenText(text) {
  let s = String(text || '');
  T.SOFTEN.forEach(function (pair) {
    s = s.split(pair[0]).join(pair[1]);
  });
  return s;
}

function safeTopic(topic) {
  return softenText(String(topic || '')).replace(/\s+/g, ' ').trim();
}

// 剥掉疑问式尾巴，得到能塞进句子的名词短语：
// "独立电表怎么查" → "独立电表"；"商住公寓的坑" → "商住公寓"
function shortTopic(topic) {
  let s = String(topic || '').trim();
  // 只要出现"怎么/如何/怎样/咋"，后面基本都是疑问部分，直接截掉
  s = s.replace(/(怎么|如何|怎样|咋).*$/, '');
  s = s.replace(/(有哪些|是什么|什么意思|要注意什么|注意什么|要注意|有哪些坑|的坑)$/g, '');
  s = s.replace(/[？?！!。，,、；;\s]+$/, '');
  s = s.replace(/的$/, '').trim();
  return s || String(topic || '').trim();
}

function blockedWords(scan) {
  const out = [];
  (scan.hits || []).forEach(function (h) {
    if (h.level === 'block') (h.matched || []).forEach(function (w) { out.push(w); });
  });
  return out;
}

function dropBlocked(text, scan) {
  const words = blockedWords(scan);
  if (!words.length) return '';
  const kept = String(text || '').split('\n').filter(function (line) {
    return !words.some(function (w) { return w && line.indexOf(w) >= 0; });
  });
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// 依次尝试：软化 → 删句；都过不了才放弃这一条。
// 注意：软化是无条件执行的（不只是为了过扫描），"学区"这类边缘表述统一改成中性说法。
function makeSafe(text, vertical) {
  const softened = softenText(String(text || ''));
  let scan = compliance.scanText(softened, { vertical: vertical });
  if (scan.passed) return softened;

  const dropped = dropBlocked(softened, scan);
  if (dropped && dropped.length >= 80) {
    scan = compliance.scanText(dropped, { vertical: vertical });
    if (scan.passed) return dropped;
  }
  return '';
}

// ===== 变量池 =====
function makeVars(p) {
  const vertical = p.vertical === 'property' ? 'property' : 'rental';
  const L = T.LANGS[vertical];
  const src = SRC[vertical];
  const rng = p.rng;
  const topic = p.topic || '';

  // 痛点：先取与选题真正相关的（"押金"就只用跟押金有关的痛点），
  // 一条都不相关时才退回随机池 —— 宁可少变化，也不要跑题
  const relPains = src.industry.PAIN_POINTS
    .map(function (x) { return { x: x, sc: score(x, topic) }; })
    .filter(function (o) { return o.sc > 0; })
    .sort(function (a, b) { return b.sc - a.sc; })
    .map(function (o) { return o.x; });
  const otherPains = src.industry.PAIN_POINTS.filter(function (x) { return relPains.indexOf(x) < 0; });
  const pains = relPains.length
    ? relPains.concat(pickMany(rng, otherPains, 2))
    : pickMany(rng, src.industry.PAIN_POINTS, 4);
  const sells = pool(src.industry.SELLING_POINTS, topic, rng, 5);
  const tips = pickMany(rng, pool(T.TIPS[vertical], topic, rng, 7), 3);
  const realTopic = topic || pick(rng, src.industry.HOT_TOPIC_SEEDS);

  // 人群优先取与选题最贴近的那个（"毕业季"就找毕业生，而不是自由职业者）
  // 默认排除"投资/配置"类人群：房产内容不做投资暗示，选题本身讲投资时才放行
  const audPool = src.industry.AUDIENCES.filter(function (a) {
    return topic.indexOf('投资') >= 0 || a.indexOf('投资') < 0;
  });
  const audScored = audPool.map(function (a) {
    return { a: a, sc: score(a, topic) };
  }).sort(function (x, y) { return y.sc - x.sc; });
  const audience = (audScored[0] && audScored[0].sc > 0) ? audScored[0].a : pick(rng, audPool);

  return {
    topic: realTopic,
    tt: shortTopic(realTopic),
    field: L.field,
    verb: L.verb,
    doc: L.doc,
    owner: L.owner,
    who: L.who,
    deal: L.deal,
    unit: L.unit,
    moveIn: L.moveIn,
    audience: audience,
    pain: pains[0],
    sell: pick(rng, sells),
    tips1: tips[0] || T.TIPS[vertical][0],
    tips2: tips[1] || T.TIPS[vertical][1],
    tips3: tips[2] || T.TIPS[vertical][2],
    num: 3 + Math.floor(rng() * 7),
    _pains: pains,
    _painsRel: relPains,
  };
}

function skeletonByKey(key) {
  return T.SKELETONS.find(function (s) { return s.key === key; }) || T.SKELETONS[0];
}

// 中文骨架描述 → key（"避坑警告式：用损失厌恶驱动完播"）
function skeletonKeyFromLabel(label) {
  const s = String(label || '');
  const hit = T.SKELETONS.find(function (sk) { return s.indexOf(sk.name) === 0 || s.indexOf(sk.name) >= 0; });
  return hit ? hit.key : '';
}

function pickHook(rng, sk, platformKey) {
  const prefer = sk.hooks.filter(function (h) {
    return !h.t.length || h.t.indexOf(platformKey) >= 0;
  });
  return pick(rng, prefer.length ? prefer : sk.hooks).s;
}

function pickCta(rng, platformKey) {
  const prefer = T.CTAS.filter(function (c) { return c.t.indexOf(platformKey) >= 0; });
  return pick(rng, prefer.length ? prefer : T.CTAS).s;
}

function platformName(vertical, key) {
  const tone = SRC[vertical].industry.PLATFORM_TONE[key];
  return (tone && tone.name) || key;
}

// ===== 平台装饰：同一骨架在小红书/抖音/视频号/快手要长得不一样 =====
function decorate(p) {
  const st = T.PLATFORM_STYLE[p.platformKey] || T.PLATFORM_STYLE.xhs;
  let head = p.hook;
  if (p.platformKey === 'kuaishou') head = '老铁们，' + head;

  let segs = p.body.slice();
  // 抖音/快手要短：去掉最后一段收尾
  if ((p.platformKey === 'douyin' || p.platformKey === 'kuaishou') && segs.length > 2) {
    segs = segs.slice(0, segs.length - 1);
  }
  const bodyText = st.emoji.length
    ? segs.map(function (s, i) { return st.emoji[i % st.emoji.length] + ' ' + s; }).join('\n\n')
    : segs.join('\n\n');

  let text = head + '\n\n' + bodyText + '\n\n' + p.cta;
  if (st.split) {
    // 口播节奏：句号断行
    text = text.replace(/。/g, '。\n').replace(/\n{3,}/g, '\n\n');
  }
  text = text.replace(/[ \t]+\n/g, '\n').trim();

  const tags = pickMany(p.rng, T.LANGS[p.vertical].tags, st.tags).concat([st.extraTag]).join(' ');
  return text + '\n\n' + tags;
}

function composeOne(p) {
  const vertical = p.vertical === 'property' ? 'property' : 'rental';
  const rng = p.rng;
  const sk = skeletonByKey(p.skeletonKey);
  const vars = Object.assign({}, p.vars);
  if (sk.key === 'list') vars.num = 3;

  // 钩子已经用过这个痛点，正文就换一个；只在"相关痛点"里换，避免跑题
  const relPool = (p.vars._painsRel && p.vars._painsRel.length) ? p.vars._painsRel : (p.vars._pains || []);
  const alt = relPool.filter(function (x) { return x !== vars.pain; });
  const varsBody = Object.assign({}, vars, {
    pain: alt.length ? pick(rng, alt) : vars.pain,
  });

  const hook = fill(pickHook(rng, sk, p.platformKey), vars);
  const group = sk.bodies[Math.floor(rng() * sk.bodies.length)];
  const body = group.map(function (tpl) { return fill(tpl, varsBody); });
  const cta = fill(pickCta(rng, p.platformKey), varsBody);

  return decorate({ vertical: vertical, platformKey: p.platformKey, hook: hook, body: body, cta: cta, rng: rng });
}

// 组装一条：最多换 4 次角度，直到合规扫描通过
function safeCompose(p) {
  for (let i = 0; i < 4; i++) {
    const text = composeOne(p);
    const safe = makeSafe(text, p.vertical);
    if (safe) return safe;
  }
  return '';
}

// ===== ① 选题 + 热点 → 多平台文案 =====
function generateFromTopic(params) {
  const vertical = params.vertical === 'property' ? 'property' : 'rental';
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : DEFAULT_PLATFORMS;
  const topic = safeTopic(params.topic).slice(0, 24);
  if (!topic) throw new Error('请输入选题');

  // 热点只做「辅助角度」，且只使用软化后不变的安全词，避免生硬插入敏感政策
  const hot = (params.hotKeywords || []).map(String).filter(function (w) {
    return w && softenText(w) === w;
  });
  const seed = hashSeed(topic + '|' + hot.join(',') + '|' + Date.now() + '|' + Math.random());
  const rng = makeRng(seed);

  const styleKey = skeletonKeyFromLabel(params.style);
  const order = T.SKELETONS.map(function (s) { return s.key; });
  const results = [];

  platformKeys.forEach(function (key, i) {
    let skKey = '';
    if (i === 0 && styleKey) skKey = styleKey;
    else skKey = order[(order.indexOf(styleKey) + i) % order.length] || order[i % order.length];

    const vars = makeVars({ vertical: vertical, topic: topic, rng: rng });
    const text = safeCompose({ vertical: vertical, platformKey: key, skeletonKey: skKey, vars: vars, rng: rng });
    if (!text) return;

    // 勾了热点：用一句口语化的引子把热点带进来（放在最前，不打断钩子→正文的节奏）
    let finalText = text;
    if (hot.length && key !== 'douyin' && key !== 'kuaishou') {
      finalText = '最近「' + hot[0] + '」这个话题，被问了很多次。\n\n' + text;
    }
    results.push({ platformKey: key, platformName: platformName(vertical, key), text: finalText });
  });

  if (!results.length) throw new Error('本地引擎未能生成合规文案，请换个选题再试');
  return results;
}

// ===== ② 爆款文案 → 本地蒸馏骨架 → 翻拍 =====
function analyzeSource(text) {
  const t = String(text || '');
  let best = { key: 'pain', label: '痛点直击式', score: 0 };
  T.SKELETON_SIGNALS.forEach(function (sig) {
    let sc = 0;
    sig.words.forEach(function (w) { if (t.indexOf(w) >= 0) sc += sig.weight; });
    if (sig.regex && sig.regex.test(t)) sc += sig.weight;
    if (sc > best.score) best = { key: sig.key, label: sig.label, score: sc };
  });

  const sentences = t.split(/[。！？!?\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
  const first = sentences[0] || '';
  let hookType = '陈述式';
  if (/[？?]/.test(first) || first.indexOf('为什么') >= 0) hookType = '提问式';
  else if (/^\d/.test(first) || /[一二三四五六七八九十]\s*(个|条|步|点)/.test(first)) hookType = '数字冲击式';
  else if (/(别|不要|千万|警惕)/.test(first)) hookType = '警告式';
  else if (first.indexOf('我') >= 0) hookType = '第一人称式';
  else if (first.indexOf('你') >= 0) hookType = '对话式';

  const total = sentences.reduce(function (n, s) { return n + s.length; }, 0);
  const avg = sentences.length ? Math.round(total / sentences.length) : 0;
  const pace = avg <= 12 ? '快' : avg <= 22 ? '中' : '慢';

  let emotion = '共鸣';
  if (/(钱|省|亏|坑|押金|成本)/.test(t)) emotion = '损失厌恶';
  else if (/(怕|焦虑|难|累|慌|压力)/.test(t)) emotion = '焦虑';
  else if (/(真相|原来|竟然|秘密|关键)/.test(t)) emotion = '好奇';

  const essence = (T.SKELETONS.find(function (s) { return s.key === best.key; }) || {}).essence || '';
  const summary = '骨架：' + best.label + '（' + essence + '）｜ 钩子：' + hookType +
    ' ｜ 节奏：' + sentences.length + ' 句、平均 ' + avg + ' 字，' + pace +
    ' ｜ 情绪触发：' + emotion;

  return { key: best.key, label: best.label, hookType: hookType, pace: pace, emotion: emotion, summary: summary };
}

function distillGeneric(params) {
  const vertical = params.vertical === 'property' ? 'property' : 'rental';
  const platformKeys = params.platformKeys && params.platformKeys.length ? params.platformKeys : DEFAULT_PLATFORMS;
  const srcText = [params.sourceText, params.sceneDesc, params.subtitle].filter(Boolean).join('\n');
  if (!srcText.trim()) throw new Error('请先粘贴文案或填写视频信息');

  const analysis = analyzeSource(srcText);
  let topic = safeTopic(params.topic);
  if (!topic) {
    const safeSeeds = SRC[vertical].industry.HOT_TOPIC_SEEDS.filter(function (w) { return softenText(w) === w; });
    topic = safeSeeds.length ? safeSeeds[0] : (vertical === 'property' ? '买房避坑' : '租房避坑');
  }

  const seed = hashSeed(srcText.slice(0, 80) + '|' + topic + '|' + Date.now() + '|' + Math.random());
  const rng = makeRng(seed);
  const results = [];

  platformKeys.forEach(function (key, i) {
    const skKey = i === 0 ? analysis.key : T.SKELETONS[(i + 1) % T.SKELETONS.length].key;
    const vars = makeVars({ vertical: vertical, topic: topic, rng: rng });
    const text = safeCompose({ vertical: vertical, platformKey: key, skeletonKey: skKey, vars: vars, rng: rng });
    if (text) results.push({ platformKey: key, platformName: platformName(vertical, key), text: text });
  });

  if (!results.length) throw new Error('本地引擎未能生成合规文案，请换个主题再试');
  return { skeleton: analysis.summary, results: results };
}

function distillFromText(params) {
  return distillGeneric(params);
}

function distillFromVideoDesc(params) {
  const res = distillGeneric(params);
  return { skeleton: res.skeleton.replace(/^骨架：/, '画面蒸馏：'), results: res.results };
}

// ===== ③ IP 四维框架批量生成（本地） =====
function findByKey(arr, key) {
  return (arr || []).find(function (x) { return x.key === key; }) || (arr || [])[0] || {};
}

function generateFrameworkBatch(params) {
  const vertical = params.vertical === 'property' ? 'property' : 'rental';
  const ip = SRC[vertical].ip;
  const direction = findByKey(ip.CONTENT_DIRECTIONS, params.directionKey);
  const model = findByKey(ip.MODELS, params.modelKey);
  const hook = findByKey(ip.HOOKS, params.hookKey);
  const topicObj = findByKey(ip.TOPIC_BANK, params.topicKey);

  const count = Math.max(1, Math.min(20, parseInt(params.count, 10) || 5));
  const subtopics = (topicObj.subtopics && topicObj.subtopics.length) ? topicObj.subtopics : [topicObj.name || ''];
  const recipe = T.MODEL_RECIPES[model.key] || T.MODEL_RECIPES.knowledge;
  const hookLines = T.HOOK_LINES[hook.key] || T.HOOK_LINES.curiosity;
  const seed = hashSeed([vertical, direction.key, model.key, hook.key, topicObj.key, Date.now(), Math.random()].join('|'));
  const rng = makeRng(seed);

  const out = [];
  const used = {};

  for (let i = 0; i < count; i++) {
    const custom = (params.subtopic || '').trim();
    const sub = i === 0 && custom ? custom : subtopics[i % subtopics.length];
    const safeSub = safeTopic(sub);
    let text = '';

    for (let attempt = 0; attempt < 3 && !text; attempt++) {
      const vars = makeVars({ vertical: vertical, topic: safeSub, rng: rng });
      // 框架批量要贴题：钩子/首段用与本子话题最相关的痛点
      if (vars._pains && vars._pains.length) vars.pain = vars._pains[0];
      // 同一条里每段用不同痛点，避免"首付凑不齐"连续出现三次
      const painList = (vars._pains || [vars.pain]).slice();
      // 钩子不一定用到痛点，所以从 -1 开始，让第一次取到的是最相关的那个
      let painIdx = -1;
      const nextPain = function () {
        painIdx = (painIdx + 1) % painList.length;
        return painList[painIdx];
      };

      const lines = [fill(pick(rng, hookLines), vars)];

      recipe.forEach(function (seg) {
        const segVars = Object.assign({}, vars, { pain: nextPain() });
        if (seg === 'cta') {
          lines.push(fill(pickCta(rng, ''), vars));
          return;
        }
        if (seg === 'steps') {
          // 步骤必须按顺序：第一步 → 第二步 → 第三步，末尾补一句收尾
          const steps = T.SEGMENTS.steps.slice(0, 3).map(function (s) { return fill(s, segVars); });
          lines.push(steps.join('\n') + '\n就这三步，顺序别乱。');
          return;
        }
        lines.push(fill(pick(rng, T.SEGMENTS[seg] || T.SEGMENTS.cause), segVars));
      });

      const candidate = makeSafe(lines.join('\n\n').replace(/\n{3,}/g, '\n\n'), vertical);
      if (candidate && !used[candidate]) {
        used[candidate] = 1;
        text = candidate;
      }
    }

    if (text) {
      out.push({ index: i + 1, subtopic: sub, directionName: direction.name, text: text });
    }
  }

  if (!out.length) throw new Error('本地引擎未能生成合规文案，请换一组框架再试');
  return out;
}

module.exports = {
  ENGINE: 'local-zero-token',
  generateFromTopic: generateFromTopic,
  distillFromText: distillFromText,
  distillFromVideo: distillFromVideoDesc,
  generateFrameworkBatch: generateFrameworkBatch,
  analyzeSource: analyzeSource,
  softenText: softenText,
  safeTopic: safeTopic,
};

  };

  global.HDCopyCore = {
    copy: __require("utils/local-copy.js"),
    templates: __require("data/copy-templates.js"),
    compliance: __require("utils/compliance.js")
  };
})(typeof window !== "undefined" ? window : globalThis);
