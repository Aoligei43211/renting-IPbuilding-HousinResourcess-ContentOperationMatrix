# 上线测试路径（从零到可对外）

> 目标：用**可复现的命令 + 明确的通过标准**，把"本地能跑"推进到"真机可用、平台可回调、云端权限生效"。
> 每一关都有"做什么 / 命令 / 通过标准"，任一项不通过就不要进下一关。
>
> 预计耗时：第 0–2 关 30 分钟；第 3 关 40 分钟（含云端 SQL）；第 4 关 1.5 小时（真机）；第 5 关按平台资质。

---

## 第 0 关 · 环境与代码

**做什么**：确认本机 Node、仓库、依赖到位。

```bash
node --version            # 期望 v18 及以上
git -C . log --oneline -1 # 确认是最新提交
npm install               # 只有一个云 SDK 依赖；纯服务端联调可跳过
```

**通过标准**

- `node --version` ≥ 18（低于 18 直接停，`fetch`/`closeIdleConnections` 等 API 不可用）。
- `git status` 干净，或你清楚自己在改什么。

---

## 第 1 关 · 静态校验（不联网、不发消息）

**做什么**：一条命令跑完四套自测、SQL 台账、文档一致性。

```bash
npm test
```

**通过标准**

| 项 | 期望输出 |
|---|---|
| 抖音自测 | `PASS=48  FAIL=0` |
| 多平台自测 | `PASS=30  FAIL=0` |
| 视频自测 | `PASS=71  FAIL=0` |
| 运维自测 | `PASS=26  FAIL=0` |
| SQL 台账 | `8 passed, 0 failed` |
| 文档一致性 | `0 failed`，且自测数字与 README 完全一致 |

再做一次配置预检（会检查端到端最容易踩的坑：端口占用、页面缺文件、WXML 绑定了不存在的方法、`.env` 占位值）：

```bash
npm run doctor          # 人读
npm run doctor:strict   # 上线前：WARN 也算失败
```

**通过标准**：`doctor` 无 `FAIL`；`--strict` 下无 `WARN`（`.env` 未配置这类会在配好凭证后消失）。

---

## 第 2 关 · 本机三服务联调（dry-run，不碰真实平台）

### 2.1 准备 `.env`

```bash
cd server/douyin && cp .env.example .env && cd ../..
cd server/social && cp .env.example .env && cd ../..
cd server/video  && cp .env.example .env && cd ../..
```

本地联调只需要确认这几个开关（其余留空即可）：

```ini
# server/douyin/.env
DOUYIN_DRY_RUN=true
DOUYIN_VERIFY_STRICT=false     # 仅本地：允许不带签名构造回调
DOUYIN_VERTICAL=rental

# server/social/.env —— 小红书半自动最容易验证
XIAOHONGSHU_DRY_RUN=true
XIAOHONGSHU_VERIFY_STRICT=false

# server/video/.env
VIDEO_DRY_RUN=true
VIDEO_PROVIDER=free
VIDEO_MAX_YUAN=1
```

### 2.2 一键启动 + 健康巡检

```bash
npm run dev          # 同时起 8787 / 8790 / 8795，自动等到 /healthz 通过
# 另开一个终端：
npm run health       # 探 /readyz，输出 3/3 健康
```

**通过标准**

- `npm run dev` 打印三行 `READY`，最后一行 `全部就绪`。
- `npm run health` 输出 `healthcheck: 3/3 健康`。
- `curl http://127.0.0.1:8787/metrics` 能看到 `hedong_uptime_seconds`。
- `Ctrl+C` 后打印 `全部服务已停止`，无残留进程（`netstat -ano | findstr 8787` 为空）。

### 2.3 抖音被动回复（dry-run）

```bash
curl -s -X POST http://127.0.0.1:8787/webhook/douyin \
  -H "Content-Type: application/json" \
  -d '{"event":"im_message","content":{"msg_type":"text","text":"国贸附近两居多少钱，预算八千","server_message_id":"m-1001","conversation_short_id":"c-1001","from_user_id":"u-1"}}'
```

**通过标准**

