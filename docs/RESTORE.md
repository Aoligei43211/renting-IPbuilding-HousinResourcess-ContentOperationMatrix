# 存档与恢复（关掉应用后怎么接着做）

> 目标：电脑重装、误关 WorkBuddy、换设备、手滑删文件，都能在 10 分钟内回到「可以继续改代码」的状态。
> 三层备份各管一件事，缺一层就有一类风险兜不住。

## 1. 三层备份分别管什么

| 层 | 位置 | 存什么 | 解决什么风险 | 怎么更新 |
|---|---|---|---|---|
| 代码主库 | Gitee `pocket-money-bag/hedong`（私有） | 全部源码、`docs/`、`server/db/*.sql`、提交历史、`.githooks` | 日常改动的版本管理与回滚；换电脑 `git clone` 即可 | `git push`（pre-push 自动跑校验） |
| 云端快照 | WorkBuddy 资料库 →「荷包找房小程序 · 存档」 | 全量 zip（含 `.git` 历史与 `.workbuddy/memory`）+ 本说明 | Gitee 账号异常 / 仓库被误删 / 只想看某天原样 | 每次大改后重新打包上传 |
| 上下文记忆 | 本项目 `.workbuddy/memory/`（随 zip 一起备份） | 每天做了什么、为什么这么定、待办 | 下次对话不用重新讲一遍背景 | 每次完工追加日志 |

> `.workbuddy/memory` 不进 Gitee（本地工作区数据），所以 zip 是它唯一的云端副本——这也是必须上传 zip 的原因。

## 2. 恢复步骤

### A. 从 Gitee 恢复（推荐，最快）

```bash
git clone https://gitee.com/pocket-money-bag/hedong.git
cd hedong
npm install                 # 只装开发工具（小程序运行时零第三方依赖）
npm run hooks:install       # 恢复 pre-push 校验
npm test                    # 应看到 52/30/71/26/9 全绿 + 文档 76 项
node scripts/doctor.cjs     # 应看到 61 passed / 0 failed
```

然后用微信开发者工具「导入项目」选这个目录，AppID `wxb9f6d6bc2baccbb0`，编译即可。

### B. 从资料库 zip 恢复（Gitee 不可用时）

1. 打开 WorkBuddy → 资料库 →「荷包找房小程序 · 存档」，下载 `荷包找房小程序-源码-<日期>-<提交号>.zip`。
2. 解压到 `C:\Users\Administrator\WorkBuddy\` 下（目录名随意，例如 `hedong-restore`）。
3. 解压后目录里应直接看到 `app.json`、`pages/`、`docs/`、`.git/`、`.workbuddy/`。
4. 按 A 的第 3～5 步自检；`.git` 已在包里，`git log` 能看到完整历史，可直接继续提交并 push 回 Gitee。

### B2. 换电脑 / 换手机（手机号登录即可，不用切回旧设备）

用户明确要求：换设备后只凭手机号登录 WorkBuddy 就能看到任务，不依赖某一台电脑。做法：

1. 新设备用**手机号 `18983760028`** 登录 WorkBuddy。
2. 打开资料库 →「荷包找房小程序 · 存档」，就是本说明同目录的两个节点：源码 zip（`pJrYPSafR4RCHtDAO55rBD`）+ 本说明（`aa19RGE98ZjMIzyG3PVP32`）。**它们绑在 WorkBuddy 账号上，换设备登录即可见**。
3. 下载最新 zip 解压到新设备任一目录，对 Agent 说：「读 `docs/RESTORE.md` 和 `.workbuddy/memory` 接着做荷包找房」。zip 内含完整 `.git` 与工作日志，进度不丢。
4. 需要推送代码时，Gitee 仓库 `https://gitee.com/pocket-money-bag/hedong.git`（main），账号即手机号 `18983760028`。
   - **密码不在云端任何文档里**（安全考虑）：它只存在原电脑的 Git 凭证库，新设备需重新输一次，或改用 Gitee 私人令牌（`git clone` / `push` 时用令牌代替密码，更安全）。
   - 新设备 push 前先 `npm install && npm run hooks:install`，pre-push 钩子会自动跑 `npm test` + `doctor` 校验。

> **跨设备真正的保障是这两样**：① 资料库这两个节点（绑 WorkBuddy 账号，手机号登录即可见）；② WorkBuddy 服务端的对话历史（换设备后 Agent 可检索到本项目过往对话）。本机 `~/.workbuddy/.../MEMORY.md` 是本地文件、不跨设备，仅本机跨项目用。**账号密码不写入任何云端文档或记忆**，只留本机凭证库。新设备登录后，对 Agent 说「从资料库调取荷包找房的恢复说明和源码存档」即可。

### B3. 多设备同步（改完自动回写，不用每次提醒）

用户 2026-12-14 定下的常驻规则：**任何一轮改完，默认自动做完整套同步，不再逐条问**。

1. `npm test` + `npm run doctor` 必须全绿（红了先修，不带着红去存档）；
2. `npm run build:h5` 重新构建 `h5/public/hd-core.js`（改 `data/*`、`utils/*` 后必做，否则页面跑的是旧内核）；
3. `git add -A` → 提交 → `git push`（Gitee main）；
4. 发布 H5（同名应用，域名和 sharecode 不变）；
5. `npm run archive` → 覆盖资料库存档节点 `pJrYPSafR4RCHtDAO55rBD`，文件名带当天日期与提交号；
6. 同步刷新本说明（节点 `aa19RGE98ZjMIzyG3PVP32`）的进度快照与徽标表。

**开工时的反向检查**：先看存档文件名里的提交号与本机 `git log -1` 是否一致。
不一致说明另一台设备（手机/云电脑）改过，先下载那份 zip 合并，再继续改；一致就直接在本机接着做。

### C. 恢复后确认「确实是这份代码」

看页面徽标（真机或模拟器右上角），最新一版应为：

| 页面 | 徽标 |
|---|---|
| 首页 | `v12 · 1127`（江北 / 渝北 已并入两江新区） |
| 发布与管理房源 | `v3 · 1126`（待审核锁定上下架、改价回待审核） |
| 发布房源 | `v11 · 1127`（身份只在这里选，选过一直沿用） |
| 管理员后台 | `v13 · 1125`（主管理员在体验版或专用编译模式下长按均可解锁完整工作台，线上正式版永不解锁） |
| 邀请与积分 | `v3 · 1125` |
| 文案工作台（小程序） | `v12 · 1214`（选题库点一条直接出稿；脚本包 + 发布体检） |
| 文案台（H5） | `v12.1 · 1214`（四平台规则弹层 + 发布体检；批量与事实卡已下线） |
| 视频工作台 | `v3 · 1126`（仅主管理员） |
| 房源详情核验 | `v2 · 1124` |

徽标对不上 = 加载的是旧代码包：开发者工具「清缓存 → 清除编译缓存」后重新编译，真机重新生成预览码（详见 `docs/DEVICE-TEST.md` 最后一张对照表）。

## 3. 下次开工，先跟 Agent 说这一句

> 打开源码所在目录（本机当前为 `C:\Users\Administrator\WorkBuddy\2026-12-04-09-30-03`；若从 zip 恢复到别处，以实际解压目录为准）继续做荷包找房小程序，先读 `.workbuddy/memory` 和 `docs/RESTORE.md` 了解进度。

