# 荷包找房 · H5 轻量版

小程序提审被主体资质卡住时的替代入口：同一套文案内核，跑在浏览器里，一个链接就能用，**不需要备案、不需要审核、不需要装任何东西**。

## 功能对照（小程序 14 页 → H5）

| # | 小程序页面 | H5 页面 | 状态 | 说明 |
|---|---|---|---|---|
| 1 | `pages/index` 一句话找房 | `index.html` | ✅ | 关键词 + 城市/区域/户型/合租整租/预算，与小程序同口径 |
| 2 | `pages/map` 地图找房 | `map.html` | ✅ | 无地图 key 时按区域汇总（房源数/价格带/小区高德直达） |
| 3 | `pages/listing` 房源详情 | `detail.html` | ✅ | 白名单列、图片签名展示、合规提示、发布者身份 |
| 4 | `pages/publish` 发布房源 | `publish.html` | ✅ | 租/售、四类身份、图片上传、合规扫描、进待核验 |
| 5 | `pages/manage` 发布管理 | `manage.html` | ✅ | 上下架、改价、删除、核验状态与驳回原因 |
| 6 | `pages/audit` 房源核验 | `audit.html` | ✅ | 管理员专用：待核验列表、通过即上架、驳回留原因 |
| 7 | `pages/admin` 管理后台 | `admin.html` | ✅ | 概览计数、系统状态自检、管理入口 |
| 8 | `pages/team` 团队与权限 | `team.html` | ✅ | 生成/停用邀请码、成员与角色列表 |
| 9 | `pages/growth` 邀请与积分 | `growth.html` | ✅ | 分享码、积分余额、流水、邀请人数 |
| 10 | `pages/studio` 文案工作台 | `studio.html` | ✅ | **仅管理员**：零算力 / 云端双模式，选题出稿 + 爆款翻拍 + IP 选题库（6 方向 × 100 条 / 8 钩子 / 4 模型 / 5 组清单） |
| 11 | `pages/lead` 留资 | `detail.html` 咨询弹层 | ✅ | 登录后写入 `leads`，带意向评分与合规同意版本 |
| 12 | `pages/leads` 线索库 | `leads.html` | ✅ | 按意向等级排序、状态推进、一键拨号 |
| 13 | `pages/video` 视频合成 | `video.html` | ✅ | 报价 → 生成 → 产物下载（分镜/封面/字幕/JSON） |
| 14 | `pages/video/preview` 视频预览 | `video.html` 结果区 | ✅ | 封面内联预览 + `/out/<id>/reel.html` 预览页 |

14 项全部有对应页面，其中「视频合成 / 视频预览」合并为一页，所以是 13 个 HTML。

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
| 首页 | 快捷入口区（地图找房 / 发布房源 / 文案工作台 / 我的），文案工作台只对管理员出现 |
| 底栏 | 不存在。`app.css` 里 `.tabbar` 样式保留只为旧缓存页面不错位，代码不再生成 |

doctor 有断言盯着这件事：任何页面重新 append 一条 `.tabbar`，或 `app.js` 又开始 `className = 'tabbar'`，预检直接红。

## 文案工作台的权限：只有管理员

**这不是前端装饰，是两层判定：**

1. **页面门禁**（`studio.html`）：`body.gating` 在 HTML 里就写死，判定通过才显示正文，避免"先看到内容再被踢出去"。未登录显示登录按钮；登录了但角色不是 `owner` / `city_admin`，显示「没有文案工作台权限」+ 主管理员电话。`HDAuth.onChange` 让登录成功当场重新判定，不用刷新。
2. **服务端复核**（`server.js` 的 `/api/llm`）：这个接口花的是项目的 token，前端改 HTML 就能绕过，所以它自己也要判一次 —— 拿调用方的 `Authorization: Bearer` 去问云库 `public.app_role()`，只放 `owner` / `city_admin`。没带 token 返回 401，角色不对返回 403。

**零算力模式保护不了，这点要说清**：模板拼装全在浏览器里，`hd-core.js` 就是算法本身，懂行的人拿走就能自己拼。真正值得保护的是云端那条链路（花 token 的部分），所以闸门加在那里。

**城市管理员也能用**，不只是主管理员 —— 与小程序 `pages/studio` 的 `roles.isAdmin()` 判定保持一致（`owner` 或 `city_admin`）。要让城市管理员也用不了，得两端一起改，只改一端会出现"小程序能开、网页打不开"。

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

不填也能用——`/api/llm` 会返回 501，页面提示「先用零算力模式」，不影响出稿。

也可以只在浏览器里临时配：点「云端增强」弹出的设置面板里填接口地址 + Key，存在本机 `localStorage`，不经过服务端（适合没有后端、只做静态托管的情况；此时 key 在浏览器里，注意别在公用设备上存）。

## 目录

```
h5/
  public/
    index.html     找房（列表 + 筛选，支持 ?city=&district=&vertical=）
    map.html       地图找房（按区域汇总，小区高德直达）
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
