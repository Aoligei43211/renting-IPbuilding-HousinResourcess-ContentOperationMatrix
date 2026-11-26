# 荷包找房 · H5 轻量版

小程序提审被主体资质卡住时的替代入口：同一套文案内核，跑在浏览器里，一个链接就能用，**不需要备案、不需要审核、不需要装任何东西**。

## 功能对照（小程序 14 页 → H5）

| # | 小程序页面 | H5 页面 | 状态 | 说明 |
|---|---|---|---|---|
| 1 | `pages/index` 一句话找房 | `index.html` | ✅ | 先设条件再出房源；城市/区域 + 地铁轻轨站名或片区地名 + 户型/合租整租 + 手填预算区间 |
| 2 | `pages/map` 地图找房 | ~~`map.html`~~ | ⛔ 已撤 | H5 没有地图 key 与定位授权，点开是空白；2026-11-26 直接删入口和页面，不再给死链接 |
| 3 | `pages/listing` 房源详情 | `detail.html` | ✅ | 白名单列、图片签名展示、合规提示、发布者身份 |
| 4 | `pages/publish` 发布房源 | `publish.html` | ✅ | **任何登录用户都能发**；租/售、四类身份、图片上传、合规扫描，提交即待审核 |
| 5 | `pages/manage` 发布管理 | `manage.html` | ✅ | 审核通过后才能自己上下架；改价自动回待审核；驳回原因可见 |
| 6 | `pages/audit` 房源核验 | `audit.html` | ✅ | 管理员专用：待核验列表、通过即上架、驳回留原因 |
| 7 | `pages/admin` 管理后台 | `admin.html` | ✅ | 概览计数、系统状态自检、管理入口 |
| 8 | `pages/team` 团队与权限 | `team.html` | ✅ | 生成/停用邀请码、成员与角色列表 |
| 9 | `pages/growth` 邀请与积分 | `growth.html` | ✅ | 分享码、积分余额、流水；**主管理员多一块「积分加减」**（按手机号 / 全体） |
| 10 | `pages/studio` 文案工作台 | `studio.html` | ✅ | **仅主管理员**：零算力 / 云端双模式，选题出稿 + 爆款翻拍 + IP 选题库（6 方向 × 100 条 / 8 钩子 / 4 模型 / 5 组清单） |
| 11 | `pages/lead` 留资 | `detail.html` 咨询弹层 | ✅ | 登录后写入 `leads`，带意向评分与合规同意版本 |
| 12 | `pages/leads` 线索库 | `leads.html` | ✅ | 按意向等级排序、状态推进、一键拨号 |
| 13 | `pages/video` 视频合成 | `video.html` | ✅ | 报价 → 生成 → 产物下载（分镜/封面/字幕/JSON） |
| 14 | `pages/video/preview` 视频预览 | `video.html` 结果区 | ✅ | 封面内联预览 + `/out/<id>/reel.html` 预览页 |

除地图找房外全部有对应页面，「视频合成 / 视频预览」合并为一页，所以是 **12 个 HTML**。

**仍然不等价的四项（平台边界，不是没做）**：微信分享卡片自定义、小程序码、附近的小程序、`wx.login` 静默登录。替代方案是链接分享 + 手机号验证码登录（微信扫码只作电脑端备选）。

### 写操作的身份来源

所有写操作（发布 / 改价 / 上下架 / 核验 / 留资 / 邀请码 / 线索跟进）都走同一条链路：

1. `auth.js` 拿到会话，`app.js` 每次请求附加 `Authorization: Bearer <accessToken>`；
2. 令牌过期返回 401 时，清缓存重试一次；
3. 数据库侧仍由 RLS 判定：`owner_id = auth.uid()` 只能写自己的行，核验只有管理员能改。

**登录只能在已发布域名验证**：`localhost`、局域网 IP、预览地址会被 Relay 拒绝，本地看到的是「登录失败」而不是代码错。

## 导航形态：跟小程序一致，没有底部页签

小程序没有 tabBar，靠首页入口 + 返回。H5 早先是四页签底栏（找房 / 文案 / 发布 / 我的），跟小程序对不上，2026-11-26 撤掉了：

