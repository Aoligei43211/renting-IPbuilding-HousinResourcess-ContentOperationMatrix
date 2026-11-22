# 多平台私信被动回复服务（视频号 / 快手 / 小红书）

统一服务，零第三方依赖，Node ≥ 18。三个平台共用同一套内核：
**用户主动私信 → 意向打分 → 需求抽取 → 真实房源匹配 → 差异化话术 → 合规后置扫描 → 回复**。

## 不可逾越的边界（代码写死，配置打不开）

- 只做「用户先开口 → 系统回复」。**不主动给陌生人发第一条私信、不批量群发、不评论区截流**。
- 三个平台的窗口与条数按官方公开文档写死，配置只允许调小不允许调大。
- 所有回复强制过 `utils/compliance.js` 确定性扫描，命中硬红线换保守话术；导流/同行风险转人工。

## 三个平台的真实能力（2026-11 核对官方事实）

| 平台 | 官方能力 | 本服务做法 | 门槛 |
|---|---|---|---|
| **视频号** | 普通创作者号无私信自动回复接口；唯一官方路径是「视频号小店 + 企业微信接管微信客服」，有完整 API（`kf/send_msg`），用户开口后 48h 内最多回 5 条 | **真实自动回复**：验签 → XML/AES 解密 → 只取用户文本 → 官方接口回复 | 视频号小店 + 企业微信 + 微信客服 API 接管 |
| **快手** | 通用私信无公开 API；仅「电商客服」有发送消息接口（staging 域名占位 + 复杂 sign）；规范强制披露账号/对象、展示样式、支持随时关闭；社区规定禁重复骚扰 | **参数化客户端**：默认 dry-run，`KS_ENABLED=false` 一键关闭，未披露账号拒绝发送；生产域名与签名算法需按资质文档填 | 企业认证 + 快手电商资质 |
| **小红书** | 开放平台公开 API 只有电商类目，**无私信收发 API**；私信机器人走聚光企业专业号授权 + 第三方 SaaS 私有通道；普通号每天最多主动私信 5 位陌生人 | **半自动**：只打分 + 生成话术写入 `outbox.jsonl`，`autoSend=false` 写死，人工在专业号/聚光后台一对一复制发送 | 企业专业号 + 聚光（人工发送） |

> 这不是能力缺失，是合规设计。用第三方脚本绕过上述限制 = 封号 + 个保法/平台规则风险。

## 文件结构

```
server/social/
  config.js              平台能力矩阵 + 配置读取（前缀 WECHAT_KF_ / KUAISHOU_ / XIAOHONGSHU_）
  core.js                平台无关会话：窗口频控、话术指纹去重、需求记忆、转人工
  server.js              统一入口：/webhook/:platform、/health、/stats、/outbox
  selftest.js            30 项自测
  adapters/
    wechat-kf.js         视频号微信客服：msg_signature 验签、AES-256-CBC 解密、kf/send_msg 发送
    kuaishou.js          快手电商客服：披露校验、一键关闭、sign 占位、默认 dry-run
    xiaohongshu.js       小红书半自动：只入 outbox，不联网
  catalog.example.json   房源白名单示例（必须换成真实已核验房源）
  .env.example           配置模板
```

## 部署步骤

1. `cp .env.example .env`，按要开通的平台填凭证（见模板注释）。
2. 把 `catalog.example.json` 换成**真实已核验房源**（示例文件是占位，不能拿去发；字段没填的不会输出）。
3. 先自测：`node selftest.js`（应 30/30）。
4. 先 dry-run 跑几天：`WECHAT_KF_DRY_RUN=true node server.js`，回复写入 `data/<平台>/replies.jsonl` 供人工核对。
5. 确认无误后：
   - **视频号**：`WECHAT_KF_DRY_RUN=false`，回调 URL 配 `https://你的域名/webhook/wechat-kf`（必须 HTTPS）。
   - **快手**：按拿到的官方资质文档替换 `apiBase`（生产域名）与 `buildSign()`（签名算法），保留披露与一键关闭。
   - **小红书**：始终半自动；运营从 `GET /outbox` 取待发话术，人工复制发送。

## 接口

- `POST /webhook/wechat-kf` — 视频号微信客服回调（签名在 URL query：msg_signature/timestamp/nonce）
- `POST /webhook/kuaishou` — 快手电商客服回调
- `POST /webhook/xiaohongshu` — 小红书话术（运营粘贴 `{text, sessionId}`）
- `GET /health` — 各平台配置与窗口
- `GET /stats` — 各平台会话统计
- `GET /outbox` — 小红书待发队列（人工复制）

## 与抖音服务的关系

抖音服务在独立的 `server/douyin/`，已验证 48/48。本服务复用了它的需求抽取、房源匹配和回复引擎；对回复引擎做了一处**向后兼容**改动：模板选择新增可选 `seed`，不同用户即使说相同需求也从不同模板起始，不传 seed 时旧行为完全不变。两个服务可独立部署。

## 校验状态

- 多平台自测：30/30
- 真实 HTTP 端到端：9/9（验签、错误签名 403、Msg-Id 去重、小红书入队、平台隔离）
- 抖音自测（向后兼容）：48/48
- 全量 JS / JSON / WXML 事件绑定：通过
