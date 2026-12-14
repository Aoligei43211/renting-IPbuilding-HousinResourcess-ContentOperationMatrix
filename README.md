# 荷包· 本地房产租售获客小程序

> 面向本地房产中介 / 房东 / 城市管理员的 **原生微信小程序 + Node 服务** 组合：  
> 从「选题 → 合规文案 → 短视频方案 → 地图找房 → 留资 → 线索归因 → 一对一被动回复」闭环跑通，  
> 目标是让本地房产从业者用几乎零算力的方式持续产出获客内容并把线索收进自己的线索库。



| 项    | 值                                                                        |
| ---- | ------------------------------------------------------------------------ |
| 仓库   | `https://gitee.com/pocket-money-bag/hedong.git`（main）                    |
| 技术栈  | 原生微信小程序 + WorkBuddy Cloud SDK + PostgreSQL/PostgREST + Node ≥ 18（零第三方依赖） |
| 应用卡  | `.wbapp_9gvSFicXUHFoHLcXrdbcBY.genie`                                    |
| 页面数  | 13（`app.json`）                                                           |
| 自测   | 抖音 55/55 · 多平台 30/30 · 视频 71/71 · 运维 26/26 · 路由 9/9，**共 191 项全绿** |
| 真机验收 | ✅ 2026-11-23 用户真机全过（14 条端到端 + 抓包 + 6 条专项）；个人主体提审拦截项（定位声明）已走路 B 根治 |
| 最近提交 | `9854735` feat: B 降级提审版 + 积分消耗 + 视频服务发布 |
| 维护状态 | 单人开发中，**现招募协作开发者**，本文档即协作手册 |

---

## 目录