- 返回 `{"errcode":0}`。
- `server/douyin/data/replies.jsonl` 新增一行，`dryRun:true`，`reply` 含真实房源信息与合规尾板。
- 同一条 `server_message_id` 再 POST 一次：日志出现 `DUPLICATE`，`replies.jsonl` **不再新增**（幂等）。
- `curl http://127.0.0.1:8787/stats` 能看到该会话已回复 1 条。

### 2.4 小红书半自动（只出话术，不发私信）

```bash
curl -s -X POST http://127.0.0.1:8790/webhook/xiaohongshu \
  -H "Content-Type: application/json" \
  -d '{"text":"在国贸租个两居，预算八千，什么时候能看房","sessionId":"hs-test-1"}'
curl -s http://127.0.0.1:8790/outbox
```

**通过标准**

- `/outbox` 返回 `autoSend:false`，`items` 里有刚生成的话术。
- `server/social/data/xiaohongshu/outbox.jsonl` 有记录，`note` 明确写"需人工发送"。
- 日志中**没有**任何对外发送请求（半自动是设计终点，不是缺陷）。

### 2.5 视频产线与成本护栏

```bash
# 报价（预览=实付，同一套分镜器算时长）
curl -s -X POST http://127.0.0.1:8795/quote \
  -H "Content-Type: application/json" \
  -d '{"type":"talking","vertical":"rental","text":"国贸地铁口两居，步行五分钟，随时看房。"}'

# 零成本分镜 + 字幕
curl -s -X POST http://127.0.0.1:8795/job \
  -H "Content-Type: application/json" \
  -d '{"type":"script","vertical":"rental","text":"国贸地铁口两居，步行五分钟，随时看房。"}'

# 封面（注意：封面也要传 text，合规闸门扫的是正文，title/subtitle 只是排版用）
curl -s -X POST http://127.0.0.1:8795/job \
  -H "Content-Type: application/json" \
  -d '{"type":"cover","vertical":"rental","text":"国贸地铁口两居，步行五分钟。","title":"国贸两居","subtitle":"地铁口 5 分钟"}'
```

**通过标准**

- `/quote` 返回 `quote.total` 与 `guard.ok`，`talking` 档默认在 1 元护栏内。
- `/job` 的 `script` 返回 `artifacts.srt`；`cover` 返回 `artifacts.cover`（SVG）。
- 产物能用浏览器打开且**含 AI 标识**（`AI生成 · 内容仅供房源信息参考`）。
- 故意提交违规文案（如"学区房 guaranteed 落户"）：返回 `status:"blocked"`，**不产出任何文件**。
- 故意把 `type` 改成 `constructor`：返回参数错误，而不是免费报价（原型链防护）。

---

## 第 3 关 · 云端数据库（✅ 2026-11-22 已在生产执行完毕）

> 云端 = **WorkBuddy 云服务**（托管 PostgreSQL），不是微信云开发 / 腾讯云 TCB / 自建 Supabase。
> 应用 `wbapp_9gvSFicXUHFoHLcXrdbcBY`，端点 `https://mp-api.app.workbuddy.host`。
> 执行记录与验证输出见 [`server/db/README.md`](../server/db/README.md)。

### 3.1 落实情况（换环境时才需要重放）

| 对象 | 数量 | 结果 |
|---|:--:|---|
| `listings` 新增列 | 12（含补的 `disclosure`） | ✅ |
| `leads` / `inquiries` 新增列 | 3（`contact_route` ×2、`owner_code`） | ✅ |
| 约束 / 索引 | 7 / 4 | ✅ |
| 触发器 | 2（INSERT / UPDATE 兜底） | ✅ |
| 函数 | 5 个 `lst_*` + `bootstrap_code_hash` + `find_bootstrap_code` + `sync_hash` | ✅ |
| `listings` RLS 策略 | 旧策略清空后重建 6 条 | ✅ |
| 公开视图 `listings_public` | 40 列，敏感列 0 | ✅ |
| 激活码哈希覆盖 | 1/1，碰撞 0 | ✅ |
| 商业化预留（脚本 3） | 三张空表 + 4 占位列；0 policy、0 权限、敏感列 0 | ⏸ 待执行，不影响主流程 |

