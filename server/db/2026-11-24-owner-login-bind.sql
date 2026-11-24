-- migration: 2026-11-24-owner-login-bind.sql
-- 执行顺序: 6
-- 幂等: 是
-- 说明: 全部为 CREATE OR REPLACE FUNCTION / 幂等 UPDATE，可重复执行；不改表结构、不改 RLS、不动已成功的业务数据。
--
-- 目的：把"主管理员开通"从一次性激活码改为「微信授权登录后一键绑定」，并堵住激活码后门。
--   - 用户找不到激活码在哪复制；激活码明文不落盘，体验差且易泄露。
--   - 新规则：已登录的微信账号调用 claim_owner_by_login()，当全局从未出现过 owner 时即绑定为主管理员。
--   - 全局唯一且不可逆：一旦 profiles 里存在任何 owner（含历史停用），任何人都不能再靠登录绑定；
--     更换主管理员只能由现任 owner 调用 transfer_owner()（服务端已严格校验，见脚本 1）。
--   - 作废旧激活码并把 claim_owner() 改为直接拒绝，避免"窗口期谁拿到码谁抢注"。
--
-- 安全边界：
--   - 更换主管理员仍需现任 owner 授权（transfer_owner 校验 app_role()='owner'），本脚本不削弱它。
--   - 登录绑定只认 auth.uid()，不接受任何客户端传入的 uid / 角色，无法替别人绑定。

-- =============================================================================
-- Part 1. 新 RPC：微信登录一键绑定主管理员（全局唯一）
-- =============================================================================
CREATE OR REPLACE FUNCTION public.claim_owner_by_login()
RETURNS profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid()::text;
  r public.profiles;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RAISE EXCEPTION '请先微信授权登录';
  END IF;

  -- 全局唯一且不可逆：只要历史上出现过 owner，就不再允许登录绑定。
  -- 这样即使 owner 被停用，也不会出现"第二任靠登录抢注"的越权。
  IF EXISTS (SELECT 1 FROM public.profiles WHERE role = 'owner') THEN
    RAISE EXCEPTION '主管理员已绑定；如需更换，请由现任主管理员在「团队与权限」中转让';
  END IF;

  INSERT INTO public.profiles (uid, display_name, role, city_keys, status)
  VALUES (v_uid, '主管理员', 'owner', '{}'::text[], 'active')
  ON CONFLICT (uid) DO UPDATE
    SET role = 'owner',
        display_name = '主管理员',
        status = 'active',
        city_keys = '{}'::text[],
        updated_at = now()
  RETURNING * INTO r;

  RETURN r;
END
$function$;

COMMENT ON FUNCTION public.claim_owner_by_login() IS '微信授权登录后一键绑定主管理员；全局唯一，一旦存在 owner 即永久拒绝，更换只能由现任 owner 转让';

-- =============================================================================
-- Part 2. 新 RPC：前端探测"是否还可绑定"（只返回布尔，不暴露码值/身份）
-- =============================================================================
CREATE OR REPLACE FUNCTION public.owner_binding_available()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'owner');
$function$;

COMMENT ON FUNCTION public.owner_binding_available() IS '是否仍可微信登录绑定主管理员；已存在 owner（含停用）即返回 false';

-- =============================================================================
-- Part 3. 作废旧激活码：窗口期防止任何持有明文者抢注
--   used_by 写入固定标记，bootstrap_available() 只数 used_by IS NULL，作废后归零。
-- =============================================================================
UPDATE public.bootstrap_codes
   SET used_by = 'disabled:owner-login-bind',
       used_at = now()
 WHERE used_by IS NULL OR used_by = '';

-- =============================================================================
-- Part 4. 让旧 claim_owner() 失效：即使有人留着明文也无法再激活
-- =============================================================================
CREATE OR REPLACE FUNCTION public.claim_owner(p_code text)
RETURNS profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RAISE EXCEPTION '激活码通道已停用：请用当前微信一键绑定主管理员';
END
$function$;

COMMENT ON FUNCTION public.claim_owner(text) IS '已停用：主管理员改为微信登录一键绑定 claim_owner_by_login()';

-- =============================================================================
-- Part 5. 授权（沿用现有角色授权口径）
-- =============================================================================
GRANT EXECUTE ON FUNCTION public.claim_owner_by_login() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owner_binding_available() TO anon, authenticated, service_role;

-- =============================================================================
-- Part 6. 验证（可读，逐条执行）
--   6.1 新函数存在
--   6.2 绑定余量应为 false（已有或已锁）
--   6.3 旧激活码应全部作废（unused=0）
--   6.4 transfer_owner 仍严格校验 owner（函数体含 app_role()='owner'）
-- =============================================================================
-- SELECT p.proname FROM pg_proc p WHERE p.proname IN ('claim_owner_by_login','owner_binding_available') ORDER BY 1;
-- SELECT public.owner_binding_available() AS can_bind;
-- SELECT count(*) AS unused_codes FROM public.bootstrap_codes WHERE used_by IS NULL OR used_by = '';
-- SELECT pg_get_functiondef('transfer_owner(text)'::regprocedure) AS transfer_def;
