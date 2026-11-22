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
-- 【2026-11-22 云端实况核对（执行前已确认，勿再按旧假设写）】
--   bootstrap_codes 实际只有 4 列：code(text, not null) / used_by(text) /
--   used_at(timestamptz) / created_at(timestamptz)。
--   **没有 id 列，也没有 expires_at 列** —— 因此：
--     · find_bootstrap_code 不能 `select id`，也不能 returns uuid（会直接报错）；
--       现改为 returns boolean（只回答"这个明文能不能命中一行"）。
--     · claim_owner 里真实的三处条件是 `where code = v_code`（v_code 已 upper+trim），
--       不含过期判断；Part 4 按真实函数体给出精确替换。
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
-- Part 1b. 哈希自动同步触发器（**必须有**）
-- =============================================================================
-- 为什么必须有：Part 4 把 claim_owner 改成按 code_hash 比对后，任何"只写 code
-- 不写 code_hash"的新行都会被判为「激活码无效」。用触发器兜死，杜绝人为漏写。
-- 规则：INSERT 时、code 变更时、code_hash 为空时，自动按统一口径重算。
create or replace function public.bootstrap_codes_sync_hash()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.code is not null then
    if tg_op = 'INSERT'
       or new.code_hash is null
       or new.code is distinct from old.code then
      new.code_hash := public.bootstrap_code_hash(new.code);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_bootstrap_codes_sync_hash on public.bootstrap_codes;
create trigger trg_bootstrap_codes_sync_hash
  before insert or update on public.bootstrap_codes
  for each row execute function public.bootstrap_codes_sync_hash();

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

-- 只做"按哈希判断能不能命中"，不碰 used 逻辑：那部分仍由 claim_owner 自己管。
-- 返回 boolean 而非 uuid —— 云端 bootstrap_codes 没有 id 列（见文件头实况核对）。
create or replace function public.find_bootstrap_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_code is null or length(btrim(p_code)) = 0 then
    return false;
  end if;
  return exists (
    select 1
      from public.bootstrap_codes
     where code_hash = public.bootstrap_code_hash(p_code)
  );
end;
$$;

revoke all on function public.find_bootstrap_code(text) from public;
grant execute on function public.find_bootstrap_code(text) to anon, authenticated;

-- =============================================================================
-- Part 4. 云端函数替换（按 2026-11-22 实际函数体精确替换，共 3 处）
-- =============================================================================
-- 云端 `claim_owner(p_code text)` 现有函数体摘要：
--
--   v_code TEXT := upper(trim(COALESCE(p_code,'')));       -- 保留，哈希函数内部同样 upper+trim，幂等
--   ① SELECT used_by INTO v_used FROM public.bootstrap_codes WHERE code = v_code;
--   ② IF NOT EXISTS (SELECT 1 FROM public.bootstrap_codes WHERE code = v_code) THEN ...
--   ③ UPDATE public.bootstrap_codes SET used_by = v_uid, used_at = now() WHERE code = v_code;
--
-- 把上面 ①②③ 的 `WHERE code = v_code` 全部替换为：
--
--       WHERE code_hash = public.bootstrap_code_hash(p_code)
--
-- 其余行（登录校验、已用校验、owner 唯一校验、profiles upsert）**原样保留**。
-- 注意：该函数没有 expires_at / 过期判断，不要凭空添加。
--
-- 改完后先别删明文列，按下面顺序验证：
--   1) 用一条**测试激活码**走小程序激活，确认能成功；
--   2) 执行 Part 5 的查询，确认哈希覆盖 100%；
--   3) 再执行 Part 6 清理明文；
--   4) 用同一测试码再试一次，确认已被拒绝（一次性）。
--
-- 回滚方式：把 ①②③ 改回 `WHERE code = v_code`，并保留 code 列（不执行 Part 6）。
--
-- ⚠️ 注意：exec_sql 通道是 prepared statement，**一次只能一条语句**。
--    下面这段要单独整段执行（不能和本文件其它语句合并）。
-- =============================================================================

create or replace function public.claim_owner(p_code text)
 returns profiles
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid text := auth.uid()::text;
  v_used text;
  r public.profiles;
begin
  if v_uid is null or v_uid = '' then
    raise exception '请先登录';
  end if;

  -- ① 已用校验（哈希比对，明文不再参与）
  select used_by into v_used from public.bootstrap_codes
   where code_hash = public.bootstrap_code_hash(p_code);
  if v_used is not null then
    raise exception '激活码已使用，请联系平台方';
  end if;

  -- ② 存在性校验
  if not exists (select 1 from public.bootstrap_codes
                  where code_hash = public.bootstrap_code_hash(p_code)) then
    raise exception '激活码无效';
  end if;

  if exists (select 1 from public.profiles where role = 'owner' and status = 'active') then
    raise exception '主管理员已存在，如需转让请在后台操作';
  end if;

  -- ③ 标记已用
  update public.bootstrap_codes
     set used_by = v_uid, used_at = now()
   where code_hash = public.bootstrap_code_hash(p_code);

  insert into public.profiles (uid, display_name, role, city_keys, status)
  values (v_uid, '主管理员', 'owner', '{}'::text[], 'active')
  on conflict (uid) do update
    set role = 'owner',
        display_name = '主管理员',
        status = 'active',
        city_keys = '{}'::text[],
        updated_at = now()
  returning * into r;

  return r;
end
$function$;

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
--
--   ⚠️ 2026-11-22 实测：云端默认会给 anon 表级 SELECT，anon_select 初始为 true。
--      此时数据仍未泄漏（bootstrap_codes 开了 RLS 且**一条策略都没有** → 默认拒绝），
--      但属于"万一以后误加一条 USING(true) 就全泄"的隐患。建议执行纵深防御：
--        REVOKE SELECT ON public.bootstrap_codes FROM anon;
--      复查应变为 false。
--
-- 5.6 哈希同步触发器是否就位（应返回 1）
--   select count(*) as triggers from pg_trigger
--    where tgrelid = 'public.bootstrap_codes'::regclass and not tgisinternal;
--
-- 5.7 冒烟：触发器是否真的会自动补哈希（先插再删，勿在正式码上用）
--   insert into public.bootstrap_codes (code) values ('SMOKE-TEST-2026')
--     returning code, code_hash is not null as hash_auto, length(code_hash);
--   select public.find_bootstrap_code('SMOKE-TEST-2026')      as exact_should_true,
--          public.find_bootstrap_code('  smoke-test-2026  ')  as normalized_should_true,
--          public.find_bootstrap_code('WRONG-CODE')           as wrong_should_false;
--   delete from public.bootstrap_codes where code = 'SMOKE-TEST-2026';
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