同一目录打开时，`.workbuddy/memory/YYYY-MM-DD.md` 会自动进入上下文；换目录或换电脑时，靠 zip 里的这一份。

## 4. 当前进度快照

| 项 | 值 |
|---|---|
| 快照日期 | 2026-12-06 |
| 快照提交 | 看存档文件名里的提交号（`河东找房小程序-源码存档-<日期>-<提交>.zip`），解压后 `git log -1` 与之一致 |
| 页面数 | 小程序 14 页 · H5 14 个 html（13 个功能页 + 登录自检；地图找房已从 H5 撤掉） |
| 自测 | 抖音 55 · 多平台 30 · 视频 71 · 运维 26 · 路由 9（共 191）· 四平台文案审核 10 · places 11 · 文档 76 · SQL 台账 8 · 手机出片 26 · 指纹算法 5 · 房源判重 6 · 预检 88 |
| 云端脚本 | 18 个（台账见 `server/db/README.md`；脚本 3 商业化纯结构预留尚未执行，其余均已执行） |
| H5 登录 | 手机号 + 短信验证码（主，微信内可用）；微信扫码仅电脑端 |
| 发布口径 | 任何登录用户可发 → 待审核 → 管理员通过才上架（脚本 13） |
| 文案台权限 | 仅主管理员（H5 页面门禁 + `/api/llm` 只放 owner + 小程序 isOwner） |
| 房源短视频 | **手机端**：H5「视频合成」选房源 → 点「手机直接出片」，Canvas + MediaRecorder 当场录 720×1280 MP4（11.8s，无声，转存成真实链接下载），不依赖云端、不花钱；**电脑高清版**：`npm run video:listing -- --id N`（HyperFrames + Edge + ffmpeg）。两条线共用同一份分镜计划；片尾只留「荷包找房 · 你想要的这里都有」，**不放任何联系方式** |
| 找房口径 | 区 → 地名、线路 → 站点两级展开；14 条线路 307 站全部有真实坐标 |
| 发布身份 | 登录不选身份；发布时按赛道选（出租 4 类 / 出售 5 类，含「房东直售」），选过一直沿用 |
| 合租 / 整租 | 房源表没有独立字段，按 `rooms` 推导：`合租单间/主卧独卫/次卧/厅卧` = 合租，`一室~四室及以上` = 整租。发布页有「出租方式」两个按钮，点一下就把户型选项换成对应那组（2026-11-29 补上「合租单间」这个取值，之前导入的 323 套全是它，既选不中也筛不出） |
| 房源删除 | 数据库有两条 DELETE 策略：`listings_owner_delete`（本人）、`listings_admin_delete`（owner/city_admin 管本城）。**缺策略时 RLS 会把 DELETE 静默过滤成 0 行、接口照样返回 204**，前端因此曾误报「已删除」（2026-12-02 补脚本 17 + 前端 `return=representation` 校验）。「我的房源」按 200 条一页拉全量（名下 323 套不再只显示 100 条） |
| 文案合规 | **出稿前必审**：抖音/快手/小红书/视频号四平台的租房买房违禁词与敏感词，命中的先自动改写、改完复扫（最多 8 轮），仍不过审则删命中行、最后用合规兜底话术替换；**能过审才交给用户看**。词表在 `data/platform-rules.js`（单一数据源），引擎在 `utils/copy-audit.js`（纯 JS，H5/小程序/服务端共用），法规层仍由 `data/compliance-rules.js` + `utils/compliance.js` 负责，两者合并生效 |
| 房源图片唯一 | 同一套房源（同一套图片）只能存在一条上架房源，先上架者占用；脚本 18 的触发器在「发布（INSERT）」和「上架（UPDATE→published+approved）」两处拦截，下架/删除自动释放。判重 = SHA-256 精确指纹 或 dHash 汉明距离 ≤6 或 存量图片路径相同。指纹随房源存 `image_fps`（JSON，与 images 顺序对齐）。无指纹的老房源靠图片路径兜底 |

### 2026-12-14 本轮变更（四平台发布规格 + 发布体检）

- **需求口径**：出稿不只要「能过审」，还要「发得出去、不被截」——四大平台的标题字数、话题数、封面字、时长区间、发布步骤、审核关注点都算进规则。
- **规格表** `data/publish-spec.js`（新建）：抖音标题 30/55 字、正文 220、话题 3–5、时长 15–600s；快手 22/30、200、3–5、15–1800s；小红书 20/20（硬线）、900、3–8、15–900s；视频号 22/30、600、1–4、30–3600s。每平台带 steps（原创声明/同城定位/错峰）与 auditFocus（站外导流、诱导互动、绝对化、学区落户升值、低价噱头、搬运重复、未报备广告、公众号导流）。
- **体检引擎** `utils/publish-check.js`（新建）：八项逐项判定 + 全字段复扫（标题/正文/话题/封面/置顶评论一起扫）；标题超展示位自动裁、话题不足按平台常用话题补、超量截断；输出 ready/score/items/fixes。
- **发布物料过审** `utils/script-pack.js`：新增 cleanField()，标题/钩子/封面/置顶评论/话题逐条过四平台规则，改不了就丢（记 fieldAudit）；质检分改为六维（合规 25/事实 20/人设 15/去 AI 15/完播 15/发布 10）。
- **已下线（同日晚）**：批量 18 条 + 3 周排期、房源事实卡。用户在真机上判定「没有实际用处」，`utils/script-plan.js` 已删除、H5 入口与 CSV 导出已移除；事实闸仍在（无出处的具体数字会被删），写稿用定性说法更稳。发布体检与审核标准不变。
- **H5**：右上角「四平台规则」弹层、结果卡「发布体检」折叠。**小程序**：结果卡显示主推标题/发布规格/体检结论 + 「复制脚本包」。
- **自测**：studio-selftest 32 项；doctor 91 passed / 3 warned / 0 failed（含「四平台发布规格与发布体检」）。

### 2026-12-06 本轮变更（四平台文案自动审核）

