-- migration: 2026-11-24-evidence-images.sql
-- 执行顺序: 4
-- 幂等: 是
-- 说明: ADD COLUMN IF NOT EXISTS，可重复执行
--
-- 目的：房源真实性凭证支持上传图片。
--   发布端把凭证图片（委托/产证/核验码截图）上传到 shared 存储，路径 JSON 存入
--   listings.evidence_images；该列是敏感列，仅管理员核验时通过 select('*') 读取，
--   不进入公开读白名单（utils/listings.js PUBLIC_COLUMNS）也不进入 listings_public 视图。
--
-- 安全边界（务必保持）：
--   1. evidence_images 绝不加入 listings_public 视图——找房用户抓包也拿不到。
--   2. evidence_images 不是审核触发列：改凭证图片不应把已核验房源打回 pending，
--      除非同时改了价格/事实（由脚本 1 的 lst_reset_audit_on_change 触发器负责）。
--   3. 只加列，不改任何 RLS 策略（列级读取沿用表级策略，管理员/本人可见）。

-- =============================================================================
-- Part 1. 新增凭证图片列
-- =============================================================================
ALTER TABLE listings ADD COLUMN IF NOT EXISTS evidence_images text;

COMMENT ON COLUMN listings.evidence_images IS
  '真实性凭证图片云存储路径 JSON 数组；敏感，仅管理员核验可见，禁止出现在公开读结果/视图';


-- =============================================================================
-- Part 2. 验证查询（执行后核对）
-- =============================================================================

-- 2.1 列是否存在（应返回 1 行 evidence_images / text）
-- SELECT column_name, data_type
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'listings'
--   AND column_name = 'evidence_images';

-- 2.2 确认公开视图【不含】该列（下面查询应返回 0 行；若返回 1 行说明视图被污染，须立即修）
-- SELECT column_name
-- FROM information_schema.view_columns
-- WHERE table_schema = 'public' AND view_name = 'listings_public'
--   AND column_name = 'evidence_images';
