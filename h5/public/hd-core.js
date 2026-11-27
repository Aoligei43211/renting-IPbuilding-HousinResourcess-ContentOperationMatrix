/* 自动生成，勿手改。源：data/*.js + utils/{local-copy,local-requirement,intent-score,listing-policy,compliance}.js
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

// ============ 三、6 大内容创作模型 ============
// 2026-11-27：原来只有 4 个，fun（尬段子）/warmth（递温度）被映射回「讲故事」，
// 用户点第 5、第 6 个方向时结构模型仍显示「模型一」，看着像没跳转。现补成一一对应。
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
  {
    key: 'fun',
    name: '模型五 · 抖包袱',
    structure: '反常开场 → 三翻四抖（预期连续落空）→ 反转 → 自嘲收尾',
    principles: '先立一个「正经」的预期，用三个具体细节把观众带进场景，第四下翻掉；反转必须落回自己身上（自嘲），不嘲笑客户',
    rentalExample: '客户说「随便看看」，结果从中午看到天黑，最后一句把我噎住了',
    promptHint: '开场给一个错位画面，中段用三段递进细节堆情绪，第四段反转，结尾自嘲一句收住，不喊口号不上价值',
  },
  {
    key: 'warmth',
    name: '模型六 · 递温度',
    structure: '一个具体的人 → 一个不起眼的细节 → 一次意外的善意 → 留白收尾',
    principles: '只讲一个细节，不写总结；情绪靠物件和动作承载（钥匙、纸条、多留的一床被子）；结尾不升华，留一句轻的话',
    rentalExample: '退租那天，房东阿姨把押金全退了，还塞给我一袋橘子',
    promptHint: '讲一个人和一件小事，细节具体到可拍（物件/动作/时间），结尾留白，不煽情、不上价值',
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

  /* ---- data/listing-schema.js ---- */
  __defs["data/listing-schema.js"] = function (module, exports, require) {
// 房源卡片 + 需求结构化定义
// 设计原则：房源是"事实对象"，字段未填写就不允许在文案里陈述。
// 需求字段分赛道，租房与买卖的决策链不同，CTA 也不同。

// 发布者身份（统一口径）：联系人分流只看 publisher_kind。
// - person（个人房东）→ 咨询只由城市管理员 / 主管理员承接，不直接给个人联系方式
// - org（中介/二房东/托管/装修代卖/法拍/开发商）→ 咨询直达推送该链接的发布者
// kind 决定分流；verticals 决定在哪个赛道出现；source_type 是给旧筛选器用的粗分类。
//
// 2026-11-27 按用户口径重排：
//   出租 = 中介 / 二房东 / 托管机构 / 房东直租
//   出售 = 中介 / 装修代卖 / 资产法拍 / 开发商（另保留「房东直售」给个人卖房，否则个人业主没有出口）
// 登录不要求选身份，只有发布房源时才定义（首页筛选里的身份只是筛别人发的房源）。
const PUBLISHER_TYPES = [
  { key: 'agent', name: '中介', kind: 'org', verticals: ['rental', 'property'], vertical: 'both', sourceType: 'agent' },
  { key: 'subletter', name: '二房东', kind: 'org', verticals: ['rental'], vertical: 'rental', sourceType: 'agent' },
  { key: 'operator', name: '托管机构', kind: 'org', verticals: ['rental'], vertical: 'rental', sourceType: 'agent' },
  { key: 'landlord', name: '房东直租', kind: 'person', verticals: ['rental'], vertical: 'rental', sourceType: 'landlord' },
  { key: 'renovation', name: '装修代卖', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent' },
  { key: 'auction', name: '资产法拍', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent' },
  { key: 'developer', name: '开发商', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent' },
  { key: 'owner', name: '房东直售', kind: 'person', verticals: ['property'], vertical: 'property', sourceType: 'owner' },
  // 旧数据的 key：名称要能显示，但不再出现在发布 / 筛选选项里（hidden）。
  { key: 'asset_auction', name: '资产法拍', kind: 'org', verticals: ['property'], vertical: 'property', sourceType: 'agent', hidden: true },
];

// 真实性凭证类型（必填之一 + 编号）：发布即声明，管理员审核时才核验原件。
const EVIDENCE_TYPES = [
  { key: 'verify_code', name: '房源核验码' },
  { key: 'entrust', name: '业主书面委托' },
  { key: 'property_cert', name: '不动产权证' },
  { key: 'business_license', name: '营业执照 + 委托' },
  { key: 'auction_notice', name: '法院/拍卖公告' },
  { key: 'other', name: '其他可核验凭证' },
];

// 审核状态：pending 待核验 / approved 已核验上架 / rejected 驳回
const AUDIT_STATUS = [
  { key: 'pending', name: '待核验' },
  { key: 'approved', name: '已核验' },
  { key: 'rejected', name: '已驳回' },
];

function publisherTypesFor(vertical) {
  var v = vertical === 'property' ? 'property' : 'rental';
  return PUBLISHER_TYPES.filter(function (t) {
    return !t.hidden && (t.verticals || []).indexOf(v) >= 0;
  });
}
function getPublisherType(key) {
  var k = String(key == null ? '' : key).trim();
  var hit = PUBLISHER_TYPES.find(function (t) { return t.key === k; });
  if (hit) return hit;
  // 没填身份时按房东直租兜底（发布页一定会传，这里只保护历史数据与异常入参）
  return PUBLISHER_TYPES.find(function (t) { return t.key === 'landlord'; });
}

// 展示用：空身份不显示任何字，未知身份显示「其他身份」，
// 不要用 getPublisherType().name 兜底——那会把没填身份的房源显示成「中介」。
function publisherName(key) {
  var k = String(key == null ? '' : key).trim();
  if (!k) return '';
  var hit = PUBLISHER_TYPES.find(function (t) { return t.key === k; });
  return hit ? hit.name : '其他身份';
}
function isOrgPublisher(key) { return getPublisherType(key).kind === 'org'; }

const VERTICALS = {
  rental: {
    key: 'rental',
    label: '租房',
    priceLabel: '月租金',
    priceUnit: '元/月',
    cta: '约看房',
    sourceTypes: publisherTypesFor('rental').map(function (t) { return { key: t.key, name: t.name }; }),
  },
  property: {
    key: 'property',
    label: '买房',
    priceLabel: '总价',
    priceUnit: '万元',
    cta: '算资质 / 预约带看',
    sourceTypes: publisherTypesFor('property').map(function (t) { return { key: t.key, name: t.name }; }),
  },
};

// 租房需求：预算 / 区域 / 户型（合租还是整租）/ 租期时间 / 入住时间
// B 降级路线（个人主体提审版）用这些确定性条件筛选，替代自然语言大模型抽取。
const RENTAL_REQUIREMENT = [
  { key: 'budget', label: '预算', hint: '例如 3000 以内 / 2500-3500', required: true },
  { key: 'location', label: '区域', hint: '例如 国贸附近 / 2号线沿线 / 海淀中关村', required: true },
  { key: 'rentType', label: '户型', hint: '合租单间 还是 整租一套', required: true },
  { key: 'term', label: '租期', hint: '例如 一年 / 半年 / 短租3个月', required: true },
  { key: 'moveIn', label: '入住时间', hint: '例如 随时 / 下个月 / 12月初', required: false },
];

// 买房需求：房源来源 / 价格 / 位置 / 周边配套 / 教育配套
const PROPERTY_REQUIREMENT = [
  { key: 'sourceType', label: '房源来源', hint: '中介房源 还是 房东直售', required: true },
  { key: 'budget', label: '预算', hint: '例如 总价 300万以内 / 首付 80万', required: true },
  { key: 'location', label: '位置', hint: '例如 学区周边 / 地铁沿线 / 某个区', required: true },
  { key: 'facilities', label: '周边配套', hint: '例如 地铁、商超、医院、公园', required: false },
  { key: 'school', label: '教育配套', hint: '例如 关注周边学校（不作入学承诺）', required: false },
];

// 房源卡片字段（发布表单与详情共用）
const LISTING_FIELDS = {
  // 「开间」已按合租分隔口径替换为更具体的隔间类型（2026-11-24 用户要求）
  rooms: ['一室', '两室', '三室', '四室及以上', '主卧独卫', '次卧', '厅卧'],
  orientation: ['朝南', '朝北', '南北通透', '朝东', '朝西'],
  decoration: ['毛坯', '简装', '精装', '豪装'],
  areaType: ['建筑面积', '套内建筑面积'],
  // 租期展示文案与数据库 term_months(integer, 单位：月) 一一对应。
  // 旧版本直接把「3个月」写进 integer 列，提交会报 invalid input syntax for type integer。
  termOptions: ['3个月', '6个月', '1年', '2年', '3年以上', '可协商'],
  termMonthsByIndex: [3, 6, 12, 24, 36, 0], // 0 = 可协商；数据库仍存整数
  moveInOptions: ['随时入住', '1个月内', '3个月内', '可协商'],
  facilityOptions: ['地铁', '公交', '商超', '菜市场', '医院', '公园', '健身房', '餐饮', '银行', '快递柜'],
  priceValidOptions: ['7天内', '30天内', '长期有效', '以合同为准'],
};

// 线索状态机
const LEAD_STATUS = [
  { key: 'new', name: '待联系', next: 'contacted' },
  { key: 'contacted', name: '已联系', next: 'toured' },
  { key: 'toured', name: '已带看', next: 'deal' },
  { key: 'deal', name: '已成交', next: null },
  { key: 'lost', name: '已流失', next: null },
];

const INQUIRY_INTENTS = [
  { key: 'consult', name: '咨询房源' },
  { key: 'tour', name: '预约看房' },
  { key: 'call', name: '电话沟通' },
];

function getVertical(key) {
  return VERTICALS[key] || VERTICALS.rental;
}

function getRequirementFields(vertical) {
  return vertical === 'property' ? PROPERTY_REQUIREMENT : RENTAL_REQUIREMENT;
}

function getStatusName(key) {
  var s = LEAD_STATUS.find(function (x) { return x.key === key; });
  return s ? s.name : '待联系';
}

function nextStatus(key) {
  var s = LEAD_STATUS.find(function (x) { return x.key === key; });
  return s ? s.next : null;
}

// 发布页收集的是人类可读文案；数据库 term_months 是整数月数。
// 统一在这里转换，避免「3个月 / 1年 / 可协商」被原样写进 integer 列。
function normalizeTermMonths(value, fallbackIndex) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(value);
  }
  var s = String(value).trim();
  var idx = LISTING_FIELDS.termOptions.indexOf(s);
  if (idx >= 0) return LISTING_FIELDS.termMonthsByIndex[idx];
  if (s === '可协商' || s === '协商' || /协商/.test(s)) return 0;
  var m = s.match(/^(\d+)\s*(?:个月|月)$/);
  if (m) return Number(m[1]);
  if (fallbackIndex !== undefined && fallbackIndex !== null) {
    var i = Number(fallbackIndex);
    if (Number.isInteger(i) && i >= 0 && i < LISTING_FIELDS.termMonthsByIndex.length) {
      return LISTING_FIELDS.termMonthsByIndex[i];
    }
  }
  return null;
}

// 详情展示用：把整数月数还原成中文口径；0 表示可协商，null/空表示未填写。
function termLabelFromMonths(months) {
  if (months === null || months === undefined || months === '') return '';
  var n = Number(months);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n === 0) return '可协商';
  if (n === 3) return '3个月';
  if (n === 6) return '6个月';
  if (n === 12) return '1年';
  if (n === 24) return '2年';
  if (n >= 36) return '3年以上';
  return n + '个月';
}

module.exports = {
  VERTICALS: VERTICALS,
  PUBLISHER_TYPES: PUBLISHER_TYPES,
  EVIDENCE_TYPES: EVIDENCE_TYPES,
  AUDIT_STATUS: AUDIT_STATUS,
  RENTAL_REQUIREMENT: RENTAL_REQUIREMENT,
  PROPERTY_REQUIREMENT: PROPERTY_REQUIREMENT,
  LISTING_FIELDS: LISTING_FIELDS,
  SHARED_ROOMS: ['主卧独卫', '次卧', '厅卧'],
  WHOLE_ROOMS: ['一室', '两室', '三室', '四室及以上'],
  LEAD_STATUS: LEAD_STATUS,
  INQUIRY_INTENTS: INQUIRY_INTENTS,
  getVertical: getVertical,
  getPublisherType: getPublisherType,
  publisherName: publisherName,
  publisherTypesFor: publisherTypesFor,
  isOrgPublisher: isOrgPublisher,
  getRequirementFields: getRequirementFields,
  getStatusName: getStatusName,
  nextStatus: nextStatus,
  normalizeTermMonths: normalizeTermMonths,
  termLabelFromMonths: termLabelFromMonths,
};

  };

  /* ---- data/cities.js ---- */
  __defs["data/cities.js"] = function (module, exports, require) {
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

  };

  /* ---- utils/local-requirement.js ---- */
  __defs["utils/local-requirement.js"] = function (module, exports, require) {
// 本地需求解析器（B 降级路线 / 提审版）
// 纯确定性规则：正则 + 词典抽取，不 require cloud、不联网、不消耗 token。
// 支持条件：预算 / 区域 / 户型（合租还是整租）/ 租期时间 / 入住时间 / 房源来源。
// 与 utils/requirement.js 导出同名 API，页面只需换一处 require 即可在「本地 / 云端」间切换。
//
// 设计约束：只抽取用户明说的字段，不推断政策/学区/利率；金额换算与查询口径沿用 requirement.toQuery。

const SCHEMA = require('../data/listing-schema.js');
const CITIES = require('../data/cities.js').CITIES;

// 常见商圈/地标（不是行政区划，只作为关键词，不作入学/升值承诺）
const LANDMARKS = ['国贸', '望京', '中关村', '三里屯', '五道口', '西单', '陆家嘴', '徐家汇', '静安寺', '天河城', '珠江新城', '科技园', '南山科技园', '光谷', '宽窄巷子', '解放碑'];

// 户型词典：把"两居/一室一厅/主卧独卫"归一到房源卡片 rooms 的取值。
const WHOLE_ROOMS = ['一室', '两室', '三室', '四室及以上'];
const SHARED_ROOMS = ['主卧独卫', '次卧', '厅卧'];
const ROOM_WORDS = [
  { re: /(四室|四居|4室|4居)/, room: '四室及以上' },
  { re: /(三室|三居|3室|3居)/, room: '三室' },
  { re: /(两室|二室|两居|二居|2室|2居)/, room: '两室' },
  { re: /(一室|一居|单间整租|开间|1室|1居)/, room: '一室' },
  { re: /(主卧独卫|主卧)/, room: '主卧独卫' },
  { re: /(次卧)/, room: '次卧' },
  { re: /(厅卧|客厅隔间)/, room: '厅卧' },
];

// 合租/整租意图词
const SHARED_WORDS = /(合租|拼租|与人合|室友|单间|隔间|主卧|次卧|厅卧)/;
const WHOLE_WORDS = /(整租|整套|独租|一家人|全家|自己住)/;

// 租期：归一到 LISTING_FIELDS.termOptions 的文案
const TERM_WORDS = [
  { re: /(半年|六个月|6个月)/, term: '6个月' },
  { re: /(一年|1年|十二个月|12个月|整年)/, term: '1年' },
  { re: /(两年|2年|24个月)/, term: '2年' },
  { re: /(三年|3年|三年以上)/, term: '3年以上' },
  { re: /(三个月|3个月|短租|季度)/, term: '3个月' },
  { re: /(可协商|商量|都行|灵活)/, term: '可协商' },
];

// 入住时间：归一到 moveInOptions
const MOVEIN_WORDS = [
  { re: /(随时|立刻|马上|即住)/, v: '随时入住' },
  { re: /(下个月|下月|一个月内)/, v: '1个月内' },
  { re: /(三个月内|3个月内|年底|下季度)/, v: '3个月内' },
  { re: /(未定|再说|可协商)/, v: '可协商' },
];

function firstMatch(text, table, key) {
  for (var i = 0; i < table.length; i++) {
    if (table[i].re.test(text)) return table[i][key];
  }
  return '';
}

// 预算：只取用户明说的数字，支持"8000""八千""300万""2500-3500""预算 3 千"
const CN_NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnDigits(s) {
  // 只处理常见的"八千/三千/两万/一万二"写法，复杂中文数字不强求
  var m = s.match(/^([一两二三四五六七八九十]+)(千|万|百)?$/);
  if (!m) return 0;
  var head = m[1];
  var n = 0;
  if (head.length === 1) n = CN_NUM[head] || 0;
  else if (head.length === 2 && head[0] === '十') n = 10 + (CN_NUM[head[1]] || 0);
  else if (head.length === 2) n = (CN_NUM[head[0]] || 0) * 10 + (CN_NUM[head[1]] || 0);
  if (!n) return 0;
  var unit = m[2] === '万' ? 10000 : m[2] === '千' ? 1000 : m[2] === '百' ? 100 : 1;
  return n * unit;
}

function parseBudget(text, vertical) {
  var s = String(text || '');
  // 区间优先：2500-3500 / 2500到3500 / 3000~4000，取上限作为预算
  var range = s.match(/(\d+(?:\.\d+)?|[\一两二三四五六七八九十]+[千万百]?)\s*[-~—至到]\s*(\d+(?:\.\d+)?|[\一两二三四五六七八九十]+[千万百]?)/);
  var numeral = range ? range[2] : '';
  if (!numeral) {
    // 中文数字（八千 / 两万）
    var cn = s.match(/([一两二三四五六七八九十]+)(千万|万|千|百)/);
    if (cn) numeral = cn[1] + cn[2];
  }
  if (!numeral) {
    var num = s.match(/(\d+(?:\.\d+)?)\s*(万|亿|千)?/);
    if (num) numeral = num[1] + (num[2] || '');
  }
  if (!numeral) return '';
  var value = 0;
  if (/\d/.test(numeral)) {
    value = parseFloat(numeral) || 0;
    if (/万/.test(numeral)) value *= 10000;
    else if (/亿/.test(numeral)) value *= 100000000;
    else if (/千/.test(numeral)) value *= 1000;
  } else {
    value = cnDigits(numeral);
  }
  if (!value || value < 100) return '';
  // 买房按"总价万元"说话时，用户说"300万"就是 3000000；toQuery 会再按 budget 文案换算
  return /万|亿/.test(numeral) ? value / 10000 + '万' : String(Math.round(value));
}

// 区域：优先按城市区域表 / 商圈词典命中；再退到"XX区/XX附近/XX沿线"通用写法。
// 命中后写入 keyword 做客户端匹配；若能同时确定 district 则写入 district 供服务端精确筛选。
function parseLocation(text) {
  var s = String(text || '');
  var i, j;
  for (i = 0; i < LANDMARKS.length; i++) {
    if (s.indexOf(LANDMARKS[i]) >= 0) return LANDMARKS[i];
  }
  for (i = 0; i < CITIES.length; i++) {
    var ds = CITIES[i].districts || [];
    for (j = 0; j < ds.length; j++) {
      if (ds[j].length >= 2 && s.indexOf(ds[j]) >= 0) return ds[j];
    }
  }
  var m = s.match(/([\u4e00-\u9fa5]{2,8}(?:区|县|街道|镇))/);
  if (m) return m[1];
  m = s.match(/([\u4e00-\u9fa5]{2,8}(?:附近|周边|沿线|地铁站|小区|花园|家园|苑|公寓))/);
  if (m) return m[1];
  m = s.match(/(\d+号线)/);
  if (m) return m[1];
  return '';
}

function parseSourceType(text, vertical) {
  var s = String(text || '');
  if (/(房东直租|直租|房东本人|个人房东|业主直租)/.test(s)) return '房东直租';
  if (/(房东直售|直售|业主直售|个人房源)/.test(s)) return '房东直售';
  if (/(机构|房产公司|中介房源|经纪)/.test(s)) return '机构房源';
  return '';
}

// 抽取主入口：返回与 requirement.extract 同形的结构
function extract(text, vertical, history) {
  var v = vertical === 'property' ? 'property' : 'rental';
  var s = String(text || '').trim();
  if (!s) return { vertical: v, fields: {}, missing: [], raw: '', district: '', city: '' };

  var fields = {};
  var budget = parseBudget(s, v);
  if (budget) fields.budget = budget;

  var location = parseLocation(s);
  if (location) fields.location = location;

  if (v === 'rental') {
    var shared = SHARED_WORDS.test(s);
    var whole = WHOLE_WORDS.test(s);
    var room = firstMatch(s, ROOM_WORDS, 'room');
    // 合租/整租优先于户型词：说"合租两室"时按合租算
    var rentType = shared ? '合租' : whole ? '整租' : '';
    if (!rentType && room) rentType = SHARED_ROOMS.indexOf(room) >= 0 ? '合租' : WHOLE_ROOMS.indexOf(room) >= 0 ? '整租' : '';
    if (rentType) fields.rentType = rentType;
    if (room) fields.rooms = room;
    var term = firstMatch(s, TERM_WORDS, 'term');
    if (term) fields.term = term;
    var moveIn = firstMatch(s, MOVEIN_WORDS, 'v');
    if (moveIn) fields.moveIn = moveIn;
  } else {
    var st = parseSourceType(s, v);
    if (st) fields.sourceType = st;
    if (/学[区块]/.test(s)) fields.school = '关注周边学校（不作入学承诺）';
    if (/(地铁|商超|菜场|医院|公园)/.test(s)) fields.facilities = (s.match(/(地铁|商超|菜场|医院|公园)/g) || []).join('、');
  }

  var out = { vertical: v, fields: fields, missing: [], raw: s, district: '', city: '' };
  SCHEMA.getRequirementFields(v).forEach(function (f) {
    if (f.required && !fields[f.key]) out.missing.push(f.key);
  });
  return out;
}

function merge(prev, next) {
  var out = { vertical: next.vertical || prev.vertical, fields: Object.assign({}, prev.fields || {}), missing: [], raw: next.raw || prev.raw, district: next.district || prev.district, city: next.city || prev.city };
  Object.keys(next.fields || {}).forEach(function (k) { out.fields[k] = next.fields[k]; });
  SCHEMA.getRequirementFields(out.vertical).forEach(function (f) {
    if (f.required && !out.fields[f.key]) out.missing.push(f.key);
  });
  return out;
}

const FOLLOW_UP = {
  budget: {
    text: '还差「预算」：大概多少？（直接说个数或区间都行）',
    options: ['3000 以内', '2500-3500', '总价 300 万以内', '首付 80 万左右', '暂不确定'],
  },
  location: {
    text: '还差「位置」：想在哪个片区或沿线找？',
    options: ['国贸附近', '地铁沿线', '某个区就行', '具体小区名'],
  },
  rentType: {
    text: '还差「户型」：想合租单间，还是整租一套？',
    options: ['合租单间', '整租一室', '整租两室', '都可以'],
  },
  term: {
    text: '还差「租期」：准备租多久？',
    options: ['一年', '半年', '短租 3 个月', '两年以上'],
  },
  moveIn: {
    text: '还差「入住时间」：什么时候搬进去？',
    options: ['随时入住', '下个月', '一个月内', '时间未定'],
  },
  sourceType: {
    text: '还差「房源来源」：看机构房源，还是房东直售？',
    options: ['机构房源', '房东直售', '两种都可以'],
  },
  facilities: {
    text: '还差「周边配套」：比较看重什么？',
    options: ['地铁', '商超菜场', '医院', '公园', '都行'],
  },
  school: {
    text: '还差「教育配套」：是否关注周边学校？（只描述配套，不作入学承诺）',
    options: ['关注周边学校', '不关注', '有幼儿园就行'],
  },
};

function nextQuestion(req) {
  var miss = (req && req.missing) || [];
  if (!miss.length) return '';
  var f = SCHEMA.getRequirementFields(req.vertical).find(function (x) { return x.key === miss[0]; });
  return f ? '还想确认一下：' + f.label + '？（' + f.hint + '）' : '';
}

function nextFollowUp(req) {
  var miss = (req && req.missing) || [];
  if (!miss.length) return null;
  var f = SCHEMA.getRequirementFields(req.vertical).find(function (x) { return x.key === miss[0]; });
  if (!f) return null;
  var cfg = FOLLOW_UP[f.key] || {};
  return { key: f.key, label: f.label, text: cfg.text || ('还想确认一下：' + f.label + '？'), options: cfg.options || [] };
}

function summarize(req) {
  var v = SCHEMA.getVertical(req.vertical);
  var parts = Object.keys(req.fields || {}).map(function (k) {
    var f = SCHEMA.getRequirementFields(req.vertical).find(function (x) { return x.key === k; });
    return (f ? f.label : k) + '：' + req.fields[k];
  });
  return v.label + '需求 · ' + parts.join(' / ');
}

function toQuery(req, cityKey) {
  var f = req.fields || {};
  var q = { vertical: req.vertical, city: cityKey || req.city || '', district: req.district || '', sourceType: '', maxPrice: 0, keyword: '', term: '', rentType: '', rooms: '' };
  var budget = String(f.budget || '');
  var nums = budget.match(/\d+(\.\d+)?/g);
  if (nums && nums.length) {
    var n = Number(nums[nums.length - 1]);
    if (/万/.test(budget)) n = n * 10000;
    else if (/亿/.test(budget)) n = n * 100000000;
    q.maxPrice = n;
  }
  if (f.sourceType) {
    if (/机构|中介|经纪/.test(f.sourceType)) q.sourceType = 'agent';
    if (/直售|直租|房东/.test(f.sourceType)) q.sourceType = req.vertical === 'property' ? 'owner' : 'landlord';
  }
  q.keyword = [f.location, f.facilities, f.school].filter(Boolean).join(' ');
  q.term = f.term || '';
  q.rentType = f.rentType || '';
  q.rooms = f.rooms || '';
  q.moveIn = f.moveIn || '';
  return q;
}

module.exports = {
  extract: extract,
  merge: merge,
  nextQuestion: nextQuestion,
  nextFollowUp: nextFollowUp,
  summarize: summarize,
  toQuery: toQuery,
  ENGINE: 'local-rule-based',
};

  };

  /* ---- data/intent-signals.js ---- */
  __defs["data/intent-signals.js"] = function (module, exports, require) {
// 意向信号规则库 —— 确定性识别，不调用任何模型、不消耗算力
// 用途：对用户在评论区/私信/留资里的原话打分，判断真实找房意向强弱
// 设计原则：
//   1. 只看用户自己说的话，不推断身份、不补全政策、不猜测隐私
//   2. 强意向 = 具体行动/具体条件；弱意向 = 泛泛询问；风险 = 导流/同行/垃圾
//   3. 命中可复现、可举证，每条信号带 label 与 weight，前端可展示"为什么判高/低"

// 强意向信号：说明对方有具体需求或已进入决策动作
const STRONG = [
  { key: 'ask_price', label: '问具体价格', weight: 12, patterns: [/(多少钱|什么价|价格|租金|月租|总价|首付多少|月供|报价)/] },
  { key: 'ask_detail', label: '问房源细节', weight: 14, patterns: [/(几室|几居|户型|面积|平米|平方|楼层|朝向|几楼|有没有电梯|几梯几户|产证|满五|满二)/] },
  { key: 'ask_location', label: '指名小区或地铁', weight: 12, patterns: [/(小区|花园|苑|家园|地铁|号线|[一二三四五六七八九十\d]号线|某站)/] },
  { key: 'ask_tour', label: '提出看房', weight: 18, patterns: [/(能看房|可以看房|约看|带看|实地看|什么时候能看|想去看|约个时间|明天看|今天看|周末看)/] },
  { key: 'ask_contact', label: '主动要联系方式 / 留电话', weight: 16, patterns: [/(联系方式|电话|手机号|微信|留个|加一下|发我|联系你)/] },
  { key: 'give_budget', label: '报出明确预算', weight: 14, patterns: [/(?:(?:预算|租金|月租|总价|首付|价位)\s*\d+|\d+\s*(?:万|w|W|千|块|元))/] },
  { key: 'time_urgent', label: '给出明确时间', weight: 12, patterns: [/(今天|明天|这周|本周|月底|下个月|马上|急|尽快|随时搬|一周内)/] },
  { key: 'self_situation', label: '说明自身情况', weight: 10, patterns: [/(首套|刚需|改善|结婚|小孩|孩子|上学|毕业|外地|落户|单身|一家[三四]口|养宠)/] },
  { key: 'ask_loan', label: '问贷款 / 产权 / 税费', weight: 12, patterns: [/(贷款|首付|按揭|利率|公积金|产权|房本|过户|税费|契税|中介费)/] },
];

// 弱意向信号：有互动但没有具体条件
const WEAK = [
  { key: 'generic', label: '泛泛询问', weight: 6, patterns: [/(有没有房|有房吗|租房|买房|求租|想租|想买|看一下|了解一下)/] },
  { key: 'ask_available', label: '问是否还在', weight: 8, patterns: [/(还在吗|还有吗|出了没|卖了吗|租出去了吗|还在租)/] },
];

// 风险信号：命中即降级或剔除，不进入优先跟进
// 说明：这些是"对方说的话"里出现的导流/同行特征，用于保护运营方，
//       不生成任何规避话术，只提示"合规风险，勿在站内回复联系方式"
const RISK = [
  { key: 'offsite', label: '要求站外联系', level: 'high', patterns: [/(加微|加v|加V|vx|VX|薇|绿泡泡|二维码|扫码|私下聊|站外|其他平台)/] },
  { key: 'peer', label: '疑似同行 / 中介探价', level: 'high', patterns: [/(同行|我是中介|我就是中介|加盟|代理|批发|一手房|渠道费|返点|佣金多少|同行价)/] },
  { key: 'ad', label: '疑似广告 / 垃圾信息', level: 'medium', patterns: [/(兼职|日结|刷单|加群领|免费领取|点击链接|http|www\.)/] },
];

// 等级阈值：分数越高意向越强；命中高危风险直接降级为 low
const GRADES = [
  { key: 'high', name: '高意向', min: 46, hint: '黄金 5 分钟内人工首次联系，优先匹配真实房源' },
  { key: 'medium', name: '中意向', min: 22, hint: '2 小时内人工回复，先补齐预算/位置/时间条件' },
  { key: 'low', name: '低意向', min: 0, hint: '先观察或内容培育，不主动打扰、不批量触达' },
];

module.exports = {
  STRONG: STRONG,
  WEAK: WEAK,
  RISK: RISK,
  GRADES: GRADES,
};

  };

  /* ---- utils/intent-score.js ---- */
  __defs["utils/intent-score.js"] = function (module, exports, require) {
// 意向打分引擎 —— 纯确定性规则，不调用模型、不消耗算力
// 输入：用户在评论区/私信/留资里的原话
// 输出：分数、等级、命中信号（可举证的判定依据）、风险提示、建议动作
// 关键约束：
//   1. 本模块只做"分析与排序"。平台内动作分两种：
//      - 主动触达陌生人：一律不做（各平台均无合规通道）
//      - 用户主动私信后的被动回复：可由 server/douyin 走官方 im_reply_msg 接口自动发出
//   2. 生成的回复话术强制过 utils/compliance.js，含导流词直接兜底替换
//   3. 命中"站外联系/同行"风险的转人工，不自动回复

const S = require('../data/intent-signals.js');
const compliance = require('./compliance.js');

function pick(v, fallback) { return v && String(v).trim() ? String(v).trim() : fallback; }

// 对单段文本打分
function scoreText(text, ctx) {
  var t = String(text || '').trim();
  var c = ctx || {};
  var hits = [];
  var score = 0;

  S.STRONG.forEach(function (sig) {
    var matched = [];
    sig.patterns.forEach(function (p) {
      var m = t.match(p);
      if (m) matched.push(m[0]);
    });
    if (matched.length) {
      score += sig.weight;
      hits.push({ key: sig.key, label: sig.label, weight: sig.weight, matched: matched.slice(0, 2), kind: 'strong' });
    }
  });

  S.WEAK.forEach(function (sig) {
    var matched = [];
    sig.patterns.forEach(function (p) {
      var m = t.match(p);
      if (m) matched.push(m[0]);
    });
    if (matched.length) {
      score += sig.weight;
      hits.push({ key: sig.key, label: sig.label, weight: sig.weight, matched: matched.slice(0, 2), kind: 'weak' });
    }
  });

  var risks = [];
  S.RISK.forEach(function (sig) {
    var matched = [];
    sig.patterns.forEach(function (p) {
      var m = t.match(p);
      if (m) matched.push(m[0]);
    });
    if (matched.length) {
      risks.push({ key: sig.key, label: sig.label, level: sig.level, matched: matched.slice(0, 2) });
    }
  });

  var highRisk = risks.some(function (r) { return r.level === 'high'; });
  var grade = S.GRADES.find(function (g) { return score >= g.min; }) || S.GRADES[S.GRADES.length - 1];
  // 高危风险（导流/同行）无论说得多具体，都降级为低意向，避免把垃圾流量排到最前
  var level = highRisk ? 'low' : grade.key;
  var gradeInfo = S.GRADES.find(function (g) { return g.key === level; });

  return {
    text: t,
    score: highRisk ? Math.min(score, 12) : score,
    level: level,
    levelName: gradeInfo.name,
    hits: hits,
    risks: risks,
    highRisk: highRisk,
    action: gradeInfo.hint,
    vertical: c.vertical || 'rental',
    source: c.source || '',
    scoredAt: new Date().toISOString(),
    ruleVersion: '2026-11-21',
  };
}

// 批量打分并按分数降序，风险项沉底
function scoreBatch(texts, ctx) {
  var list = (texts || []).filter(function (x) { return x && String(x).trim(); }).map(function (x) {
    var item = typeof x === 'string' ? { text: x } : x;
    var r = scoreText(item.text, Object.assign({}, ctx, { vertical: item.vertical || (ctx && ctx.vertical), source: item.source || (ctx && ctx.source) }));
    r.ref = item.ref || '';
    r.name = item.name || '';
    return r;
  });
  list.sort(function (a, b) {
    if (a.highRisk !== b.highRisk) return a.highRisk ? 1 : -1;
    return b.score - a.score;
  });
  return list;
}

// 生成回复话术（供人工核对，或经官方接口在用户主动私信后被动回复；强制过合规扫描）
function buildReply(result, ctx) {
  var r = result || {};
  var c = Object.assign({}, ctx, { vertical: r.vertical || (ctx && ctx.vertical) || 'rental' });
  var isBuy = c.vertical === 'property';
  var raw = '';

  if (r.highRisk) {
    // 对方要求站外联系或疑似同行：不给任何联系方式，只给站内官方路径
    raw = '您好，为了保障双方权益，沟通和看房都在这个平台内进行。' +
      (isBuy ? '您关注的房源信息、产权与交易流程' : '您关注的房源信息、租金与租期条款') +
      '我可以在这里逐条说明；需要进一步登记需求的话，点主页的官方咨询入口填写即可。';
  } else if (r.level === 'high') {
    raw = '您好，看到您在找' + (isBuy ? '买房' : '租房') + '，条件说得挺清楚。' +
      '我这边按您的要求核对了几套真实在架的' + (isBuy ? '房源' : '出租房') + '，' +
      '面积口径、' + (isBuy ? '产权与总价' : '租金与押付') + '都核实过。' +
      '方便的话说一下您最看重哪一点，我优先把匹配的发您，合适再看房。';
  } else if (r.level === 'medium') {
    raw = '您好，可以帮您按条件筛' + (isBuy ? '房源' : '出租房') + '。' +
      '为了给您找得准，麻烦补充一下' + (isBuy ? '预算区间、意向区域和看房时间' : '预算、想住的区域和入住时间') +
      '，我按这三点给您整理真实在架的信息。';
  } else {
    raw = '您好，房源信息都在主页，您先看看有没有合适的；' +
      '有具体条件（' + (isBuy ? '预算、区域' : '预算、区域、租期') + '）随时告诉我，我再帮您核对。';
  }

  var scan = compliance.scanText(raw, c);
  // 命中硬红线则用保守通用话术兜底，绝不把违规文本交出去
  if (!scan.passed) {
    raw = '您好，房源信息都在主页，具体条件可以点主页的官方咨询入口登记，我按您的需求核对真实在架的房源。';
  }
  return {
    text: raw,
    compliance: scan.passed ? 'pass' : 'blocked',
    note: r.highRisk ? '对方含站外导流/同行特征：勿在站内回复任何联系方式，引导至官方组件' : '',
  };
}

// ABCD 客户分级 —— 把分数翻译成销售能直接执行的优先顺序
// A 高意向、B 中意向、C 低意向、D 无效/风险；有高危风险（导流/同行）一律 D，不看分数
var ABCD = [
  { key: 'A', short: 'A 类', name: 'A 类 · 高意向', tone: 'red', min: 46, hint: '5 分钟内人工首次联系，优先匹配真实在架房源' },
  { key: 'B', short: 'B 类', name: 'B 类 · 中意向', tone: 'amber', min: 22, hint: '2 小时内回复，先补齐预算、区域、入住时间' },
  { key: 'C', short: 'C 类', name: 'C 类 · 低意向', tone: 'gray', min: 1, hint: '内容培育为主，不主动打扰、不批量触达' },
  { key: 'D', short: 'D 类', name: 'D 类 · 无效/风险', tone: 'dark', min: 0, hint: '导流/同行/广告或没提找房需求，不投入跟进' },
];

function gradeOf(score, highRisk) {
  var s = Number(score) || 0;
  if (highRisk) return ABCD[3];
  for (var i = 0; i < ABCD.length; i++) {
    if (s >= ABCD[i].min) return ABCD[i];
  }
  return ABCD[3];
}

// 汇总统计（给后台展示）
function summarize(results) {
  var list = results || [];
  var byLevel = { high: 0, medium: 0, low: 0 };
  var riskCount = 0;
  list.forEach(function (r) {
    byLevel[r.level] = (byLevel[r.level] || 0) + 1;
    if (r.highRisk) riskCount++;
  });
  return {
    total: list.length,
    high: byLevel.high,
    medium: byLevel.medium,
    low: byLevel.low,
    risk: riskCount,
    top: list.slice(0, 3).map(function (r) { return { text: r.text, score: r.score, level: r.level }; }),
  };
}

// 命中信号的可读摘要（前端展示"为什么这么判"）
function explain(result) {
  var r = result || {};
  var parts = (r.hits || []).map(function (h) { return h.label + '（' + h.matched.join('、') + ' +' + h.weight + '）'; });
  var riskParts = (r.risks || []).map(function (x) { return '风险：' + x.label; });
  return parts.concat(riskParts).join('；') || '未命中明确意向信号';
}

module.exports = {
  scoreText: scoreText,
  scoreBatch: scoreBatch,
  buildReply: buildReply,
  summarize: summarize,
  explain: explain,
  gradeOf: gradeOf,
  GRADES: S.GRADES,
  ABCD: ABCD,
};

  };

  /* ---- utils/listing-policy.js ---- */
  __defs["utils/listing-policy.js"] = function (module, exports, require) {
'use strict';
// 房源身份、真实性、可见性与联系分流的统一策略（纯函数，零副作用，可单测）。
// 规则来源：用户产品需求 —— 身份四类（个人房东 / 中介 / 二房东 / 托管代运营）＋售房扩展；
// 真实性＝强制承诺+凭证 且 管理员核验通过；联系分流＝机构类找推送者，个人类找管理员。

var SCHEMA = require('../data/listing-schema.js');

// 个人房源咨询的受理方编码前缀：由城市管理员 / 主管理员在后台按城市受理。
// 之所以用稳定枚举码而非某个管理员 uid：仓库内无 SQL/RPC 可查"某城市管理员 uid"，
// 而后台线索列表本就按 RLS + city 收窄显示，故用 ADMIN::城市 即可让管理员看见、个人房东看不见。
var ADMIN_CODE_PREFIX = 'ADMIN::';

// 兼容旧数据：旧房源只有 source_type（landlord/owner/agent），无 publisher_type。
function publisherKey(listing) {
  if (!listing) return '';
  if (listing.publisher_type) return listing.publisher_type;
  var s = listing.source_type || '';
  if (s === 'landlord') return 'landlord';
  if (s === 'owner') return 'owner';
  if (s === 'agent') return 'agent';
  return '';
}

function publisherOf(listing) {
  var key = publisherKey(listing);
  return SCHEMA.getPublisherType(key);
}

function publisherName(listing) {
  // 别用 publisherOf().name 兜底：getPublisherType('') 现在回落到「房东直租」，
  // 会把没填身份的房源显示成房东直租，等于替用户编了个身份。
  return SCHEMA.publisherName(publisherKey(listing)) || '身份未填';
}

function isOrg(listing) {
  return SCHEMA.isOrgPublisher(publisherKey(listing));
}

// 联系对象：机构类（中介/二房东/托管/装修代卖/法拍/资产拍卖）→ 推送该链接的发布者本人；
// 个人房东 → 城市管理员 / 主管理员（稳定受理码，后台按城市收窄显示）。
function contactOwnerCode(listing) {
  if (!listing) return '';
  if (isOrg(listing)) return listing.owner_id || listing.owner_code || '';
  return ADMIN_CODE_PREFIX + (listing.city || '全国');
}

function contactRoute(listing) {
  return isOrg(listing) ? 'publisher' : 'admin';
}

function contactHint(listing) {
  return isOrg(listing)
    ? '由房源发布者本人（中介 / 二房东 / 托管公司等）受理你的咨询'
    : '该房源为个人房东发布，咨询由城市管理员或主管理员受理并协助联系';
}

// 公开可见：必须"在架"且"真实性已核验"。缺 audit_status 的旧数据视为待核验，不公开，
// 需管理员在后台补核验后再上架（保证"上架房源都真实"）。
function isPubliclyVisible(listing) {
  return !!listing && listing.status === 'published' && listing.audit_status === 'approved';
}
function isAdminAudience(code) {
  return typeof code === 'string' && code.indexOf(ADMIN_CODE_PREFIX) === 0;
}
function adminCity(code) {
  return isAdminAudience(code) ? code.slice(ADMIN_CODE_PREFIX.length) : '';
}

// 发布前真实性闸门：承诺 + 凭证类型 + （凭证编号 或 凭证图片）+ 价格有效期 必须齐全。
// 2026-11-24 调整：凭证编号不再强制——管理员能看到的凭证图片同样是有效凭证，
// 用户可直接上传图片凭证提交，不必手填核验码/委托编号。
function truthCheck(payload) {
  var missing = [];
  if (!payload || !payload.truth_pledged) missing.push('真实性承诺');
  if (!payload || !payload.evidence_type) missing.push('凭证类型');
  var hasNo = !!(payload && String(payload.evidence_no || '').trim());
  var hasImg = !!(payload && Array.isArray(payload.evidence_images) && payload.evidence_images.length);
  if (!hasNo && !hasImg) missing.push('凭证编号或凭证图片');
  if (!payload || !String(payload.price_valid_until || '').trim()) missing.push('价格有效期');
  return { passed: missing.length === 0, missing: missing };
}

module.exports = {
  ADMIN_CODE_PREFIX: ADMIN_CODE_PREFIX,
  publisherKey: publisherKey,
  publisherOf: publisherOf,
  publisherName: publisherName,
  isOrg: isOrg,
  contactOwnerCode: contactOwnerCode,
  contactRoute: contactRoute,
  contactHint: contactHint,
  isPubliclyVisible: isPubliclyVisible,
  isAdminAudience: isAdminAudience,
  adminCity: adminCity,
  truthCheck: truthCheck,
};

  };

  /* ---- data/places.js ---- */
  __defs["data/places.js"] = function (module, exports, require) {
// 找房筛选用：城市 → 区 → 地名（街道/片区/地标），以及城市 → 轨道线路 → 站点。
//
// 为什么单独一份：
//   房源表里只有 district（行政区）和 community_name，没有站点字段。
//   筛选「某区」「某站」实际上是按地名/站名去匹配小区名、标题、描述、配套、区域，
//   所以这里只需要词表，不需要地图 key、不联网。
//
// 重庆口径（2026-11-27 按用户提供的官方线网与区划录入）：
//   - 线路：1/2/3/4/5/6/9/10/15/18/环线/国博线/江跳线/璧铜线，并入各自支线（空港支线、6 号线东站段）；
//   - 区：渝中、两江新区、沙坪坝、九龙坡、南岸、大渡口、北碚、巴南、重庆高新区；
//   - 地名：街道去掉「街道」二字（用户要求），保留「镇」与常用地标、片区。
//   其他城市给常用片区，前端始终保留手动输入，词表不全也不会把用户卡死。
//
// 坐标（GEO）：来自 OpenStreetMap 公开数据，用 `node scripts/fetch-geo.cjs --offline --write` 生成，
//   不手写。唯一用途是「选了某站之后按距离由近到远排」；没有坐标就退回文本匹配，
//   绝不拿假坐标算距离。

var PLACES = {
  重庆: {
    渝中: { places: ['七星岗', '解放碑', '朝天门', '南纪门', '望龙门', '大坪', '石油路', '化龙桥', '菜园坝', '两路口', '上清寺', '大溪沟', '洪崖洞', '长江索道', '李子坝', '鹅岭二厂', '十八梯', '戴家巷'] },
    // 2026-11-27 用户确认：江北、渝北两个口子合并成「两江新区」，不再单独出区。
    // 地名按原两区清单合在一起，老房源里写「江北 / 渝北」的仍能搜到（见 DISTRICT_GROUPS）。
    两江新区: { places: ['观音桥', '石马河', '五里店', '寸滩', '铁山坪', '郭家沱', '大石坝', '华新街', '江北嘴', '北滨路', '鸳鸯', '金山', '天宫殿', '人和', '翠云', '大竹林', '礼嘉', '鱼嘴', '复盛', '汽博中心', '光环购物公园', '保利高尔夫华庭', '金山商业中心', '重庆大剧院', '礼嘉智慧公园', '冉家坝', '龙头寺', '照母山', '龙溪', '回兴', '两路'] },
    沙坪坝: { places: ['渝碚路', '沙坪坝', '小龙坎', '天星桥', '土湾', '磁器口', '双碑', '石井坡', '井口', '陈家桥', '西永', '虎溪', '覃家岗', '曾家', '青木关', '三峡广场', '歌乐山', '白公馆', '渣滓洞', '重庆大学', '大学城'] },
    九龙坡: { places: ['杨家坪', '谢家湾', '石坪桥', '黄桷坪', '中梁山', '二郎', '石桥铺', '渝州路', '九龙', '华岩', '白市驿', '西彭', '走马', '万象城', '重庆动物园', '巴国城', '科园'] },
    南岸: { places: ['南坪', '铜元局', '花园路', '海棠溪', '龙门浩', '弹子石', '南山', '天文', '涂山', '鸡冠石', '峡口', '长生桥', '迎龙', '广阳', '南滨路', '一棵树', '南山植物园', '长嘉汇', '重庆东站', '学府大道', '二塘'] },
    大渡口: { places: ['新山村', '跃进村', '九宫庙', '茄子溪', '春晖路', '八桥', '建胜', '跳磴', '大渡口步行街', '重庆工业博物馆', '华生园'] },
    北碚: { places: ['北温泉', '天生', '朝阳', '龙凤桥', '歇马', '蔡家岗', '施家梁', '东阳', '金刀峡', '缙云山', '西南大学', '金刚碑', '蔡家'] },
    巴南: { places: ['龙洲湾', '鱼洞', '李家沱', '花溪', '南泉', '惠民', '南彭', '一品', '界石', '木洞', '丰盛', '东温泉', '南温泉', '汉海海洋公园'] },
    重庆高新区: { places: ['曾家', '金凤', '走马', '白市驿', '含谷', '石板', '西永', '大学城', '金凤电子信息产业园'] }
  },
  北京: {
    朝阳: { places: ['国贸', '望京', '三里屯', '朝青', '双井', '太阳宫', '东坝'] },
    海淀: { places: ['中关村', '五道口', '上地', '万柳', '学院路', '西二旗'] },
    通州: { places: ['果园', '梨园', '九棵树', '运河核心区', '马驹桥'] }
  },
  上海: {
    浦东: { places: ['陆家嘴', '世纪公园', '张江', '金桥', '三林', '康桥'] },
    徐汇: { places: ['徐家汇', '漕河泾', '田林', '滨江', '衡山路'] }
  },
  深圳: {
    南山: { places: ['科技园', '后海', '前海', '蛇口', '南头'] },
    福田: { places: ['福田中心区', '车公庙', '梅林', '香蜜湖', '皇岗'] }
  },
  成都: {
    武侯: { places: ['桐梓林', '玉林', '双楠', '簇桥', '火车南站'] },
    高新: { places: ['金融城', '大源', '中和', '世纪城', '软件园'] }
  },
  杭州: {
    西湖: { places: ['武林', '黄龙', '文三', '西溪', '之江'] },
    滨江: { places: ['滨江区政府', '长河', '西兴', '白马湖'] }
  }
};

var LINES = {
  重庆: [
    { key: '1', name: '1号线', type: '地铁', span: '朝天门—璧山', stations: ['朝天门', '小什字', '较场口', '七星岗', '两路口', '鹅岭', '大坪', '石油路', '歇台子', '石桥铺', '高庙村', '马家岩', '小龙坎', '沙坪坝', '杨公桥', '烈士墓', '磁器口', '石井坡', '双碑', '赖家桥', '微电园', '陈家桥', '大学城', '尖顶坡', '璧山'] },
    { key: '2', name: '2号线', type: '单轨', span: '较场口—鱼洞', stations: ['较场口', '临江门', '黄花园', '曾家岩', '牛角沱', '李子坝', '佛图关', '大坪', '袁家岗', '谢家湾', '杨家坪', '动物园', '大渡口', '平安', '马王场', '大堰村', '新山村', '天堂堡', '建桥', '金家湾', '刘家坝', '白居寺', '大江', '鱼洞'] },
    { key: '3', name: '3号线', type: '单轨', span: '鱼洞—江北机场T2（含空港支线）', stations: ['鱼洞', '金竹', '鱼胡路', '学堂湾', '大山村', '花溪', '岔路口', '九公里', '麒龙', '八公里', '重庆交通大学', '六公里', '重庆工商大学', '四公里', '南坪', '工贸', '铜元局', '两路口', '牛角沱', '华新街', '观音桥', '红旗河沟', '嘉州路', '郑家院子', '唐家院子', '狮子坪', '龙头寺', '重庆北站南广场', '童家院子', '金渝', '金童路', '鸳鸯', '园博园', '翠云', '长福路', '回兴', '双龙', '碧津', '江北机场T2航站楼', '双凤桥', '空港广场', '高堡湖', '观月路', '莲花', '举人坝'] },
    { key: '4', name: '4号线', type: '地铁', span: '黄岭—石马河立交', stations: ['黄岭', '石船', '桐梓林', '普福', '高石塔', '龙兴', '龙驿大道', '三板溪', '复盛', '石河清', '雁坪', '鱼嘴', '果园物流枢纽', '鹿栖', '铁山坪', '唐家沱', '太平冲', '港城', '黑石子', '寸滩', '保税港', '头塘', '龙溪', '大庆村', '盘溪', '石马河立交'] },
    { key: '5', name: '5号线', type: '地铁', span: '悦港北路—跳磴', stations: ['悦港北路', '悦港大道', '椿萱大道', '鲁家沟', '甘悦大道', '玉河沟', '园博中心', '丹鹤', '湖霞街', '重光', '和睦路', '人和', '幸福广场', '大石坝', '忠恕沱', '石新路', '巴山', '凤西路', '华岩寺', '华成路', '半山', '中梁山', '金建路', '华岩中心', '跳磴'] },
    { key: '6', name: '6号线', type: '地铁', span: '茶园—北碚（含东站段）', stations: ['茶园', '邱家湾', '长生桥', '刘家坪', '上新街', '小什字', '大剧院', '江北城', '五里店', '红土地', '黄泥塝', '红旗河沟', '花卉园', '大龙山', '冉家坝', '光电园', '大竹林', '康庄', '九曲河', '礼嘉', '金山寺', '曹家湾', '蔡家', '向家岗', '龙凤溪', '状元碑', '西南大学', '北碚', '百乐园', '桃花桥', '重庆东站'] },
    { key: '9', name: '9号线', type: '地铁', span: '高滩岩—花石沟', stations: ['高滩岩', '天梨路', '土湾', '红岩村', '化龙桥', '富华路', '李家坪', '蚂蝗梁', '刘家台', '溉澜溪', '何家梁', '石盘河', '上湾路', '青岗坪', '宝圣湖', '兴科大道', '春华大道', '兰桂大道', '丛岩寺', '花石沟'] },
    { key: '10', name: '10号线', type: '地铁', span: '兰花路—王家庄', stations: ['兰花路', '万寿路', '后堡', '大礼堂', '鲤鱼池', '红土地', '重庆北站南广场', '重庆北站北广场', '民心佳园', '三亚湾', '上湾路', '环山公园', '长河', '江北机场T3航站楼', '江北机场T2航站楼', '渝北广场', '鹿山', '中央公园东', '中央公园', '中央公园西', '悦来', '王家庄'] },
    { key: '15', name: '15号线', type: '地铁', span: '两江影视城—井口', stations: ['两江影视城', '龙港大道', '福惠大道', '天堡', '双龙湖', '西南政法大学', '果塘路', '金福路', '重光立交', '礼学路', '井口'] },
    { key: '18', name: '18号线', type: '地铁', span: '富华路—跳磴南', stations: ['富华路', '化龙桥', '红岩村', '歇台子', '石坪桥', '滩子口', '黄桷坪', '四川美术学院', '电厂', '李家沱大桥', '重庆理工大学', '花溪工业园', '巴滨路湿地公园', '茄子溪', '伏牛溪', '金鳌山', '跳磴南'] },
    { key: 'loop', name: '环线', type: '地铁', span: '重庆西站—重庆西站（环形）', stations: ['重庆西站', '上桥', '凤鸣山', '重庆图书馆', '天星桥', '沙坪坝', '重庆大学', '玉带山', '南桥寺', '体育公园', '冉家坝', '动步公园', '洪湖东路', '民安大道', '重庆北站南广场', '渝鲁', '五里店', '弹子石', '涂山', '仁济', '上新街', '上浩', '海棠溪', '罗家坝', '四公里', '南湖', '海峡路', '谢家湾', '奥体中心', '陈家坪', '彩云湖', '二郎', '华龙'] },
    { key: 'guobo', name: '国博线', type: '地铁', span: '礼嘉—沙河坝', stations: ['礼嘉', '欢乐谷', '黄茅坪', '高义口', '国博中心', '悦来', '王家庄', '清溪河', '刘家院子', '思源', '复兴', '红岩坪', '沙河坝'] },
    { key: 'jiangtiao', name: '江跳线', type: '市郊铁路', span: '跳磴—圣泉寺', stations: ['跳磴', '石林寺', '九龙园', '双福', '享堂', '江津高铁', '圣泉寺'] },
    { key: 'bitong', name: '璧铜线', type: '市郊铁路', span: '璧山—铜梁西', stations: ['璧山', '璧城', '河边', '青龙湖', '大路', '科创新城', '铜梁龙城天街', '铜梁西'] }
  ]
};

// >>> GEO-START（脚本生成，勿手改）
var GEO = {
  '上海|康桥': [31.137022, 121.559621],
  '上海|徐家汇': [31.195076, 121.433903],
  '上海|漕河泾': [31.166211, 121.428629],
  '上海|衡山路': [31.206453, 121.441941],
  '上海|金桥': [31.263123, 121.607218],
  '上海|陆家嘴': [31.236922, 121.497919],
  '北京|三里屯': [39.936105, 116.448813],
  '北京|上地': [40.031765, 116.314084],
  '北京|中关村': [39.982657, 116.310379],
  '北京|九棵树': [39.889165, 116.651623],
  '北京|五道口': [39.991478, 116.331702],
  '北京|双井': [39.892093, 116.455231],
  '北京|国贸': [39.907016, 116.455647],
  '北京|太阳宫': [39.971292, 116.441186],
  '北京|望京': [40.019629, 116.473185],
  '北京|果园': [39.892286, 116.640755],
  '北京|梨园': [39.882564, 116.66274],
  '北京|西二旗': [40.051716, 116.300181],
  '成都|世纪城': [30.557312, 104.06645],
  '成都|桐梓林': [30.617744, 104.064662],
  '成都|火车南': [30.607704, 104.064151],
  '成都|金融城': [30.584942, 104.061493],
  '杭州|西兴': [30.189808, 120.216181],
  '杭州|长河': [30.199813, 120.189981],
  '深圳|后海': [22.521283, 113.938202],
  '深圳|皇岗': [22.5292, 114.055286],
  '深圳|车公庙': [22.537785, 114.023155],
  '深圳|香蜜湖': [22.546733, 114.027451],
  '重庆|七星岗': [29.557138, 106.558332],
  '重庆|万寿路': [29.526093, 106.558426],
  '重庆|三亚湾': [29.6412, 106.581125],
  '重庆|三板溪': [29.670327, 106.793768],
  '重庆|上新街': [29.558991, 106.593555],
  '重庆|上桥': [29.520322, 106.438431],
  '重庆|上浩': [29.549522, 106.590377],
  '重庆|上湾路': [29.652737, 106.605441],
  '重庆|丛岩寺': [29.747391, 106.581424],
  '重庆|两江影视城': [29.691508, 106.819057],
  '重庆|两路口': [29.555861, 106.544596],
  '重庆|中央公园': [29.726511, 106.579918],
  '重庆|中央公园东': [29.726493, 106.589913],
  '重庆|中央公园西': [29.726514, 106.568662],
  '重庆|中梁山': [29.450422, 106.42264],
  '重庆|临江门': [29.561091, 106.571155],
  '重庆|丹鹤': [29.669654, 106.54737],
  '重庆|举人坝': [29.794128, 106.663716],
  '重庆|九公里': [29.461384, 106.555419],
  '重庆|九曲河': [29.656608, 106.478947],
  '重庆|九龙园': [29.401713, 106.350811],
  '重庆|二郎': [29.507754, 106.458263],
  '重庆|五里店': [29.588153, 106.561569],
  '重庆|井口': [29.6567, 106.455201],
  '重庆|享堂': [29.384368, 106.257872],
  '重庆|人和': [29.625904, 106.518458],
  '重庆|仁济': [29.567968, 106.595709],
  '重庆|伏牛溪': [29.402169, 106.471129],
  '重庆|体育公园': [29.601325, 106.483762],
  '重庆|何家梁': [29.627744, 106.592442],
  '重庆|佛图关': [29.552088, 106.527758],
  '重庆|保税港': [29.619481, 106.57994],
  '重庆|光电园': [29.618688, 106.495502],
  '重庆|八公里': [29.481017, 106.562198],
  '重庆|六公里': [29.500531, 106.56966],
  '重庆|兰桂大道': [29.717229, 106.592958],
  '重庆|兰花路': [29.506787, 106.554017],
  '重庆|兴科大道': [29.690442, 106.599698],
  '重庆|冉家坝': [29.601294, 106.495038],
  '重庆|凤西路': [29.516278, 106.450147],
  '重庆|凤鸣山': [29.526855, 106.44459],
  '重庆|刘家台': [29.575619, 106.560281],
  '重庆|刘家坝': [29.430265, 106.478763],
  '重庆|刘家坪': [29.527609, 106.651989],
  '重庆|刘家院子': [29.784424, 106.550693],
  '重庆|动步公园': [29.606582, 106.501354],
  '重庆|动物园': [29.502787, 106.505594],
  '重庆|化龙桥': [29.552746, 106.514832],
  '重庆|北碚': [29.828239, 106.433897],
  '重庆|半山': [29.475522, 106.446444],
  '重庆|华岩': [29.431697, 106.436413],
  '重庆|华岩中心': [29.431697, 106.436413],
  '重庆|华岩寺': [29.496781, 106.440911],
  '重庆|华成路': [29.482842, 106.449456],
  '重庆|华新街': [29.56672, 106.533443],
  '重庆|华龙': [29.498139, 106.448882],
  '重庆|南坪': [29.52907, 106.565972],
  '重庆|南彭': [29.362757, 106.597237],
  '重庆|南桥寺': [29.592922, 106.478487],
  '重庆|南湖': [29.519509, 106.553547],
  '重庆|双凤桥': [29.731778, 106.628813],
  '重庆|双碑': [29.608289, 106.440471],
  '重庆|双福': [29.401339, 106.308363],
  '重庆|双龙': [29.700782, 106.615173],
  '重庆|双龙湖': [29.70746, 106.620814],
  '重庆|后堡': [29.541059, 106.565489],
  '重庆|向家岗': [29.741838, 106.469316],
  '重庆|和睦路': [29.632396, 106.529729],
  '重庆|唐家沱': [29.615242, 106.638099],
  '重庆|唐家院子': [29.601994, 106.536926],
  '重庆|嘉州路': [29.598345, 106.518245],
  '重庆|四公里': [29.519469, 106.572477],
  '重庆|四川美术学院': [29.491205, 106.539439],
  '重庆|回兴': [29.693201, 106.602139],
  '重庆|园博中心': [29.678386, 106.556971],
  '重庆|园博园': [29.677436, 106.560071],
  '重庆|国博中心': [29.719378, 106.541705],
  '重庆|土湾': [29.553797, 106.476535],
  '重庆|圣泉寺': [29.3104, 106.255895],
  '重庆|复兴': [29.824853, 106.546418],
  '重庆|复盛': [29.65796, 106.798123],
  '重庆|大剧院': [29.571787, 106.57356],
  '重庆|大坪': [29.544356, 106.515387],
  '重庆|大堰村': [29.502365, 106.495314],
  '重庆|大学城': [29.610182, 106.30381],
  '重庆|大山村': [29.415762, 106.539899],
  '重庆|大庆村': [29.579049, 106.500277],
  '重庆|大江': [29.386937, 106.497247],
  '重庆|大渡口': [29.467634, 106.491985],
  '重庆|大溪沟': [29.568877, 106.554816],
  '重庆|大石坝': [29.573447, 106.491275],
  '重庆|大礼堂': [29.56436, 106.552259],
  '重庆|大竹林': [29.630793, 106.474381],
  '重庆|大路': [29.725517, 106.21569],
  '重庆|大龙山': [29.592223, 106.495004],
  '重庆|天堂堡': [29.469303, 106.468297],
  '重庆|天堡': [29.683836, 106.753898],
  '重庆|天星桥': [29.5444, 106.454942],
  '重庆|天梨路': [29.552498, 106.446605],
  '重庆|太平冲': [29.608614, 106.637822],
  '重庆|头塘': [29.611024, 106.570029],
  '重庆|奥体中心': [29.526195, 106.498172],
  '重庆|学堂湾': [29.400911, 106.539323],
  '重庆|宝圣湖': [29.681011, 106.60548],
  '重庆|富华路': [29.553733, 106.499717],
  '重庆|寸滩': [29.624656, 106.602397],
  '重庆|小什字': [29.562965, 106.579954],
  '重庆|小龙坎': [29.55536, 106.466356],
  '重庆|尖顶坡': [29.60999, 106.289226],
  '重庆|岔路口': [29.451506, 106.550859],
  '重庆|工贸': [29.534485, 106.5596],
  '重庆|巴山': [29.523223, 106.465698],
  '重庆|巴滨路湿地公园': [29.43563, 106.513862],
  '重庆|平安': [29.491427, 106.481084],
  '重庆|幸福广场': [29.619284, 106.504671],
  '重庆|康庄': [29.637532, 106.475048],
  '重庆|建桥': [29.452542, 106.47081],
  '重庆|弹子石': [29.588742, 106.58854],
  '重庆|彩云湖': [29.518465, 106.467664],
  '重庆|微电园': [29.612217, 106.35906],
  '重庆|忠恕沱': [29.565736, 106.490144],
  '重庆|思源': [29.809645, 106.545654],
  '重庆|悦来': [29.728391, 106.54427],
  '重庆|悦港北路': [29.755933, 106.565826],
  '重庆|悦港大道': [29.747494, 106.565612],
  '重庆|新山村': [29.474568, 106.472406],
  '重庆|春华大道': [29.709516, 106.596056],
  '重庆|普福': [29.731039, 106.799839],
  '重庆|曹家湾': [29.723625, 106.490387],
  '重庆|曾家岩': [29.569245, 106.54643],
  '重庆|朝天门': [29.56729, 106.582514],
  '重庆|李子坝': [29.555662, 106.533922],
  '重庆|李家坪': [29.566827, 106.517393],
  '重庆|李家沱大桥': [29.471626, 106.523959],
  '重庆|杨公桥': [29.564359, 106.446425],
  '重庆|杨家坪': [29.510702, 106.510154],
  '重庆|果园物流枢纽': [29.612415, 106.734872],
  '重庆|果塘路': [29.649788, 106.581783],
  '重庆|桃花桥': [29.50658, 106.658264],
  '重庆|桐梓林': [29.744673, 106.811316],
  '重庆|椿萱大道': [29.736704, 106.567071],
  '重庆|欢乐谷': [29.671775, 106.504687],
  '重庆|歇台子': [29.53823, 106.494091],
  '重庆|民安大道': [29.611446, 106.524647],
  '重庆|民心佳园': [29.629757, 106.564534],
  '重庆|江北城': [29.57855, 106.568258],
  '重庆|江北机场T2航站楼': [29.721406, 106.635162],
  '重庆|江北机场T3航站楼': [29.71045, 106.651092],
  '重庆|江津高铁': [29.345681, 106.253085],
  '重庆|沙坪坝': [29.559176, 106.45645],
  '重庆|沙河坝': [29.846915, 106.552662],
  '重庆|河边': [29.653949, 106.206607],
  '重庆|洪湖东路': [29.610424, 106.508486],
  '重庆|海峡路': [29.521218, 106.542511],
  '重庆|海棠溪': [29.537478, 106.583343],
  '重庆|涂山': [29.579027, 106.596415],
  '重庆|清溪河': [29.766608, 106.544149],
  '重庆|渝北广场': [29.721422, 106.62535],
  '重庆|渝鲁': [29.598115, 106.556062],
  '重庆|港城': [29.622613, 106.628419],
  '重庆|湖霞街': [29.662489, 106.534756],
  '重庆|溉澜溪': [29.59714, 106.567793],
  '重庆|滩子口': [29.502267, 106.523104],
  '重庆|烈士墓': [29.570255, 106.441351],
  '重庆|牛角沱': [29.56348, 106.53885],
  '重庆|状元碑': [29.805668, 106.394859],
  '重庆|狮子坪': [29.604094, 106.545405],
  '重庆|玉带山': [29.583219, 106.472053],
  '重庆|玉河沟': [29.696985, 106.565536],
  '重庆|王家庄': [29.746444, 106.541809],
  '重庆|环山公园': [29.661525, 106.618206],
  '重庆|璧城': [29.627345, 106.217579],
  '重庆|璧山': [29.506659, 106.220703],
  '重庆|甘悦大道': [29.705867, 106.565385],
  '重庆|电厂': [29.485542, 106.534241],
  '重庆|白居寺': [29.417425, 106.488023],
  '重庆|百乐园': [29.517297, 106.662579],
  '重庆|盘溪': [29.578126, 106.479478],
  '重庆|石井坡': [29.591983, 106.440315],
  '重庆|石坪桥': [29.518408, 106.502438],
  '重庆|石新路': [29.528378, 106.473833],
  '重庆|石林寺': [29.406904, 106.426019],
  '重庆|石桥铺': [29.535443, 106.481211],
  '重庆|石河清': [29.640938, 106.795638],
  '重庆|石油路': [29.540938, 106.504419],
  '重庆|石盘河': [29.641648, 106.593844],
  '重庆|石船': [29.762307, 106.829761],
  '重庆|石马河': [29.587666, 106.466061],
  '重庆|石马河立交': [29.587666, 106.466061],
  '重庆|碧津': [29.713932, 106.628795],
  '重庆|磁器口': [29.579281, 106.442443],
  '重庆|礼嘉': [29.669786, 106.484679],
  '重庆|礼学路': [29.677941, 106.470364],
  '重庆|福惠大道': [29.672735, 106.811092],
  '重庆|科创新城': [29.818572, 106.104197],
  '重庆|空港广场': [29.739239, 106.630057],
  '重庆|童家院子': [29.631254, 106.551503],
  '重庆|红土地': [29.586859, 106.547207],
  '重庆|红岩坪': [29.835896, 106.545614],
  '重庆|红岩村': [29.552586, 106.489364],
  '重庆|红旗河沟': [29.588022, 106.522477],
  '重庆|罗家坝': [29.529116, 106.57935],
  '重庆|翠云': [29.688698, 106.569007],
  '重庆|花卉园': [29.58593, 106.509168],
  '重庆|花溪': [29.435083, 106.546591],
  '重庆|花溪工业园': [29.451044, 106.513123],
  '重庆|花石沟': [29.755381, 106.586358],
  '重庆|茄子溪': [29.428525, 106.500205],
  '重庆|茶园': [29.490481, 106.639111],
  '重庆|莲花': [29.788314, 106.652145],
  '重庆|蔡家': [29.738664, 106.48845],
  '重庆|蚂蝗梁': [29.572909, 106.521721],
  '重庆|袁家岗': [29.531581, 106.509948],
  '重庆|西南大学': [29.818686, 106.419751],
  '重庆|西南政法大学': [29.667678, 106.592575],
  '重庆|观月路': [29.777772, 106.649001],
  '重庆|观音桥': [29.576143, 106.528942],
  '重庆|解放碑': [29.560108, 106.573367],
  '重庆|谢家湾': [29.52193, 106.513804],
  '重庆|赖家桥': [29.612848, 106.377464],
  '重庆|跳磴': [29.410707, 106.434771],
  '重庆|跳磴南': [29.396378, 106.431165],
  '重庆|较场口': [29.556726, 106.570838],
  '重庆|邱家湾': [29.500782, 106.645898],
  '重庆|郑家院子': [29.602262, 106.526245],
  '重庆|重光': [29.651628, 106.52664],
  '重庆|重光立交': [29.651132, 106.513497],
  '重庆|重庆东': [29.487099, 106.669201],
  '重庆|重庆交通大学': [29.491434, 106.569108],
  '重庆|重庆北站北广场': [29.614839, 106.547435],
  '重庆|重庆北站南广场': [29.60978, 106.546201],
  '重庆|重庆图书馆': [29.534836, 106.451687],
  '重庆|重庆大学': [29.569952, 106.45961],
  '重庆|重庆工商大学': [29.510165, 106.570158],
  '重庆|重庆理工大学': [29.463333, 106.517032],
  '重庆|重庆西': [29.502935, 106.432153],
  '重庆|金家湾': [29.440521, 106.471536],
  '重庆|金山寺': [29.682376, 106.488163],
  '重庆|金建路': [29.445124, 106.438079],
  '重庆|金渝': [29.638203, 106.566977],
  '重庆|金福路': [29.643688, 106.544432],
  '重庆|金童路': [29.646158, 106.563721],
  '重庆|金竹': [29.378398, 106.520104],
  '重庆|金鳌山': [29.417589, 106.455094],
  '重庆|铁山坪': [29.616608, 106.665568],
  '重庆|铜元局': [29.539989, 106.547758],
  '重庆|铜梁西': [29.828081, 106.041884],
  '重庆|铜梁龙城天街': [29.833834, 106.075251],
  '重庆|长河': [29.676896, 106.625715],
  '重庆|长生桥': [29.513814, 106.654225],
  '重庆|长福路': [29.69041, 106.585039],
  '重庆|陈家坪': [29.52648, 106.485382],
  '重庆|陈家桥': [29.610023, 106.324643],
  '重庆|雁坪': [29.629686, 106.772122],
  '重庆|青岗坪': [29.664397, 106.613146],
  '重庆|青龙湖': [29.704442, 106.207321],
  '重庆|马家岩': [29.547608, 106.464329],
  '重庆|马王场': [29.498762, 106.484931],
  '重庆|高义口': [29.705567, 106.524074],
  '重庆|高堡湖': [29.754746, 106.639286],
  '重庆|高庙村': [29.538685, 106.465761],
  '重庆|高滩岩': [29.541477, 106.445443],
  '重庆|高石塔': [29.71389, 106.798967],
  '重庆|鱼嘴': [29.618747, 106.731894],
  '重庆|鱼洞': [29.378785, 106.502021],
  '重庆|鱼胡路': [29.380601, 106.535407],
  '重庆|鲁家沟': [29.713943, 106.567326],
  '重庆|鲤鱼池': [29.577101, 106.546238],
  '重庆|鸳鸯': [29.664167, 106.556497],
  '重庆|鹅岭': [29.550791, 106.529487],
  '重庆|鹿山': [29.723356, 106.6046],
  '重庆|鹿栖': [29.603291, 106.712339],
  '重庆|麒龙': [29.46972, 106.558917],
  '重庆|黄岭': [29.77475, 106.837488],
  '重庆|黄桷坪': [29.498984, 106.532991],
  '重庆|黄泥塝': [29.591232, 106.534245],
  '重庆|黄花园': [29.566137, 106.561228],
  '重庆|黄茅坪': [29.678878, 106.527595],
  '重庆|黑石子': [29.627579, 106.617492],
  '重庆|龙兴': [29.704155, 106.797912],
  '重庆|龙凤溪': [29.792055, 106.399833],
  '重庆|龙头寺': [29.619666, 106.545968],
  '重庆|龙港大道': [29.669846, 106.769179],
  '重庆|龙溪': [29.592108, 106.512573],
  '重庆|龙驿大道': [29.69205, 106.789867]
};
// <<< GEO-END

// 旧行政区名 → 现在口径。房源里历史数据仍可能是「江北 / 渝北」，
// 选「两江新区」时要把这几个值一起查，否则老房源会凭空消失。
var DISTRICT_GROUPS = {
  两江新区: ['两江新区', '江北', '渝北']
};

var ALIAS = {
  河东: '天津',
  两江: '重庆',
  渝北区: '两江新区',
  渝中区: '渝中',
  江北区: '两江新区',
  南岸区: '南岸',
  沙坪坝区: '沙坪坝',
  九龙坡区: '九龙坡',
  巴南区: '巴南',
  大渡口区: '大渡口',
  北碚区: '北碚'
};

function norm(v) {
  return String(v == null ? '' : v).replace(/[\s·（）()]/g, '').trim();
}

function cityKey(city) {
  var c = norm(city);
  return ALIAS[c] || c;
}

// 某城市所有区（用于一级 chip）
function districtsOf(city) {
  var c = cityKey(city);
  var pack = PLACES[c];
  return pack ? Object.keys(pack) : [];
}

// 某区下面的地名（二级 chip）：点哪个区就展开哪个区
function placesOf(city, district) {
  var c = cityKey(city);
  var pack = PLACES[c];
  if (!pack) return [];
  var d = norm(district || '');
  if (!d) return [];
  // 「江北区」这类带「区」字的写法按 ALIAS 归到两江新区；
  // 直接拿 key 查会返回空，用户就会觉得「点这个区没反应」。
  if (!pack[d] && ALIAS[d] && pack[ALIAS[d]]) d = ALIAS[d];
  var hit = pack[d];
  return hit ? hit.places.slice() : [];
}

// 选「两江新区」时实际要查的 district 值（含历史别名）
function districtValues(district) {
  var d = norm(district);
  if (!d) return [];
  return (DISTRICT_GROUPS[d] || [d]).slice();
}

// 轨道线路：点哪条线路就展开哪条线路的站
function linesOf(city) {
  return (LINES[cityKey(city)] || []).slice();
}

function lineByName(city, keyOrName) {
  var k = norm(keyOrName);
  var list = LINES[cityKey(city)] || [];
  for (var i = 0; i < list.length; i++) {
    if (norm(list[i].key) === k || norm(list[i].name) === k) return list[i];
  }
  return null;
}

function stationsOfLine(city, keyOrName) {
  var l = lineByName(city, keyOrName);
  return l ? l.stations.slice() : [];
}

// 兼容器：旧调用拿 {stations, places}。
// stations 现在取「该区地名里真正的站名」——地名 ∩ 全城站点，不是另写一份假数据。
function forDistrict(city, district) {
  var places = placesOf(city, district);
  var all = {};
  allStations(city).forEach(function (s) { all[norm(s)] = s; });
  var stations = [];
  places.forEach(function (p) {
    if (all[norm(p)] && stations.indexOf(all[norm(p)]) < 0) stations.push(all[norm(p)]);
  });
  return { stations: stations, places: places };
}

function stationList(city, district) { return forDistrict(city, district).stations; }
function placeList(city, district) { return placesOf(city, district); }
function cities() { return Object.keys(PLACES); }

function allStations(city) {
  var seen = {}, out = [];
  (LINES[cityKey(city)] || []).forEach(function (l) {
    l.stations.forEach(function (s) {
      if (!seen[s]) { seen[s] = 1; out.push(s); }
    });
  });
  return out;
}

function allPlaces(city) {
  var c = cityKey(city), pack = PLACES[c] || {};
  var seen = {}, out = [];
  Object.keys(pack).forEach(function (d) {
    (pack[d].places || []).forEach(function (p) {
      if (!seen[p]) { seen[p] = 1; out.push(p); }
    });
  });
  return out;
}

// 取坐标：站点与片区同名时（大坪、两路口）共用一条，坐标差异在几十米内，
// 对「哪个更近」的判断没有影响。
function geoOf(city, name) {
  var c = cityKey(city), n = norm(name);
  var g = GEO[c + '|' + n];
  // 「重庆西站 / 重庆东站」这类词表自带「站」字，而抓取脚本按 OSM 习惯把站字去掉了，
  // 两边对不上就会白丢两站坐标。这里加一次去后缀兜底，不是编坐标。
  if (!g) g = GEO[c + '|' + n.replace(/(地铁|轻轨|轨道|轨道交通)?站$/, '')];
  if (!g) return null;
  return { lat: g[0], lng: g[1] };
}

// 球面距离（米）。用 haversine 而不是勾股：
// 重庆跨 0.5 个纬度，勾股在南北向会偏 0.5% 左右，虽然不影响排序，但没必要留这个误差。
function distanceM(a, b) {
  if (!a || !b) return null;
  var lat1 = Number(a.lat), lng1 = Number(a.lng), lat2 = Number(b.lat), lng2 = Number(b.lng);
  if (!isFinite(lat1) || !isFinite(lng1) || !isFinite(lat2) || !isFinite(lng2)) return null;
  if (!lat1 || !lng1 || !lat2 || !lng2) return null;
  var R = 6371000;
  var rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad;
  var dLng = (lng2 - lng1) * rad;
  var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.asin(Math.sqrt(s)));
}

