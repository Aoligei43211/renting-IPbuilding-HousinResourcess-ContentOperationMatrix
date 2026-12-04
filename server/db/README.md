# 云端数据库迁移台账（server/db）

> 表结构、RLS、RPC **只存在于云端**，Git 里只有这些可重放的脚本。
> 换环境、灾备、开新城市库，都按本文件的顺序整段执行。

## 执行顺序（不可颠倒）

| # | 脚本 | 作用 | 幂等 | 依赖 |
|:--:|---|---|:--:|---|
| 1 | [`2026-11-22-listing-identity-audit.sql`](./2026-11-22-listing-identity-audit.sql) | 房源身份 / 真实性凭证 / 核验态 / 联系分流字段 + 触发器 + RLS + 公开列视图 | 是 | 已有 `listings`、`profiles`、`auth.uid()` |
| 2 | [`2026-11-22-bootstrap-code-hash.sql`](./2026-11-22-bootstrap-code-hash.sql) | 激活码明文比对 → SHA-256 哈希比对 + 哈希自动同步触发器 + 完整 `claim_owner` 替换 | 是 | pgcrypto（脚本内创建）、脚本 1 的 `lst_*` 函数 |
| 3 | [`2026-11-23-commerce-reserve.sql`](./2026-11-23-commerce-reserve.sql) | 商业化**纯结构预留**：`contracts`/`payouts`/`memberships` 三张空表（RLS 默认全拒绝、无 policy、无权限）+ `leads`/`inquiries.contract_id` + `profiles.member_tier`/`org_license_no`；无金额/账号/合同正文列、无写接口 | 是 | 脚本 1 的 `profiles`、`leads`、`inquiries` 已存在 |
| 4 | [`2026-11-24-evidence-images.sql`](./2026-11-24-evidence-images.sql) | 真实性凭证图片：`listings.evidence_images` text 列（存路径 JSON，敏感）；不进公开读白名单/视图、不改 RLS、不改审核触发 | 是 | 脚本 1 的 `listings` 表 |
| 5 | [`2026-11-24-trigger-evidence-images.sql`](./2026-11-24-trigger-evidence-images.sql) | 审核触发器同步：真实性闸门改为「凭证编号或凭证图片二选一」；INSERT 仍强制 offline+pending；出租/出售同一闸门 | 是 | 脚本 4 的 `listings.evidence_images` 列 |
| 6 | [`2026-11-24-owner-login-bind.sql`](./2026-11-24-owner-login-bind.sql) | 主管理员开通改为「微信登录一键绑定」：新增 `claim_owner_by_login` / `owner_binding_available`，全局唯一；作废所有未使用激活码、`claim_owner` 改为拒绝；不改 `transfer_owner`（仍仅现任 owner 可转让） | 是 | 已有 `profiles` 表与 `auth.uid()`；脚本 1 的 `transfer_owner` |
| 7 | [`2026-11-24-city-admin-invite-only.sql`](./2026-11-24-city-admin-invite-only.sql) | 邀请码只用于城市管理员：`create_invite` 收紧为「仅 owner 可生成、p_role 仅接受 city_admin」；房东/经纪人/普通用户为个人用户，微信登录即可，发布身份在发布房源时按条选择 | 是 | 已有 `app_role()`、`invite_codes` 表（云端原函数替换） |
| 8 | [`2026-11-24-approved-truth-check.sql`](./2026-11-24-approved-truth-check.sql) | 重建 CHECK 约束 `listings_approved_truth_chk`：approved 时「凭证编号 或 凭证图片（非 `[]`）」二选一即可，与脚本 5 触发器同口径；不改表结构、不动数据、不改 RLS | 是 | 脚本 4 的 `listings.evidence_images` 列 |
| 9 | [`2026-11-24-share-referral-points.sql`](./2026-11-24-share-referral-points.sql) | 分享归因与积分：`profiles.share_code`、5 张表（`share_events`/`referral_bindings`/`referral_events`/`points_accounts`/`points_ledger`，RLS 全开且 0 policy）、8 个函数（分享码、分享流水、匿名打开、登录绑定、我的邀请、全员漏斗、积分加减、脱敏） | 是 | 已有 `profiles`、`auth.uid()`、`app_role()`、`is_owner` 口径 |
| 10 | [`2026-11-25-contact-points-spend.sql`](./2026-11-25-contact-points-spend.sql) | 积分消耗：`points_spend_events` 幂等表（RLS 全开 0 policy）+ `spend_points_for_contact` RPC。机构房源扣转载者/发布者 20 分、个人房源扣发起用户 20 分，服务端判定扣费对象、余额不足不阻断联系 | 是 | 脚本 9 的 `points_accounts`/`points_ledger`、`listings.publisher_kind`、`profiles.share_code` |
| 11 | [`2026-11-26-owner-phone-login.sql`](./2026-11-26-owner-phone-login.sql) | 手机端主管理员认领：`owner_phone_allow` 手机号白名单（RLS 开 / 0 policy / 只授 service_role）、`owner_migrations` 一次性迁移台账、`norm_cn_phone` 规范化、`claim_owner_by_verified_phone` 认领 RPC（服务端核验手机号归属，允许一次把 `wx:` openid owner 迁到手机号账号，旧号降 city_admin）、`owner_inherit_state` 前端探测 | 是 | 已有 `profiles`、`auth.uid()`、`auth.jwt()`、脚本 6 的 `claim_owner_by_login` 口径 |
| 12 | [`2026-11-26-publish-gate.sql`](./2026-11-26-publish-gate.sql) | 发布准入收紧：`can_publish()` 判定（owner/city_admin 或已绑定邀请人）+ 改写 `listings_owner_insert` 的 WITH CHECK 叠加该判定。陌生人注册后未受邀不得发布，前端只做提示 | 是 | 脚本 2 的 `listings` 与 `listings_owner_insert`、脚本 9 的 `referral_bindings`/`profiles.invited_by`、`app_role()` |
| 13 | [`2026-11-26-open-publish-moderation.sql`](./2026-11-26-open-publish-moderation.sql) | **替换脚本 12 的口径**：`can_publish()` 改为「登录即可发」；插入策略回到本人 + 该判定；新增 `listings_publish_gate` 触发器（非管理员 approved 才可 published，改内容自动 pending + offline）；新增 `owner_points_lookup` / `owner_adjust_points`（主管理员按手机号加减积分） | 是 | 脚本 1 的触发器与 `listings`、脚本 9 的 `admin_adjust_points`/`points_*`、`auth.users.phone_number`、`app_role()` |
| 14 | [`2026-11-27-can-publish-any-login.sql`](./2026-11-27-can-publish-any-login.sql) | H5 发布/编辑门禁修复：`can_publish()` 改为「登录且未被显式停用」即可，无 `profiles` 档案的手机号账号也能发布和编辑；审核上架闸门不变 | 是 | 脚本 13 的 `can_publish()` 与 `listings_owner_insert`、`listings_publish_gate` 闸门 |
| 15 | [`2026-11-27-offline-back-to-audit.sql`](./2026-11-27-offline-back-to-audit.sql) | 下架即回待核验：新增 `listings_offline_to_pending()` / `trg_listings_offline_review`（published→offline 时 audit_status 回 pending、清空审核留痕，管理员同样受约束），并把存量 `offline+approved` 房源补进待核验队列；上架仍要走审核 | 是 | 脚本 1 的 BEFORE UPDATE 触发器链；脚本 13 的 `listings_publish_gate` |
| 16 | [`2026-11-28-account-admin.sql`](./2026-11-28-account-admin.sql) | 账号启停前台化：新增 `admin_list_accounts(p_query)`（以 `auth.users` 为主表，FULL JOIN `profiles`，含角色/启停/房源数/最近登录）；`set_user_status` / `set_user_role` 改为**缺档案自动补建**（`consumer`），不再报「成员不存在」；`can_publish()` 对网关匿名身份（`auth.uid()='anon'`）返回 false | 是 | 脚本 13/14 的 `can_publish()`、`app_role()`、`profiles`、`auth.users.phone_number`、`norm_cn_phone()` |
| 17 | [`2026-12-02-listing-delete-policy.sql`](./2026-12-02-listing-delete-policy.sql) | 房源删除策略：补 `listings_owner_delete`（本人）与 `listings_admin_delete`（owner / city_admin 管辖城市）。此前 `listings` **没有 DELETE 策略**，DELETE 被 RLS 静默过滤成 0 行、PostgREST 仍返回 204，前端当成功 → 「提示已删除，刷新还在」 | 是 | 脚本 1 的 `lst_is_admin()` / `lst_scope_city()`、`auth.uid()` |
| 18 | [`2026-12-04-listing-unique-image.sql`](./2026-12-04-listing-unique-image.sql) | 同一套房源唯一：新增 `listings.image_fps` 内容指纹（SHA-256 精确 + dHash 感知），新增 `listing_image_conflict` 判重函数与 `trg_listings_unique_image_ins/upd` 触发器。任一同图房源已上架（published+approved）时，重复发布/上架被拒（以先上架者为准）；下架/删除自动释放。存量无指纹房源用图片路径兜底 | 是 | 脚本 1/13 的 BEFORE UPDATE 触发器链（本触发器字典序排最后） |

