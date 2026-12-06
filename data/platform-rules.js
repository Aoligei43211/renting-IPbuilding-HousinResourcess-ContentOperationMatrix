// 四平台文案合规规则表 —— 抖音 / 快手 / 小红书 / 视频号
// 用途：生成前提示 + 生成后确定性扫描 + 自动改写，规则不依赖大模型自觉。
//
// 口径说明：
// 1) 法规层红线沿用 data/compliance-rules.js（《广告法》《房地产广告发布规定》等）；
// 2) 本文件补平台层红线：站外导流、绝对化/夸张种草、低价促销、金融/学区/落户承诺、
//    租房敏感表述（群租/隔断/日租/免押金/租金贷）等；
// 3) 平台审核口径会调整，这里只收“高置信度必改项”，宁可少列，不制造误伤。
//
// 规则字段：id / label / level / group / re / to
// level = block：不改不能展示；replace：自动改写；warn：保留提示，不改正文。
// 自动改写按数组顺序执行，长词在前、具体词在泛词前，避免“保证入学”被拆成“尽量入学”。

var VERSION = '2026-12-06';

var PLATFORM_NAMES = {
  xhs: '小红书',
  douyin: '抖音',
  sph: '视频号',
  kuaishou: '快手',
  all: '四平台',
};

// 与 data/copy-templates.js 的 PLATFORM_STYLE.maxChars 对齐
var MAX_CHARS = { xhs: 900, douyin: 220, sph: 600, kuaishou: 200, all: 900 };

