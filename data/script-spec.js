// 脚本包规格：四段式 × 6 模型 × 7 风格 + 标题/封面/分镜模板
// 设计依据：docs/STUDIO-REDESIGN-v2.md
//   - 四段式来自罗导四段式（打标签/说卖点/做背书/要转化）的内容化改造
//   - 6 模型来自抖音内容专家的模型库，这里落到租房门类语境
//   - 7 风格来自七风格技能，本地只做「语气与结构偏好」，云端才做真正人格化改写
// 纯数据，无依赖：小程序 / H5（build-h5 打包）/ Node 均可 require

// 6 模型：recipe 指向 data/copy-templates.js 的 SEGMENTS 段位池
const MODELS = [
  {
    key: 'show', label: '晒过程', hook: 'curiosity',
    desc: '带看 / 验房 / 交房实录，靠过程感留人',
    recipe: ['cause', 'steps', 'result', 'cta'],
  },
  {
    key: 'product', label: '说产品', hook: 'top',
    desc: '一套房的硬参数 + 一个短板，适合房源直出',
    recipe: ['pain', 'offer', 'proof', 'cta'],
  },
  {
    key: 'knowledge', label: '教知识', hook: 'worst',
    desc: '合同 / 押付 / 验房 / 避坑，靠专业度建立信任',
    recipe: ['question', 'cause', 'steps', 'cta'],
  },
  {
    key: 'joke', label: '尬段子', hook: 'contrast',
    desc: '中介日常、客户名场面，涨粉用',
    recipe: ['background', 'conflict', 'turn', 'result', 'cta'],
  },
  {
    key: 'story', label: '讲故事', hook: 'nostalgia',
    desc: '客户上个月踩的坑，获客转化最好用',
    recipe: ['background', 'conflict', 'turn', 'result', 'cta'],
  },
  {
    key: 'warm', label: '递温度', hook: 'hormone',
    desc: '搬家 / 第一套房 / 留在城里，做品牌调性',
    recipe: ['background', 'pain', 'result', 'cta'],
  },
];

// 7 风格：本地只影响标题口吻与句长偏好；云端提示词里给 full 描述
const STYLES = [
  { key: '', label: '本人口吻', short: '像平时说话', full: '像平时跟客户说话，不加修饰，允许口语和不完整句' },
  { key: 'account', label: '算账流', short: '先算成本', full: '先说钱：单价、月供/月租、隐性成本、一年差多少' },
  { key: 'conclusion', label: '结论先行', short: '先给结论', full: '第一句直接给结论，再第一第二第三展开' },
  { key: 'contrarian', label: '反共识', short: '先否定常识', full: '先否定一个大家默认的说法，再给本质原因' },
  { key: 'spec', label: '参数流', short: '摆数据', full: '用面积、楼层、朝向、通勤分钟数等参数说话，少形容词' },
  { key: 'truth', label: '真话流', short: '说不好的一面', full: '主动说缺点和风险，用「说实话」建立信任' },
  { key: 'story', label: '故事流', short: '讲一个人', full: '围绕一个具体的人展开，有细节、有时间、有转折' },
];

// 模型 → 零算力骨架（data/copy-templates.js 的 SKELETONS.name 前缀）。
// 批量出稿时用它给每条正文换骨架，避免 18 条读起来像同一条。
const MODEL_SKELETON = {
  show: '数字清单式',
  product: '身份代入式',
  knowledge: '数字清单式',
  joke: '对比反差式',
  story: '故事经历式',
  warm: '故事经历式',
};