| 位置 | 现在是什么 |
|---|---|
| 子页顶部 | 一条「‹ 返回 + 页面标题」，标题取自页面 `.brand b`，站内跳过来走 `history.back()` 保留筛选条件 |
| 首页 | 快捷入口区（发布房源 / 文案工作台 / 我的），文案工作台只对主管理员出现；地图找房已撤 |
| 底栏 | 不存在。`app.css` 里 `.tabbar` 样式保留只为旧缓存页面不错位，代码不再生成 |

doctor 有断言盯着这件事：任何页面重新 append 一条 `.tabbar`，或 `app.js` 又开始 `className = 'tabbar'`，预检直接红。

## 文案工作台的权限：只有主管理员

**2026-11-26 收紧为「仅 owner」**，城市管理员也不再放行（小程序 `pages/studio`、`pages/video` 同步改成 `roles.isOwner`）。原因是零算力模板本身就是生产资产：给了城市管理员，等于把 600 条选题和全部骨架交出去，团队一换人就收不回来。

**三层判定，缺一层都算没做：**

1. **入口**：首页快捷区、`me.html` 入口都只在 `profile.isOwner` 时渲染；不是 owner 根本看不到「文案工作台」这几个字。
2. **页面门禁**（`studio.html`）：`body.gating` 在 HTML 里就写死，判定通过才显示正文，避免"先看到内容再被踢出去"。未登录显示登录按钮；登录了但不是 owner，显示「没有文案工作台权限」+ 主管理员电话。`HDAuth.onChange` 让登录成功当场重新判定，不用刷新。
3. **服务端复核**（`server.js` 的 `/api/llm`）：这个接口花的是项目的 token，前端改 HTML 就能绕过，所以它自己再判一次 —— 拿 `Authorization: Bearer` 去问云库 `public.app_role()`，`ADMIN_ROLES = ['owner']`。没带 token 返回 401，角色不对返回 403。

**零算力的边界要说清**：模板拼装在浏览器里跑，`hd-core.js` 就是算法本身，只要页面能打开，看懂的人拿走就能自己拼。所以「除主管理员外不可见」是靠**不给页面 + 不给入口 + 服务端拒绝**三件事成立的，而不是靠加密。真要连数据都不外泄，得把模板搬到服务端按 token 下发，代价是断网就不能用——与「零算力必须离线可用」冲突，目前不做。

## 两种使用方式（页面顶部切换）

| 模式 | 怎么跑 | 成本 | 断网 |
|---|---|---|---|
| **零算力模式**（默认） | 手机浏览器本地执行 `data/*.js` 模板拼装 + 合规扫描 | **0 token、0 积分** | 可用 |
| **云端增强** | 调 OpenAI 兼容接口改写，走本站同源代理，key 只在服务端 | 按模型计费 | 不可用 |

云端出稿后仍会用本地合规规则再扫一遍，命中硬红线会在卡片右上角标红提示。

## 本地跑起来

```bash
npm run build:h5      # 把 data/*.js + utils/local-copy.js 打成 h5/public/copy-core.js
npm run start:h5      # http://localhost:8080
```

`?demo=1` 会自动跑一次示例，用来确认内核正常。

## 云端增强怎么配

复制 `h5/.env.example` 为 `h5/.env`，填三项后重启：

```
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
LLM_API_KEY=sk-xxxx
```

**钱付给谁、在哪充**：云端增强不经过平台，也不收平台币，它就是你自己的模型厂商 API Key，按 token 计费。
DeepSeek 在 `platform.deepseek.com` → 充值（支付宝/微信）；月之暗面 `platform.moonshot.cn`；阿里百炼、火山方舟同理。
`LLM_BASE_URL` 换成哪家，就去哪家控制台充 —— 平台侧没有「充值算力」这个入口，也不需要。

不填也能用——`/api/llm` 会返回 501，页面提示「先用零算力模式」，不影响出稿。

也可以只在浏览器里临时配：点「云端增强」弹出的设置面板里填接口地址 + Key，存在本机 `localStorage`，不经过服务端（适合没有后端、只做静态托管的情况；此时 key 在浏览器里，注意别在公用设备上存）。