1. [这是什么 / 明确不做什么](#1-这是什么--明确不做什么)
2. [快速开始（5 分钟跑起来）](#2-快速开始5-分钟跑起来)
3. [目录地图](#3-目录地图)
4. [业务主线](#4-业务主线)
5. [已实现功能清单](#5-已实现功能清单)
6. [数据模型与权限模型](#6-数据模型与权限模型)
7. [项目进度看板](#7-项目进度看板)
8. [痛点 / 技术债 / 风险清单](#8-痛点--技术债--风险清单)
9. [协作约定](#9-协作约定)
10. [新功能落地清单](#10-新功能落地清单)
11. [Roadmap](#11-roadmap)
12. [文档订正记录](#12-文档订正记录)
13. [上线测试路径](#13-上线测试路径)

---

## 1. 这是什么 / 明确不做什么

### 是

- **双赛道**（租房 / 买房）的内容生产 + 本地获客工具，切换赛道即换整套词库、选题框架、合规规则。
- **确定性合规后置层**：文案不是靠提示词"求它别违规"，而是生成后强制过规则扫描，命中硬红线直接阻断并替换为安全话术。
- **房源真实性闭环**：发布要承诺 + 凭证，管理员核验通过才公开；改价自动回退待核验。
- **被动式获客**：只在**用户主动私信后**回复，绝不主动骚扰。

### 明确不做（红线，代码写死、配置打不开）

| 不做                  | 原因                     |
| ------------------- | ---------------------- |
| 爬取同行视频/评论           | 违反平台规则与数据合规            |
| 批量评论私信、评论区截流陌生人     | 骚扰，封号 + 个保法风险          |
| 主动给陌生人发第一条私信        | 同上；三个平台官方能力也都不支持       |
| 绕过平台风控的第三方脚本        | 账号归零风险                 |
| 客户端拼房源地址/楼栋/电话给找房用户 | 隐私红线，见 §6.4            |
| 小红书自动发私信            | 开放平台无私信收发 API，只做半自动出话术 |

> 涉及平台能力的地方，**一律按官方公开文档写死**：抖音仅 `im_reply_msg`；视频号走"小店 + 企业微信 + 微信客服"官方路径；快手仅电商客服（需企业资质）；小红书无公开私信 API，出话术入 outbox 由人工发送。

---

## 2. 快速开始（5 分钟跑起来）

### 环境

- Node ≥ 18（三个服务**零第三方依赖**，`node server.js` 即可）
- 微信开发者工具（小程序）
- 云端数据库：PostgreSQL / Supabase 风格（`auth.uid()` + RLS + PostgREST）

### 拉代码

```bash
git clone https://gitee.com/pocket-money-bag/hedong.git
cd hedong
npm install          # 只有一个依赖：@tencent-ai/workbuddy-cloud-sdk
```

### 跑自测（**改代码前必跑**，全绿再提交）

```bash
npm test                # 五套校验 + SQL 台账 + 文档一致性（推荐，CI 同一入口）

node server/douyin/selftest.js    # 55/55  合规 / 分流 / 隐私边界 / 回复引擎
node server/social/selftest.js    # 30/30  三平台适配器 / 会话 / 原子去重
node server/video/selftest.js     # 71/71  分镜 / 封面 / 报价 / 预算护栏 / 鉴权
node server/ops/selftest.js       # 26/26  日志脱敏 / 健康检查 / 优雅退出 / 运维脚本
node scripts/check-routes.cjs     # 9 项    页面跳转目标是否都在 app.json 里
node scripts/sql-manifest.cjs     # 8 项    SQL 脚本头 / 执行顺序 / 危险语句
node scripts/check-docs.cjs       # 文档数字与代码一致性（会真跑上面五套）
```

五套校验**不联网、不消耗算力、不发真实消息**；其余脚本只读本地文件。  
`check-docs` 会**实际执行五套校验**并核对 README 里的数字，防止"改了测试忘了改文档"。

### 本机一键联调（不用记三条命令）

```bash
npm run doctor          # 上线前预检：端口/页面/事件绑定/.env 占位值/数据目录
npm run dev             # 同时启动 8787 + 8790 + 8795，等到 /healthz 全绿
npm run health          # 外部拨测三个服务的 /readyz
```

### 跑服务

```bash
npm run dev                                                  # 三个一起起（推荐）
```

也可以单独起某一个（适合只调一条线）：

```bash
cd server/douyin && cp .env.example .env && node server.js    # :8787 抖音被动回复
cd server/social && cp .env.example .env && node server.js    # :8790 视频号/快手/小红书
cd server/video  && cp .env.example .env && node server.js    # :8795 文案转短视频
```

> `.env` 已被 `.gitignore` 忽略，**真实凭证绝不提交**。  
> 三个服务默认 `DRY_RUN=true`：只写本地队列文件供人工核对，不联网。

每个服务都提供三个运维端点（`npm run health` 已在用）：

| 端点             | 语义                         | 失败含义                 |
| -------------- | -------------------------- | -------------------- |
| `GET /healthz` | liveness：进程活着就 200         | 进程挂了，该重启             |
| `GET /readyz`  | readiness：依赖可用才 200，否则 503 | 配置/目录/合规不可用，**别接流量** |
| `GET /metrics` | 文本指标：uptime / 内存 / 日志计数    | 供外部采集                |

### 开小程序

1. 微信开发者工具导入本目录。
2. `public-config.js` 填 endpoint / publishableKey / oauthClientId。
3. `video-service.config.js` 填视频服务地址（本地调试填局域网 IP，如 `http://192.168.1.10:8795`，正式部署必须 HTTPS）。
4. 小程序后台把服务域名加入 **request 合法域名** 与 **web-view 业务域名**。
5. `app.json` 无插件声明：`WechatSI` 个人主体不支持，已移除，语音降级为文字输入/录音附件（换企业主体可加回）。
6. 用户隐私保护指引按代码实际调用勾 5 项（照片视频/麦克风/剪切板/位置信息/用户填写的信息），无第三方插件；详见 `docs/DEVICE-TEST.md` §1.5。

### 云端数据库（**已在生产执行，此节说明怎么复现**）

云端指 **WorkBuddy 云服务**（托管 PostgreSQL，不是微信云开发 / 腾讯云 TCB / 自建 Supabase）：

| 项 | 值 |
|---|---|
| 应用 | 「爆款文案生成器」`wbapp_9gvSFicXUHFoHLcXrdbcBY` |
| API 端点 | `https://mp-api.app.workbuddy.host`（`public-config.js`） |
| SDK | 已固化为本地 `vendor/workbuddy-cloud-sdk.js`（源自 `@tencent-ai/workbuddy-cloud-sdk` 小程序版，零依赖），`utils/cloud.js` 用相对路径引用——**真机/预览无需「构建 npm」** |

表结构、RLS、RPC **只存在于云端**，Git 里只有可重放脚本。换环境部署按台账顺序执行：

```bash
server/db/2026-11-22-listing-identity-audit.sql   # 顺序 1，幂等
server/db/2026-11-22-bootstrap-code-hash.sql      # 顺序 2，激活码改哈希
server/db/2026-11-23-commerce-reserve.sql         # 顺序 3，商业化纯结构预留（待执行）
server/db/2026-11-24-evidence-images.sql          # 顺序 4，凭证图片列（待执行；不执行则凭证图无法存）
node scripts/sql-manifest.cjs                     # 校验脚本头/顺序，CI 会拦
```

> ⚠️ 云端 SQL 通道是 prepared statement，**一次只能提交一条语句**，
> 需按脚本 Part 拆开逐条执行（报 `DATABASE_42601` 就是合成多条了）。

执行顺序、验证查询与**实际执行记录**见 **[`server/db/README.md`](server/db/README.md)**。
2026-11-22 已在生产执行完毕：13 个新列 / 7 约束 / 4 索引 / 2 触发器 / 5 函数 / 6 条 RLS 策略 / 40 列公开视图，
激活码哈希覆盖 100% 且 `claim_owner` 已改为哈希比对。
2026-11-23 新增脚本 3（商业化纯结构预留，**尚未执行**）：三张空表 + 4 个占位列，无写接口、无敏感列，见 §8「商业化改造时机」。

---

## 3. 目录地图

```
hedong/
├── app.js / app.json / app.wxss        # 全局：登录静默、globalData 传递（query/requirement/trackCode）
├── public-config.js                    # 云服务公开配置（不含密钥）
├── video-service.config.js             # 视频服务地址 + API Token
├── pages/                              # 13 个页面
│   ├── index/        首页（一句话说需求 → 自动识别/追问 → 地图找房；底部发布与管理入口 + 分享给好友 + 管理员入口小字）
│   ├── map/          地图找房（封面/视频/脱敏地址 + AI助手重说需求）
│   ├── listing/      房源详情（隐藏楼栋电话 + 按身份分流联系）
│   ├── publish/      发布房源（身份标注 + 真实性承诺 + 凭证）
│   ├── manage/       发布与管理房源（个人入口：只看自己的房源，上下架/改价 + 我的邀请与积分；管理员加 ?audit=1 进入才显示核验队列）
│   ├── audit/        房源核验详情（🔒 管理员：看媒体/改全字段/上架驳回）
│   ├── admin/        管理员后台（入口聚合，无身份栏/统计卡；仅显示待核验角标）
│   ├── team/         团队与城市管理员邀请码
│   ├── studio/       文案工作台（🔒 仅主管理员/城市管理员）
│   ├── lead/         匿名留资页（带归因码）
│   ├── leads/        线索库与归因（2 个 tab：线索档案/文案归因；每条线索自动 A/B/C/D 分级）
│   └── video/        视频工作台 + 预览页（🔒 仅管理员；房源实拍片可在手机端当场录制）
├── utils/                             # 17 个业务模块（前端与服务端共用）
│   ├── compliance.js      ★ 确定性合规后置层（规则在 data/compliance-rules.js）
│   ├── listing-policy.js  ★ 房源身份/可见性/联系分流（纯函数，可单测）
│   ├── listings.js        ★ 房源数据访问层（含 PUBLIC_COLUMNS 隐私白名单）
│   ├── roles.js           ★ 四级角色客户端（权限边界在 RLS + RPC）
│   ├── intent-score.js    意向打分（确定性规则，零算力）
│   ├── leads.js           线索 CRUD + buildLeadRow（统一校验/打分入口）
│   ├── requirement.js     需求抽取 / 追问 / toQuery
│   ├── distill.js         LLM 蒸馏 + 视频帧解析 + IP 框架批量生成
│   ├── generator.js       通用行业模板生成（旧版，未接页面）
│   ├── local-copy.js   ★ 零算力文案引擎（本地模板 + 合规自愈，断网/0 token 可出稿）
│   ├── attribution.js     文案归因码 + 生成记录 + 归因统计
│   ├── followup.js        跟进话术
│   ├── listing-command.js 语音指令解析（"把国贸那套下架"）
│   ├── video-produce.js   视频服务客户端（报价/提交/产物）
│   ├── speech.js          语音识别与播放
│   └── cloud.js / video.js / workbuddy-cloud-diagnostics.js
├── data/                               # 规则与词库（改内容基本都改这里）
│   ├── compliance-rules.js  ★ 违禁词 / 必载事项 / 规划设施规则
│   ├── listing-schema.js    ★ 房源字段 / 发布者身份 / 凭证类型 / 审核态
│   ├── intent-signals.js    意向信号规则库
│   ├── ip-framework.js / ip-framework-property.js  IP 选题框架
│   ├── templates.js         四平台爆款模板库
│   ├── cities.js            城市与区域
│   └── rental.js / property.js  赛道素材与词库
├── server/                             # 三个独立 Node 服务 + 共享原语
│   ├── atomic-state.js    ★ 跨进程原子声明（mkdir SETNX），去重/幂等
│   ├── hash-code.js       激活码哈希工具（明文只走 stdin，不落盘）
│   ├── ops/              ★ 运维公共层（三个服务共用，改一处三处生效）
│   │   ├── logger.js      结构化 JSONL 日志 + 敏感字段脱敏 + 写盘失败降级
│   │   ├── health.js      /healthz 存活、/readyz 就绪、/metrics 指标
│   │   ├── lifecycle.js   SIGTERM 优雅退出 + 未捕获异常兜底
│   │   └── selftest.js    运维层自测（26 项）
│   ├── db/               ★ 云端 SQL 迁移脚本 + 执行台账（README.md）
│   ├── douyin/           抖音一对一差异化被动回复
│   ├── social/           视频号 / 快手 / 小红书统一服务
│   ├── video/            文案转短视频产线
│   └── logs/             （运行时生成，已 gitignore）按天切分的 JSONL 日志
├── scripts/
│   ├── check-docs.cjs    文档一致性校验（会真跑五套校验核对数字）
│   ├── check-routes.cjs  页面路由静态校验（9 项，防止跳转路径写错）
│   ├── sql-manifest.cjs  SQL 脚本头 / 执行顺序 / 危险语句校验
│   ├── doctor.cjs        上线前预检（含 appid/插件/受限接口/隐私等真机前置）
│   ├── dev-all.cjs       一键启动三个服务并等待就绪
│   ├── healthcheck.cjs   外部拨测 /healthz 与 /readyz
│   └── ci.sh             CI 统一入口（Gitee Go / GitHub Actions 共用）
├── docs/
│   ├── LAUNCH.md         ★ 上线测试路径（0→6 关，含通过标准与失败对照表）
│   ├── DEVICE-TEST.md    ★ 真机验收手册（后台配置 6 项 + 14 条用例记录表 + 抓包断言）
│   ├── VIDEO-LISTING.md  房源实拍短视频（手机/本机出片 · 三实拍+片尾 · 踩坑）
│   └── CI.md             CI 开启步骤（Gitee Go 6 步 + 本地钩子 + 排错对照）
├── .githooks/pre-push    推送前自动校验（npm run hooks:install 启用）
├── .workflow/ci.yml      Gitee Go 流水线
├── .github/workflows/    GitHub Actions 流水线（同一份 ci.sh）
└── BOOTSTRAP-CODE.txt    主管理员激活码（仅 SHA-256 指纹，禁止入库）
```

★ = 核心业务文件，**改这些先看测试**。

---

## 4. 业务主线

```
内容侧：选题/链接/视频 → 蒸馏 → IP框架批量生成 → 合规后置层 → 归因码
                                                              ↓
获客侧：抖音/视频号/快手/小红书 用户主动私信 → 意向打分 → 需求抽取 → 真实房源匹配
                                                              ↓
                     差异化话术 → 合规扫描 → 回复（被动，一对一）
                                                              ↓
线索侧：地图找房（先说需求）→ 房源详情（隐藏楼栋/电话）→ 按发布者身份分流联系
                                                              ↓
                  leads（意向打分/归因码/状态机）→ 跟进话术 → 成交
```

**三个"硬门槛"贯穿全程**：  
① 合规后置层（命中硬红线一律阻断）；② 房源真实性核验（未核验不公开）；③ 联系分流（机构→推送者本人，个人房东→城市/主管理员）。

---

## 5. 已实现功能清单

### 5.1 内容生产（文案）

| 功能                             | 位置                                                     | 状态 |
| ------------------------------ | ------------------------------------------------------ | -- |
| 四平台爆款文案生成（小红书/视频号/抖音/快手）       | `utils/generator.js` `data/templates.js`               | ✅  |
| 租房 / 买房双赛道切换（各自词库、选题框架、合规规则）   | `data/rental.js` `data/property.js` `ip-framework*.js` | ✅  |
| 爆款链接 / 视频上传 → 自动蒸馏翻拍           | `utils/distill.js` `utils/video.js`                    | ✅  |
| 视频抽帧 → 多模态解析（抽帧 + ASR + 字幕）    | `utils/distill.js` `distillFromFrames`                 | ✅  |
| IP 方法论选题框架 · 四维批量生成            | `utils/distill.js` `generateFrameworkBatch`            | ✅  |
| 零算力文案（本地模板拼装 + 合规自愈 + 换一批）      | `utils/local-copy.js` `data/copy-templates.js`          | ✅  |
| 本地自用完整工作台（线上保持提审降级版；两条通道都需主管理员本人长按后台标题：① 体验版 `trial` 直接可解锁，手机长期自用不开电脑；② 开发版须切「本地完整工作台」编译模式带 devunlock 参数，普通编译长按无反应；解锁态仅存会话，线上正式版永不解锁） | `utils/runtime-mode.js` · `pages/admin/admin.js` · `docs/DEVICE-TEST.md` §2.2 | ✅  |
| 分享归因（转发卡片带 ref · 首次绑定不可改 · 末次来源追溯） | `utils/growth.js` `server/db/2026-11-24-share-referral-points.sql` | ✅  |
| 邀请漏斗与积分账本（入口在「发布与管理房源」，主管理员加减；联系房源扣积分：机构扣转载者/发布者、个人房源扣发起用户，各 20 分） | `pages/growth/growth` · `pages/manage/manage` · `admin_adjust_points` · `spend_points_for_contact` | ✅ 已上线 |
| 房源位置导航（详情页一键打开微信地图，只到小区级、不暴露门牌） | `pages/listing/listing` `openMap` | ✅  |
| 确定性合规后置层（违禁词 / 必载事项尾板 / 硬红线阻断） | `utils/compliance.js`                                  | ✅  |
| 合规 AI 显式标识 + 生成留痕              | `data/compliance-rules.js` `utils/attribution.js`      | ✅  |
| 文案归因码 → 发布 → 线索归因统计            | `utils/attribution.js`                                 | ✅  |
| 房源实拍短视频（11.8s 竖版 720×1280 · 三张实拍 + 片尾 · 画面只有文案字幕与片尾字幕 · 手机当场录 MP4 / 本机 Chrome 逐帧渲染，0 算力费） | `utils/listing-video.js` `h5/public/mobile-film.js` `scripts/render-listing-video.cjs` · H5 `video.html` | ✅  |

### 5.2 找房与房源

| 功能                                       | 位置                                           | 状态             |
| ---------------------------------------- | -------------------------------------------- | -------------- |
| 需求对话（文字/语音）+ 自动追问                        | `pages/index` `utils/requirement.js`         | ✅              |
| 必须先说需求才能进地图检索                            | `pages/index/index.js` `goMap`               | ✅              |
| 地图找房（GCJ-02 原生地图）+ 封面缩略图 + 有视频标记         | `pages/map`                                  | ✅              |
| 地图「AI 助手 · 重说需求 / 找其他房源」                 | `pages/map` → `app.globalData.restateNeeds`  | ✅              |
| 发布者身份标注（房东/二房东/托管代运营/中介；售房+装修代卖/法拍/资产拍卖） | `data/listing-schema.js` `pages/publish`     | ✅              |
| 真实性承诺 + 凭证类型 +（凭证编号或凭证图片）+ 价格有效期（出租/出售同口径） | `utils/listing-policy.js` `truthCheck` + 脚本 5 触发器 | ✅（前端+云端） |
| 发布先进待核验，管理员核验通过才公开                       | `utils/listings.js` `auditListing`           | ✅（前端）/ 脚本（云端）  |
| 上下架 / 改价开放给所有登录用户（限本人）                   | `utils/listings.js` `pages/manage`           | ✅              |
| 改价自动回退待核验（防低价引流）                         | `utils/listings.js` `updatePrice`            | ✅              |
| 详情页隐藏楼栋号 / 电话 / 凭证编号                     | `pages/listing` + `PUBLIC_COLUMNS`           | ✅              |
| 联系分流：机构→推送者本人；个人房东→城市/主管理员               | `utils/listing-policy.js` `contactOwnerCode` | ✅（前端）/ 脚本（服务端） |
| 房源语音管理（"把国贸那套下架"）                        | `utils/listing-command.js` `pages/manage`    | ✅              |

### 5.3 权限与后台

| 功能                             | 位置                                                       | 状态    |
| ------------------------------ | -------------------------------------------------------- | ----- |
| 四级角色：主管理员 / 城市管理员 / 房东 / 客户    | `utils/roles.js`                                         | ✅     |
| 主管理员开通：微信登录后一键绑定（无激活码、全局唯一） | RPC `claim_owner_by_login` / `owner_binding_available`（脚本 6） | ✅（生产） |
| 更换主管理员：仅现任 owner 可转让；激活码通道已废弃   | RPC `transfer_owner`（服务端校验 `app_role()='owner'`）    | ✅     |
| 城市级数据范围（城市管理员按 `city_keys` 收窄） | RLS + `lst_scope_city`                                   | ✅（脚本） |
| 邀请码仅城市管理员（房东/经纪人/普通用户为个人用户，登录即可） | RPC `create_invite`（脚本 7，仅 owner 可生成 city_admin） | ✅（生产） |
| 成员管理 / 角色设置 / 主管理员转让              | RPC `set_user_role` / `transfer_owner`（仅 owner）        | ✅     |
| 管理员后台入口聚合（无身份栏/统计卡，房源管理显待核验角标） | `pages/admin`                                            | ✅     |
| 房源核验迁移到房源管理：看详情/媒体、改全字段、上架驳回 | `pages/manage` + `pages/audit`                           | ✅     |
| 线索自动 A/B/C/D 意向分级（无独立速判入口，可筛选/排序） | `pages/leads` + `utils/leads.js` `decorateLead`     | ✅     |
| 文案与视频工作台锁定管理员（直接输路径也拦截）        | `pages/studio` `pages/video` `onLoad` 守卫                 | ✅     |

### 5.4 线索与归因

| 功能                              | 位置                                               | 状态 |
| ------------------------------- | ------------------------------------------------ | -- |
| 匿名留资页（带归因码）+ 站内详情咨询共用同一套校验      | `pages/lead` `utils/leads.js` `buildLeadRow`     | ✅  |
| 意向打分（确定性规则，零算力）+ 分级 + 风险信号      | `utils/intent-score.js` `data/intent-signals.js` | ✅  |
| 线索状态机（待联系→已联系→已带看→已成交/流失）+ 跟进话术 | `data/listing-schema.js` `utils/followup.js`     | ✅  |
| 线索脱敏展示 + 软删除 + 事件时间线            | `utils/leads.js`                                 | ✅  |
| 归因统计与升级建议                       | `utils/attribution.js`                           | ✅  |

### 5.5 被动回复服务

| 平台  | 能力                         | 位置                                      | 状态                       |
| --- | -------------------------- | --------------------------------------- | ------------------------ |
| 抖音  | 一对一差异化自动回复（`im_reply_msg`） | `server/douyin`                         | ✅ dry-run 全通，**真实凭证未联调** |
| 视频号 | 微信客服官方接口真实自动回复             | `server/social/adapters/wechat-kf.js`   | ⚠️ 需小店+企业微信+客服 API 接管    |
| 快手  | 电商客服参数化客户端                 | `server/social/adapters/kuaishou.js`    | ⚠️ 签名算法与生产域名待按资质文档填      |
| 小红书 | 半自动：只打分出话术入 outbox，人工发送    | `server/social/adapters/xiaohongshu.js` | ✅ 半自动（无公开私信 API）         |


公共内核：意向打分 → 需求抽取 → 真实房源匹配 → 差异化话术 → 合规扫描 → 发送。跨进程原子去重 + 发送幂等账本。

### 5.6 短视频产线

| 功能 | 状态 |
|---|---|
| 四种生成方式：分镜脚本 / 封面 / 单人口播 / 多角色剧情 | ✅ |
| 零成本档：SVG 封面、会动的 HTML 分镜预览、SRT 字幕、剪映导入清单 | ✅（**本机无 ffmpeg，不直出 mp4**） |
| 低成本口播档：腾讯云图片数字人 ≈0.33 元/分钟 | ⚠️ 接口骨架，端点/action/version 待按控制台核对 |
| 逐帧贵档：TokenHub / 混元生视频 | ⚠️ 接口骨架，待核对实发 |
| 提交前精确报价（`/quote` 按文案分镜算时长）+ 预算护栏（默认 1 元上限） | ✅ |
| AI 显式标识（画面 + 剧情 + 元数据） | ✅ |
| API Token 鉴权 + 类型白名单 + fail-closed 合规闸门 | ✅ |

### 5.7 部署与运维（本轮补齐）

| 功能 | 位置 | 状态 |
|---|---|---|
| 结构化 JSONL 日志（按天切分、token/手机号自动脱敏、写盘失败降级） | `server/ops/logger.js` | ✅ |
| 存活 / 就绪 / 指标三端点（`/healthz` `/readyz` `/metrics`） | `server/ops/health.js` | ✅ 三个服务已接入 |
| SIGTERM 优雅退出（先停新请求，再 drain 在途私信，超时强制退出） | `server/ops/lifecycle.js` | ✅ |
| 未捕获异常 / Promise 拒绝兜底（记 fatal 后退出，不带病运行） | `server/ops/lifecycle.js` | ✅ |
| 一键启动 + 就绪等待 + 统一前缀日志 + 子进程异常联动退出 | `scripts/dev-all.cjs` | ✅ |
| 上线前预检（Node/页面文件/WXML 绑定/.env 占位/端口/数据目录/ffmpeg/SQL 台账） | `scripts/doctor.cjs` | ✅ |
| 一键打包存档（含 `.git` 历史与 `.workbuddy/memory`，覆盖资料库快照） | `scripts/pack-archive.cjs` `npm run archive` | ✅ 每次改动后跑 |
| 外部健康拨测（支持 `--wait`、`--ready`、`--json`，可进监控） | `scripts/healthcheck.cjs` | ✅ |
| CI 统一入口（五套校验 + SQL 台账 + 文档一致性 + 预检） | `scripts/ci.sh` + `.workflow/ci.yml` + `.github/workflows/ci.yml` | ✅ 本地实测全绿（191 项 + SQL 8 + 文档 76 + 预检 74）；Gitee 流水线已开启 |
| 推送前自动校验（不依赖平台） | `.githooks/pre-push` | ✅ `npm run hooks:install` 启用，推 main 失败即阻断 |
| SQL 迁移台账与危险语句校验（禁止无 WHERE 的 DELETE 等） | `server/db/README.md` `scripts/sql-manifest.cjs` | ✅ |
| 页面路由静态校验（跳转目标必须已注册、switchTab 与 tabBar 一致性） | `scripts/check-routes.cjs` | ✅ 9 项，已接入 `npm test` |
| 上线测试路径（6 关 + 验收总表 + 失败对照表） | `docs/LAUNCH.md` | ✅ |
| 真机验收手册（6 项后台配置 + 14 条用例记录表 + 抓包断言 + 踩坑对照） | `docs/DEVICE-TEST.md` | ✅ 待你在真机执行 |
| 算力与成本（文案 token 实测 · 视频按分钟计费 · 自测命令） | [`docs/COST.md`](docs/COST.md) | ✅ 可复跑 |
| 房源实拍短视频（三实拍 + 片尾 · 手机/本机两条线 · 环境要求 · 卡死坑） | [`docs/VIDEO-LISTING.md`](docs/VIDEO-LISTING.md) | ✅ 已出片 |
| 分享归因与积分（首次绑定口径 · 漏斗定义 · 加减积分规则 · 真机自测 6 步） | [`docs/GROWTH.md`](docs/GROWTH.md) | ✅ 已上线 |
| 存档与恢复（Gitee / 资料库 zip / 记忆三层备份 · 恢复步骤 · 进度快照） | [`docs/RESTORE.md`](docs/RESTORE.md) | ✅ 本次快照 |
| 房源数据包与一键上架（陈丽 323 套 · 站名标签 · 幂等重跑 · 换账号） | [`docs/LISTINGS-IMPORT.md`](docs/LISTINGS-IMPORT.md) | ✅ 已上架，`npm run import:listings` 可重跑 |
| 视频服务部署方案与成本估算（三档对比 · 云托管刊例价 · 建议暂不部署） | [`docs/VIDEO-DEPLOY.md`](docs/VIDEO-DEPLOY.md) | ✅ 待你确认 |
| 上线提审资质与清单（主体路线 · 深度合成/房产类目 · 隐私协议 · 技术自检） | [`docs/REVIEW.md`](docs/REVIEW.md) | ✅ 提审前逐项打勾 |
| 短视频文案工作台重设计（五步流程 · 四段式×6模型×7风格 · 10 段脚本包 · 四闸 · 四平台发布规格） | [`docs/STUDIO-REDESIGN-v2.md`](docs/STUDIO-REDESIGN-v2.md) | ✅ P0/P1 已落地（批量与事实卡已下线） |

> 运维层是"三个服务共用一份"：日志格式、健康语义、退出行为只在这里改，不在各服务里各写一套。

---

## 6. 数据模型与权限模型

### 6.1 表清单

| 表 | 用途 | 可见性 |
|---|---|---|
| `profiles` | 角色 / 城市授权 / 状态 | 本人 + 同级管理员 |
| `listings` | 房源（含身份、凭证、审核态、楼栋号） | 公开读**仅** `published + approved`；本人可见全部；管理员按城市 |
| `communities` | 小区 | 公开读 |
| `leads` | 线索（含意向分、归因码、分流路由） | 本人；管理员按城市或 `ADMIN::<城市>` 受理 |
| `inquiries` | 站内咨询 | 同上 |
| `lead_events` | 线索跟进时间线 | 本人 / 管理员 |
| `generation_records` | 文案生成留痕与归因 | 本人 / 管理员 |
| `invite_codes` / `bootstrap_codes` | 邀请码 / 激活码 | 管理员（码值不经客户端暴露） |
| `contracts` / `payouts` / `memberships` | 商业化**结构预留**（脚本 3，待执行） | RLS 开启 + **0 policy** + 撤销 anon/authenticated 全部权限；默认拒绝一切访问 |
| `profiles.member_tier` / `org_license_no`、`leads.contract_id` | 会员等级 / 机构证照 / 合同锚点占位 | 默认 `free` / `''` / `NULL`；无 UI 读写、无 RPC 写入 |

### 6.2 角色矩阵

| 能力 | 主管理员 | 城市管理员 | 房东/经纪人 | 客户 |
|---|:--:|:--:|:--:|:--:|
| 城市范围 | 全国 | 按 `city_keys` | 本人 | — |
| 文案/视频工作台 | ✅ | ✅ | ❌ | ❌ |
| 房源核验 | ✅ | ✅（本城） | ❌ | ❌ |
| 自己房源上下架/改价 | ✅ | ✅ | ✅ | ❌ |
| 看线索库 | 全国 | 本城 | 归属自己的 | ❌ |
| 受理个人房东咨询 | ✅ | ✅（本城） | ❌ | ❌ |
| 发布/找房/留资 | ✅ | ✅ | ✅ | ✅ |

> **权限边界在服务端**（RLS + `SECURITY DEFINER` RPC），前端只做展示与提示，从不把"前端判定"当安全。

### 6.3 联系分流规则

| 房源发布者身份 | `publisher_kind` | 联系对象 |
|---|:--:|---|
| 中介 / 二房东 / 托管代运营 / 装修代卖 / 法拍 / 资产拍卖 | `org` | 推送该链接的发布者本人 |
| 房东直租 / 房东直售（个人） | `person` | 城市管理员或主管理员受理（`ADMIN::<城市>`） |

分流在**服务端**按房源身份决定，不信任前端传来的 `ownerCode`。

### 6.4 隐私边界（硬要求）

- 公开读一律走 `utils/listings.js` 的 **`PUBLIC_COLUMNS`（40 列显式白名单）**，楼栋号、电话、凭证编号、审核留痕**根本不进客户端**（RLS 只管行、不管列，`select('*'` 会泄漏）。
- 云端可选启用 `listings_public` 列级视图（`server/db/...sql` Part 6），把 `PUBLIC_TABLE` 改成视图名即可根治恶意直连 `select=*`。
- `show_phone` 由数据库触发器**恒置 false**；`owner_id` 由触发器强制 `auth.uid()`，归属不可伪造。

---

## 7. 项目进度看板

> 百分比是**估计**，按"功能可用 + 已在真实环境验证"双口径评估。

| 模块 | 完成度 | 卡在哪 |
|---|:--:|---|
| 小程序前端（租售双赛道） | 90% | ✅ 2026-11-23 真机全过；白屏/插件/定位三处真机坑已根治 |
| 合规后置层 | 90% | 规则需持续跟政策更新 |
| 房源真实性闭环（前端） | 95% | ✅ 真机已验发布→核验→上架、无楼栋/电话、改价回退 |
| 房源真实性闭环（云端） | 95% | ✅ 云端越权 11 项 + 真机发布核验流程均通过 |
| 权限体系与管理员后台 | 95% | ✅ RLS + 真机四类账号越权已验 |
| 线索 / 归因 / 跟进 | 85% | 缺真实运营数据校准打分阈值 |
| 商业化（签约/分账/会员） | 10% | ✅ 结构预留已完成（脚本 3 待执行）；功能后置，卡在企业主体与支付/电子签资质 |
| 抖音被动回复 | 85% | 真实凭证未联调 |
| 视频号（微信客服） | 70% | 需小店 + 企业微信 + 客服 API 资质 |
| 快手 | 50% | 签名算法 + 生产域名待填 |
| 小红书 | 70% | 平台限制，半自动是终点 |
| 短视频产线（零成本档） | 90% | 需人工剪映合成，非一键成片 |
| 短视频产线（付费档） | 60% | 端点/action/version 是骨架，未实发验证 |
| **部署与运维** | **65%** | 已有日志/健康检查/优雅退出/一键启动/预检；**缺**进程守护与告警落地 |
| **测试自动化** | **90%** | 180 项校验 + 单一 CI 入口 + Gitee 流水线已开启 + pre-push 阻断；**缺**真机环节无法自动化的部分 |

---

## 8. 痛点 / 技术债 / 风险清单

### P0 — 阻塞上线

| # | 问题 | 影响 | 建议动作 |
|---|---|---|---|
| P0-1 | **云端表结构/RLS/RPC 不在 Git**，只有可重放的迁移脚本 | 换环境/灾备要重放 SQL；脚本被人改坏无法 diff 审计 | ✅ 台账 + `sql-manifest` 校验；✅ 2026-11-22 **已在生产执行并回填执行记录**（`server/db/README.md`） |
| P0-2 | **无 CI**：191 项校验仍可能被跳过 | 回归靠自觉，协作时极易漏跑 | ✅ `npm test` 单一入口 + `scripts/ci.sh` + 双平台流水线；✅ **Gitee 流水线开关已开启**（2026-11-22）；✅ `.githooks/pre-push` 推 main 失败即阻断；开法与排错见 [`docs/CI.md`](docs/CI.md) |
| P0-3 | **无部署与运维**：三个服务手工起、无监控、无健康检查巡检 | 上线即裸奔，出问题靠人肉发现 | ✅ 已加结构化日志、`/healthz`+`/readyz`+`/metrics`、优雅退出、`npm run dev`、`npm run health`、`npm run doctor`；**待**接进程守护（PM2/systemd）与告警通道 |
| P0-4 | `package.json` 仍是脚手架默认（name 是临时目录名、`test` 报错） | 协作方不知道从哪跑测试 | ✅ 已修：正式包名 + `npm test` / `test:*` / `start:*` / `doctor` / `health` / `dev` |
| P0-5 | ~~小程序真机未系统验证~~ | — | ✅ **2026-11-23 真机全过**（14 条端到端 + 抓包 + 6 条专项，见 [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md)）。白屏（云 SDK 改本地 vendor）、80082（去 WechatSI）、80058（desc 缩字）、定位（走路 B 改手动选城市）、体验权限（加成员）五个真机坑逐个根治；`appid` 已换真实号 |

### P1 — 严重影响开发效率 / 一致性

| # | 问题 | 影响 | 建议动作 |
|---|---|---|---|
| P1-1 | **单仓库四项目**（小程序 + 3 个 Node 服务）无根级编排 | 改动边界模糊，不知道谁该改哪 | 在 README §9 明确模块归属；必要时拆 `packages/` |
| P1-2 | **冲突高发区集中**：`utils/compliance.js`、`utils/listings.js`、`data/listing-schema.js`、`pages/index/*` | 两人同时改必冲突 | 约定"同一文件单写者"，改前先同步进度 |
| P1-3 | **无 issue / 需求台账**，需求散在聊天记录里 | 协作方无法接手上下文 | 把 §7 看板与 §8 清单搬进 Gitee Issue |
| P1-4 | `server/social/README.md`、`server/video/README.md` 里的自测数**已过时**（写 24/24、18/24，实际 30/30、71/71） | 误导协作者 | ✅ 见 §12；现由 `check-docs` 真跑自测核对数字 |
| P1-5 | 云端 SQL 手工执行，无版本记录、无回滚演练 | 出错难定位 | ✅ 执行台账 + 脚本头校验 + 回滚说明；✅ 两次执行均已回填验证输出（`server/db/README.md`） |
| P1-6 | `pages/scripts/` 空目录残留 | 无功能影响但显脏 | ✅ 已删除 |
| P1-7 | 零成本视频档需要人工剪映合成（无 ffmpeg） | 产能瓶颈 | 评估引入 ffmpeg 或云端合成 API 的成本收益 |
| P1-8 | 图片数字人 / TokenHub 为**接口骨架**，端点与 action 是占位 | 付费档无法实发 | 拿到控制台参数后按真实字段补齐，并补集成自测 |
| P1-9 | 意向打分阈值未用真实运营数据校准 | 线索优先级可能失真 | 收集 100+ 条真实留资做标注回测 |

### P2 — 技术债 / 体验

| # | 问题 | 说明 |
|---|---|---|
| P2-1 | ~~`bootstrap_codes` 云端仍按**明文**比对~~ | — | ✅ **已解决（2026-11-22）**：`claim_owner` 已改为 3 处 `code_hash` 比对，明文比对归零；补哈希同步触发器防新行漏写；`anon` 表级 SELECT 已撤销。**剩**：真机用明文激活一次验证 + 旧码轮换 |
| P2-2 | 跨主机多实例去重依赖本地文件系统（`server/atomic-state.js`） | 只解决同机多进程；多机部署需 Redis 集中式 SETNX |
| P2-3 | `ADMIN::<城市>` 是稳定枚举码，非真实管理员 uid | 仓库内无 SQL/RPC 可查"某城市管理员 uid"；依赖 RLS + 城市收窄显示。若要精确派单需补一张受理表 |
| P2-4 | 小红书永久半自动 | 平台无公开私信 API，属设计上限，非缺陷 |
| P2-5 | 快手签名算法为占位 | 需按拿到的官方资质文档实现 `buildSign()` |
| P2-6 | 多角色跨镜头一致性依赖固定参考图 | 主流模型仍可能换脸，需人工抽检 |
| P2-7 | `web-view` 预览需 HTTPS 业务域名 | 正式部署前置条件，容易踩坑 |
| P2-8 | 价格是 2026-11 公开快照 | 调价改 `server/video/budget.js` 的 `PRICES` 一处即可 |
| P2-9 | 无结构化日志 / 链路追踪 | ✅ 已有 JSONL 结构化日志 + 脱敏 + `/metrics`；**缺**跨服务 traceId（需在回调入口透传） |

### 合规风险（长期，**每次迭代都要复查**）

1. 平台规则会变：抖音/视频号/快手/小红书的私信能力与配额需定期复核，代码里的"写死窗口"要跟着更新。
2. 《人工智能生成合成内容标识办法》要求视频起始画面与周边有显著 AI 标识、文件元数据含隐式标识，**发布时仍需主动声明**。
3. 肖像/声音：photo / clone 形态必须带书面授权（`portraitConsent` / `voiceConsent`），公模也不得使用他人肖像特征。
4. 房源广告合规：面积口径、价格有效期、房源核验码、机构与从业人员信息属**必载事项**，不能因为"UI 没显示"就不落库。

### 商业化改造时机（2026-11-23 决策）

> 三块候选功能：线上签约、佣金分账、房源上架费/机构会员制。
> **结论：先跑真机 + 首批真实成交，功能后置；现在只做零风险结构预留 + 并行办资质。**

| 功能 | 性质 | 现在做 | 何时做 | 前置条件 |
|---|---|---|---|---|
| 会员制 / 上架费 | 平台自收服务费 | ❌ | 真机过 + 首批成交后 | 营业执照经营范围、ICP/EDI、可开票；**不碰分账** |
| 线上签约 | 合同 + 网签备案 | ❌ | 有稳定机构入驻后 | 企业主体、第三方电子签（CA/时间戳）、当地住建网签对接；不自建 CA |
| 佣金分账 | 资金清算 | ❌ | 最后，且需持牌通道 | 微信电商收付通二级商户或持牌分账机构 + 地方住建资金监管账户 |

**二清红线（绝对不能碰）**：无支付牌照的平台若先收款进自己商户号、再手动打给中介/房东，
即构成无证二次清算——罚款 10–100 万、支付通道关停、情节严重涉刑责。判定核心是
"平台是否归集资金、形成资金池、拥有未确权资金的支配权"。合规路径是资金**直接进入
持牌机构或二级商户账户**，由机构按协议自动分账，平台只收服务费。
另：微信原生分账有 30% 上限，房产佣金远超，"线上分账 + 线下私户补差"是监管重点打击对象。

**已做的结构预留**（脚本 3，不开放任何写入）：`contracts`/`payouts`/`memberships`
三张空表 + `leads.contract_id`/`inquiries.contract_id` + `profiles.member_tier`/`org_license_no`。
不建金额/收款账号/流水/合同正文/身份证/签名/价格列，不建 policy、不授予任何 DML 权限。
上线时**新增**脚本开权限，不直接改这三张表的策略。

**并行办理（周期最长，今天启动）**：公司主体与经营范围（含第二类增值电信业务、
在线数据处理与交易处理）、ICP/EDI 许可、企业微信认证、支付/电子签服务商选型。
个体户办不了 ICP/EDI，分账必须有企业主体。

---

## 9. 协作约定

### 分支与提交

- 分支：`main`（可发布）、`feat/<模块>-<简述>`、`fix/<模块>-<简述>`。
- 提交信息沿用现有风格：`feat: / fix: / chore: / docs:` + 中文简述，正文用 `-` 分条写清改了什么、为什么。
- **提交前必跑 `npm test`**（五套校验 + SQL 台账 + 文档一致性），全绿再 push；Gitee 流水线用同一份 `scripts/ci.sh`。
- 不提交：`.env`、`*.local`、`server/data/`、`server/logs/`、`node_modules/`、任何真实凭证、任何激活码明文。

### 模块归属建议（避免两个人改同一个文件）

| 线 | 主要文件 | 备注 |
|---|---|---|
| A. 文案与合规 | `utils/generator.js` `utils/distill.js` `utils/compliance.js` `data/templates.js` `data/compliance-rules.js` `data/ip-framework*.js` | `compliance.js` 与 `data/compliance-rules.js` 是单写者 |
| B. 房源与权限 | `utils/listings.js` `utils/listing-policy.js` `utils/roles.js` `data/listing-schema.js` `pages/publish` `pages/manage` `pages/admin` `pages/team` | `data/listing-schema.js` 是单写者 |
| C. 找房与线索 | `pages/index` `pages/map` `pages/listing` `pages/lead` `pages/leads` `utils/requirement.js` `utils/leads.js` `utils/intent-score.js` `data/intent-signals.js` | |
| D. 被动回复 | `server/douyin/*` `server/social/*` `server/atomic-state.js` `data/cities.js` | `server/atomic-state.js` 与 `catalog.example.json` 共享，建议单写者 |
| E. 短视频产线 | `server/video/*` `pages/video/*` `utils/video-produce.js` `video-service.config.js` | |
| F. 云端与部署 | `server/db/*` `public-config.js` `app.js` `scripts/` | **`server/db/` 独占，改表结构必须经过这一条线** |

> 跨线改动（例如"房源字段变了，回复话术也要跟着变"）请先在 Gitee Issue 里对齐再动手。

### 沟通与交接

- 每次交付在 Gitee Issue 里贴：改了什么、跑了哪些测试（贴输出）、**给协作者的注意事项**、已知限制。
- 碰到 §8 里的 P0/P1，先建 Issue 再改代码，避免"改了但没人知道为什么"。

---

## 10. 新功能落地清单

### 加一个平台适配（被动回复）

1. 在 `server/social/config.js` 的平台能力矩阵里加一行（官方能力 / 门槛 / 是否真实自动发）。
2. 新建 `server/social/adapters/<平台>.js`：实现验签、解析、发送；**默认 dry-run**，无凭证不联网。
3. 在 `core.js` 复用会话/频控/去重/转人工逻辑，**不要另写一套**。
4. 在 `server/social/selftest.js` 加断言：验签失败拒绝、重复消息去重、平台隔离、未披露账号拒发。
5. 在 `server/social/README.md` 补平台事实与上线步骤。

### 加一条合规规则

1. 规则写进 `data/compliance-rules.js`（词表 + 法条依据 + 判定函数）。
2. `utils/compliance.js` 的 `normalizeText` 负责归一化（**繁体 / 全角空格 / 零宽 / emoji 都要覆盖**，否则会出现绕过）。
3. 在 `server/douyin/selftest.js` 加正例与绕过反例断言。
4. 硬红线必须走 `scanText` → 阻断，不能只做提示。

### 加一个房源字段

1. `data/listing-schema.js` 加字段定义（若影响公开可见性，同步 `utils/listing-policy.js`）。
2. `utils/listings.js` 的 `createListing` 落库 + `PUBLIC_COLUMNS` 决定是否公开（**默认不公开**）。
3. 云端加列 + 约束 → `server/db/` 加一份**新的**版本化脚本（不要改已执行的历史脚本）。
4. `utils/listing-policy.js` 若涉及身份/分流，同步改并补自测。

### 加一个页面

|  |  |  |
| --- | --- | --- |
1. `pages/<name>/<name>.js|wxml|wxss`；在 `app.json` 的 `pages` 注册（**顺序即栈序，首页必须在第一**）。
2. 事件绑定方法必须在同名 `.js` 里定义（CI 校验会拦）。
3. 需要角色守卫的页面，在 `onLoad` 里查 `roles.getProfile()` 并 `wx.navigateBack()`（不能只靠入口隐藏）。

---

## 11. Roadmap

**近期（两周内）**
1. ✅ **已执行云端两个 SQL**（2026-11-22，生产库）。库里 `listings/profiles/leads` 均为 0 行，**不存在旧房源补核验这回事**
2. ✅ 五套校验统一 `npm test`；✅ `scripts/ci.sh` 本地实测全绿；✅ `.githooks/pre-push` 已加；✅ **Gitee 流水线已开启**
3. ✅ **真机全流程验证已完成**（2026-11-23，14 条端到端 + 抓包 + 6 条专项，见 [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md)）；提审拦截项（定位声明）已走路 B 根治。剩：真机确认激活码激活一次成功+二次被拒 → 执行 Part 6 清明文列
4. ✅ 已补 `scripts/` 一键启动（`npm run dev`）、健康检查（`npm run health`）、预检（`npm run doctor`）
5. 建立 Gitee Issue 台账，把 §7 看板与 §8 清单搬进去

**中期（一个月内）**
6. 抖音真实凭证联调（dry-run → 小流量灰度）
7. 视频号微信客服资质申请与接入
8. 图片数字人付费档按控制台参数补齐实发
9. 意向打分用真实留资数据回测校准
10. 线索受理从 `ADMIN::<城市>` 枚举码升级为真实派单表

**远期**
11. 多机部署 + Redis 集中去重
12. 房源核验凭证上传（图片/文件）与 OCR 辅助核验
13. ✅ **商业化结构预留已完成**（2026-11-23 脚本 3：三张空表 + 占位列，无写接口）；功能实施按 §8「商业化改造时机」的四阶段门槛推进，先资质后功能
14. 运营数据看板：曝光 → 咨询 → 带看 → 成交漏斗

---

## 12. 文档订正记录

| 文件 | 原状 | 现状 |
|---|---|---|
| `server/social/README.md` | 写「24/24」「18/18」 | ✅ 已订正为 30/30、48/48 |
| `server/video/README.md` | 无自测数 | ✅ 已补「校验状态 71/71」 |
| `package.json` | name `2026-11-20-14-19-32`、`test` 脚本报错 | ✅ 已改为 `hedong-property-mp` + `npm test` / `test:*` / `start:*` / `doctor` / `health` / `dev` |
| `pages/scripts/` | 空目录残留 | ✅ 已删除 |
| — | README 无自检，数字易与代码漂移 | ✅ `scripts/check-docs.cjs` 改为**真跑五套校验**再核对数字 |
| — | 自测 145 项全靠手敲三条命令 | ✅ 统一为 `npm test`（188 项）+ CI 流水线 |
| — | 无健康检查、无结构化日志、无优雅退出 | ✅ 新增 `server/ops/`（logger/health/lifecycle）并接入三个服务 |
| — | 云端 SQL 无台账 | ✅ 新增 `server/db/README.md` + `scripts/sql-manifest.cjs` |
| — | 激活码云端明文比对 | ✅ **已执行**：`claim_owner` 改 3 处哈希比对 + 哈希同步触发器 + 撤销 `anon` 表读 |
| — | 脚本漏 `disclosure` 列（前端却在写） | ✅ 已补列；否则真机发布会报 `column "disclosure" does not exist` |
| — | `find_bootstrap_code` 假设有 `id uuid` 主键 | ✅ 云端无此列，改 `returns boolean` |
| — | `saveListing` 插入 `audited_at: ''` | ✅ 改传 `null`，避免 timestamptz 类型错误 |
| `pages/video/video.js` | 跳转 `/pages/video/preview`，而注册路径是 `pages/video/preview/preview` | ✅ 已修；并新增 `scripts/check-routes.cjs` 让这类错误 CI 可拦 |
| `pages/video/preview` | HTTP / 本地路径下 `web-view` 白屏且无提示 | ✅ 先判 HTTPS 再渲染，否则显示原因 + 复制链接 |
| `project.config.json` | `appid: touristappid`（游客号，真机/插件/云服务全不可用） | ✅ 已换成真实 AppID（`wxb9f6…`），真机全过；`npm run doctor` 该项已 PASS |

> 后续新增服务时，请同步更新本 README 与对应子目录 README 的自测数，避免再次漂移。
> 现在漏改会被 `npm test` 直接拦下，不需要靠自觉。

---

## 13. 上线测试路径

完整版见 **[`docs/LAUNCH.md`](docs/LAUNCH.md)**（含每条命令、期望输出、失败对照表）。这里只给骨架：

| 关卡 | 做什么 | 通过标志 |
|:--:|---|---|
| 0 | 环境与代码：Node ≥ 18、仓库最新 | `node --version`、`git log -1` |
| 1 | 静态校验：`npm test` + `npm run doctor` | 52/30/71/26/9 全绿，SQL 10 项，文档 76 项 0 失败，预检 61/0 |
| 2 | 本机三服务：`npm run dev` + `npm run health` + 三个 curl 用例 | 3/3 健康；抖音 dry-run 出话术且幂等；视频拦违规 |
| 3 | 云端 SQL：两个脚本按序执行 + 7 条越权用例 | 匿名读只剩已核验、改价回退、自审被拒 |
| 4 | 小程序真机：四类账号 + 14 条端到端 + 6 条专项 | 抓包无 `building`/`business_phone`/`evidence_no` |
| 5 | 平台联调：抖音先 dry-run 验签，再灰度 1 会话 | 不重复、不超 24h/6 条窗口 |
| 6 | 上线与回滚：守护进程、拨测、日志脱敏、预算上限 | 每项演练一次 |

> 上线前的**唯一硬门槛**：第 3 关的 7 条越权用例必须全部被拒。
> 只要有一条能成功，前端做得再漂亮也等于把真实房源和用户隐私放在公网上。

---

## 附：一句话给协作者

> 这个项目的价值不在"能生成文案"，而在**合规与真实性能同时成立**：
> 内容侧不违规、房源侧不虚假、联系侧不骚扰。
> 写代码时请把这三条当成硬约束——改动任何一处，只要削弱了其中一条，就是回退。
