-- migration: 2026-11-24-city-admin-invite-only.sql
-- 执行顺序: 7
-- 幂等: 是
-- 说明: 只 CREATE OR REPLACE 一个函数，可重复执行；不改表结构、不改 RLS、不删数据。
--
-- 目的：邀请码只用于城市管理员。
--   房东 / 经纪人 / 普通用户统一为「个人用户」（consumer），微信登录即可，
--   发布身份（房东/二房东/托管中介/经纪人/资产法拍）在发布房源时按条选择，
--   不再需要邀请码开通角色。只有城市管理员需要邀请码激活。
--
-- 安全边界：
--   - 只有 owner 能创建城市管理员邀请码（沿用原逻辑：city_admin 不能创建 city_admin）。
--   - create_invite 的 p_role 仅接受 city_admin，其它角色一律拒绝。
--   - redeem_invite 不改：它本就不允许 owner 通过邀请码授予，city_admin 仍可正常兑换。

-- =============================================================================
-- Part 1. 收紧 create_invite：只允许生成城市管理员邀请码
-- =============================================================================
CREATE OR REPLACE FUNCTION public.create_invite(
  p_role text,
  p_city_keys text[] DEFAULT '{}'::text[],
  p_max_uses integer DEFAULT 1,
  p_note text DEFAULT NULL::text,
  p_days integer DEFAULT 30
)
RETURNS invite_codes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid TEXT := auth.uid()::text;
  v_role TEXT := public.app_role();
  v_code TEXT;
  v_uses INTEGER;
  v_days INTEGER;
  r public.invite_codes%ROWTYPE;
BEGIN
  -- 关键收紧：邀请码只用于城市管理员。
  -- 房东/经纪人/普通用户都是个人用户，微信登录即可，发布身份在发布房源时确定。
  -- 只有主管理员能生成邀请码；城市管理员一律不能生成（不存在城市管理员发城市管理员邀请码的场景）。
  IF v_role <> 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以生成城市管理员邀请码';
  END IF;

  IF COALESCE(p_role, '') <> 'city_admin' THEN
    RAISE EXCEPTION '邀请码仅用于城市管理员；房东/经纪人/普通用户无需邀请码，直接登录即可';
  END IF;

  v_uses := LEAST(GREATEST(COALESCE(p_max_uses, 1), 1), 100);
  v_days := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_code := 'I' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 9));

  INSERT INTO public.invite_codes (code, role, city_keys, created_by, max_uses, note, expires_at)
  VALUES (v_code, p_role, COALESCE(p_city_keys, '{}'::text[]), v_uid, v_uses, p_note, now() + make_interval(days => v_days))
  RETURNING * INTO r;
  RETURN r;
END
$function$;

COMMENT ON FUNCTION public.create_invite(text, text[], integer, text, integer) IS '仅主管理员可生成城市管理员邀请码；房东/经纪人/普通用户为个人用户无需邀请码';

-- =============================================================================
-- Part 2. 验证（可读）
--   SELECT pg_get_functiondef('create_invite(text,text[],integer,text,integer)'::regprocedure);
--   应包含：COALESCE(p_role, '') <> 'city_admin'
-- =============================================================================