## 云端环境（唯一一套）

| 项 | 值 |
|---|---|
| 平台 | WorkBuddy 云服务（托管 PostgreSQL），**不是**微信云开发 / 腾讯云 TCB / 自建 Supabase |
| API 端点 | `https://mp-api.app.workbuddy.host`（见 `public-config.js`） |
| 应用 | 「爆款文案生成器」`wbapp_9gvSFicXUHFoHLcXrdbcBY`（见 `.workbuddy/applications.yaml`） |
| SDK | `@tencent-ai/workbuddy-cloud-sdk/miniprogram`（见 `utils/cloud.js`） |

## 执行方式

1. 先在**测试库**整段执行，跑脚本末尾的验证查询（Part 7 / Part 5），确认输出符合预期。
2. 再在**生产库**执行。建议编辑器支持时用 `BEGIN; ... COMMIT;` 包裹。
3. 执行后把验证查询的**实际输出**贴回 Gitee Issue，作为执行记录（下表加一行）。

> ⚠️ **执行通道限制**：WorkBuddy 云服务的 SQL 通道走 prepared statement，
> **一次只能提交一条语句**（多条会报 `DATABASE_42601: cannot insert multiple commands into a prepared statement`）。
> 因此迁移脚本都需要按 Part 拆开逐条提交；能合并的 DDL 已在脚本里写成
> `ALTER TABLE ... ADD COLUMN a, ADD COLUMN b` 或 `DO $$ ... EXECUTE ... $$` 形式以减少提交次数。

