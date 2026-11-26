# 河栋文案台 · H5 轻量版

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
| 10 | `pages/studio` 文案工作台 | `studio.html` | ✅ | 零算力 / 云端双模式，选题出稿 + 爆款翻拍 |
| 11 | `pages/lead` 留资 | `detail.html` 咨询弹层 | ✅ | 登录后写入 `leads`，带意向评分与合规同意版本 |
| 12 | `pages/leads` 线索库 | `leads.html` | ✅ | 按意向等级排序、状态推进、一键拨号 |
| 13 | `pages/video` 视频合成 | `video.html` | ✅ | 报价 → 生成 → 产物下载（分镜/封面/字幕/JSON） |
| 14 | `pages/video/preview` 视频预览 | `video.html` 结果区 | ✅ | 封面内联预览 + `/out/<id>/reel.html` 预览页 |

14 项全部有对应页面，其中「视频合成 / 视频预览」合并为一页，所以是 13 个 HTML。

**仍然不等价的四项（平台边界，不是没做）**：微信分享卡片自定义、小程序码、附近的小程序、`wx.login` 静默登录。替代方案是链接分享 + 微信网页授权登录。

### 写操作的身份来源

所有写操作（发布 / 改价 / 上下架 / 核验 / 留资 / 邀请码 / 线索跟进）都走同一条链路：

1. `auth.js` 拿到会话，`app.js` 每次请求附加 `Authorization: Bearer <accessToken>`；
2. 令牌过期返回 401 时，清缓存重试一次；
3. 数据库侧仍由 RLS 判定：`owner_id = auth.uid()` 只能写自己的行，核验只有管理员能改。

**登录只能在已发布域名验证**：`localhost`、局域网 IP、预览地址会被 Relay 拒绝，本地看到的是「登录失败」而不是代码错。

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
    studio.html    文案工作台（零算力 / 云端双模式）
    app.js         数据层：云数据库 REST（带 Bearer 身份）+ 增删改 + 存储签名 + 视频接口 + 底部导航
    app.css        共用样式
    hd-core.js     构建产物，勿手改：data/*.js + utils/{local-copy,local-requirement,intent-score,listing-policy,compliance}
    hd-config.js   构建产物，勿手改：从 public-config.js 生成（endpoint / publishableKey / oauthRelayBaseUrl / 客服电话）
    prompt.js      云端提示词与返回解析（前后端共用，唯一源头）
    auth.js        微信登录：SDK 发起 + Relay 回调 + 登录态控件
    wbc-sdk.js     云服务 SDK 的 IIFE 产物（本地托管，不依赖境外 CDN）
    authcheck.html 运维自检页：报告当前域名能否发起微信登录（不真的跳转）
  server.js        零依赖 Node 服务：静态托管 + /api/llm + 视频接口（同端口）
  video-service/   构建产物，勿手改：scripts/build-h5.cjs 从 deploy-video 同步
  .env.example     云端增强的环境变量样例
```

## 和小程序的关系

- **共用内核**：`copy-core.js` 是把小程序里 `data/copy-templates.js`、`data/rental.js`、`data/property.js`、`data/ip-framework*.js`、`utils/compliance.js`、`utils/local-copy.js` 原样打包出来的产物，不是复制粘贴。改模板只改一处，两边同时生效。
- **互不打包**：`h5/` 已写进 `project.config.json` 的 `packOptions.ignore`，不会进小程序上传包（doctor 有断言守着）。
- **能力差异**：H5 拿不到小程序码、微信分享卡片、附近的小程序；链接在群里可能被折叠。日常自己用、手动发给客户看房足够。

## 登录（微信网页授权）

- **不用自己申请公众号**：授权凭证由平台代持，中继地址来自云服务 `publicConfig.oauthRelayBaseUrl`（`public-config.js` 里只存这一个值，构建时注入 `hd-config.js`）。
- **只能在已发布域名验证**：`redirectTo` 固定为站点根，Relay 会拒绝 `localhost`、局域网 IP 和预览地址。本地点了必然报错，这不是 bug。
- **回调只落站点根**：`/auth/callback` 这种子路径会 404（静态托管没有 history fallback），`code` 就丢了，所以别改成子路径，也别新建 callback.html。
- **成功后必须清地址栏**：`?code=&state=&provider=` 是一次性的，留在地址栏再刷新就会重放已用过的 code，表现为「明明登录成功，刷新就失败」。`auth.js` 已处理。
- **登录方式由微信决定**：平台走的是开放平台 `snsapi_login`（扫码登录）。微信里打开会尝试快速授权，桌面浏览器弹二维码；同一套流程，前端不做客户端判断。
- **自检**：打开 `/authcheck.html` 看 `result=ok` 并拿到 `authorize` 地址，说明开关已开；报「未打开微信登录」则要去管理界面打开该应用的微信登录开关。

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
