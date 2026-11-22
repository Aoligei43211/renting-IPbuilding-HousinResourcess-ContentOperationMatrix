# 文案转短视频产线服务

把小程序里已经生成的合规文案，转成短视频方案/素材。零第三方依赖，Node >= 18。

## 能做什么（四种方式，一个菜单）

| 方式 | type | 零成本档产出 | 付费档产出 |
|---|---|---|---|
| 分镜脚本 | `script` | 分镜 JSON（画面/口播/字幕/时长/运镜）+ SRT 字幕 | 同左（无需付费） |
| 短视频封面 | `cover` | 竖版 9:16 SVG 封面（中文、标题、卖点、AI 标识），浏览器可打开导出 PNG | 可接文生图（预留） |
| 单人口播 | `talking` | 动态字幕分镜预览 HTML + 剪映导入清单 + SRT | 照片/形象 + 音频 → 口型匹配 mp4 |
| 多角色剧情 | `drama` | 多角色分镜分配 + 情景演绎预览 + 剪映清单 | 逐镜头生成（需按官方接口拼接） |

**必须说清楚**：本机没有 ffmpeg，零成本档**不直接产出 mp4**。它产出的是可直接使用的 SVG 封面、会动的 HTML 分镜预览、SRT 字幕和剪映导入清单——你拿房源实拍照片按清单在剪映里导入即可合成 mp4（约几分钟一条）。想让服务直出 mp4，必须开付费档（TokenHub）。

## 三种形象来源（统一参数 `avatarSource`）

- `public` 平台公模：无肖像风险，默认。
- `photo` 真人照片驱动：**必须**传 `auth.portraitConsent=true`，服务端留痕。
- `clone` 形象 + 声音复刻：**必须**传 `portraitConsent` 和 `voiceConsent` 都为 true。

未勾选授权时，talking/drama 任务直接拒绝，不生成。

## 合规红线（写死，不是提示词）

1. 所有文案先过 `utils/compliance.js` 的房产后置层；命中硬红线（学区/升值/零首付/站外导流等）直接 `status=blocked`，不产出任何视频素材。
2. 每个产物都注入 **AI 生成显式标识**（`AI生成 · 内容仅供房源信息参考`）；剧情类额外注入 `情景演绎 · 人物与对话为AI合成`。
3. 产物 JSON 带隐式标识元数据：`generatedBy/label/sceneLabel/createdAt/vertical`。
4. 依据《人工智能生成合成内容标识办法》（2025-09-01 施行）：视频起始画面与周边必须有显著 AI 标识，文件元数据要有隐式标识，禁止删除篡改。发布到平台时仍需主动声明。
5. 不得冒用真人形象/声音：photo/clone 需书面授权；公模也不可用他人肖像特征。

## 启动

```bash
cd server/video
node server.js          # 默认端口 8795，零成本档
node selftest.js        # 自测
```

环境变量（都可选，默认零成本 + dry-run）：

| 变量 | 作用 | 默认 |
|---|---|---|
| `VIDEO_PORT` | 端口 | 8795 |
| `VIDEO_PROVIDER` | `free` / `tokenhub` | `free` |
| `VIDEO_DRY_RUN` | 付费档是否空跑 | `true` |
| `TOKENHUB_ENDPOINT` | 腾讯云 TokenHub 端点 | 空 |
| `TOKENHUB_SECRET_ID` / `TOKENHUB_SECRET_KEY` | 腾讯云密钥 | 空 |
| `TOKENHUB_MODEL` | 模型 id | `yt-video-humanactor` |
| `VIDEO_MAX_SHOTS` / `VIDEO_MAX_DURATION` | 单任务镜头数/时长护栏 | 12 / 90 |

## 开启付费档（直出 mp4）

1. 腾讯云控制台开通 TokenHub / 混元生视频，领取免费积分包。
2. 拿到 endpoint、SecretId、SecretKey，填到环境变量，`VIDEO_PROVIDER=tokenhub`、`VIDEO_DRY_RUN=false`。
3. 按你账号的控制台参数，核对 `tokenhub.js` 里的 `action`、版本、region 与签名（当前是 TC3-HMAC-SHA256 标准实现 + 接口骨架）。
4. 成本参考（2026-11 官方公开价）：人像驱动 720p 约 **1 积分/秒（约 1.2 元/秒）**，30 秒约 36 元；失败不计费。以控制台实际结算为准。
5. 无凭证或 `dryRun=true` 时，付费档只返回调用规格与成本说明，**绝不联网**。

## HTTP API

- `GET /health` — 健康状态、当前 provider、合规模块是否加载
- `GET /types` — 生成方式 / 形象来源菜单、AI 标识文案
- `POST /job` — 提交任务，body：`{ type, text, vertical, avatarSource?, auth?, roles?, audioUrl? }`
- `GET /job/:id` — 查询任务与产物
- `GET /out/<jobId>/<file>` — 读取产物（cover.svg / reel.html / subtitle.srt / result.json）

返回示例：

```json
{ "id": "m1x...", "status": "done", "result": { "...": "..." },
  "artifacts": { "cover": ".../out/m1x/cover.svg", "srt": ".../subtitle.srt" } }
```

`status`：`running` / `done` / `blocked`（合规拦截）/ `failed`。

## 小程序端配置

在 `video-service.config.js` 填 `baseUrl`：

- 本地调试：局域网 IP，如 `http://192.168.1.10:8795`（需手机同网段，且开发者工具关闭域名校验）。
- 正式部署：HTTPS 域名，并在小程序后台把它加入 **request 合法域名** 和 **web-view 业务域名**（预览页用 web-view 显示 SVG/HTML）。

入口：管理后台 → 文案转短视频。

## 已知边界

- 零成本档是需要一步剪映合成的"半自动"，不是一键成片；这是没有 ffmpeg + 不想付费时的现实最优解。
- web-view 显示本地 HTTP 地址在真机会被拦截，正式使用必须 HTTPS + 业务域名。
- TokenHub 适配器是接口骨架，action/版本需按你账号控制台核对后才能实发。
- 多角色跨镜头一致性依赖固定参考图，当前主流模型仍可能换脸，需人工抽检。