- **需求（用户原话口径）**：云端和本地出文案之前，都要按抖音、快手、小红书、视频号这四大类平台里与租房买房相关的违禁词、敏感词做一次自动审核；不能过审的文案自动修改，能过审之后再生成显示出文案。
- **词表** `data/platform-rules.js`（新建，`VERSION = '2026-12-06'`，单一数据源，双端 + 服务端共用）：`REWRITES` 通用层 + `PLATFORM_REWRITES` 平台层（抖音 / 快手 / 小红书 / 视频号各自专属）+ `WARN_RULES`（只提示不改）+ `MAX_CHARS`（小红书 900 / 抖音 220 / 视频号 600 / 快手 200）+ `platformOf()` 归一化。
  - 通用层覆盖九类：**站外导流**（微信号 / 加V / QQ / 手机号 / 二维码 / 外链 / 主页店铺 / 私信发你）、**升学与落户承诺**（学区房 / 保证入学 / 学位 / 落户）、**收益与金融承诺**（稳赚 / 躺赚 / 投资回报 / 升值空间 / 租金回报率 / 收益率 / 以租养贷 / 零首付 / 首付贷 / 经营贷 / 返佣 / 具体利率）、**促销逼单**（秒杀 / 抢购 / 最后 N 套 / 手慢无 / 9块9 / 免费领 / 老铁福利）、**价格与政策话术**（暴涨暴跌 / 政策结论 / 首付 N 成）、**违规房源形态**（群租 / 隔断房 / 日租短租 / 床位 / 免押金 / 租金贷 / 茶水费 / 号头费 / 顶名代持）、**绝对化用语**（最低价 / 第一 / 唯一 / 100% / 零风险 / 保证 / 天花板 / yyds / 绝绝子 / 闭眼入 / 宝藏）、**虚假演绎**（亲测 / 真实案例 / 风水）、**位置与时间夸大**（步行 N 分钟到 / 地铁 N 分钟 / N 分钟生活圈）。
  - 平台层：抖音（粉丝群 / 扣1 / 主页有微信）、快手（老铁福利 / 9块9 / 免费领）、小红书（绝绝子 / yyds / 天花板 / 闭眼入 / 戳我 / 主页店铺 / 私信发你）、视频号（转发朋友圈 / 点赞在看 / 关注领福利 / 进群 / 公众号）。
- **引擎** `utils/copy-audit.js`（新建）：`scan()` 归一化文本（复用 `compliance-rules.normalizeText`：NFKC / 去零宽 / 去 emoji / 去空格 / 繁转简）后匹配；`fix()` 按规则替换 → 复扫（最多 8 轮）→ 仍不过则删命中行（保底 40 字）→ 按平台上限整句裁剪（保留尾部 `#话题`）→ 相邻重复词折叠（避免「平台内咨询平台内咨询」）；`fixOrFallback()` 最后一道用 `compliance.safeFallback`，还不过就用固定合规句；`fixResult()` 给结果卡用的浅拷贝（正文换成审核后文本 + `audit` 摘要，不把全文写进 localStorage）。
- **三端接入**：
  - **本地零算力引擎** `utils/local-copy.js`：`makeSafe()` 现在就调 `copyAudit.fix`（装饰阶段不裁字数）；`generateFromTopic()` / `distillGeneric()` / `generateFrameworkBatch()` 每条最终文本再 `fixOrFallback`，结果带 `audit` 摘要。
  - **H5 前端** `h5/public/studio.html`（徽标 `v9 · 1206`）：`render()` 先用 `compliantResults()` 对每条跑 `CORE.audit.fixResult`，结果卡正文直接是审核后版本（不再高亮违禁词），meta 行显示「✅ 已自动改写 N 处 / ✅ 抖音合规」，仍有 warn 才标红提示「请确认真实性」。
  - **云端接口** `h5/server.js`：`/api/llm` 拿到模型结果后、下发前统一 `copyAudit.fixResult`（复用 `require('./public/hd-core.js')` 的 `global.HD.audit`，不再抄第二份词表），模型就算写了违禁词也到不了前端。
  - **小程序** `pages/studio/studio.js` + `studio.wxml`（徽标 `v11 · 1206`）：`processResults()` 每条 `copyAudit.fixOrFallback`，合规行显示「已按X规则自动改写 N 处并通过 / 原文未过审，已替换为合规兜底话术」，只有发生改写或未过审才展开 `complianceSummary`。
  - **云端提示词** `h5/public/prompt.js`：新增 `PLATFORM_RED_LINES`，按所选平台追加「平台专属红线」并要求「输出前自检，不要先写违禁词再解释」，从源头少生成违规词。
- **构建**：`scripts/build-h5.cjs` 的 `EXPORTS` 加 `audit` / `platformRules`，`npm run build:h5` 后 `hd-core.js` 为 211.6KB / 19 个模块，`window.HD.audit` 可用。
- **回归测试**：`scripts/copy-audit-selftest.cjs`（新建）10 项全 PASS，覆盖四平台典型违禁词、改写后二次审核幂等、抖音 220 字整句裁剪、`fixResult` 结构、本地引擎四平台出稿全部过审、云端提示词含平台红线；已加入 `npm test`。`scripts/doctor.cjs` 加「四平台文案出稿前自动审核」断言（词表齐全 + 引擎依赖 + 五处接入点），预检 **88 passed / 3 warned / 0 failed**。
- **徽标**：H5 文案台 `v9 · 1206`、小程序文案工作台 `v11 · 1206`（`docs/DEVICE-TEST.md` 对照表 + 真机用例 56~58 同步）。
- **已知文案质量问题（不在本轮范围）**：`data/copy-templates.js` 的 `SOFTEN` 在扫描前就把「学区房 → 学位对口的房子」「零首付 → 低门槛方案」替换掉了，个别模板会拼出「学位对口的房子低门槛方案」这类别扭说法；要改得重写 `SOFTEN` 与模板，留到下一轮。

### 2026-12-04 本轮变更（房源图片唯一）

- **需求**：同一张房间图 / 同一套房间图，只能发一次合租或一次整租房源；售房同样只能发一次。同一套房不能有两个房源，以先上架者为准，后发的既不能上架也不能再发布。
- **口径确认（用户拍板）**：精确指纹 + 感知哈希两者结合；占用时机 = **审核上架才占用**（多条可同时待审核，谁先上架谁占）；下架/删除**释放**占用（图片可被别人重新发布）；**H5 + 小程序双端**都要算指纹；SQL 由 Agent 连云端执行。
- **指纹算法** `utils/image-fingerprint.js`（纯 JS、双端共用）：SHA-256 精确指纹（自实现，不依赖 Web Crypto，小程序可用）+ dHash 64 位感知指纹（9×8 缩放取相邻灰度差，汉明距离 ≤6 判为同图）。自检 `scripts/image-fingerprint-selftest.cjs` 5 项通过。
- **数据库脚本 18** `server/db/2026-12-04-listing-unique-image.sql`（**已在生产执行**）：新增 `listings.image_fps` 列；`listing_jsonb_array()`（坏 JSON 降级空数组）、`listing_dhash_dist()`（PG17 `bit_count` + hex→bit XOR）、`listing_image_conflict()`（SECURITY DEFINER，只认 `published+approved` 为占用）；两个触发器 `trg_listings_unique_image_ins` / `_upd` 在发布/上架时拦重复。PostgreSQL 17 验证位运算可用。
- **双端前端**：上传图片时算指纹随房源提交（`image_fps`）；编辑回填读回指纹；发布/审核的错误提示把 23514 唯一性冲突翻译成人话。`h5/public/hd-core.js` 由 `npm run build:h5` 重建（指纹模块已打进包）。
- **端到端验证**（只读 + 临时房源，已清理）：用已上架房源 #12 的图片路径插新房源 → 被触发器拦截；全新图片 → 正常插入（id 341）后删除；测试房源 0 条残留，总数回到 321。
- **回归测试**：`scripts/listing-unique-selftest.cjs` 6 项（含下架释放）已纳入 `npm test`；doctor 加「房源唯一性闭环」断言组，预检 87 passed / 0 failed。
- **徽标**：H5 发布页 v15 · 1204、H5 房源核验 v4 · 1204、小程序发布页 v12 · 1204（`docs/DEVICE-TEST.md` 对照表 + 真机用例 53~55 同步）。