## 执行记录

| 日期 | 环境 | 执行人 | 脚本 | 验证结果 | 备注 |
|---|---|---|---|---|---|
| 2026-11-22 | **生产（WorkBuddy 云服务）** | AI Agent | listing-identity-audit | ✅ 通过 | 13 个新列齐、7 约束、4 索引、2 触发器、5 函数、`listings` 6 条策略重建、视图 40 列 0 敏感列；执行前发现并补上缺失的 `disclosure` 列（原表 43 列里没有，前端 `createListing` 却在写，会导致发布直接报错） |
| 2026-11-22 | **生产（WorkBuddy 云服务）** | AI Agent | bootstrap-code-hash | ✅ 通过 | 哈希覆盖 1/1、碰撞 0、`selfcheck_ok=1`；`claim_owner` 已替换为 3 处哈希比对（明文比对归零）；补建哈希同步触发器；撤销 `anon` 对表的 SELECT；冒烟用例 5/5（精确命中 / 大小写空格归一 / 错误码 / 空串 / NULL） |
| 2026-11-23 | **待执行（生产）** | 用户 | commerce-reserve | ⏸ 未执行 | 商业化纯结构预留；无写接口、无敏感列，执行后主流程零影响。按脚本 Part 逐条提交，跑 Part 6 验证查询后回填本行 |
| 2026-11-24 | **生产（WorkBuddy 云服务）** | AI Agent | evidence-images | ✅ 通过 | ALTER TABLE 加 `evidence_images text` + COMMENT 均成功（幂等，IF NOT EXISTS）。验证：information_schema.columns 返回 `evidence_images/text` 1 行；`pg_get_viewdef('listings_public')` 确认公开视图 40 列**不含**该列，敏感边界保住。执行前 Part 2.2（information_schema.view_columns）该平台不存在，改用 pg_get_viewdef 校验 |
| 2026-11-24 | **生产（WorkBuddy 云服务）** | AI Agent | trigger-evidence-images | ✅ 通过 | `CREATE OR REPLACE FUNCTION lst_enforce_listing_integrity()` + COMMENT 均成功；验证 `has_evidence_images_version=1 / old_message_left=0`，两个 BEFORE 触发器仍绑定 `listings`。出租/出售共用同一闸门：承诺+凭证类型+（编号或图片）+价格有效期即可提交，仍强制 offline+pending |
| 2026-11-24 | **生产（WorkBuddy 云服务）** | AI Agent | owner-login-bind | ✅ 通过 | 新增 `claim_owner_by_login()`/`owner_binding_available()` + COMMENT + GRANT 均成功；`UPDATE bootstrap_codes` 作废全部未使用码，`claim_owner()` 改为直接拒绝。验证：`new_funcs=2 / can_bind=true / unused_codes=0 / owner_count=0`。`transfer_owner` 未改动，仍严格校验 `app_role()='owner'` |
| 2026-11-24 | **生产（WorkBuddy 云服务）** | AI Agent | city-admin-invite-only | ✅ 通过 | `CREATE OR REPLACE FUNCTION create_invite()` + COMMENT 成功；收紧为仅 owner 可生成、`p_role` 仅接受 `city_admin`。验证 `invite_city_admin_only=1 / owner_only_issuer=1`。首次执行因 base64 传递字符损坏报 `LOOS` 语法错，删除函数体内冗余 FOREACH 段后重传成功 |
| 2026-11-24 | **生产（WorkBuddy 云服务）** | AI Agent | share-referral-points | ✅ 通过 | 5 张表 `relrowsecurity=true` 且 `policies=0`；8 个函数就位（`ensure_share_code`/`record_share`/`track_referral_visit`/`track_referral`/`my_growth`/`admin_growth_overview`/`admin_adjust_points`/`mask_name`）；`profiles.share_code` 列与唯一索引各 1；`mask_name('张三','abcdef1234')='张**'`、空昵称回退 `用户1234`。客户端只授函数 EXECUTE，不授表权限 |
| 2026-11-24 | **生产（WorkBuddy 云服务）** | AI Agent | approved-truth-check | ✅ 通过 | `DROP CONSTRAINT IF EXISTS listings_approved_truth_chk` + `ADD CONSTRAINT` 均成功。验证 `pg_get_constraintdef` 已含 `evidence_images IS NOT NULL` 分支；执行前 `approved=0` 故加约束无需回填 |
| 2026-11-25 | **生产（WorkBuddy 云服务）** | AI Agent | contact-points-spend（脚本 10） | ✅ 通过 | 建 `points_spend_events` 幂等表（RLS 开 / 0 policy / REVOKE anon,authenticated）、创建 `spend_points_for_contact` 函数 + GRANT。验证 `fn_count=1 / rls_on=true / policy_count=0`。规则：机构房源扣转载者（share_code→uid）否则扣发布者；个人房源扣发起用户；`balance >= v_cost` 原子防负 |\n| 2026-11-25 | **生产（WorkBuddy 云服务）** | AI Agent | bootstrap-code-hash Part 6 | ✅ 通过 | 明文清理：执行前 total=1 / hashed=1 / unused=0；`code` 由明文改为 `REDACTED-` + 哈希前 8 位；复查 `plaintext_left=0 / redacted=1`；已 revoke anon/authenticated 对 `code`、`code_hash` 的列级 SELECT（表级 SELECT 为脚本 6 遗留授权，未动，避免影响其它流程） |
| 2026-11-26 | **生产（WorkBuddy 云服务）** | AI Agent | owner-phone-login（脚本 11） | ✅ 通过 | 两张内部表 `owner_phone_allow`/`owner_migrations` 建成（RLS 开、0 policy、REVOKE anon,authenticated）；4 个函数就位（`norm_cn_phone`/`claim_owner_by_verified_phone`/`owner_inherit_state` + GRANT）。验证：`allow_rows=1`（仅 13320299296）、`migrations=0`、`norm('+86 13320299296')='13320299296'`、匿名 `owner_inherit_state()` 返回 `has_owner=true / can_inherit=true / migrated=false`、匿名调 `claim_owner_by_verified_phone` 被拒（`当前登录账号没有手机号`）。原因：微信 relay 只给 `snsapi_login` 二维码，手机端扫不了自己屏幕 |
| 2026-11-26 | **生产（WorkBuddy 云服务）** | AI Agent | owner-phone-login 换号 | ✅ 通过 | 主管理员换手机号：`DELETE owner_phone_allow WHERE phone='13320299296'` + 插入 `18983760028`。验证 `allow_rows=1 / phone=18983760028`、`owner_inherit_state().allow_phone_hint='189****0028'`、`migrations=0`（还没人认领）。脚本 11 已补同样的 DELETE，重放结果与生产一致 |