> ⚠️ 重放时注意：云端 SQL 通道是 prepared statement，**一次只能提交一条语句**，
> 需按脚本 Part 拆开逐条执行（报 `DATABASE_42601` 就是合成多条了）。
>
> 脚本 3 是商业化**纯结构预留**，不与前两个脚本同批执行也可以：它不开放任何写入、
> 不增加任何敏感列，执行前后主流程行为一致。建议在第 4 关真机通过后再执行，
> 执行后按脚本 Part 6 验证「三张表 0 policy / 权限 0 / 敏感列不存在 / 表为空」。

### 3.2 越权用例（7 条已用 SQL 模拟身份全部验证通过）

验证方式：用 `set_config('request.jwt.claims', '{"sub":"<uid>"}')` 模拟真实登录态，
在 `DO` 块里做断言，失败即 `RAISE EXCEPTION`。

| 用例 | 实测结果 |
|---|---|
| 客户端把 `owner_id` 改成别人 uid 插入房源 | ✅ 被覆盖为 `auth.uid()` |
| 插入时直接带 `status='published'`、`audit_status='approved'` | ✅ 被打回 `offline` + `pending`，审核留痕清空 |
| 插入时带 `show_phone=true` | ✅ 恒被置 `false` |
| 房东自己 `update audit_status='approved'` | ✅ 被撤销回 `pending`，`audited_by` / `audit_note` 不可写 |
| `status='published'` 但未核验，能否在公开视图看到 | ✅ 查不到（双门槛 AND，`status` 形同虚设是设计如此） |
| 改价后是否仍公开 | ✅ 自动回退 `pending` + 备注「内容变更，待重新核验」+ 立即下架 |
| 缺凭证 / 未承诺 / 缺身份 三种提交 | ✅ 三种全部 `23514` 拒绝 |
| 房源丢了凭证后，管理员能否审核通过 | ✅ 被 `listings_approved_truth_chk` 拦下 |
| 管理员正常审核 | ✅ `audited_by` 写服务端 uid、`audited_at` 写 `now()` |
| 公开视图取 `building` 列 | ✅ `42703 column does not exist` |
| 激活码：正常激活 / 重复使用 / 无效码 / 未登录 | ✅ 成功 / 已使用 / 无效 / 请先登录 |

### 3.3 旧数据补核验 —— **不适用**

执行时 `listings` / `profiles` / `leads` 均为 **0 行**，是空库，不存在历史房源。
若将来换到有数据的库，才需要按脚本 Part 5 的模板批量补，或在「管理员后台 → 真实性核验」逐条过。

### 3.4 真机仍需自测的两条（AI 无法代劳）

1. **微信登录一键绑定主管理员**（脚本 6 后，无需激活码）：用你指定的微信号登录 →
   「管理员入口」→ 点「用当前微信一键绑定主管理员」；换另一个微信号进入应
   **看不到绑定按钮**（全局唯一不可逆）。更换主管理员只能由现任 owner 在「团队与权限」转让。
   旧激活码通道已废弃作废，无需再执行 bootstrap-code-hash.sql Part 6。
2. **抓包确认公开接口无敏感列**：请求房源列表，断言响应里没有
   `building` / `business_phone` / `evidence_no` / `audited_by`。

**通过标准**：1 能激活且二次被拒；2 响应体里搜不到上述字段名。

---

## 第 4 关 · 小程序真机（开发者工具 → 真机）

### 4.1 配置（详细步骤见 **[`DEVICE-TEST.md`](./DEVICE-TEST.md)**）

**先跑 `npm run doctor`**。如果出现下面这条，后面所有步骤都会失败，必须先解决：

```
WARN project.config.json appid 仍是游客号
```

后台配置（个人主体实测口径，2026-11-23 已全过；逐步见 DEVICE-TEST.md §1）：

