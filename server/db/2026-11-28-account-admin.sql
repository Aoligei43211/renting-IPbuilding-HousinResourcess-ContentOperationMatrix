-- migration: 2026-11-28-account-admin.sql
-- 执行顺序: 16
-- 幂等: 是
-- 幂等说明: 全部 CREATE OR REPLACE FUNCTION；不改表结构、不动既有数据（只补缺失档案）。
--
-- 一句话：主管理员在 H5 上就能看到「所有登录过的账号」，并能一键停用 / 启用、改角色。
--
-- 为什么改（线上故障）：
--   1) 用户把 13320299296 停用后想恢复，却发现后台「团队与邀请码 → 成员」里根本没有这个人：
--      成员列表查的是 public.profiles，而普通手机号登录用户从来没有 profiles 行
--      （只有扫码/领码/认领时才会写）。没有档案 = 后台看不见 = 永远改不回来。
--   2) 原来的 set_user_status / set_user_role 只 UPDATE profiles，档案不存在时直接抛「成员不存在」。
--
-- 口径：
--   1) 账号列表以 auth.users 为主表（登录过就有一行），左连 profiles 补角色与状态；
--      profiles 里有、auth.users 里没有的（如小程序 wx: 账号）也一并列出，不漏人。
--   2) 停用 / 启用、改角色遇到「没有档案」的账号，自动补一条 consumer 档案再改，不再报「成员不存在」。
--   3) 主管理员账号（role=owner）不能被别人停用，也不能停自己；这是唯一硬保护。
--   4) 停用只影响「能不能发布 / 进后台」：app_role() 只认 status='active'，
--      can_publish() 也会拒绝；找房、看房源是公开读，不受影响。
--   5) can_publish() 顺带把匿名网关身份（auth.uid()='anon'）判 false —— 之前匿名调用会返回 true，
--      虽然写库被 RLS 挡住，但语义是错的。

-- 1) 账号列表（仅主管理员）
CREATE OR REPLACE FUNCTION public.admin_list_accounts(p_query text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := public.app_role();
  v_q    text := btrim(coalesce(p_query, ''));
  v_phone text := public.norm_cn_phone(v_q);
BEGIN
  IF v_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以查看账号列表';
  END IF;

  RETURN coalesce((
    SELECT jsonb_agg(row_json ORDER BY sort_at DESC NULLS LAST)
    FROM (
      SELECT jsonb_build_object(
               'uid', coalesce(p.uid, u.id::text),
               'name', coalesce(p.display_name, u.name),
               'phone', coalesce(p.phone, public.norm_cn_phone(u.phone_number)),
               'role', coalesce(p.role, 'consumer'),
               'status', coalesce(p.status, 'active'),
               'has_profile', p.uid IS NOT NULL,
               'is_wechat', p.uid LIKE 'wx:%',
               'created_at', coalesce(p.created_at, u.created_at),
               'last_login', u.last_login,
               'listings', (SELECT count(*) FROM public.listings l WHERE l.owner_id = coalesce(p.uid, u.id::text))
             ) AS row_json,
             coalesce(u.last_login, p.created_at, u.created_at) AS sort_at
        FROM public.profiles p
        FULL OUTER JOIN auth.users u ON u.id::text = p.uid
       WHERE (u.phone_number IS NOT NULL OR p.uid IS NOT NULL)
         AND (v_q = ''
          OR coalesce(u.phone_number, '') LIKE '%' || v_q || '%'
          OR coalesce(p.phone, '') LIKE '%' || v_q || '%'
          OR coalesce(p.display_name, '') ILIKE '%' || v_q || '%'
          OR coalesce(u.name, '') ILIKE '%' || v_q || '%'
          OR (v_phone IS NOT NULL AND v_phone <> '' AND coalesce(p.phone, public.norm_cn_phone(u.phone_number), '') = v_phone))
    ) s
  ), '[]'::jsonb);
END
$function$;

COMMENT ON FUNCTION public.admin_list_accounts(text) IS '主管理员查看全部登录账号（手机号 / 微信），含角色、启停状态、发布房源数';

-- 2) 停用 / 启用（缺档案自动补，再改）
CREATE OR REPLACE FUNCTION public.set_user_status(p_uid text, p_status text)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := public.app_role();
  r public.profiles%ROWTYPE;
  v_cur  text;