## 目录

```
h5/
  public/
    index.html     找房（先筛选后出房源；区域 + 地铁/地名 + 价格区间，支持 ?city=&district=&vertical=）
    detail.html    房源详情 + 图片签名展示 + 咨询登记
    publish.html   发布房源（四类身份、图片上传、合规扫描）
    manage.html    发布管理（上下架 / 改价 / 删除）
    audit.html     房源核验（管理员）
    admin.html     管理后台（概览 + 系统状态）
    team.html      团队与邀请码
    growth.html    邀请与积分
    leads.html     线索库（意向排序 + 状态推进）
    video.html     视频合成 + 产物预览
    me.html        我的（入口汇总）
    studio.html    文案工作台（零算力 / 云端双模式 + IP 选题库）
    app.js         数据层：云数据库 REST（带 Bearer 身份）+ 增删改 + 存储签名 + 视频接口 + 顶部返回栏
    app.css        共用样式
    hd-core.js     构建产物，勿手改：data/*.js + utils/{local-copy,local-requirement,intent-score,listing-policy,compliance}
    hd-config.js   构建产物，勿手改：从 public-config.js 生成（endpoint / publishableKey / oauthRelayBaseUrl / 客服电话）
    prompt.js      云端提示词与返回解析（前后端共用，唯一源头）
    auth.js        登录：手机号验证码（主）+ 微信扫码（电脑）+ 主管理员认领 + 登录态控件
    wbc-sdk.js     云服务 SDK 的 IIFE 产物（本地托管，不依赖境外 CDN）
    authcheck.html 运维自检页：环境判定、手机号通道、扫码 scope、主管理员状态（不发短信、不跳转）
  server.js        零依赖 Node 服务：静态托管 + /api/llm + 视频接口（同端口）
  video-service/   构建产物，勿手改：scripts/build-h5.cjs 从 deploy-video 同步
  .env.example     云端增强的环境变量样例
```

## 和小程序的关系

- **共用内核**：`copy-core.js` 是把小程序里 `data/copy-templates.js`、`data/rental.js`、`data/property.js`、`data/ip-framework*.js`、`utils/compliance.js`、`utils/local-copy.js` 原样打包出来的产物，不是复制粘贴。改模板只改一处，两边同时生效。
- **互不打包**：`h5/` 已写进 `project.config.json` 的 `packOptions.ignore`，不会进小程序上传包（doctor 有断言守着）。
- **能力差异**：H5 拿不到小程序码、微信分享卡片、附近的小程序；链接在群里可能被折叠。日常自己用、手动发给客户看房足够。

## 登录（手机号验证码为主，微信扫码为辅）

**为什么手机端不能扫码**：平台中继（`genie-baas/oauth/authorize?provider=wechat`）无论什么 UA 都 302 到
`open.weixin.qq.com/connect/qrconnect`，scope 固定 `snsapi_login` —— 那是「电脑上拿手机扫屏幕」。
手机自带微信时没法扫自己屏幕；想走公众号 `snsapi_base` 一键授权，需要自己的认证服务号，平台不提供。
所以手机端**唯一可行**的免扫码方式是手机号 + 短信验证码（云服务原生 `sendOtp` / `verifyOtp`）。

| 入口 | 手机微信内 | 电脑浏览器 |
|---|---|---|
| 手机号 + 验证码 | ✅ 主路径 | ✅ 可选 |
| 微信扫码 | ❌ 自动隐藏（会提示扫不了自己屏幕） | ✅ 可选 |