| # | 配置 | 值 / 状态 |
|:--:|---|---|
| 1 | `project.config.json` 的 `appid` | 已注册小程序的 AppID（**不能是 `touristappid`**）✅ |
| 2 | request 合法域名 | `https://mp-api.app.workbuddy.host` + 视频服务 HTTPS 域名 ✅ |
| 3 | 插件管理添加 | ⏭ 个人主体跳过：WechatSI 不支持个人主体，已从 `app.json` 移除，语音降级为文字输入 |
| 4 | 接口设置开通 | ⏭ 个人主体跳过：定位接口无权限，已走路 B 改为手动选城市（见下"提审安全"） |
| 5 | 用户隐私保护指引 | 选中的照片或视频、麦克风、剪切板、位置信息（选点无权限自动降级）、用户填写的信息（留资电话）；无第三方插件。详见 DEVICE-TEST §1.5 ✅ |
| 6 | 业务域名（可选） | 仅视频预览 `web-view` 需要，没有会自动降级为复制链接 |

> **提审安全（个人主体）**：`app.json` 已移除 `requiredPrivateInfos` 与 `permission.scope.userLocation`，地图改手动选城市、发布页选点失败时用城市中心点降级——否则声明了未开通的定位接口会被代码审核拦截。此改动已于 2026-11-23 完成并全量测试通过。

另外两项本地配置：

- `public-config.js`：`endpoint` / `publishableKey` / `workBuddyOAuthClientId` 由应用卡生成，确认未过期。
- `video-service.config.js`：真机不能用 `127.0.0.1`；有 HTTPS 域名填域名，仅局域网填 `http://192.168.x.x:8795`（后者 `web-view` 预览不可用，属预期）。

### 4.2 四类账号矩阵（每个都要真机跑）

| 账号 | 怎么来 | 必测 |
|---|---|---|
| 主管理员 | 微信一键绑定 `claim_owner_by_login`（后台 `v2 · 1124`） | 后台统计、核验队列、权限设置、城市管理、工作台可见；另号不可再绑定 |
| 城市管理员 | 邀请码 + `set_user_role` | 只看本城、可核验本城、可受理个人房东咨询 |
| 房东/经纪人 | 邀请码 | 发布（身份+凭证+承诺）、上下架、改价、只能操作本人房源 |
| 客户 | 普通微信登录 | 必须先说需求 → 地图 → 详情 → 留资；看不到楼栋/电话；无工作台入口 |

### 4.3 端到端用例（按顺序做，每步都有断言）

| # | 操作 | 通过标准 |
|:--:|---|---|
| 1 | 客户打开首页，直接点"地图找房" | 被拦截并提示先描述需求，**进不去**地图 |
| 2 | 在首页"一句话，找到你需要的房子"下方大输入框输入"国贸 两居 预算八千 随时看房"，停手约 1 秒 | 无发送按钮，AI 自动识别；结果以完整文字列出；自动追问补齐缺失项；点"确认并找房"跳地图，只显示匹配房源 |
| 3 | 地图卡片 | 显示封面缩略图、有视频标记、发布者身份、**小区级地址**（无楼栋号） |
| 4 | 点"AI 助手 · 重说需求" | 回到首页清空输入，重新写需求后地图结果随之变化 |
| 5 | 进房源详情 | 无楼栋号、无电话、无凭证编号、无拨号按钮 |
| 6 | 点"联系看房"（机构房源） | 提示联系推送者本人；留资落库且 `route` 指向该机构 |
| 7 | 点"联系看房"（个人房东房源） | 提示由城市/主管理员受理；`route` 为 `ADMIN::<城市>` |
| 8 | 提交留资（必填缺失） | 被拦，提示具体缺哪项 |
| 9 | 房东发布房源，少填凭证 | 提交被拦；补齐后状态为"待核验" |
| 10 | 房东在"我的房源"改价 | 改价成功但状态回退"待核验"，地图上消失 |
| 11 | 城市管理员核验通过 | 房源重新出现在地图/列表 |
| 12 | 房东直接输 `pages/studio/studio` / `pages/video/video` | 被 `navigateBack` 拦回，**看不到工作台** |
| 13 | 主管理员进工作台 | 可生成四平台文案、可进视频工作台、可看到报价 |
| 14 | 换另一个微信号登录，看是否还能一键绑定主管理员 | 不再显示绑定按钮；强行调 RPC 提示「主管理员已绑定」（席位全局唯一，换人须现任 owner 转让） |

**通过标准**：14 条全过。逐条填写结果的记录表见 [`DEVICE-TEST.md`](./DEVICE-TEST.md) §4。

