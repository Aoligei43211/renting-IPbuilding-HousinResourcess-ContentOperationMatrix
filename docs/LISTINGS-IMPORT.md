# 房源数据包与一键上架（陈丽.zip 323 套）

把微信传来的房源压缩包（`陈丽.zip`，114 个房号目录 / 323 个房间 / 2135 张实拍图）整理成**版本化数据包**，随项目走 Gitee 与资料库存档。换环境、重新部署、云端数据丢失时，一条命令即可重新上架。

## 数据包在哪

| 内容 | 路径 | 说明 |
| ---- | ---- | ---- |
| 房源数据（323 套） | `data/imported-listings/chenli-2026-11-27.json` | 含 `meta` / `stations`（80 条小区→站名）/ `listings`（323 条完整字段） |
| 一键上架脚本 | `scripts/import-listings.cjs` | 幂等、自动审核上架、支持换账号 |
| 本地压缩图（256MB） | `C:\Users\Administrator\WorkBuddy\_local-assets\chenli-imgs-2026-11-27\` | **不入 Git、不入存档**；只有重传图片时才用 |
| 云端原图 | `shared/<uid>/listings/image/chenli_<序号>_<n>.jpg` | 2135 张已上传，路径写进数据包的 `images` 字段。**必须是 `shared/` 开头，不能带 `runtime/`**——SDK 签名接口只认 `shared/...`，写成 `runtime/shared/...` 会导致列表和详情全部「无图」（2026-11-27 踩过并已修复） |

标题格式：`<小区>·<房间>｜近<线路><站>站`，站名直接写进标题，搜站名即可筛到（H5 的 `near` 按标题匹配）。
身份口径：`出租 · 托管机构`（`vertical=rental`、`publisher_type=operator`、`publisher_kind=org`）。
价格/面积/户型原包里没有，全部留空 → 页面显示「面议」，等发布方补。

## 怎么用

```bash
npm run import:listings:dry   # 只体检数据包，不连云端、不写库
npm run import:listings       # 正式上架（幂等：已存在的跳过，不会重复）
node scripts/import-listings.cjs --limit 5         # 先小批量试跑
node scripts/import-listings.cjs --with-images     # 连同本地图一起重传（换账号/云端图丢了用）
node scripts/import-listings.cjs --owner-id 123456 # 换发布账号，自动替换 owner_id 与图片路径 uid
```

**凭证**：优先 `--token <JWT>` 或环境变量 `HD_ACCESS_TOKEN`；不给则自动读本机 Edge 已登录会话（过期会自动用 refresh token 续期）。本机没登录过时须先网页登录一次，或显式传 token。

**幂等键**：首张图片文件名 `chenli_<序号>_<n>.jpg`。
不用 `evidence_no`（历史导入时它写的是数据库 id、数据包里是序号，两套编号对不上）；
也不用「标题+小区」（原压缩包有同名房号目录，标题会重复）。图片名天然与序号一一对应，最稳。

**上架流程**：`POST /listings` 写入 → 触发器强制 `pending + offline` → `PATCH` 改成 `published + approved` 才公开可见。
脚本两步都做，无需手动进后台审核。

## 自检

`npm test` 末尾会跑 `scripts/import-listings-selftest.cjs`（16 项）：数量与 meta 一致、幂等键唯一、标题全带站名、图片路径齐全、身份/区域口径统一、价格留空、脚本具备 dry-run 与幂等逻辑。不联网、不写库。

## 重新生成数据包

原始压缩包在 `C:\Users\Administrator\xwechat_files\wxid_wzvlbrzg1q9012_df2c\msg\file\2026-11\陈丽.zip`。
解压按房间子目录拆分、公区图只挂每组第一套；站点映射存 `stations`，坐标取自 `data/geo-cache.json`。
生成逻辑与踩坑见 `.workbuddy/memory/2026-11-27.md`（14:30 与 14:45 两段）。