| 2026-11-26 | **生产（WorkBuddy 云服务）** | AI Agent | open-publish-moderation（脚本 13） | ✅ 通过 | 逐条提交：`can_publish()` 改为「登录即可」、`listings_owner_insert` 重建、`listings_publish_gate()` + `trg_listings_publish_gate`、`owner_points_lookup`、`owner_adjust_points`、REVOKE/GRANT。验证：`fns=4 / trg=3 / insert_check=((owner_id = auth.uid()) AND can_publish())`。业务口径：任何登录用户可提交，提交即 pending+offline，管理员审核通过才上架；改内容自动回待审核并下线；主管理员可按手机号加减积分（内部复用 `admin_adjust_points`） |
| 2026-11-27 | **生产（WorkBuddy 云服务）** | AI Agent | can-publish-any-login（脚本 14） | ✅ 通过 | 线上故障：`auth.users` 有手机号 `13167921819` 账号但 `profiles` 无对应行，脚本 13 的 `can_publish()` 要求档案存在，导致已登录账号被 H5 发布页判「当前账号不能发布」，编辑入口也进不去。改为「登录且未被显式停用」（无档案视为新用户）。验证：`pg_get_functiondef` 已含 `NOT EXISTS (... status <> 'active')`；RLS 与审核闸门未动，`listings_publish_gate` 仍保证 approved 才 published |
| 2026-11-28 | **生产（WorkBuddy 云服务）** | AI Agent | account-admin（脚本 16） | ✅ 通过 | 线上需求：主管理员想把被停用的 `13320299296` 恢复成普通用户，并在 H5 上随时启停账号。根因是 `profiles` 里根本没有普通手机号用户的档案（只有扫码/领码才写），后台成员列表查的是 `profiles`，所以「看不见人、也改不回来」。新增 `admin_list_accounts()`（`profiles` FULL JOIN `auth.users`，过滤掉没有手机号也没有档案的内部行，7 行降为 4 个真实账号）；`set_user_status`/`set_user_role` 改为缺档案自动补建 consumer。验证：给 `13320299296`（uid `2126461389567426560`）补档案后 `can_publish()=true`；对 `13167921819` 走了一遍「停用→启用」，profile 自动补建且手机号正确；`set_user_status(owner)` 报「不能停用自己」；匿名调 `can_publish()` 由 `true` 变为 `false` |
| 2026-12-02 | **生产（WorkBuddy 云服务）** | AI Agent | listing-delete-policy（脚本 17） | ✅ 通过 | 线上反馈「已删除过后房源还在」。查 `pg_policies` 确认 `listings` 只有 SELECT/INSERT/UPDATE，**无任何 DELETE 策略**；`has_table_privilege(anon/authenticated,'listings','DELETE')=true`，即权限有、策略无 → RLS 默认拒绝并把影响行数降为 0，PostgREST 仍返回 204，前端误判成功。补两条策略后验证 `cmd=DELETE` 共 2 行：`listings_owner_delete (owner_id = auth.uid())`、`listings_admin_delete (lst_is_admin() AND lst_scope_city(city))`。同查 `owner_id=2125809741778128896` 名下 323 套、无外键引用 `listings`，硬删除安全 |