- **不用自己申请公众号**：扫码链路的授权凭证由平台代持，中继地址来自云服务 `publicConfig.oauthRelayBaseUrl`（`public-config.js` 只存这一个值，构建时注入 `hd-config.js`）。
- **扫码只能在已发布域名验证**：`redirectTo` 固定为站点根，Relay 会拒绝 `localhost`、局域网 IP 和预览地址。本地点了必然报错，这不是 bug。
- **回调只落站点根**：`/auth/callback` 这种子路径会 404（静态托管没有 history fallback），`code` 就丢了，所以别改成子路径，也别新建 callback.html。
- **成功后必须清地址栏**：`?code=&state=&provider=` 是一次性的，留在地址栏再刷新就会重放已用过的 code，表现为「明明登录成功，刷新就失败」。`auth.js` 已处理。
- **登录面板统一**：所有页面只调 `HDAuth.openLoginSheet()`，不要直接调 `signInWithWechat()`（doctor 有断言守着），否则手机端会卡在二维码页。
- **手机号注册要密码**：云端拒绝纯用户名注册，`auth.js` 用本机固定随机密码（`hd_phone_pw`）补齐，同一设备复用；换设备登录走的是登录不是注册，不需要密码。
- **自检**：打开 `/authcheck.html`，能看到 `env=wechat-in-app|normal-browser`、`phone_login=endpoint-ok`、`wechat_scope=snsapi_login（仅电脑扫码）`、`owner_state={...}` 就说明三条链路都通。

## 主管理员身份怎么落到手机号账号

小程序主管理员的 uid 是 `wx:<openid>`，手机号登录拿到的是另一个 uid —— 两套账号，权限不通用。
`我的` 页会读 `owner_inherit_state()`：还能绑定/继承时出现「继承为主管理员」按钮，点一次即完成。

- 服务端三重校验（`server/db/2026-11-26-owner-phone-login.sql`）：必须已登录、手机号必须是**当前账号自己的**（取 `auth.jwt()->>'phone'` 或 `auth.users.phone_number`，不信客户端）、手机号必须在 `owner_phone_allow` 白名单。
- **只迁移一次**：`owner_migrations` 有且只有一行；旧 `wx:` owner 降为 `admin` 保留历史，之后再换人只能走 `transfer_owner()`（需现任 owner 授权）。
- 想换白名单手机号：改 `owner_phone_allow` 一行即可，别把白名单写进前端。

## 路径自包含（2026-11-26 全量扫过）

`h5/` 是**独立发布包**：拷到别处、换个机器都能直接 `node server.js` 跑起来。据此定了三条规矩，`doctor` 有断言守着（`PASS h5 相对 require 全部可解析`）：

| 规矩 | 原因 |
|---|---|
| 不用绝对路径 | 全目录 0 处盘符路径（`C://...`）。入口一律 `__dirname` 起算：`PUBLIC_DIR`、`.env`、`video-service/` 都是相对自身 |
| `require` 不许跳出 `h5` | 跳出就说明发布包缺文件。唯一例外是构建产物 `hd-core.js`——它的 `require('data/...')` 是自带 `__require` 模块表里的 id，不是磁盘路径，扫描时排除 |
| 端口只听 `process.env.PORT` | 沙箱注入端口，写死会起不来；本地默认 8080，`PORT` 优先 |

两个**看起来像**写死、其实不是的地方，别误改：

- `server.js` 里 `LLM_BASE_URL` 默认 `https://api.deepseek.com/v1`——只是默认值，`h5/.env` 或环境变量可覆盖；不填 key 时 `/api/llm` 返回 501，页面自动只用零算力模式。
- `h5/package.json` 的 `"build": "node ../scripts/build-h5.cjs"`——**只给本地开发用**，指向工程根目录。发布沙箱只跑 `npm start`，不会碰它；但如果把 `h5/` 单独拷出去，这条脚本会失效，改模板请在工程根目录跑 `npm run build:h5`。

## 发布网页会改掉小程序预览的目录（每次发布后必看）

`h5/` 与小程复用同一个应用卡 `.wbapp_9gvSFicXUHFoHLcXrdbcBY.genie`。发布本目录时，平台会把卡片里的 `localDir` 改写成 `h5/`，于是小程序预览立刻报 **「未找到 app.json」**——`h5/` 是网页工程，没有 `app.json`，不是代码坏了。

发布完顺手跑一次：

```bash
npm run card:fix
```

`doctor` 已加断言「应用卡 localDir 指向工程根目录」，改错会在推送前的自检里被拦下。

## 一个端口只能起一个服务

