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
