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
