-- migration: 2026-11-27-can-publish-any-login.sql
-- 执行顺序: 14
-- 幂等: 是
-- 幂等说明: CREATE OR REPLACE FUNCTION + COMMENT，重复执行结果一致，不改任何房源数据
--
-- 一句话：发布准入从「必须已有 profiles 档案」改为「登录且未被显式停用」。
--
-- 为什么改（线上故障）：
--   auth.users 里有手机号账号，但 profiles 表可能没有对应行（注册路径没写）。
--   脚本 13 的 can_publish() 要求 profiles 存在且 active，于是这类已登录账号
--   在 H5 发布页被判「当前账号不能发布」，连编辑自己房源都进不去。
--   这与业务口径「任何登录用户可发」冲突。
--
-- 安全边界（一条都不能少）：
--   1) 未登录仍返回 false；
--   2) profiles.status 明确不是 active（被停用）仍返回 false；
--   3) 真正防止未核实房源曝光的是 listings_publish_gate（approved 才 published），
--      放行入口不会让未审核房源直接上架。
--
-- 影响面：小程序与 H5 共用同一库；已上架房源不受影响；不改变任何审核结论。

-- =============================================================================
-- Part 1. 替换 can_publish()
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
    ELSE NOT EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.uid = auth.uid()::text
         AND coalesce(p.status, 'active') <> 'active'
    )
  END;
$function$;

COMMENT ON FUNCTION public.can_publish() IS
  '发布准入（2026-11-27）：登录且未被显式停用即可发布；无档案视为新用户；把关交给 listings 审核闸门';

-- =============================================================================
-- Part 2. 验证（执行后逐条跑）
-- =============================================================================
-- 匿名：应为 false
--   SELECT public.can_publish();
-- 已登录且有 active 档案：应为 true
--   SELECT public.can_publish();
-- 已登录但档案被停用：应为 false（用 set_config 注入 uid 后验证）
--   SELECT public.can_publish();
-- 函数定义确认：
--   SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname='can_publish';
