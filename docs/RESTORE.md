# 存档与恢复（关掉应用后怎么接着做）

> 目标：电脑重装、误关 WorkBuddy、换设备、手滑删文件，都能在 10 分钟内回到「可以继续改代码」的状态。
> 三层备份各管一件事，缺一层就有一类风险兜不住。

## 1. 三层备份分别管什么

| 层 | 位置 | 存什么 | 解决什么风险 | 怎么更新 |
|---|---|---|---|---|
| 代码主库 | Gitee `pocket-money-bag/hedong`（私有） | 全部源码、`docs/`、`server/db/*.sql`、提交历史、`.githooks` | 日常改动的版本管理与回滚；换电脑 `git clone` 即可 | `git push`（pre-push 自动跑校验） |
| 云端快照 | WorkBuddy 资料库 →「河东找房小程序 · 存档」 | 全量 zip（含 `.git` 历史与 `.workbuddy/memory`）+ 本说明 | Gitee 账号异常 / 仓库被误删 / 只想看某天原样 | 每次大改后重新打包上传 |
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

1. 打开 WorkBuddy → 资料库 →「河东找房小程序 · 存档」，下载 `河东找房小程序-源码-<日期>-<提交号>.zip`。
2. 解压到 `C:\Users\Administrator\WorkBuddy\` 下（目录名随意，例如 `hedong-restore`）。
3. 解压后目录里应直接看到 `app.json`、`pages/`、`docs/`、`.git/`、`.workbuddy/`。
4. 按 A 的第 3～5 步自检；`.git` 已在包里，`git log` 能看到完整历史，可直接继续提交并 push 回 Gitee。

### C. 恢复后确认「确实是这份代码」

看页面徽标（真机或模拟器右上角），最新一版应为：

| 页面 | 徽标 |
|---|---|
| 首页 | `v11 · 1125`（B 降级提审版） |
| 发布与管理房源 | `v2 · 1124` |
| 发布房源 | `v9 · 1124` |
| 管理员后台 | `v13 · 1125`（主管理员在体验版或专用编译模式下长按均可解锁完整工作台，线上正式版永不解锁） |
| 邀请与积分 | `v3 · 1125` |
| 文案工作台 | `v6 · 1125`（本地模板 + 本地口令解锁判定） |
| 视频工作台 | `v2 · 1124` |
| 房源详情核验 | `v2 · 1124` |

徽标对不上 = 加载的是旧代码包：开发者工具「清缓存 → 清除编译缓存」后重新编译，真机重新生成预览码（详见 `docs/DEVICE-TEST.md` 最后一张对照表）。

## 3. 下次开工，先跟 Agent 说这一句

> 打开 `C:\Users\Administrator\WorkBuddy\2026-11-20-14-19-32` 这个目录继续做河东找房小程序，先读 `.workbuddy/memory` 和 `docs/RESTORE.md` 了解进度。

同一目录打开时，`.workbuddy/memory/YYYY-MM-DD.md` 会自动进入上下文；换目录或换电脑时，靠 zip 里的这一份。

## 4. 当前进度快照

| 项 | 值 |
|---|---|
| 快照日期 | 2026-11-26 |
| 快照提交 | 以 zip 内 `.git` 为准：解压后 `git log -1` 即当天主线 HEAD |
| 页面数 | 小程序 14 页 · H5 14 个 html（13 个功能页 + 登录自检） |
| 自测 | 抖音 52 · 多平台 30 · 视频 71 · 运维 26 · 路由 9（共 188）· 文档 76 · SQL 台账 8 · 预检 63 |
| 云端脚本 | 11 个（均已执行，台账见 `server/db/README.md`） |
| H5 登录 | 手机号 + 短信验证码（主，微信内可用）；微信扫码仅电脑端 |

### 未完成（下次接着做）

1. **真机验证手机号登录 + 一键认领主管理员**——在微信里打开已发布 H5，「我的」页用 133****9296 登录后应自动显示「主管理员」；若报「当前登录账号没有手机号」，说明 `auth.uid()` 与 `auth.users.sub` 对不上，需要补查 `auth.identities`。
2. **分佣结算**——涉及资质与资金合规，当前只记贡献值与积分，钱走线下或持牌渠道。
3. **小程序码 / 海报**——生成时把 `share_code` 写进 `scene`，让线下扫码也能归因（H5 用链接 + 邀请码手动绑定）。
4. ~~`server/video` 未部署~~ ✅ 2026-11-26 已发布（`https://baokuan-copy-gen.app.workbuddy.host/?sharecode=6JZSMX4VQU`），H5 同端口挂载。
5. ~~`bootstrap_codes.code` 明文列清理~~ ✅ 2026-11-25 已完成（脚本 2 Part 6）：明文归零、`REDACTED-` 占位、列级 SELECT 已撤销。

## 5. 每次改动后的存档节奏（默认执行，不用再交代）

```
改完 → npm test && node scripts/doctor.cjs → git push → npm run archive → 覆盖资料库同一节点
```

| 项 | 约定 |
|---|---|
| 触发时机 | 每次代码 / 文档改动推完 Gitee 之后；同一天改多次就覆盖同一个条目，不新建 |
| 打包命令 | `npm run archive`（生成 `_archives/hedong-src-<日期>-<短提交号>.zip`，已排除 `node_modules`、日志、旧 zip，包含 `.git` 与 `.workbuddy/memory`） |
| 覆盖目标 | 资料库节点 `pJrYPSafR4RCHtDAO55rBD`（链接恒定：https://www.workbuddy.cn/space/d/pJrYPSafR4RCHtDAO55rBD ） |
| 命名 | `河东找房小程序-源码存档-<日期>-<短提交号>.zip`，标题跟着提交号走，一眼能看出这份快照对应哪版代码 |
| 旧版本 | 资料库保留历史版本；本地 `_archives/` 只是副本，可随时删 |
| 失败处理 | 上传失败不阻塞开发：zip 已在本地产出，网络恢复后补传即可 |

> 这样云端永远只多版本、不堆条目：一个链接看最新快照，历史版本可回溯。