function fmtDistance(m) {
  var v = Number(m);
  if (!isFinite(v) || v < 0) return '';
  if (v < 100) return '不到 100 米';
  if (v < 1000) return Math.round(v / 10) * 10 + ' 米';
  return (v / 1000).toFixed(v < 10000 ? 1 : 0) + ' 公里';
}

module.exports = {
  PLACES: PLACES,
  LINES: LINES,
  DISTRICT_GROUPS: DISTRICT_GROUPS,
  GEO: GEO,
  geoOf: geoOf,
  distanceM: distanceM,
  fmtDistance: fmtDistance,
  districtsOf: districtsOf,
  placesOf: placesOf,
  districtValues: districtValues,
  linesOf: linesOf,
  lineByName: lineByName,
  stationsOfLine: stationsOfLine,
  forDistrict: forDistrict,
  stationList: stationList,
  placeList: placeList,
  allStations: allStations,
  allPlaces: allPlaces,
  cities: cities
};

  };

  /* ---- data/ip-topics.js ---- */
  __defs["data/ip-topics.js"] = function (module, exports, require) {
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

  };

  global.HD = {
    copy: __require("utils/local-copy.js"),
    requirement: __require("utils/local-requirement.js"),
    intent: __require("utils/intent-score.js"),
    policy: __require("utils/listing-policy.js"),
    schema: __require("data/listing-schema.js"),
    cities: __require("data/cities.js"),
    places: __require("data/places.js"),
    templates: __require("data/copy-templates.js"),
    ip: __require("data/ip-topics.js"),
    compliance: __require("utils/compliance.js")
  };
  global.HDCopyCore = global.HD; // 兼容旧引用
})(typeof window !== "undefined" ? window : globalThis);
