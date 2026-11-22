-- migration: 2026-11-22-bootstrap-code-hash.sql
-- 执行顺序: 2
-- 幂等: 是
-- 依赖: PostgreSQL 12+ / pgcrypto（脚本内自动创建）
-- =============================================================================
-- 主管理员激活码：明文比对 → SHA-256 哈希比对（对应 README §8 P2-1）
-- =============================================================================
--
-- 【为什么不能只在仓库里改】
--   `claim_owner(p_code)` 的函数体在云端，不在 Git 中；本脚本不盲改未知函数体
--   （盲改会导致主管理员无法激活 = 灾难性故障）。它只提供**哈希基础设施**，
--   并把 claim_owner 需要替换的那一行条件精确指出来（见 Part 4 说明）。
--
-- 【改造后的收益】
--   - 数据库备份 / SQL 编辑器 / 日志里不再出现可用的明文激活码；
--   - 即使 bootstrap_codes 表被读到，没有明文也无法激活（SHA-256 不可逆）；
--   - 与本地 BOOTSTRAP-CODE.txt 的指纹口径一致（都是 SHA-256(明文)）。
--
-- 【执行顺序】
--   Part 1 加列与回填 → Part 2 唯一索引 → Part 3 哈希函数 →
--   Part 4 云端函数替换说明 → Part 5 验证查询 → Part 6 明文清理（可选，最后做）
-- =============================================================================

-- =============================================================================
-- Part 1. 新增 code_hash 列并回填历史数据
-- =============================================================================
create extension if not exists pgcrypto;

alter table if exists public.bootstrap_codes
  add column if not exists code_hash text;

comment on column public.bootstrap_codes.code_hash is
  'SHA-256(upper(btrim(明文激活码)))，hex 小写；用于替代明文比对';

-- 回填：只处理尚未哈希的行，重复执行不会覆盖已有哈希
update public.bootstrap_codes
   set code_hash = encode(digest(upper(btrim(code)), 'sha256'), 'hex')
 where code_hash is null
   and code is not null;

-- =============================================================================
-- Part 2. 唯一索引：同一哈希不允许出现两次（防重复插入）
-- =============================================================================
create unique index if not exists bootstrap_codes_code_hash_uidx
  on public.bootstrap_codes (code_hash);

-- =============================================================================
-- Part 3. 哈希与查找函数（SECURITY DEFINER，只暴露"能不能查到"）
-- =============================================================================
-- 口径必须与本地 `node server/hash-code.js` 完全一致：
--   sha256( 大写( 去首尾空白( 明文 ) ) ) 的小写 hex
create or replace function public.bootstrap_code_hash(p_code text)
returns text
language sql
immutable
as $$
  select encode(digest(upper(btrim(coalesce(p_code, ''))), 'sha256'), 'hex');
$$;

comment on function public.bootstrap_code_hash(text) is
  '激活码哈希口径：sha256(upper(btrim(code)))，与 server/hash-code.js 一致';

-- 只做"按哈希找 id"，不碰 used/expiry 逻辑：那部分仍由 claim_owner 自己管，
-- 因此本函数不依赖 bootstrap_codes 的具体过期字段命名，替换风险最小。
create or replace function public.find_bootstrap_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_code is null or length(btrim(p_code)) = 0 then
    return null;
  end if;
  select id into v_id
    from public.bootstrap_codes
   where code_hash = public.bootstrap_code_hash(p_code)
   limit 1;
  return v_id;
end;
$$;

revoke all on function public.find_bootstrap_code(text) from public;
grant execute on function public.find_bootstrap_code(text) to anon, authenticated;

-- =============================================================================
-- Part 4. 云端函数替换（需要你按实际函数体确认后执行，不能盲改）
-- =============================================================================
-- 打开云端 `claim_owner(p_code text)` 的定义，把"按明文查"的那一行：
--
--     select * into v_row from bootstrap_codes
--      where code = p_code            -- ← 或 code = upper(trim(p_code))
--        and used_at is null
--        and expires_at > now()
--      for update;
--
-- 改成（其余行原样保留，used/expiry 逻辑不动）：
--
--     select * into v_row from bootstrap_codes
--      where id = public.find_bootstrap_code(p_code)
--        and used_at is null
--        and expires_at > now()
--      for update;
--
-- 改完后先别删明文列，按下面顺序验证：
--   1) 用一条**测试激活码**走小程序激活，确认能成功；
--   2) 执行 Part 5 的查询，确认哈希覆盖 100%；
--   3) 再执行 Part 6 清理明文；
--   4) 用同一测试码再试一次，确认已被拒绝（一次性）。
--
-- 回滚方式：把 where 条件改回 `code = p_code`，并保留 code 列即可（Part 6 不执行）。
-- =============================================================================

-- =============================================================================
-- Part 5. 验证查询
-- =============================================================================
-- 5.1 是否还有"有明文但没哈希"的行（应为 0）
--   select count(*) as missing_hash
--     from public.bootstrap_codes
--    where code is not null and code_hash is null;
--
-- 5.2 哈希覆盖率
--   select count(*) as total,
--          count(code_hash) as hashed,
--          count(*) filter (where used_at is null) as usable
--     from public.bootstrap_codes;
--
-- 5.3 哈希碰撞（应为 0 行）
--   select code_hash, count(*)
--     from public.bootstrap_codes
--    where code_hash is not null
--    group by code_hash having count(*) > 1;
--
-- 5.4 抽查：明文与哈希是否对得上（把 <明文> 换成你手里的测试码）
--   select public.bootstrap_code_hash('<明文>') as computed,
--          code_hash as stored
--     from public.bootstrap_codes
--    where code_hash = public.bootstrap_code_hash('<明文>');
--
-- 5.5 权限检查：匿名只能调函数，不能直接读表
--   select has_function_privilege('anon', 'public.find_bootstrap_code(text)', 'execute') as anon_exec,
--          has_table_privilege('anon', 'public.bootstrap_codes', 'select') as anon_select;
--   -- 期望 anon_exec = true, anon_select = false
-- =============================================================================

-- =============================================================================
-- Part 6. 明文清理（**确认 Part 4 生效并验证后才执行**，默认注释掉）
-- =============================================================================
-- 6.1 若 code 列可为 NULL，直接清空明文：
--   update public.bootstrap_codes
--      set code = null
--    where code_hash is not null
--      and code is not null;
--
-- 6.2 若 code 列是 NOT NULL，改为写入不可逆占位符（同时保留可读线索：前 4 位）
--   update public.bootstrap_codes
--      set code = 'REDACTED-' || left(code_hash, 8)
--    where code_hash is not null
--      and code not like 'REDACTED-%';
--
-- 6.3 清理后复查
--   select count(*) as plaintext_left
--     from public.bootstrap_codes
--    where code is not null and code not like 'REDACTED-%';
--
-- 6.4 列级收权：即使有行级策略，也不该让客户端读到凭证列
--   revoke select (code, code_hash) on public.bootstrap_codes from anon, authenticated;
-- =============================================================================

-- =============================================================================
-- 附：轮换旧码（推荐，因为旧明文可能在历史日志中出现过）
-- =============================================================================
--   1) 生成新码（本地，不落盘）：
--        node server/hash-code.js            # 输出 sha256，明文自己保存到密码管理器
--   2) 云端作废旧码并插入新码：
--        update public.bootstrap_codes set used_at = now() where used_at is null;
--        insert into public.bootstrap_codes (code, code_hash)
--        values ('REDACTED', '<新哈希>');
--   3) 把新指纹更新到 BOOTSTRAP-CODE.txt（只写指纹，不写明文）。
-- =============================================================================