// ===== 全平台通用：联系方式 / 学区 / 金融 / 收益 / 绝对化 / 促销 / 租房敏感 =====
var REWRITES = [
  // --- 联系方式与站外导流（先处理，避免手机号被截断后残留片段） ---
  {
    id: 'contact_wechat_id', label: '微信号', level: 'block', group: '站外导流',
    re: /(?:加|添加|联系)?(?:微信|微.?信|V信|VX|vx|weixin|WeChat)\s*[:：]?\s*[A-Za-z0-9_-]{4,}|(?:加|添加|联系)?(?:V|v)\s*[:：]\s*[A-Za-z0-9_-]{4,}/g,
    to: '平台内咨询',
    suggestion: '删掉微信号/加V，改为「平台内咨询」',
  },
  {
    id: 'contact_wechat', label: '加微信', level: 'block', group: '站外导流',
    re: /(?:加|添加|联系)(?:微信|微.?信|V信|VX|vx)/g,
    to: '平台内咨询',
    suggestion: '删掉「加微信」，改为「平台内咨询」',
  },
  {
    id: 'contact_qq', label: 'QQ', level: 'block', group: '站外导流',
    re: /(?:QQ|qq)\s*[:：]?\s*\d{5,12}/g,
    to: '平台内咨询',
    suggestion: '删掉 QQ，改为「平台内咨询」',
  },
  {
    id: 'contact_phone', label: '手机号', level: 'block', group: '个人信息',
    re: /1[3-9]\d{9}/g,
    to: '平台内咨询',
    suggestion: '删掉手机号，改为「平台内咨询」',
  },
  {
    id: 'contact_qr', label: '二维码', level: 'block', group: '站外导流',
    re: /(?:扫描?|长按识别)?(?:二维码|QR\s*code)/gi,
    to: '平台内查看',
    suggestion: '删掉二维码引导，改为「平台内查看」',
  },
  {
    id: 'contact_url', label: '外链', level: 'block', group: '站外导流',
    re: /https?:\/\/[^\s，。；、]+/g,
    to: '平台内查看',
    suggestion: '删掉外链，改为「平台内查看」',
  },
  {
    id: 'contact_homepage', label: '主页导流', level: 'block', group: '站外导流',
    re: /(?:看我|主页)(?:链接|有联系方式|置顶)|主页有(?:微信|电话|联系方式)|主页店铺|戳我|评论区蹲|蹲一个/g,
    to: '平台内咨询',
    suggestion: '删掉主页/戳我导流，改为「平台内咨询」',
  },
  {
    id: 'social_share', label: '诱导分享', level: 'replace', group: '站内互动',
    re: /转发朋友圈|点赞在看|关注领福利|进群|公众号(?:文章|回复|领取|关注)?/g,
    to: '平台内互动',
    suggestion: '改为「平台内互动」，不诱导转发/关注/往公众号导',
  },

  // --- 学区 / 落户（先于泛化的“保证”） ---
  {
    id: 'school_house', label: '学区房', level: 'block', group: '教育承诺',
    re: /学区房|学位房|书包房/g,
    to: '周边有学校的房源',
    suggestion: '改为「周边有学校」，并注明不作入学承诺',
  },
  {
    id: 'school_admission', label: '入学承诺', level: 'block', group: '教育承诺',
    re: /保证入学|包入学|包上学|签约入学|直升|必上|名校对口|对口名校/g,
    to: '按教育部门政策申请',
    suggestion: '改为「按教育部门当年政策申请」，不作入学承诺',
  },
  {
    id: 'school_degree', label: '学位承诺', level: 'block', group: '教育承诺',
    re: /学位未占用|学位可用|锁定学位/g,
    to: '学位情况以教育部门公布为准',
    suggestion: '学位状态不由中介承诺，改为以主管部门公布为准',
  },
  {
    id: 'household', label: '落户承诺', level: 'block', group: '教育承诺',
    re: /落户承诺|包落户|保证落户/g,
    to: '户籍政策以公安部门为准',
    suggestion: '改为「户籍政策以公安部门为准」',
  },

  // --- 收益 / 升值（不得承诺投资回报） ---
  {
    id: 'appreciation', label: '收益承诺', level: 'block', group: '收益承诺',
    re: /稳赚|躺赚|暴利|一本万利|买到就是赚到|必涨|只涨不跌|包升值|保值增值/g,
    to: '收益需自行判断',
    suggestion: '删掉收益承诺，改为客观描述房屋条件',
  },
  {
    id: 'returns', label: '投资回报', level: 'block', group: '收益承诺',
    re: /(?:投资回报|升值空间|租金回报率|收益率)\s*\d+(?:\.\d+)?%?|投资回报|升值空间|租金回报率|收益率/g,
    to: '居住价值',
    suggestion: '改为「居住价值/租金水平」，不承诺回报',
  },
  {
    id: 'bottom_fishing', label: '抄底', level: 'replace', group: '市场情绪',
    re: /抄底窗口|抄底/g,
    to: '择机',
    suggestion: '改为「择机」，不预测价格底部',
  },
  {
    id: 'rent_cover_loan', label: '以租养贷', level: 'block', group: '收益承诺',
    re: /以租养贷无压力|以租养贷/g,
    to: '租金与月供需自行测算',
    suggestion: '删掉「以租养贷」，改为自行测算',
  },

  // --- 金融 / 首付 / 返佣 ---
  {
    id: 'finance_zero_down', label: '零首付', level: 'block', group: '金融与价格',
    re: /零首付/g,
    to: '首付按银行政策',
    suggestion: '删掉「零首付」，改为「首付按银行政策」',
  },
  {
    id: 'finance_loan', label: '贷款包装', level: 'block', group: '金融与价格',
    re: /首付贷|首付分期|首付垫资|经营贷|消费贷|过桥|垫资/g,
    to: '贷款按银行审批',
    suggestion: '不得提供或暗示贷款包装，改为「贷款按银行审批」',
  },
  {
    id: 'finance_rebate', label: '返佣返点', level: 'block', group: '金融与价格',
    re: /返佣|返点|返费/g,
    to: '费用以合同为准',
    suggestion: '删掉返佣返点，改为「费用以合同为准」',
  },
  {
    id: 'finance_down_pct', label: '首付成数', level: 'block', group: '金融与价格',
    re: /首付\s*\d+\s*成/g,
    to: '首付比例以银行审批为准',
    suggestion: '删掉具体首付成数，改为以银行审批为准',
  },
  {
    id: 'finance_rate', label: '具体利率', level: 'block', group: '金融与价格',
    re: /\d+(?:\.\d+)?%\s*(?:利率|房贷)/g,
    to: '利率以银行公布为准',
    suggestion: '删掉具体利率，改为以银行公布为准',
  },

  // --- 政策 / 市场极端表述 ---
  {
    id: 'policy_claim', label: '政策结论', level: 'block', group: '政策信息',
    re: /认房不认贷已落地|限购取消|限购放开|新政已实施|利率已下调|首付已降至/g,
    to: '政策以官方最新发布为准',
    suggestion: '不写政策结论，改为「以官方最新发布为准」',
  },
  {
    id: 'market_extreme', label: '暴涨暴跌', level: 'replace', group: '市场情绪',
    re: /崩盘|暴涨|暴跌/g,
    to: '市场有波动',
    suggestion: '改为中性表述「市场有波动」',
  },
  {
    id: 'urgency', label: '制造焦虑', level: 'replace', group: '市场情绪',
    re: /再不买就晚了|最后机会|错过再无|买房最佳时机|现在是入手最好时机/g,
    to: '按自身需求决定',
    suggestion: '删掉逼单话术，改为「按自身需求决定」',
  },
  {
    id: 'price_hype', label: '夸张价格', level: 'replace', group: '虚假促销',
    re: /跳楼价|甩卖|清仓|白菜价|骨折价|割肉/g,
    to: '价格可谈',
    suggestion: '改为「价格可谈」，不制造虚假特价',
  },
  {
    id: 'promo', label: '促销逼单', level: 'replace', group: '虚假促销',
    re: /秒杀|抢购|限时特价|最后一天|最后\d+套|仅剩\d+套|手慢无|9块9|九块九|一块钱|1元购|免费送|免费领|白送|抽奖|老铁福利|快手福利/g,
    to: '近期可看',
    suggestion: '改为「近期可看」，不使用秒杀/抢购等逼单词',
  },
  {
    id: 'illegal_fee', label: '额外费用', level: 'block', group: '金融与价格',
    re: /茶水费|号头费|好处费|更名费|转让费|顶名|代持|过桥费/g,
    to: '无额外费用',
    suggestion: '不得出现茶水费/号头费等违规收费，改为「无额外费用」',
  },

  // --- 租房敏感表述 ---
  {
    id: 'rental_group', label: '群租', level: 'replace', group: '租房表述',
    re: /群租/g,
    to: '合租',
    suggestion: '改为「合租」，不宣传群租',
  },
  {
    id: 'rental_partition', label: '隔断房', level: 'replace', group: '租房表述',
    re: /隔断房|打隔断/g,
    to: '独立空间',
    suggestion: '改为「独立空间」，不宣传违规隔断',
  },
  {
    id: 'rental_short', label: '日租短租', level: 'replace', group: '租房表述',
    re: /日租|短租/g,
    to: '短周期租赁',
    suggestion: '改为「短周期租赁」，并确认平台是否允许',
  },
  {
    id: 'rental_bed', label: '床位', level: 'replace', group: '租房表述',
    re: /床位|上下铺/g,
    to: '合住空间',
    suggestion: '改为「合住空间」，不宣传床位/上下铺',
  },
  {
    id: 'rental_deposit', label: '免押金', level: 'replace', group: '租房表述',
    re: /免押金|押一付零/g,
    to: '押付方式以合同为准',
    suggestion: '改为「押付方式以合同为准」',
  },
  {
    id: 'rental_loan', label: '租金贷', level: 'block', group: '金融与价格',
    re: /租金贷/g,
    to: '租金支付方式以合同为准',
    suggestion: '不得宣传租金贷，改为以合同为准',
  },

  // --- 迷信 / 虚假场景 ---
  {
    id: 'superstition', label: '风水迷信', level: 'block', group: '封建迷信',
    re: /风水|旺宅|聚财|招财|龙脉|化煞|财位/g,
    to: '居住感受',
    suggestion: '删掉风水表述，改为客观居住感受',
  },
  {
    id: 'false_scene', label: '虚假演绎', level: 'replace', group: '内容真实性',
    re: /剧情演绎|摆拍|虚构案例|编的故事/g,
    to: '情景演示',
    suggestion: '如为演绎须显著标注「情景演示」',
  },
  {
    id: 'real_name', label: '真实姓名', level: 'block', group: '个人信息',
    re: /真实姓名|客户原名/g,
    to: '化名',
    suggestion: '客户信息必须脱敏，改为「化名」',
  },

  // --- 绝对化 / 夸张种草（不做单字替换，避免误伤“最近/第一次”） ---
  {
    id: 'absolute_price', label: '最低价', level: 'replace', group: '绝对化用语',
    re: /全网最低价?|全网最便宜|最低价|最便宜|最划算/g,
    to: '价格较合适',
    suggestion: '改为「价格较合适」，不使用最低价表述',
  },
  {
    id: 'absolute_super', label: '最高级', level: 'replace', group: '绝对化用语',
    re: /最好|最强|最靠谱|最安全|最正宗|最专业|最权威|史上最/g,
    to: '比较靠谱',
    suggestion: '改为具体、可验证的描述',
  },
  {
    id: 'absolute_rank', label: '排名第一', level: 'replace', group: '绝对化用语',
    re: /排名第一|销量第一|全市第一|行业第一|口碑第一|第一品牌/g,
    to: '排名靠前',
    suggestion: '改为「排名靠前」，不使用第一',
  },
  {
    id: 'absolute_only', label: '唯一', level: 'replace', group: '绝对化用语',
    re: /唯一选择|唯一一家|唯一房源/g,
    to: '可选之一',
    suggestion: '改为「可选之一」',
  },
  {
    id: 'absolute_top', label: '顶级', level: 'replace', group: '绝对化用语',
    re: /顶级|极品|殿堂级|天花板级|天花板|王炸|行业标杆/g,
    to: '不错',
    suggestion: '改为「不错」等可验证描述',
  },
  {
    id: 'absolute_percent', label: '百分百', level: 'replace', group: '绝对化用语',
    re: /100%|百分百/g,
    to: '通常',
    suggestion: '删掉百分百承诺，改为「通常」',
  },
  {
    id: 'absolute_zero_risk', label: '零风险', level: 'replace', group: '绝对化用语',
    re: /零风险|无风险/g,
    to: '风险需自行判断',
    suggestion: '改为「风险需自行判断」',
  },
  {
    id: 'guarantee', label: '保证', level: 'replace', group: '绝对化用语',
    re: /保证入学|保证通过|保证过审|保证满意|保证赚钱|保证升值|保证不|保证能|保证可以|包过|包满意|假一赔十|无效退款/g,
    to: '尽量',
    suggestion: '改为「尽量」，不作结果保证',
  },
  {
    id: 'slang', label: '种草夸张词', level: 'replace', group: '绝对化用语',
    re: /yyds|YYDS|绝绝子|闭眼入|闭眼冲|必买|必入|无敌|宝藏/g,
    to: '不错',
    suggestion: '改为「不错」等平实表达',
  },
  {
    id: 'risk', label: '唱衰', level: 'replace', group: '市场情绪',
    re: /血亏|高位接盘/g,
    to: '需谨慎评估',
    suggestion: '改为「需谨慎评估」',
  },

  // --- 位置表述（不得以时间表示距离） ---
  {
    id: 'time_walk', label: '步行分钟', level: 'replace', group: '位置表述',
    re: /步行\s*\d+\s*分钟(?:到|直达|抵达)?/g,
    to: '步行可达',
    suggestion: '改为「距 XX 约 X 米」，以实测距离为准',
  },
  {
    id: 'time_min', label: '分钟到达', level: 'replace', group: '位置表述',
    re: /\d+\s*分钟(?:到|直达|抵达)(?:地铁|商圈|学校|医院)/g,
    to: '距目的地较近',
    suggestion: '改为「距 XX 约 X 米」',
  },
  {
    id: 'metro_min', label: '地铁分钟', level: 'replace', group: '位置表述',
    re: /地铁(?:步行)?\s*\d+\s*分钟/g,
    to: '地铁可达',
    suggestion: '改为「距地铁约 X 米」',
  },
  {
    id: 'life_circle', label: '分钟生活圈', level: 'replace', group: '位置表述',
    re: /\d+\s*分钟生活圈/g,
    to: '生活便利',
    suggestion: '删掉分钟生活圈，改为「生活便利」',
  },
];

