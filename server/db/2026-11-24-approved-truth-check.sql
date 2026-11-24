-- migration: 2026-11-24-approved-truth-check.sql
-- 执行顺序: 8
-- 幂等: 是
-- 幂等说明: DROP CONSTRAINT IF EXISTS + ADD CONSTRAINT 重写，重复执行结果一致
-- 说明: 只替换 listings 的 CHECK 约束，不改表结构、不动数据、不改 RLS。
--
-- 背景（真机复现）：
--   管理员在核验详情页点「通过并上架」时报
--     new row for relation "listings" violates check constraint "listings_approved_truth_chk"
--   原因：脚本 1 建表时的 CHECK 约束仍要求 approved 必须有 evidence_no；
--   脚本 4 新增 evidence_images、脚本 5 改的是触发器函数，
--   但 CHECK 约束是 PostgreSQL 独立对象，不会跟着函数变化，所以仍然拦住了
--   「只上传凭证图片、不填凭证编号」的房源。
--
-- 新约束（与 utils/listing-policy.js truthCheck、脚本 5 触发器口径完全一致）：
--   approved 时要求：
--     真实性承诺 = true
--     凭证类型非空
--     （凭证编号非空 或 凭证图片非空且不是 '[]'）
--     价格有效期非空
--     publisher_kind 非空（person / org）
--   pending / rejected 不受此约束限制。
--

-- =============================================================================
-- Part 1. 删除旧约束（旧口径：必须有 evidence_no）
-- =============================================================================
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS listings_approved_truth_chk;

-- =============================================================================
-- Part 2. 按「编号或图片二选一」重建约束
-- =============================================================================
ALTER TABLE public.listings ADD CONSTRAINT listings_approved_truth_chk CHECK (
  audit_status <> 'approved'::text
  OR (
    truth_pledged IS TRUE
    AND COALESCE(evidence_type, ''::text) <> ''::text
    AND (
      COALESCE(evidence_no, ''::text) <> ''::text
      OR (
        evidence_images IS NOT NULL
        AND btrim(evidence_images) <> ''::text
        AND btrim(evidence_images) <> '[]'::text
      )
    )
    AND COALESCE(price_valid_until, ''::text) <> ''::text
    AND COALESCE(publisher_kind, ''::text) <> ''::text
  )
);

-- =============================================================================
-- Part 3. 校验（执行后可单独跑，确认约束已是新口径）
--   SELECT pg_get_constraintdef(oid)
--   FROM pg_constraint
--   WHERE conrelid = 'listings'::regclass AND conname = 'listings_approved_truth_chk';
--   期望看到：COALESCE(evidence_no, ''::text) <> ''::text) OR (evidence_images IS NOT NULL
-- =============================================================================