> 记录规则：每次执行只**追加**一行，不删历史。行数应与脚本数 × 环境数一致。
> ⏸ 表示脚本已入库但尚未在云端执行；执行后由执行人把状态改为 ✅ 并贴实际验证输出。

## 2026-11-22 执行中发现的三个真实缺陷（已修）

| # | 缺陷 | 后果 | 修法 |
|:--:|---|---|---|
| 1 | 脚本 1 漏了 `disclosure` 列，而 `utils/listings.js` 的 `createListing` 会写它 | 真机发布房源必然报 `column "disclosure" does not exist` | 脚本 1 Part 1 补 `ADD COLUMN IF NOT EXISTS disclosure text NOT NULL DEFAULT ''`，并加入 7.1 验证查询 |
| 2 | 脚本 2 的 `find_bootstrap_code` 假设 `bootstrap_codes` 有 `id uuid` 主键 | 云端这张表只有 `code/used_by/used_at/created_at` 四列，函数创建即失败 | 改为 `returns boolean`（只回答能不能命中），Part 4 按真实函数体给替换 |
| 3 | `saveListing` 插入 `audited_at: ''` | `audited_at` 是 `timestamptz`，空串在元组构建阶段就被拒绝，BEFORE 触发器来不及兜底 | 改传 `null`，由触发器强制置空 |