// ===== 平台专属：只收该平台更容易被判“营销/导流/夸张”的高频词 =====
var PLATFORM_REWRITES = {
  douyin: [
    {
      id: 'douyin_group', label: '粉丝群/扣1', level: 'replace', group: '站内互动',
      re: /粉丝群|评论区扣1|点赞过万|转发抽奖/g,
      to: '平台内互动',
      suggestion: '改为「平台内互动」，不诱导点赞/加群',
    },
    {
      id: 'douyin_home', label: '主页导流', level: 'block', group: '站外导流',
      re: /主页有(?:微信|电话|联系方式)|看我主页|抖音口令/g,
      to: '平台内咨询',
      suggestion: '抖音不留站外联系方式，改为「平台内咨询」',
    },
  ],
  kuaishou: [
    {
      id: 'ks_promo', label: '老铁福利', level: 'replace', group: '虚假促销',
      re: /老铁福利|快手福利|免费领|白送/g,
      to: '平台内活动',
      suggestion: '改为「平台内活动」，不使用免费领/白送',
    },
    {
      id: 'ks_price', label: '低价诱导', level: 'replace', group: '虚假促销',
      re: /9块9|九块九|一块钱|1元购/g,
      to: '价格较合适',
      suggestion: '改为「价格较合适」，不搞低价噱头',
    },
  ],
  xhs: [
    {
      id: 'xhs_slang', label: '小红书夸张词', level: 'replace', group: '绝对化用语',
      re: /绝绝子|yyds|YYDS|天花板|闭眼入|闭眼冲|必入|宝藏|种草/g,
      to: '不错',
      suggestion: '小红书避免夸张种草词，改为「不错」',
    },
    {
      id: 'xhs_direct', label: '小红书导流', level: 'block', group: '站外导流',
      re: /戳我|主页店铺|评论区蹲|蹲一个|私信发你/g,
      to: '平台内查看',
      suggestion: '改为「平台内查看」，不引导站外/私信发资料',
    },
  ],
  sph: [
    {
      id: 'sph_share', label: '诱导分享', level: 'replace', group: '站内互动',
      re: /转发朋友圈|点赞在看|关注领福利|进群/g,
      to: '平台内互动',
      suggestion: '视频号不诱导转发/关注，改为「平台内互动」',
    },
    {
      id: 'sph_offsite', label: '公众号导流', level: 'block', group: '站外导流',
      re: /公众号文章|公众号回复|视频号外链/g,
      to: '平台内查看',
      suggestion: '改为「平台内查看」，不把用户往公众号导',
    },
  ],
};

