-- migration: 2026-11-26-publish-gate.sql
-- 执行顺序: 12
-- 幂等: 是
-- 幂等说明: CREATE OR REPLACE FUNCTION + DROP POLICY IF EXISTS / CREATE POLICY，重复执行结果一致，不改动已有房源数据
-- 说明: 发布准入闸门。原来 listings_owner_insert 只校验 owner_id = auth.uid()，等于「任何登录用户都能发布」。
--       本脚本叠加 can_publish()，把发布收为邀请制：主管理员/城市管理员，或被邀请过的人。
--
-- 背景（为什么要收）：
--   住建部《关于整顿规范住房租赁市场秩序的意见》（建房规〔2019〕10 号）把「网络信息平台」
--   和经纪机构、租赁企业并列为需办理市场主体登记的对象，并要求平台核验发布主体身份。
--   在拿不到营业执照与住建备案前，平台一旦对陌生人开放发布，性质就从「信息展示」
--   变成「经营性的房源发布平台」。收紧入口是成本最低、也最容易被举证的一步。
--
-- 口径（与前端文案一致）：
--   1) owner / city_admin 直接可发（管理员代发、核验）；
--   2) 被邀请过的账号可发（referral_bindings 有绑定，或 profiles.invited_by 非空）；
--   3) 其余账号一律拒绝——包括自己注册、自己找上门的陌生人。
--   4) 拒绝后由主管理员邀请进来自动放行，不需要单独改数据。
--
-- 安全边界：
--   - 判定放服务端 RLS，前端只做提示，绕过前端也发不进去。
--   - SECURITY DEFINER 绕过 referral_bindings 的「RLS 全开 0 policy」，否则判定永远为 false。
--   - 只读判定，不返回任何人的身份信息给调用方。
--
-- 影响面：
--   - 小程序与 H5 共用同一库，本条对两端同时生效。
--   - 已上线的房源不受影响（只约束 INSERT，不动 SELECT/UPDATE）。
--   - 老账号若在归因功能上线前注册、没有邀请人，将无法再发新房源；需要时由主管理员
--     用 growth 页的邀请码绑定，或直接把角色调成 city_admin。

-- =============================================================================
-- Part 1. 准入判定
-- =============================================================================

CREATE OR REPLACE FUNCTION public.can_publish()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN coalesce(auth.uid()::text, '') = '' THEN false
    ELSE
      EXISTS (
        SELECT 1 FROM public.profiles p
         WHERE p.uid = auth.uid()::text
           AND coalesce(p.status, 'active') = 'active'
           AND coalesce(p.role, '') IN ('owner', 'city_admin')
      )
      OR EXISTS (
        SELECT 1 FROM public.referral_bindings b
         WHERE b.invitee_uid = auth.uid()::text
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles p
         WHERE p.uid = auth.uid()::text
           AND coalesce(p.invited_by, '') <> ''
      )
  END;
$function$;

COMMENT ON FUNCTION public.can_publish() IS '发布准入：owner/city_admin 或已绑定邀请人的账号为 true；与 listings_owner_insert 的 WITH CHECK 叠加使用';

-- =============================================================================
-- Part 2. 收紧插入策略
-- =============================================================================

DROP POLICY IF EXISTS listings_owner_insert ON public.listings;

CREATE POLICY listings_owner_insert ON public.listings
  FOR INSERT
  WITH CHECK (owner_id = auth.uid()::text AND public.can_publish());

COMMENT ON POLICY listings_owner_insert ON public.listings IS '发布准入：本人发布 + 邀请制（can_publish）。陌生人注册后未受邀不得发布';

-- =============================================================================
-- Part 3. 授权（只给执行权，不给任何表）
-- =============================================================================

REVOKE ALL ON FUNCTION public.can_publish() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_publish() TO anon, authenticated, service_role;

-- =============================================================================
-- Part 4. 验证（执行后逐条跑）
--   4.1 函数就位
--     SELECT proname FROM pg_proc WHERE proname = 'can_publish';
--     -- 期望：1 行
--
--   4.2 策略已叠加（with_check 里必须出现 can_publish）
--     SELECT policyname, with_check FROM pg_policies
--      WHERE schemaname='public' AND tablename='listings' AND cmd='INSERT';
--     -- 期望：1 行，with_check 含 can_publish()
--
--   4.3 当前身份判定
--     SELECT public.app_role() AS role, public.can_publish() AS can_publish;
--     -- 期望：owner → true
--
--   4.4 未登录判定
--     SELECT public.can_publish();  -- 匿名调用（无 Bearer）
--     -- 期望：false，不报错
--
--   4.5 陌生人插入被拒（用非 owner、无邀请人的账号 token 试）
--     -- 期望：new row violates row-level security policy for table "listings"
-- =============================================================================