// 4 种目标：决定 CTA 方向与结尾力度
const GOALS = [
  { key: 'fans', label: '涨粉', cta: ['想看更多{topic}的实在话，点个关注，后面慢慢讲。', '你们{field}时最担心什么？评论区聊聊，我挑几个细讲。'] },
  { key: 'lead', label: '获客', cta: ['有拿不准的，评论区说一句，我看到会回。', '具体情况不一样，可以在平台内问我，我按你的情况说。'] },
  { key: 'visit', label: '带看', cta: ['想看这套的，评论区说一声，我发你实拍和楼栋情况。', '这条先收藏，{deal}翻出来对着问一遍。'] },
  { key: 'stock', label: '去库存', cta: ['同户型还有几套，评论区说下预算，我按预算排。', '想对比几套的，可以在平台内问我，我把差别讲清楚。'] },
];

// 标题：8 个 = 4 偏流量 + 4 偏信任（小红书/抖音通用，字数由调用方裁）
const TITLE_PATTERNS = {
  traffic: [
    '{num}套看下来，{topic}这条最容易翻车',
    '别急着{verb}，{topic}先看这一条',
    '{topic}最容易被忽略的一项，往往最贵',
    '同样是{topic}，差别就在这一步',
  ],
  trust: [
    '{topic}：该问的我都列出来了',
    '{topic}这件事，说点实在的',
    '{topic}，我能帮你确认的只有这几项',
    '{topic}怎么问才不吃亏',
  ],
};

// 封面：3 个，≤14 字，前半是主题核，后半是钩子
const COVER_PATTERNS = ['{core}？', '{core}，先看这条', '{core}，别踩这三个'];

// 分镜模板：按四段语义给景别与画面，口播为主，不搞复杂运镜
const SHOT_FRAMES = {
  hook: { size: '近景', frame: '人物半身正对镜头，第一句说完停半秒（标题条同屏）' },
  pain: { size: '中景', frame: '人物侧身比手势，或手机拍房源细节（墙角/水表/门锁）' },
  point: { size: '特写', frame: '镜头推近，手指标出关键位置（合同条款/家电铭牌/地铁站牌）' },
  proof: { size: '中近景', frame: '展示实物或截图：合同、缴费单、通勤路线' },
  cta: { size: '中景', frame: '人物后退半步，屏幕下半留白放引导字幕' },
  background: { size: '中景', frame: '人物走动或坐在小区长椅上，环境带出片区' },
  conflict: { size: '近景', frame: '人物正对镜头，语速放慢，说问题那一段' },
  turn: { size: '特写', frame: '手写/翻合同的动作特写，配字幕关键词' },
  result: { size: '中景', frame: '人物放松的状态，或房源采光空镜' },
  cause: { size: '中景', frame: '人物讲原因，画面叠一条关键词字幕' },
  steps: { size: '特写', frame: '分点字幕逐条上屏，手指标序号' },
  offer: { size: '中近景', frame: '从门口向内推，依次带出客厅/卧室/采光' },
  question: { size: '近景', frame: '人物提问后停一秒，留出「你也想问」的空档' },
  cta2: { size: '中景', frame: '引导字幕 + 人物手势指向评论区' },
};

// 四段配额（占正文比例），用于质检提示，不硬裁
const QUOTA = [
  { seg: 'hook', label: '钩子', min: 0.10, max: 0.18 },
  { seg: 'pain', label: '痛点', min: 0.20, max: 0.32 },
  { seg: 'point', label: '卖点/方法', min: 0.26, max: 0.40 },
  { seg: 'proof', label: '背书', min: 0.15, max: 0.30 },
  { seg: 'cta', label: '转化', min: 0.08, max: 0.16 },
];

// 段位键 → 四段语义（用于分镜与配额）
const SEG_ROLE = {
  background: 'pain', conflict: 'pain', cause: 'pain', question: 'pain',
  turn: 'point', steps: 'point', offer: 'point',
  result: 'proof', proof: 'proof',
  pain: 'pain', cta: 'cta',
};

const VERSION = '2026-12-14';

module.exports = {
  MODELS,
  STYLES,
  GOALS,
  TITLE_PATTERNS,
  COVER_PATTERNS,
  SHOT_FRAMES,
  QUOTA,
  SEG_ROLE,
  VERSION,
};
