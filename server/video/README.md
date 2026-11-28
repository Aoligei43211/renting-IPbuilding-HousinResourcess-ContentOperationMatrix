# 文案转短视频产线服务

把小程序里已经生成的合规文案，转成短视频方案/素材。零第三方依赖，Node >= 18。

## 能做什么（四种方式，一个菜单）

| 方式 | type | 零成本档产出 | 付费档产出 |
|---|---|---|---|
| 分镜脚本 | `script` | 分镜 JSON（画面/口播/字幕/时长/运镜）+ SRT 字幕 | 同左（无需付费） |
| 短视频封面 | `cover` | 竖版 9:16 SVG 封面（中文、标题、卖点、AI 标识），浏览器可打开导出 PNG | 可接文生图（预留） |
| 单人口播 | `talking` | 动态字幕分镜预览 HTML + 剪映导入清单 + SRT | 照片/形象 + 音频 → 口型匹配 mp4 |
| 多角色剧情 | `drama` | 多角色分镜分配 + 情景演绎预览 + 剪映清单 | 逐镜头生成（需按官方接口拼接） |

**必须说清楚**：本机没有 ffmpeg，零成本档**不直接产出 mp4**。它产出的是可直接使用的 SVG 封面、会动的 HTML 分镜预览、SRT 字幕和剪映导入清单——你拿房源实拍照片按清单在剪映里导入即可合成 mp4（约几分钟一条）。想让服务直出 mp4，必须开付费档。

## 成本：如何做到 1 元/条 1 分钟

先纠正概念：**视频不按 Token 计费，按秒/分钟/分辨率计费**。一条视频的成本 99% 在"画面生成"环节，文案（LLM token）和配音（TTS）加起来不到 0.15 元。所以降本的关键是选对生成范式，不是省 token。

| 档位 | provider | 画面方案 | 1 分钟成本 |
|---|---|---|---|
| 零成本骨架 | `free` | 动态字幕 + 剪映清单（不出 mp4） | **0 元** |
| 低成本口播 | `lowcost` | 腾讯云图片数字人（照片/公模 + 音频→口型） | **约 0.2 元**（+配音 0.13 = **0.33 元**） |
| 逐帧贵档 | `tokenhub` | 人像驱动/图生视频，逐帧渲染 | 约 72 元 |

**推荐混合路由**：口播走量用 `lowcost`（0.33 元/条，稳进 1 元）；剧情需要多角色真实动作，只能走逐帧贵档或零成本骨架人工合成——图片数字人只能做单人口型，做不了多角色剧情。`cover` / `script` 永远是 free，不受 provider 影响。

### 预算护栏（写死，已自测）

- `budget.js` 在**提交前**按秒算清成本：`GET /quote?seconds=60&type=talking` 可预览报价。
- `VIDEO_MAX_YUAN`（默认 1）：真实发送时超过上限直接 `status=blocked`；dry-run 时只告警便于调试。
- 计费口径：图片数字人不足 1 分钟按 1 分钟；逐帧档按实际秒。价格集中在 `budget.js` 的 `PRICES`，按控制台实际价改一处即可。
- 失败不计费 / 免费额度：腾讯云"先冻后结，失败全退"；形象克隆约 1 元/个、音色复刻约 1 元/个，**一次训练长期复用不再收费**，公模形象免费。

### 开启低成本口播档

1. 腾讯云控制台开通图片数字人/数智人服务（或按你账号实际支持口型驱动的服务），拿 endpoint、密钥、Action、Version。
2. 填入 `LOWCOST_*` 环境变量，`VIDEO_PROVIDER=lowcost`、`VIDEO_DRY_RUN=false`。
3. `lowcost.js` 复用 TC3-HMAC-SHA256 签名；**端点/Action/版本不预设假值**，留空则自动降级为零成本骨架并附成本预览，绝不联网。
4. 真实接口字段（Action/Version/形象ID/音频参数）需按控制台开通服务核对后调整——这是接口骨架，不是已验证的实发配置。

### 开通之后手机端会怎样

配置完 `VIDEO_PROVIDER=lowcost` + `VIDEO_DRY_RUN=false` 后，**H5 不需要改代码**：
`video.html` 会把任务结果里任何 `.mp4` 地址递归找出来，直接给播放器 + 「打开原始视频」。
所以开通后的体验是「手机上点『开始生成』→ 出数字人成片」。

与之互补的是**手机端自出片**（`h5/public/mobile-film.js`，零成本、不依赖云端）：
房源实拍片、分镜字幕卡都能在手机浏览器里当场录成 MP4。数字人只是「真人形象」这一档的升级，
不是能出片的前提。详见 `docs/VIDEO-LISTING.md`。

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

## 校验状态

- 自测：71/71（分镜 / 封面 / 中文折行 / 低成本路由 / 预算护栏 / 报价一致性 / 鉴权 / 合规闸门 / 作业类型白名单）
- 全量 JS / JSON / WXML 事件绑定：通过

## 启动

```bash
cd server/video
node server.js          # 默认端口 8795，零成本档
node selftest.js        # 自测（应 71/71）
```

环境变量（都可选，默认零成本 + dry-run）：

| 变量 | 作用 | 默认 |
|---|---|---|
| `VIDEO_PORT` | 端口 | 8795 |
| `VIDEO_PROVIDER` | `free` / `lowcost` / `tokenhub` | `free` |
| `VIDEO_DRY_RUN` | 付费档是否空跑 | `true` |
| `VIDEO_MAX_YUAN` | 单条成本上限（元），0=不限 | `1` |
| `LOWCOST_ENDPOINT` / `LOWCOST_ACTION` / `LOWCOST_VERSION` | 图片数字人端点与接口参数 | 空 |
| `LOWCOST_SECRET_ID` / `LOWCOST_SECRET_KEY` | 低成本通道密钥 | 空 |
| `LOWCOST_AVATAR_KEY` | 公模/已克隆形象 ID | 空 |
| `TOKENHUB_ENDPOINT` | 逐帧贵档 TokenHub 端点 | 空 |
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
- `GET /types` — 生成方式 / 形象来源菜单、档位与单价、AI 标识文案
- `GET /quote?seconds=60&type=talking` — 提交前预览报价与预算判定（不落库、不联网）
- `POST /job` — 提交任务，body：`{ type, text, vertical, avatarSource?, auth?, roles?, audioUrl? }`；返回含 `quote`（报价）与 `budget`（预算判定）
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
- TokenHub 与 lowcost 两个适配器都是接口骨架，端点/action/版本需按你账号控制台核对后才能实发；无凭证一律降级、绝不联网。
- 图片数字人只能做单人口型，做不了多角色剧情；剧情要么走逐帧贵档（约 72 元/分钟），要么用零成本骨架人工合成。
- 价格是 2026-11 公开快照，实际以控制台结算为准；调价时改 `budget.js` 的 `PRICES` 一处即可。
- 多角色跨镜头一致性依赖固定参考图，当前主流模型仍可能换脸，需人工抽检。