### 4.3.1 隐私抓包（红线，必须单独做）

客户账号加载地图与详情页时，在 Network 里搜 `listings` 的响应正文，下面 6 个字段名**必须全部搜不到**：

`building` / `business_phone` / `show_phone` / `evidence_no` / `audited_by` / `owner_name`

同时确认响应里**有** `publisher_type`、`publisher_kind`、`audit_status` 与小区级地址字段。
云端 `listings_public` 视图已验证是 40 列且无敏感列，这一条验的是**前端有没有绕过视图直接查表**。

### 4.4 真机专项（开发者工具测不出来）

- [ ] `wx.login` 静默登录成功（换微信号复测一次）
- [ ] 拒绝定位授权后，地图仍可用（降级到城市中心，不白屏）
- [ ] 语音输入：授权 `WechatSI` 后能识别；未授权时提示改文字，不报错
- [ ] 视频预览页 `web-view` 能打开（HTTPS 业务域名配好）
- [ ] 弱网（开发者工具"网络节流 3G"）下留资不重复提交
- [ ] 分享卡片进入详情页（带归因码）后留资，线索库里归因码正确

---

## 第 5 关 · 平台联调（有资质才做，没资质保持 dry-run）

> 三个平台的共同前提：**只回复用户主动发来的私信**。任何"主动发第一条"都不做，也不该做。

### 5.1 抖音（唯一已具备完整自动回复代码的）

1. 用内网穿透把 `POST /webhook/douyin` 暴露成 HTTPS（平台只回调 HTTPS）。
2. `.env` 填 `DOUYIN_APP_ID` / `DOUYIN_APP_SECRET` / `DOUYIN_WEBHOOK_TOKEN` / `DOUYIN_ENCODING_AES_KEY`。
3. 先保持 `DOUYIN_DRY_RUN=true`、`DOUYIN_VERIFY_STRICT=true`，用真实账号发一条私信：
   - 日志出现 `ACCEPTED` + `REPLY`，`sent:false`、`dryRun:true` → 验签与解析都对了；
   - 日志出现 `REJECT_SIGNATURE` → 签名口径不对，核对 `DOUYIN_SIGN_MODE`；
   - 日志出现 `PARSE_FAILED` → AES key 或事件结构不对（不会静默吞消息）。
4. 确认无误后改 `DOUYIN_DRY_RUN=false`，重启，用小号灰度 1 个会话。
5. 观察 24 小时：同一会话回复不超过 6 条；用户不发新消息则不追发。

**通过标准**：dry-run 阶段 `REPLY` 的话术与合规尾板正确；真实发送阶段用户确实收到且不重复。

### 5.2 视频号（微信客服）

需要：视频号小店 + 企业微信 + 微信客服 API 接管。没有资质就**停在 dry-run**，不要用第三方脚本绕。

**通过标准**：`/health` 中 `wechat-kf` 的 `dryRun` 与 `autoSend` 符合预期；真实回调能通过验签并在 48 小时窗口内回复。

### 5.3 快手

需要企业资质与电商客服参数；`buildSign()` 是占位，必须按官方文档补齐后再联调。

**通过标准**：签名用例通过；未配置资质时服务保持 dry-run 且不联网。

### 5.4 小红书

**没有公开私信 API，半自动是终点。** 联调只验证：话术质量、合规尾板、outbox 可读、人工发送后线索能归因。

---

## 第 6 关 · 上线与回滚

### 6.1 上线检查

- [ ] 三个服务用进程守护（PM2 / systemd / 容器）启动，`SIGTERM` 能优雅退出（日志有 `SHUTDOWN_DONE`）
- [ ] 外部拨测 `/healthz`（存活）与 `/readyz`（就绪），失败告警到人
- [ ] 日志落到 `server/logs/<service>-YYYY-MM-DD.jsonl`，确认**不含** token / 手机号明文
- [ ] 视频服务绑定非本机地址时 `VIDEO_API_TOKEN` 已设置（否则 `/readyz` 会报 `authConfigured` 失败）
- [ ] `VIDEO_MAX_YUAN` 与 `budget.js` 的 `PRICES` 与实际账单核对过
- [ ] 云端 SQL 脚本 1~6 已执行并留执行记录（`server/db/README.md`）
- [x] 主管理员改为微信登录一键绑定；激活码通道已废弃作废（脚本 6，见 `BOOTSTRAP-CODE.txt`）

