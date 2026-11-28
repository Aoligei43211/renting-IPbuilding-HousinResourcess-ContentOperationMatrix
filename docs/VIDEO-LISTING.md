# 房源实拍短视频（本机渲染）

把一套真实房源 + 一段文案，合成一条 **14.6 秒竖版 720×1280** 的短视频：
片头钩子 → 小区与位置 → 户型配套 → 价格 → 品牌片尾，全程素材都是这套房的实拍图。

片尾**只放品牌和口号**（「荷包找房 · 你想要的这里都有」），不放电话、微信号 ——
短视频平台对画面里的导流联系方式查得严，轻则限流重则限发；咨询入口留在小程序和 H5 详情页。

---

## 为什么必须在本机跑

视频不是「算」出来的，是**逐帧截图再编码**出来的：

```
HTML+CSS+GSAP  →  Chrome 逐帧截图（438 帧）  →  ffmpeg 编码  →  MP4
```

- 云端那个发布沙箱只有 Node，没有 Chrome 也没有 ffmpeg，跑不了；
- 反过来，这件事**不花算力钱**——本机跑一次 0 元，只是慢（这台机器约 7 分钟一条）。

所以分工是：

| 在哪 | 干什么 |
|---|---|
| H5（手机 / 电脑浏览器） | 选房源、看分镜、拿渲染命令 |
| 项目目录（本机） | 真正出片，一条命令 |

---

## 怎么用

```bash
# 一条
npm run video:listing -- --id 0

# 前 10 条（已出过的自动跳过）
npm run video:listing -- --limit 10

# 全部 323 条（约 37 小时，慎用）
npm run video:listing -- --all

# 换成自己的文案
npm run video:listing -- --id 0 --copy "签合同前先别急，这几处对方不会主动说"

# 只生成工程不渲染（调版式时用）
npm run video:listing -- --id 0 --dry
```

产物在 `out/listing-films/000-listing.mp4`，中间工程在 `out/listing-film-work/f000/`（含 `render.log`，卡住时看这个）。

`--id` 是**数据包里的序号**，不是数据库 id。H5 视频页每套房源后面标的「可出片（#12）」就是它。

---

## 环境要求

| 依赖 | 用途 | 怎么准备 |
|---|---|---|
| Node ≥ 22 | 跑脚本、跑 hyperframes | 已有 |
| ffmpeg + ffprobe | 编码、读时长 | 放到 `../_tools/bin/`（项目外），或 `data/video-kit/bin/`，或系统 PATH |
| Chrome 或 Edge | 逐帧截图 | 自动探测 Edge / Chrome；也可用 `HYPERFRAMES_BROWSER_PATH` 指定 |
| hyperframes | 渲染引擎 | 已在 `devDependencies`，`npm i` 会装 |

`npm run video:listing` 会先自检，缺什么直接告诉你路径。

**ffmpeg 别放进项目内**：`ffmpeg.exe` 62MB + `ffprobe.exe` 78MB，会把小程序主包撑到 140MB（`project.config.json` 已排除 `out/` 和 `data/video-kit/`，但二进制本身仍应放项目外）。

---

## 五个镜头

| 时间 | 镜头 | 画面 |
|---|---|---|
| 0.0–3.0s | 片头钩子 | 深色底 + 大字钩子（字号按字数自适应，8 字 66px / 10 字 55px） |
| 3.0–6.4s | 小区与位置 | 实拍图一 + 区域标签 + 小区名 + 最近轨道站 |
| 6.4–9.8s | 户型与配套 | 实拍图二 + 药丸标签（户型、地铁、公交、商超…） |
| 9.8–12.6s | 价格与核验 | 实拍图三 + 价格（没有价格就写「价格面议」）+ 核验说明 |
| 12.6–14.6s | 片尾 | 品牌「荷包找房」+ 口号「你想要的这里都有」（不放电话/微信） |

字幕 4 条，从 3.2s 起每 2.3s 换一条。字幕按**句子**取（不是按字数硬切），
超长句在逗号处收口，确保四条能覆盖整篇稿子的四个层次。

---

## 文案从哪来

不传 `--copy` 时用**房源事实稿**，四句对应四个镜头：

```
万悦汇公寓2这套，先看实拍。
位置在两江新区，最近15号线金福路站。
合租单间，地铁、公交、商超。
价格和户型以实拍和书面合同为准。
```

刻意不用文案台的通用选题稿——「签合同前先别急」这种是知识类内容，
放进房源视频会出现「字幕在讲避坑、画面在放卧室」的错位。

要 IP 口吻就自己传：`--copy "你的稿子"`，或从 H5 文案台复制后粘到视频页的文案框。

---

## 技术要点（踩过的坑）

**1. 必须锁低内存模式**

渲染器会自动挑捕获方式。这台机器（i3-3110M / 8GB）自动挑到的那条路会**卡在第一帧**，
表现为 `framesCompleted: 0` 一直不动、4 分钟无进展。脚本对 ≤9GB 内存的机器强制加
`--low-memory-mode --workers=1`，走逐帧截图。不要去掉。

**2. 模板里不能用 transform / 伪元素叠层**

`transform: scale(1.35)` 和 `::after` 渐变叠层都实测导致同类卡死。横图改用的办法是
**把容器压到上部 640px 再 `object-fit: cover`**，只裁左右约 6%，原图 1080 宽仍是缩小，不发虚。
doctor 有断言防回归。

**3. 字体必须自带**

HyperFrames 不认系统字体，`font-family: "Microsoft YaHei"` 会被判错并回退成默认字体。
做法是从系统字体切一个**GB2312 子集**（7544 字，945KB）放 `data/video-kit/`，
用 `@font-face` 声明。粗体另切一个（961KB）。

**4. Windows 上的三个坑**

- `spawnSync('npx.cmd')` 直接报 `EINVAL` → 改成用 `node` 跑 `node_modules/hyperframes/bin/hyperframes.mjs`
- 环境变量键名可能是 `Path` 而不是 `PATH`，混写会有两个键 → 按原键名追加
- ffmpeg 路径用专用变量 `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH` 显式传

**5. 输出文件名不能带中文**

`000-万悦汇公寓2.mp4` 在链路上容易出问题，统一成 `000-listing.mp4`（序号即可，配合 H5 看名字）。

---

## 性能

| 环节 | 这台机器（i3-3110M / 8GB） |
|---|---|
| 启动 Chrome + 编译 | 约 50s |
| 438 帧截图 | 约 5–6 分钟 |
| 编码 | 与截图并行 |
| **合计** | **约 7 分钟 / 条** |

323 套全量约 37 小时。要提速可以：

- `--fps 24`：438 → 350 帧，省 20%
- 换一台有多核 CPU 的机器，脚本会自动放开 worker（内存 > 9GB 时不锁单 worker）

---

## 文件

| 文件 | 作用 |
|---|---|
| `utils/listing-video.js` | **唯一源**。分镜计划 + composition HTML 生成，UMD，Node 和浏览器共用 |
| `h5/public/listing-video.js` | 自动生成的浏览器副本，勿手改（`npm run sync:videolib`） |
| `scripts/render-listing-video.cjs` | 本机渲染器（单条 / 批量 / 断点续跑 / 环境自检） |
| `scripts/sync-video-lib.cjs` | 同步两端副本，`--check` 供 doctor 与 `npm test` 用 |
| `data/video-kit/` | gsap.min.js + 中文字体子集（渲染时复制进每个工程） |
| `h5/public/video.html` | H5 入口：选房源 → 看分镜 → 拿命令 |