BEGIN
  IF v_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以启停成员';
  END IF;
  IF p_status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION '状态不合法';
  END IF;
  IF coalesce(p_uid, '') = '' THEN
    RAISE EXCEPTION '缺少账号标识';
  END IF;
  IF p_uid = auth.uid()::text THEN
    RAISE EXCEPTION '不能停用自己';
  END IF;

  SELECT role INTO v_cur FROM public.profiles WHERE uid = p_uid;
  IF coalesce(v_cur, '') = 'owner' THEN
    RAISE EXCEPTION '不能停用主管理员账号，请先转让主管理员';
  END IF;

  IF v_cur IS NULL THEN
    -- 普通手机号用户从没写过档案：按 auth.users 补一条 consumer 档案
    INSERT INTO public.profiles (uid, display_name, phone, role, city_keys, status)
    SELECT p_uid,
           coalesce(nullif(u.name, ''), public.norm_cn_phone(u.phone_number)),
           public.norm_cn_phone(u.phone_number),
           'consumer',
           '{}'::text[],
           p_status
      FROM auth.users u
     WHERE u.id::text = p_uid;
    IF NOT FOUND THEN
      INSERT INTO public.profiles (uid, role, city_keys, status)
      VALUES (p_uid, 'consumer', '{}'::text[], p_status);
    END IF;
  END IF;

  UPDATE public.profiles
     SET status = p_status,
         updated_at = now()
   WHERE uid = p_uid
  RETURNING * INTO r;

  RETURN r;
END
$function$;

COMMENT ON FUNCTION public.set_user_status(text, text) IS '主管理员停用/启用账号；账号没有档案时自动补 consumer 档案；不能停自己或主管理员';

-- 3) 改角色（缺档案自动补）
CREATE OR REPLACE FUNCTION public.set_user_role(p_uid text, p_role text, p_city_keys text[] DEFAULT '{}'::text[])
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := public.app_role();
  r public.profiles%ROWTYPE;
  v_cur  text;
BEGIN
  IF v_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以变更成员角色';
  END IF;
  IF p_role NOT IN ('city_admin', 'landlord', 'agent', 'consumer') THEN
    RAISE EXCEPTION '角色不合法，主管理员请使用转让功能';
  END IF;
  IF coalesce(p_uid, '') = '' THEN
    RAISE EXCEPTION '缺少账号标识';
  END IF;
  IF p_uid = auth.uid()::text THEN
    RAISE EXCEPTION '不能修改自己的角色';
  END IF;

  SELECT role INTO v_cur FROM public.profiles WHERE uid = p_uid;
  IF coalesce(v_cur, '') = 'owner' THEN
    RAISE EXCEPTION '不能改主管理员的角色，请使用转让功能';
  END IF;

  IF v_cur IS NULL THEN
    INSERT INTO public.profiles (uid, display_name, phone, role, city_keys, status)
    SELECT p_uid,
           coalesce(nullif(u.name, ''), public.norm_cn_phone(u.phone_number)),
           public.norm_cn_phone(u.phone_number),
           p_role,
           coalesce(p_city_keys, '{}'::text[]),
           'active'
      FROM auth.users u
     WHERE u.id::text = p_uid;
    IF NOT FOUND THEN
      INSERT INTO public.profiles (uid, role, city_keys, status)
      VALUES (p_uid, p_role, coalesce(p_city_keys, '{}'::text[]), 'active');
    END IF;

    SELECT * INTO r FROM public.profiles WHERE uid = p_uid;
    RETURN r;
  END IF;

  UPDATE public.profiles
     SET role = p_role,
         city_keys = COALESCE(p_city_keys, '{}'::text[]),
         updated_at = now()
   WHERE uid = p_uid
  RETURNING * INTO r;

  RETURN r;
END
$function$;

COMMENT ON FUNCTION public.set_user_role(text, text, text[]) IS '主管理员改角色；账号没有档案时自动补一条再改；不能改自己或主管理员';

-- 4) 匿名不算登录：can_publish 对网关匿名身份明确返回 false
CREATE OR REPLACE FUNCTION public.can_publish()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN coalesce(auth.uid()::text, '') IN ('', 'anon') THEN false
    ELSE NOT EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.uid = auth.uid()::text
         AND coalesce(p.status, 'active') <> 'active'
    )
  END
$function$;

COMMENT ON FUNCTION public.can_publish() IS '能否发布：登录且未被停用；匿名（uid=anon）一律 false';