发布沙箱只暴露一个 HTTP 端口，所以视频接口（`/health` `/types` `/quote` `/job` `/out/*`）必须和页面共用 `server.js`。2026-11-26 踩过一次：H5 单独发布覆盖了同域名的视频服务，视频接口整组 404。`doctor` 现在有两条断言守着（挂载代码 + 副本存在），改这块前先跑 `node scripts/doctor.cjs`。

## 发布

`h5/` 是标准静态站 + 一个可选 Node 服务，直接发布即可。发布时把 `PORT` 交给平台注入（`server.js` 读 `process.env.PORT`），有云端需求再加 `LLM_*` 环境变量。

## 发布与审核（2026-11-26 改口径）

| 角色 | 能做什么 |
|---|---|
| 任何登录用户 | 提交房源（不需要邀请码）。提交即 `audit_status=pending` + `status=offline`，不对外展示 |
| 发布者本人 | 审核通过后自己上下架、改价；改价属于内容变更，自动回待审核并下线 |
| 管理员 | 审核通过（上架）/ 驳回（留原因）；不受上面两条限制 |

- 服务端（`server/db/2026-11-26-open-publish-moderation.sql`）：`can_publish()` 只要求「已登录且档案正常」，真正的闸门是 `listings_publish_gate` 触发器——非管理员把 `status` 改成 `published` 时，`audit_status` 必须是 `approved`，否则直接报错；改标题/价格/图片/描述会自动回 `pending` 并下线。
- 前端只负责说清楚：发布页写明「审核通过才上架」，管理页在待审核状态下不给「上架」按钮（点了也会被服务端拒）。
- 分享归因仍然保留：`?invite=` 照旧写 `referral_bindings`，只是不再拿它当发布门槛。

## 找房筛选（2026-11-26）

- **默认不铺房源**：进首页只有条件面板，点「查看符合条件的房源」才查库出结果。条件改了会提示「条件已改，点按钮刷新」，避免一直点 chips 一直打数据库。
- **区域里的位置**：两种方式二选一 —— 「地名 / 片区」和「地铁 · 轻轨站」，词表来自 `data/places.js`（重庆做到区级细分，其他城市给常用片区，且始终可手输）。
- 匹配口径要说清：房源表没有站点字段，站名/地名是去匹配**小区名、标题、描述、配套、区域**，不是坐标距离。所以标题里没写「观音桥」的房源，选观音桥也搜不到 —— 这是数据现状，不是筛选坏了。
- **预算改成填价格**：两个输入框（最低/最高），租房按 元/月、买房按 万元，留空即不限。

### 选了站之后按距离排（2026-11-26）

文本匹配负责「哪些房源算命中」，坐标负责「命中的这些哪个更近」，两件事分开：

1. **站坐标是真的**：`data/places.js` 的 `GEO` 段由 `node scripts/fetch-geo.cjs --write` 从 OpenStreetMap 抓取生成（重庆 49 个站，其他城市常用站若干），不手写、不估算。改词表后重跑一次即可，脚本对同名站点与片区优先取站点。
2. **排序规则**：`app.js` 的 `listListings({ near })` 用 haversine 算房源到站的直线距离，有距离的由近到远，**没有坐标的排最后**并在结果上方注明「其中 N 套发布时没标位置」。列表里显示「距观音桥 320 米」这样的蓝色标签。
3. **房源坐标从哪来**：小程序发布时地图选点写入 `listings.lat/lng`；H5 发布页新增「用当前位置标注」（浏览器 geolocation，精度收到 4 位小数≈11 米，够判站远近又不暴露门牌），选填。不标也能发，只是排序时排后面。
4. **片区（地名）多数没有坐标**：OSM 对「解放碑 / 北滨路 / 学府大道」这类片区名的收录很差，脚本只补到个别。没坐标时 `nearOf()` 返回 null，列表退回按时间排、不显示距离 —— 不拿区中心糊一个假距离。

**已知边界**：距离是直线距离，不是步行/地铁里程；房源坐标是发布者标注的位置，可能与其实际楼栋有几十米偏差。所以标签只作为「哪个更近」的参考，不作承诺。