### 2026-11-26 本轮变更（都已上线）

- **发布放开 + 审核兜底**：脚本 13 已生产执行。`can_publish()` 改为「登录即可」，`listings_publish_gate` 触发器保证「非管理员 approved 才可 published、改内容自动 pending+offline」；两端发布页改文案，管理页待审核时不给上架按钮。
- **文案台/视频台收紧**：H5 `studio.html`、`video.html` 与小程序 `pages/studio`、`pages/video` 全部改成 owner 判定；`/api/llm` 白名单只留 owner。
- **H5 首页重构**：去掉地图找房（页面与入口一并删除）；默认不显示房源，点「查看符合条件的房源」才查；区域栏加「地名/片区」与「地铁·轻轨站」两种筛选（`data/places.js`）；预算改成最低/最高价格输入。
- **H5 积分加减**：`growth.html` 新增「积分加减」卡片（仅 owner），可查手机号确认对象，支持指定用户 / 全体，写流水留痕；配套 `owner_points_lookup` / `owner_adjust_points` 已在生产。
- **按地铁站距离排（追加）**：`data/places.js` 增加 `GEO` 坐标段（`node scripts/fetch-geo.cjs --write` 从 OpenStreetMap 生成，重庆 49 站）+ `geoOf`/`distanceM`/`fmtDistance`；H5 首页选了站就把坐标传给 `listListings({near})`，有坐标的由近到远、没标的排最后并在列表上方注明；H5 发布页新增「用当前位置标注」（geolocation，4 位小数≈11 米，选填），让 H5 发的房源也能参与排序。站名筛选仍是文本匹配（标题/小区名/描述写了才命中）。

### 2026-11-27 本轮变更（都已上线）

- **IP 选题库点一条直接出稿**：H5 `studio.html` 与小程序 `pages/studio` 都不再「只把选题填进输入框」，点完即生成并滚到结果；顺手修掉 H5「做成视频」取错作用域变量（点了一定报 `ReferenceError`）的 bug。
- **文案下方直达视频**：每条结果保留「做成视频 / 转成视频 →」，带文案跳视频页（H5 走 `sessionStorage`，小程序走 `?text=`）。
- **「我的」入口合并分组**：9 个入口 → 4 组（我发布的 / 邀请与积分 / 内容制作 / 管理），「邀请与积分」与「积分加减」重复入口合并为一个；管理组默认折叠。功能与 href 一个没删。
- **身份体系**：登录只看房、不定义身份；发布时才选。出租 = 中介 / 二房东 / 托管机构 / 房东直租；出售 = 中介 / 装修代卖 / 资产法拍 / 开发商 / 房东直售。选过记在本机并一直沿用（`hd_publisher` / `lastPublisherType`）。首页与地图页都加了身份筛选，走 `publisher_type` 精确匹配。
- **筛选两级化**：区域 = 点区展开地名（街道去掉「街道」二字）；地铁 = 点线路展开站点；**没点就不展开**。重庆按官方线网录入 14 条线路（1/2/3/4/5/6/9/10/15/18/环线/国博线/江跳线/璧铜线，3 号线含空港支线、6 号线含东站段）、9 个区；两江新区连历史区名「江北 / 渝北」一起查。
- **坐标补齐**：`data/geo-cache.json` 扩到 313 条，307 个轨道站 **全部** 有坐标（含补查的杨公桥、重庆西站、重庆东站）。「杨家桥」按真实站名改为「杨公桥」。

#### 2026-11-27 晚补：口径确认 + 线上覆盖

