-- migration: 2026-12-02-listing-delete-policy.sql
-- 执行顺序: 17
-- 幂等: 是
-- 幂等说明: 两条 DROP POLICY IF EXISTS + CREATE POLICY；只加删除策略，不改表结构、不动数据。
--
-- 问题：listings 表此前只有 SELECT / INSERT / UPDATE 策略，没有 DELETE 策略。
-- anon / authenticated 角色虽然被 GRANT 了 DELETE，但 RLS 默认拒绝 → DELETE 静默
-- 命中 0 行 → PostgREST 返回 204 → 前端以为删掉了，刷新后房源还在。
-- 表现：「已删除过后房源还在」，且没有任何报错。
--
-- 修复：补两条 DELETE 策略（房主删自己的、管理员删管辖城市的），
-- 前端同时改为 return=representation 并校验返回行数，避免以后再静默假成功。
--
-- 执行：一条一条跑（不要多语句一起提交）。
-- 幂等：先 DROP POLICY IF EXISTS 再 CREATE。

-- ---------- 1. 房主删自己的房源 ----------
DROP POLICY IF EXISTS listings_owner_delete ON public.listings;

CREATE POLICY listings_owner_delete ON public.listings
  FOR DELETE
  USING (owner_id = auth.uid());

COMMENT ON POLICY listings_owner_delete ON public.listings IS
  '删除准入：只能删自己发布的房源（硬删除，删后不可恢复）';

-- ---------- 2. 管理员删管辖城市的房源 ----------
DROP POLICY IF EXISTS listings_admin_delete ON public.listings;

CREATE POLICY listings_admin_delete ON public.listings
  FOR DELETE
  USING (lst_is_admin() AND lst_scope_city(city));

COMMENT ON POLICY listings_admin_delete ON public.listings IS
  '删除准入：owner / city_admin 可删自己管辖城市的房源';

-- 验证（应为 2 行，command = DELETE）：
--   SELECT policyname, cmd, qual FROM pg_policies
--   WHERE schemaname = 'public' AND tablename = 'listings' AND cmd = 'DELETE';