// 只提示、不改正文：需要发布者自己确认真实性/授权
var WARN_RULES = [
  {
    id: 'real_case', level: 'warn', group: '内容真实性',
    reason: '案例/客户故事须真实、脱敏并获授权',
    suggestion: '确认真实性并取得当事人同意；如为演绎，显著标注「情景演示」',
    patterns: ['亲测', '真实经历', '我保证', '案例真实', '客户故事'],
  },
];

// 平台规则说明（给页面提示/文档用）
var PLATFORM_NOTES = {
  douyin: '不留微信/电话/二维码，不写「主页有联系方式/粉丝群/扣1」；不用绝对化用语；不承诺学区、落户、升值、零首付。',
  kuaishou: '不搞「9块9/免费领/老铁福利」低价噱头；不留站外联系方式；不承诺收益与学区。',
  xhs: '不用「绝绝子/YYDS/天花板/闭眼入/必买」等夸张种草词；不写「戳我/主页店铺/私信发你」；不承诺学区/落户/投资回报。',
  sph: '不诱导转发朋友圈/点赞/关注领福利；不往公众号导流；不写绝对化与金融承诺。',
  all: '按四平台最严口径审核：联系方式、绝对化、学区/落户、收益、金融、促销逼单、租房敏感表述一次清掉。',
};

function platformOf(key) {
  var k = String(key || '').toLowerCase();
  if (k === 'xiaohongshu' || k === 'red') k = 'xhs';
  if (k === 'shipinhao' || k === 'wechat') k = 'sph';
  return PLATFORM_NAMES[k] ? k : 'all';
}

module.exports = {
  VERSION: VERSION,
  NAMES: PLATFORM_NAMES,
  MAX_CHARS: MAX_CHARS,
  REWRITES: REWRITES,
  PLATFORM_REWRITES: PLATFORM_REWRITES,
  WARN_RULES: WARN_RULES,
  PLATFORM_NOTES: PLATFORM_NOTES,
  platformOf: platformOf,
};