- **江北、渝北并入两江新区**：重庆只保留 9 个区，地名清单把原江北（观音桥 / 江北嘴 / 五里店 / 寸滩 / 铁山坪 / 郭家沱 / 石马河 / 大石坝 / 华新街 / 北滨路）与原渝北（鸳鸯 / 金山 / 天宫殿 / 人和 / 翠云 / 大竹林 / 礼嘉 / 鱼嘴 / 复盛 / 冉家坝 / 龙头寺 / 照母山 / 龙溪 / 回兴 / 两路）合到「两江新区」共 31 条，另补金山商业中心 / 重庆大剧院 / 礼嘉智慧公园。老房源 `district` 仍写着「江北 / 渝北」的，选两江新区时自动带上（`DISTRICT_GROUPS`），不会消失。
- **出售身份保留「房东直售」**：用户明确要求保留，个人业主卖房只有这个出口。doctor 加断言防止以后被删（`propNames` 必须含房东直售、且未被标 hidden）。
- **积分消耗口径不动**：H5 详情页仍是「我要咨询」留资、不直接放电话；看联系方式扣 20 分只在**小程序**内由 `spend_points_for_contact` 执行。两端不各搞一套，H5 保持现状。
- **线上已覆盖**：`npm run build:h5` + 发布 `h5/`（`startCmd = node server.js`，上传后根目录就是 h5）；发布后已跑 `npm run card:fix` 把应用卡 localDir 改回工程根目录。
- **2026-12-04 分享码换发**：从旧目录恢复到新目录后重新发布，平台换发了新码 `4S6T5XB2KS`，旧码 `6JZSMX4VQU` 已失效（403）。域名不变。
- **2026-12-06 域名变更（重要）**：再次发布时平台按「会话工作区」找应用，本会话工作区（`2026-12-04-09-24-20`）没有应用卡，于是新建了一个应用实例，域名变成 `https://baokuan-copy-gen-92802.app.workbuddy.host`（旧域名 `baokuan-copy-gen` 仍指向旧应用、内容是旧版本，别再分享）。分享码也换成 `HTOVFOI4DE`。**真正的问题**：云服务的 publishableKey 绑定了应用预留域名，服务端按 Origin 精确匹配，换域名后浏览器直连云库返回 403（origin is not allowed），登录/房源全废 —— 已改为同源代理彻底解绑（见下一条）。当前有效链接：`https://baokuan-copy-gen-92802.app.workbuddy.host/?sharecode=HTOVFOI4DE`。
- **2026-12-14 短视频脚本包 P0**：文案台结果卡不再只是一段正文，而是「脚本包」——`data/script-spec.js`（四段式 × 6 模型 × 7 风格 + 标题/封面/分镜模板 + 四段配额）与 `utils/script-pack.js`（正文派生 8 标题/5 钩子/3 封面/逐字稿分段带换气位/分镜时间码/评论区/发布包装 + **事实闸** + 五维质检分）。事实闸规则：正文与标题钩子里每个数字都必须在事实卡或选题里出现，否则整句删掉，删到不成话才换定性兜底。自检 `scripts/studio-selftest.cjs`（24 项）已进 `npm test`，`doctor` 加断言。（P1 已于同日补上：房源事实卡、批量 18 条、3 周排期，见上方「2026-12-14 本轮变更」。）
- **2026-12-06 云端出稿返回解包**：`/api/llm` 回 `{results,usage,model}`，`studio.html` 的 `postProxy` 必须 `return d.results`（数组）再交给 `render`；直接透传对象会让 `compliantResults` 的 `.map` 抛错、每次都回落零算力。`postDirect`（直连厂商）本来就是数组，两者契约要一致。
- **2026-12-06 站内跳转统一补 sharecode**：发布平台对**没有 `__wb_rsc` cookie** 的请求逐请求校验分享码（无痕窗口 / 微信内打开 / 清过缓存 / 换浏览器）。此前首页快捷入口 `href="./studio.html"` 裸链，点过去 403，像是「文案台不在这个链接里」。现在 `h5/public/app.js` 提供 `HDApi.shareHref()`，并装了全局守卫（点击捕获 + MutationObserver 补链接），脚本跳转（发布成功去 manage、文案台去 video）和 `renderQuick` 也全部走它。带 cookie 的常规浏览器本来就不受影响。
- **2026-12-06 线上云端增强（仅主管理员）**：`h5/.env` 里的 `LLM_API_KEY` 随发布产物上传到托管进程（`.env` 不在 `h5/public/`，HTTP 取不到；`git` 与 `npm run archive` 都已排除，不会入库/入档）。`/api/llm` 由 `verifyAdminToken` 复核：无令牌 401、令牌失效 401、角色不是 `owner` 403、校验超时也 403（失败即拒），所以云端增强只有主管理员能用。页面令牌走 `x-hd-token`（发布网关会覆盖 `Authorization`）。
- **2026-12-06 同源代理（/.cloud/*）**：`h5/server.js` 新增 `proxyCloud()`，页面只请求「本域名 + `/.cloud/**`」，由服务进程带 `x-wb-webapp-access-key` 转发到真云端点（服务端请求不带 Origin，不受域名白名单限制）。浏览器侧配置改成 `hd-config.js.browserEndpoint = `（构建时由 `scripts/build-h5.cjs` 生成），`app.js` / `auth.js` / `authcheck.html` 都用 `EP = browserEndpoint` 拼地址，SDK 的 `endpoint` 由 `location.origin` 兜底。**以后换几次发布域名都不用改代码**。代理覆盖 `/.cloud/auth`（登录）、`/.cloud/database/rest`（数据/RPC）、`/.cloud/storage`（图片）、`/.cloud/llm`；本地验证：`/.cloud/database/rest/listings` 200、`/.cloud/auth/v1/verification` 400（上游参数校验，说明链路通）、图片 404 透传。**H5 端一律从当前 URL 读 sharecode（app.js 的 `SHARE`、video.html 的 `shareSuffix` / 产物链接），不写死**；`hd-config.js` 的 `video.shareCode` 由 `video-service.config.js` 经 build-h5 生成，仅给小程序端 / 无 URL 场景兜底，换码时改 `video-service.config.js` 再 `npm run build:h5` 即可。

#### 2026-11-27 晚补 2：房源数据包本地固化 + 一键上架

- **323 套房源已整理成版本化数据包**：`data/imported-listings/chenli-2026-11-27.json`（含 meta / 80 条小区→站名映射 / 323 条完整字段 + 2135 张云端图片路径），随 Gitee 与资料库存档走。原临时文件在 `.workbuddy/trash`（被 git 忽略）不可作为正式来源。
- **一键上架**：`npm run import:listings`（幂等，已存在跳过并自动审核上架）；`npm run import:listings:dry` 只体检不写库。凭证自动读本机 Edge 会话，也支持 `--token` / `--owner-id` / `--with-images`。详见 [`docs/LISTINGS-IMPORT.md`](LISTINGS-IMPORT.md)。
- **幂等键 = 首张图片名 `chenli_<序号>_<n>.jpg`**：踩过坑——`evidence_no` 历史写的是 db id、数据包是序号，两套编号对不上；「标题+小区」因原包有同名房号目录也会重复。改用图片名后复测：云端 323 套全跳过、新增 0。
- **本地压缩图**（256MB）移到 `C:\Users\Administrator\WorkBuddy\_local-assets\chenli-imgs-2026-11-27\`，不入 Git / 存档（pack-archive 会打包项目内文件，放项目外避免体积爆炸）。云端原图已在，正常上架不需要本地图。
- **自检接入 `npm test`**：`scripts/import-listings-selftest.cjs` 16 项（数量/meta/幂等键/站名/图片路径/身份口径/价格留空/脚本逻辑）。

#### 2026-11-27 晚补 3：H5 管理员三个问题修复

用户用管理员身份打开 H5 报三个问题，均已修 + 已覆盖发布（链接不变）：

- **搜到的房源点开无图**：根因是导入的图片路径写成 `runtime/shared/...`，而 SDK `createSignedUrls` 要求路径以 `shared/` 开头（`v()` 校验会抛错 → `signedUrls` 返回空 → 显示「无图」）。已把数据包与云端 323 条房源的 images 字段批量替换为 `shared/...`（云端对象真实路径本就是 `shared/...`，只改字段不动文件）。SQL 注入 owner 身份：`do $$ begin perform set_config('request.jwt.claim.sub','<owner_uid>',true); update ...; end $$`，否则 `lst_is_admin()` 为 false 被闸门拦。
- **「我的房源」打不开内容/改不了**：`manage.html` 卡片原本只有下架/改价/删除，没有详情/编辑入口。加了「查看详情」（跳 `detail.html?id=`）和「编辑」（跳 `publish.html?edit=`）。`publish.html` 新增 `?edit=` 回填模式，提交走 `updateListing`，价格/面积可留空（批量房显示「面议」）。
- **后台看不到在架房源**：`audit.html` 原来只查 `pendingListings()`，这批房源已直接 approved 所以空白。新增 `A.adminListings(status)` + 状态筛选（待核验/已上架/已通过/已下架/全部），每条都带详情/编辑入口，待审核才显示通过/驳回。
- **顺带修「0元/月」**：`fmtPrice` / manage / audit 的 `money()` 把 `Number(null)=0` 当价格，显示「0元/月」；改为 null/空 → 「面议」。
- 自检从 16 项扩到 26 项（新增 H5 展示/编辑链路断言）。npm test 全绿、doctor 74 passed。

#### 2026-11-27 晚补 4：云端增强模型名与 DeepSeek 充值说明

- **旧模型名已失效**：DeepSeek 官方 `deepseek-chat` / `deepseek-reasoner` 于 2026-07-24 停用，项目里 `server.js` 默认值、`studio.html` 设置面板 placeholder / 兜底、`.env.example`、README 与 COST 文档原本还写旧名，照配会报「模型不存在」。已统一改为 `deepseek-flash`（V4.1-Flash），接口地址按官方改为 `https://api.deepseek.com`。
- **默认关闭思考模式**：DeepSeek 思考模式默认打开、推理 token 按输出价计费；服务端代理与浏览器直连都显式传 `thinking: {type:'disabled'}`，temperature 也随之生效。其他厂商兼容接口会忽略该字段。
- **文档补齐**：`h5/README.md` 新增 DeepSeek 注册 → 实名 → 创建 Key → 充值（支付宝/微信）→ 填 Key → 验证的 6 步操作和报错对照（401/402/501/模型不存在）；`docs/COST.md` 补官方价目表（flash 空闲输入未命中 ¥1 / 输出 ¥4 每百万 token，高峰翻倍）与按真实用量的折算（四平台一次约 ¥0.004）。
- **防回退**：doctor 新增断言「云端增强默认模型为 deepseek-flash」，扫描 5 处口径。npm test 全绿、doctor **75 passed / 0 failed**。
- **线上 H5 注意**：本轮改了 `h5/public/studio.html`，需重新发布才会让线上设置面板显示新提示；未发布前用零算力或手动填 `deepseek-flash` 不受影响。

#### 2026-11-27 晚补 5：H5 编辑被门禁拦 + 图片空白（两个根因）

用户反馈：管理员身份打开 H5，房源详情仍无图；「我的房源」和「房源核验」点编辑都进不去，发布页显示「当前账号不能发布」。线上页面已确认是修复版（编辑入口、签名代码都在），所以不是漏发布，而是两个独立的根因：

1. **登录态恢复竞态（前端）**：`h5/public/app.js` 的 `authToken()` 只读 `HDAuth.getState().signedIn` 和 `getToken()`；页面刚打开时 SDK 还在异步恢复会话，此时两者都是空 —— 已登录管理员被 `canPublish()` 判为 false，图片签名 `createSignedUrls` 也静默失败返回空 map。页面后来显示「已登录」时，门禁与签名早已执行完。修复：`authToken()` 与 `signedUrls()` 先 `await HDAuth.ready`（只等一次、防递归），再做判定/签名。doctor 新增断言「H5 鉴权与图片签名等待登录态就绪」。
2. **无档案账号被准入拒绝（云端）**：`auth.users` 里手机号 `13167921819` 有账号，但 `public.profiles` 没有对应行；脚本 13 的 `can_publish()` 要求 `profiles` 存在且 active，于是这类账号即使登录也不能发布/编辑。新增脚本 14 `server/db/2026-11-27-can-publish-any-login.sql`：**已生产执行**，`can_publish()` 改为「登录且未被显式停用」（无档案视为新用户），审核上架闸门 `listings_publish_gate` 完全不动。

验证：`npm test` 全绿、doctor **76 passed / 0 failed**。注意本轮改了 `h5/public/app.js`，**必须重新发布 H5** 才能让线上生效；云端脚本 14 已即时生效。云端存储里的 2135 张 `chenli_*.jpg` 实际存在、路径与数据库一致（此前已核实），无需重传图片。

#### 2026-11-27 晚补 6：文案台按「IP 博主 + 程序员」双视角重构

用户反馈：垂类清单点了不出文案；第 5、6 个方向（尬段子 / 递温度）看着没跳转。要求按两个身份把工作台剩余问题一并做掉。

**两个 bug 的根因**：

1. **垂类清单不可点**：`setBox` 渲染的是纯文本 `<div class="hint">`，没有任何点击绑定。改为按钮（`data-set/data-sub`），点一条即以该子点出稿（只传子点，避免 24 字标题截断丢重点）。46 个子点全部验证可出稿。
2. **第 5、6 方向不跳模型**：`data/ip-framework.js` 只有 4 个模型，`DIR_MODEL` 把 `fun/warmth` 映射回 `story`，所以点这两个方向模型区永远显示「模型一」。补 **模型五 · 抖包袱**、**模型六 · 递温度**，6 方向 ↔ 6 模型一一对应；模型区改成 6 个可点 chip，点哪个用哪个的骨架出稿（`MODEL_SKELETON`），切方向后自动滚到模型卡。

**内容侧（房产 IP 视角）**：

- 每个方向前 **30 条换成重庆本地题**（真实板块/地铁站/价格带，写成问句不写价格承诺），总数仍 100；可「只看重庆本地」。行业通用题拍不出私信，本地题才带转化。
- 新增骨架 **数字反差式**（结论前置）：第一句直接砸数字和结论。
- **人设三件套**（`PERSONA`）：固定开场 / 固定收尾 / 互动指令，出稿后附在结果下方，可换一组；云端提示词也接同一份。
- **周排期**（`WEEK_RHYTHM` + `planOf`）：1/2/4/8 周，按「周一知识 / 周三故事 / 周五段子」摊开，可导出 CSV（带 BOM，Excel 不乱码）。
- **平台字数**：抖音 ≤220、快手 ≤200、小红书 ≤900、视频号 ≤600（含标签），超限按整句裁，钩子与结尾引导必保留。

**工程侧**：

- **可复现**：`generateFromTopic({seed})` 同选题同 seed 必出同稿；「再来一版」= seed+1，每版都能回到。
- **结果留存**：最近 20 次出稿存 `hd_studio_recent_v1`，刷新不丢，可恢复。
- **已拍标记**：`hd_studio_shot_v1`，出过稿自动打标，可筛「只看没拍过」、可清空。
- **合规高亮**：正文里把风险词包 `<mark>`，不用自己去正文找。
- **云端失败自动回落零算力**，不再让用户手动切。
- **本地使用统计**：`hd_studio_stat_v1`，选题库显示累计出稿数。
- **徽标不再被覆盖**：原来 JS 硬写 `v1 · 本地内核` 覆盖 HTML 版本号，真机排查等于瞎猜；现在统一取常量。

小程序端同步：`pages/studio` 的模型映射改为一一对应、标题改「6 大模型」、徽标 `v10 · 1127`（数据层共用，自动获得本地题与排期数据）。

验证：`npm test` 全绿（55/30/71/26/9 + 房源包 26）、doctor **77 passed / 0 failed**；无头浏览器实跑：6 个模型 chip、100 条选题、46 个垂类按钮、`?demo=1` 出稿 4 条、字数标注 900/220/600/200、历史留存 2 条、人设卡渲染，全部正常。

### 2026-11-27 补丁：房源图片空白 / 编辑被拦（第二次修复）

线上仍然复现「详情页无图」「我的房源/房源核验里点编辑被拦」，定位到两个各自独立的断点：

**图片**
- 旧实现用返回体里的 `path` 建 `path → 签名 URL` 映射。存储桶是 `runtime`，签名接口回传的 path 可能带 / 不带 `runtime/` 前缀；一旦对不上，签名明明成功、页面却**一张都不显示**，且 `catch` 后静默返回 `{}`，用户只看到一排灰块。
- 现在：① 批量签名结果**按请求顺序对齐**（SDK 保序），不再依赖 path；② 还缺的条目回落到「带 token 直取对象」`GET /.cloud/storage/object/runtime/<path>` → blob → objectURL（存储权限 `application_authenticated_and_admin`，登录用户本来就能读）；③ 图片仍然失败时，详情页直接显示原因和「重试」，不再静默。

**编辑**
- 旧实现只要 `can_publish()` 返回 false 就整页拦住。这个 RPC 任何一次抖动 / 网络失败都被 `catch` 成 false，管理员改自己的房源也会看到「当前账号不能发布」，而且不显示原因。
- 现在：编辑模式先按 `owner_id == 当前用户` 放行（RLS 的 `listings_owner_update` 只允许改自己的行，`listings_publish_gate` 会把改过内容的房源强制回 pending+offline，安全边界没动），管理员角色同样放行；仍然不行时显示**真实原因**并给「重新校验」。

**顺带**
- 静态资源缓存：HTML/JS/CSS 全部 `no-store`（原来 JS 缓存 5 分钟，改完刷新看不到新版，排查时分不清是没修好还是命中缓存）。
- 详情页徽标 `v2 · 1127`、发布页 `v12 · 1127`，真机能一眼确认跑的是哪版。

验证：`npm test` 全绿、doctor **78 passed / 0 failed**（新增「图片兜底 / 编辑按 owner 放行」断言组）；本地起服务用无头浏览器渲染 `detail.html?id=334`，8 张缩略图占位正常、未登录时提示「需要登录后才能查看房源图片」，页面无脚本错误。

### 2026-11-27 补丁：真实性凭证「填了还提示没填」/ 凭证类型显示 [object Object]

用户反馈编辑房源时填了凭证编号与价格有效期，仍提示「还差：面积口径、价格有效期、房源核验 / 业主委托」，凭证类型下拉显示 `[object Object]`，并希望这些项可填可不填。

**三个真实原因**
1. 下拉渲染：`fillSelect($('fEvidenceType'), S.EVIDENCE_TYPES)` 把 `{key,name}` 对象当字符串用，`String(obj)` 就是 `[object Object]`；同时 `option.value` 也成了它 —— 回填 `entrust` 时匹配不到任何选项，只能停在第一项，提交时把 `[object Object]` 写库（会撞 `listings_evidence_type_chk`）。
2. 字段名错位：前端传 `{areaType, priceValid, verifyCode}`，`REQUIRED_DISCLOSURES` 读的却是 `area_type / price_valid_until / verify_code`，而且没传 `area` —— 填了也永远判「没填」。
3. 缺项一票否决：只要 `check.missing` 非空就 `return`，连「个人房东按 source_type 免凭证」的口径都没机会生效。

**改法**
- `fillSelect` 兼容字符串数组与 `{key,name}` 对象；凭证下拉第一项为「暂不填写」，白名单校验（`evidenceKey()`）保证脏值一律按空处理。
- `scanListing` 入参改为 snake_case 并补 `area / facilities / source_type / agency_name / agent_name`。
- 缺项改为**非阻断提示**：照常提交，成功提示后追加「提示：X 未填齐，审核时补齐才能通过」；文案硬红线仍然直接拦。数据库 `listings_approved_truth_chk` 仍是上架硬门槛（凭证类型/编号/价格有效期缺一不可），审核页在点「通过」前会先报缺哪几项，不再甩英文约束名。
- 发布页补「机构名称 / 经纪人（选填）」，机构身份填了才算完成机构公示项。价格有效期默认「长期有效」。
- 审核页凭证由 key 翻成中文（`entrust → 业主书面委托`），此前直接显示英文 key。

验证：`npm test` 全绿、doctor **79 passed / 0 failed**（新增「真实性必载事项可填可不填」断言组：下拉 key/name、字段名对齐、缺项不拦、脏值清洗、审核页中文，并用真实 `scanListing` 跑「填齐必过 / 全空必缺」）；用页面里真实的 `fillSelect` + `fillEvidenceSelect` 在 node 里渲染，6 个中文选项 + 「暂不填写」，价格有效期默认「长期有效」。发布页徽标 `v13 · 1127`。

### 2026-11-27 补丁：下架房源不进待核验

用户反馈：在「我的房源」点「下架」后，去「待核验」找不到这套房；管理员后台「房源核验 → 待核验」也没有。

**根因**：下架只写了 `status='offline'`，`audit_status` 仍是 `approved`；两端待核验列表都按 `audit_status='pending'` 查，自然查不到。实测库里 id 13 / 22 两套下的房源都是 `approved+offline`（不是查询缓存、不是 RLS）。

**改法**
- 新增脚本 15 `server/db/2026-11-27-offline-back-to-audit.sql`（**已生产执行**）：`listings_offline_to_pending()` + `trg_listings_offline_review`，任何角色操作 `published → offline` 都回 `pending` 并清空 `audited_by/audited_at`，备注写「已下架，重新上架需核验」；已 pending/rejected 的不覆盖，管理员点「通过并上架」（同一条 UPDATE 写 approved + published）也不会被打回。
- 存量迁移用 DO + `SET LOCAL session_replication_role` 单事务绕过 `trg_listings_integrity_upd`（否则非管理员提交的 `audit_note` 会被复原成旧的「管理员核验通过」）。
- H5「我的房源」：筛选项统一叫「待核验」，下架成功提示改为「已回到待核验，重新上架需管理员核验通过」，待核验卡片显示 `audit_note`；徽标 `v2 · 1127`。
- H5 后台「房源核验」：卡片同时显示「在架/已下架 + 审核态 + 原因」，徽标 `v2 · 1127`。

验证：生产库状态分布由 `offline+approved=2` 变为 `offline+pending=2`，两条备注与审核留痕已更新；触发器链 4 个全在。doctor 新增「下架即回待核验」断言组。上架仍需管理员核验，安全闸门没放松。

### 2026-11-27 补丁：后台批量核验与上下架

用户要求在管理员后台「房源核验」里一次处理多套：批量通过并上架 / 批量驳回 / 批量下架 / 批量上架。

**实现**
- `h5/public/app.js` 新增 `batchUpdateListings(ids, body)`：不用 `in.()`（网关对多值支持不一致），逐条 PATCH、每批 6 条并发；单条失败收集进 `failed`，不中断其余。
- `h5/public/audit.html` 每条房源加勾选框 + 「全选本页」工具条（徽标升 `v3 · 1127`），四种批量动作都先按当前状态筛掉不合条件行，再汇总「成功 / 跳过 / 失败」。
- 批量通过前用 `truthLacks()` 按数据库 `listings_approved_truth_chk` 同口径预检：真实性承诺、凭证类型、**凭证编号或凭证图片**、价格有效期、发布者身份。旧逻辑只查编号，会误拦「只传凭证图片」的房源，单条通过按钮也一并修正。
- 批量上架只接受 `approved + offline`；下架仍然由触发器回 `pending`，所以批量下架后房源会进入待核验队列，不会被偷偷直接重新上架。

验证：doctor 新增「后台支持批量核验与上下架」断言组（批量接口不用 `in.()`、失败隔离、四个按钮、勾选/全选、预检口径、徽标）；两页内联脚本与 app.js 语法检查通过。`DEVICE-TEST.md` 补 39–41 三条真机用例。

### 2026-11-28 补丁：账号停用/启用搬到 H5（脚本 16）

用户反馈两件事：① 之前停用过 `13320299296`，想恢复成普通用户继续看房发布；② 以后要在 H5 上自己启停别人账号。截图里发布页报的是 `Could not find the function public.can_publish in the schema cache`。

**根因（两层）**
- **看不见人**：后台「团队与邀请码 → 成员」查的是 `public.profiles`，而普通手机号用户从登录到发布都不会写 `profiles`（只有扫码/领码/认领才写）。没有档案 = 列表里没有 = 想改也没入口。库里当时只有 2 行 profile（owner + 一个 wx 账号）。
- **报错误读**：`can_publish` 函数本身在库里、权限也齐（`anon`/`authenticated` 都有 EXECUTE），是网关 PostgREST 的 schema 缓存丢了它，返回 P202 类错误，被前端一律当成「账号被停用」。

**实现**
- `server/db/2026-11-28-account-admin.sql`（脚本 16，已在生产执行）：
  - `admin_list_accounts(p_query)`：`profiles` **FULL OUTER JOIN** `auth.users`，以登录账号为主表；过滤掉既没手机号也没档案的内部行（库里 7 行 → 4 个真实账号）；返回 uid/姓名/手机号/角色/状态/发布房源数/最近登录。
  - `set_user_status` / `set_user_role`：档案不存在时**先补建**一条 `consumer` 档案（带手机号）再改，不再抛「成员不存在」。
  - 保护：不能停用自己、不能停用/改主管理员角色。
  - `can_publish()` 补一句：`auth.uid()='anon'`（网关匿名身份）一律 false。之前匿名调这个 RPC 返回 `true`，虽然写库被 RLS 挡住，但语义不对。
- `h5/public/users.html`（新页，徽标 `ACCOUNTS · v1 · 1128`）：手机号/昵称搜索、账号列表、「停用/启用」「改角色」；只有 owner 能进，城市管理员进来会看到权限说明。入口挂在「我的 → 管理」和「管理后台」。
- `h5/public/app.js`：`adminAccounts` / `setAccountStatus` / `setAccountRole` 三个接口；`canPublish()` 遇到 `schema cache / PGRST202` 时**退回读自己的档案**判断，不再把英文报错当「不能发布」；`canPublish()` 被拒时补一句人话（「该账号已被主管理员停用，启用后才能发布」）；`me()` 里停用账号不再算管理员。

**生产验证**：`13320299296`（uid `2126461389567426560`）补档案为 `consumer + active` 后 `can_publish()=true`；对 `13167921819` 走了一遍「停用→启用」，档案自动补建且手机号正确；`set_user_status(owner)` 报「不能停用自己」；匿名调 `can_publish()` 由 `true` 变 `false`。doctor 新增「账号可停用/启用且普通用户不再漏出列表」断言组，**82 passed / 0 failed**；`npm test` 全绿，SQL 台账 8 passed。

### 2026-11-28 补丁：首页与发布页底部加客服电话

找房首页和发布页底部各加一行「有任何问题请联系管理员 18983760028」，号码可点直接拨号。

- `h5/public/index.html`：接在两条 `.footer-note` 免责小字下方。
- `h5/public/publish.html`：放在 `#form` **外面**，所以账号被准入拦住、只看到「当前账号不能发布」时也能看到这条；徽标升到 `v14 · 1128`。
- `h5/public/app.css`：`.contact-note` 比免责小字略大（12.5px）、号码蓝色加粗，点按有反馈。
- 号码只有一个来源：`h5/public/hd-config.js` 的 `adminPhone`。两页只是把号码渲染进 `#adminPhoneLink`，改号只改这一处（与小程序 `public-config.js` 的 `adminPhone` 同一个号）。

验证：doctor 新增「首页与发布页底部有客服电话」断言（检查文案、`id="adminPhoneLink"`、`tel:` 可拨号、号码与 `adminPhone` 一致），**83 passed / 0 failed**；两页内联脚本语法检查通过。

已按新规则自动发布（2026-11-28）：线上 `index.html` 200 且含 `contact-note`；`publish.html` 200，徽标 `v14 · 1128`，含客服电话小字；已跑 `npm run card:fix`。

### 未完成（下次接着做）

1. **真机验证手机号登录 + 一键认领主管理员**——在微信里打开已发布 H5，「我的」页用 189****0028 登录后应自动显示「主管理员」；若报「当前登录账号没有手机号」，说明 `auth.uid()` 与 `auth.users.sub` 对不上，需要补查 `auth.identities`。
2. **分佣结算**——涉及资质与资金合规，当前只记贡献值与积分，钱走线下或持牌渠道。
3. **小程序码 / 海报**——生成时把 `share_code` 写进 `scene`，让线下扫码也能归因（H5 用链接 + 邀请码手动绑定）。
4. ~~`server/video` 未部署~~ ✅ 已发布，H5 同端口挂载；当前链接 `https://baokuan-copy-gen-92802.app.workbuddy.host/?sharecode=HTOVFOI4DE`（2026-12-06 换域名换码；旧域名 `baokuan-copy-gen` 是旧应用旧内容，旧码 4S6T5XB2KS / 6JZSMX4VQU 均失效）。
5. ~~`bootstrap_codes.code` 明文列清理~~ ✅ 2026-11-25 已完成（脚本 2 Part 6）：明文归零、`REDACTED-` 占位、列级 SELECT 已撤销。
6. **站名/地名只覆盖部分城市**：`data/places.js` 重庆做到区级，其他城市只有常用片区；补词表时只改这一个文件，H5 重新 `npm run build:h5` 即可。
7. **H5 站名筛选是文本匹配**：房源表没有站点字段，选「观音桥」只命中标题/小区名/描述里写了观音桥的房源。距离排序用的是房源 `lat/lng`，**房源没标位置就算不出来**，这类会排最后并计数提示。
8. **片区（地名）多数没有坐标**：OSM 对「解放碑 / 北滨路 / 学府大道」收录差，缺坐标时退回按时间排、不显示距离。补坐标只需重跑 `node scripts/fetch-geo.cjs --write`（会沿用 `data/geo-cache.json` 已有结果，不重复打人家服务器）。
9. ~~重庆有 5 个站名 OSM 查不到坐标~~ ✅ 2026-11-27 已补齐：307 个轨道站全部有坐标（含补查的杨公桥、重庆西站、重庆东站）。
10. **片区地名仍多数没有坐标**：只有「选站」才按距离排，选地名不排序（片区是面不是点）。要给片区也排距离，得先把片区做成坐标点，属于数据工程，不在本轮范围。

## 5. 每次改动后的存档节奏（默认执行，不用再交代）

```
改完 → npm test && node scripts/doctor.cjs → git push → 发布 H5 → npm run card:fix → npm run archive → 覆盖资料库同一节点
```

**2026-11-28 起：改完自动发布 H5，不再逐次询问**（与自动存档同级）。发布目标是同一个应用（`h5` 目录），链接恒定不变，不会新建 app；用户明确说过「每次改动完自动发布不需要再次询问」。

| 项 | 约定 |
|---|---|
| 触发时机 | 每次代码 / 文档改动推完 Gitee 之后；同一天改多次就覆盖同一个条目，不新建 |
| H5 发布 | 改完即发布，不用再问；发布后**必须**跑 `npm run card:fix`（否则应用卡指回 `h5/` 子目录）；核对线上徽标再收工 |
| 打包命令 | `npm run archive`（生成 `_archives/hedong-src-<日期>-<短提交号>.zip`，已排除 `node_modules`、日志、旧 zip，包含 `.git` 与 `.workbuddy/memory`） |
| 覆盖目标 | 资料库节点 `pJrYPSafR4RCHtDAO55rBD`（链接恒定：https://www.workbuddy.cn/space/d/pJrYPSafR4RCHtDAO55rBD ） |
| 命名 | `荷包找房小程序-源码存档-<日期>-<短提交号>.zip`，标题跟着提交号走，一眼能看出这份快照对应哪版代码 |
| 旧版本 | 资料库保留历史版本；本地 `_archives/` 只是副本，可随时删 |
| 失败处理 | 上传失败不阻塞开发：zip 已在本地产出，网络恢复后补传即可 |

> 这样云端永远只多版本、不堆条目：一个链接看最新快照，历史版本可回溯。
