# 云端数据库迁移台账（server/db）

> 表结构、RLS、RPC **只存在于云端**，Git 里只有这些可重放的脚本。
> 换环境、灾备、开新城市库，都按本文件的顺序整段执行。

## 执行顺序（不可颠倒）

| # | 脚本 | 作用 | 幂等 | 依赖 |
|:--:|---|---|:--:|---|
| 1 | [`2026-11-22-listing-identity-audit.sql`](./2026-11-22-listing-identity-audit.sql) | 房源身份 / 真实性凭证 / 核验态 / 联系分流字段 + 触发器 + RLS + 公开列视图 | 是 | 已有 `listings`、`profiles`、`auth.uid()` |
| 2 | [`2026-11-22-bootstrap-code-hash.sql`](./2026-11-22-bootstrap-code-hash.sql) | 激活码明文比对 → SHA-256 哈希比对；含函数替换说明与验证查询 | 是 | pgcrypto（脚本内创建） |

## 执行方式

1. 先在**测试库**整段执行，跑脚本末尾的验证查询（Part 7 / Part 5），确认输出符合预期。
2. 再在**生产库**执行。建议编辑器支持时用 `BEGIN; ... COMMIT;` 包裹。
3. 执行后把验证查询的**实际输出**贴回 Gitee Issue，作为执行记录（下表加一行）。

## 执行记录

| 日期 | 环境 | 执行人 | 脚本 | 验证结果 | 备注 |
|---|---|---|---|---|---|
| 2026-11-22 | 本地/测试 | — | listing-identity-audit | 待执行 | 脚本已就绪，未在云端跑过 |
| 2026-11-22 | 本地/测试 | — | bootstrap-code-hash | 待执行 | 需先按 Part 4 替换 `claim_owner` 查询条件 |

> 记录规则：每次执行只**追加**一行，不删历史。行数应与脚本数 × 环境数一致。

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

- [ ] `listings` 新增列全部存在（脚本 Part 1）
- [ ] `audit_status` 默认 `pending`，公开读只剩 `published + approved`
- [ ] 改价自动回退 `pending` 的触发器生效
- [ ] `public.find_bootstrap_code()` 存在且 `anon` 可执行、不可读表
- [ ] `bootstrap_codes.code_hash` 覆盖率 100%
- [ ] 测试激活码可激活一次、第二次被拒