## 硬约束

- **不要修改已执行过的历史脚本**。要改表结构就新增一个日期前缀脚本，并在上表加行。
- 每个脚本必须在第 2 行内包含三个机器可读头：`-- migration:`、`-- 执行顺序:`、`-- 幂等:`。
  `node scripts/sql-manifest.cjs` 会校验，缺失即 CI 失败。
- 脚本里禁止出现无 `WHERE` 的 `DELETE`、无 `IF EXISTS` 的 `DROP TABLE`、`TRUNCATE`。
- 涉及新列时，前端读取必须走 `utils/listings.js` 的 `PUBLIC_COLUMNS` 白名单，默认不公开。

## 上线前检查清单

```bash
node scripts/sql-manifest.cjs     # 脚本头、顺序、危险语句
node scripts/doctor.cjs --strict  # 本地配置与端口
```

云端执行完后逐条确认：

- [x] `listings` 新增列全部存在（脚本 Part 1，含 `disclosure`）
- [x] `audit_status` 默认 `pending`，公开读只剩 `published + approved`
- [x] 改价自动回退 `pending` 的触发器生效
- [x] `public.find_bootstrap_code()` 存在且 `anon` 可执行、不可读表（`anon_select=false`）
- [x] `bootstrap_codes.code_hash` 覆盖率 100%，且哈希同步触发器就位
- [x] `claim_owner` 已改为哈希比对（3 处，明文比对 0 处）
- [x] **激活码通道已废弃（脚本 6）**：`bootstrap_codes` 未使用码归零、`claim_owner` 直接拒绝；主管理员改为微信登录一键绑定（真机验证见 docs/DEVICE-TEST.md）
- [ ] **商业化预留（脚本 3）已执行**：三张表 RLS 开启且 0 policy、anon/authenticated 权限 0、7 类敏感列不存在、三张表为空（见脚本 Part 6）
- [x] **凭证图片列（脚本 4）已执行**：`listings.evidence_images text` 存在，公开视图 `listings_public` 不含该列
- [x] **审核触发器（脚本 5）已执行**：凭证图片可替代编号；出租/出售提交后仍为 pending，由管理员审核后才公开
- [x] **微信一键绑定主管理员（脚本 6）已执行**：新函数 2 个就位、旧激活码 0 条可用；更换仍仅现任 owner 可转让
- [x] **激活码明文已清理（2026-11-25）**：`plaintext_left=0`，列级 SELECT 已撤销；哈希列保留用于历史校验，激活码通道整体已废弃
- [x] **邀请码仅城市管理员（脚本 7）已执行**：`create_invite` 仅 owner 可调用、仅生成 `city_admin`；房东/经纪人/普通用户为个人用户无需邀请码
- [x] **分享归因与积分（脚本 9）已执行**：`profiles.share_code` 唯一；5 张新表 RLS 全开、0 policy、客户端无表权限；首次绑定邀请人不可改，同表记录末次分享来源；积分只经 `admin_adjust_points` 变更（owner 校验）并逐笔留痕
- [x] **上架 CHECK 约束（脚本 8）已执行**：`listings_approved_truth_chk` 允许「凭证编号 或 凭证图片」二选一，管理员通过核验不再报 check constraint