### 6.2 回滚

| 场景 | 动作 |
|---|---|
| 自动回复话术异常 | `DOUYIN_DRY_RUN=true` 重启，立即停止真实发送（无需回滚代码） |
| 房源被误公开 | 数据库把该房源 `audit_status` 改回 `pending`；前端列表立即消失 |
| 视频付费档超支 | `VIDEO_PROVIDER=free` 重启；`VIDEO_MAX_YUAN=0` 可硬拦 |
| SQL 迁移出问题 | 按脚本头部注释回滚该 Part；哈希迁移可把 `where` 改回 `code = p_code` |
| 服务整体不可用 | `git revert` 到上一个 tag，重放 `npm test` + `npm run health` |

---

## 验收总表

| 关卡 | 通过标志 | 状态 |
|---|---|---|
| 0 环境 | Node ≥ 18，仓库最新 | ☑ |
| 1 静态 | `npm test` 全绿（48/30/67/26 + 路由 9 + SQL 8 + 文档 63） | ☑ 2026-11-24 |
| 2 本机 | 三服务健康，抖音 dry-run 出话术且幂等，视频出分镜/封面且拦截违规 | ☑ 2026-11-22 |
| 3 云端 | 两个 SQL 执行完，越权用例 11 项全部符合预期 | ☑ 2026-11-22 |
| 4 真机 | 后台配置 + 14 条端到端 + 抓包断言 + 6 条专项，逐条记录在 [`DEVICE-TEST.md`](./DEVICE-TEST.md) | ☑ 2026-11-23（用户真机验证全过；个人主体走路 B 提审拦截项已根治） |
| 5 平台 | 至少抖音 dry-run 验签通过；真实发送灰度 1 会话无重复 | ☐ |
| 6 上线 | 守护进程、拨测、日志脱敏、预算上限、回滚演练各一次 | ☐ |

---

## 失败对照表（先查这里，别急着改代码）

| 现象 | 最可能原因 | 处理 |
|---|---|---|
| 启动即 `EADDRINUSE` | 端口被占用（多半是上一次没退干净） | `npm run doctor` 看端口；`netstat -ano \| findstr 8787` 找 PID |
| `/readyz` 503 且 `configSafe` 失败 | `DRY_RUN=false` 但 `VERIFY_STRICT=false` | 真实发送必须开验签，这是故意拦的 |
| `/readyz` 503 且 `complianceLoaded` 失败 | 合规规则文件路径不对 | 检查 `VIDEO_COMPLIANCE_PATH`，视频服务 fail-closed 是设计 |
| 抖音回调一直 `REJECT_SIGNATURE` | `DOUYIN_SIGN_MODE` 与后台口径不一致 | 试 `body_hmac`；或核对 `timestamp+nonce+body` 顺序 |
| 抖音 `PARSE_FAILED` | AES key 长度/编码不对 | key 需 43 位 base64（自动补 `=`），解出 32 字节 |
| 用户收到两条一样的回复 | 多机部署且去重走本地文件 | 单机多进程可；多机需集中式去重（Roadmap） |
| 地图空白但数据库有房源 | 房源不是 `published + approved` | 走管理员核验；或补旧数据 |
| 详情页能看到电话 | 前端用了 `select('*')` | 必须走 `PUBLIC_COLUMNS` / 公开视图 |
| 视频封面中文溢出 | 文案过长 | 已按字数折行；仍溢出就把标题压到 12 字内 |
| 视频工作台 401 | `VIDEO_API_TOKEN` 与前端 `apiToken` 不一致 | 两边改成同一个值并重启 |
| 真机请求失败但工具正常 | 合法域名未配 / 用了 `127.0.0.1` | 配 request 域名；真机填局域网 IP 或 HTTPS |
| 语音没反应 | `WechatSI` 插件未授权 | 后台添加插件；未授权时走文字输入（预期降级） |
