-- migration: 2026-11-24-trigger-evidence-images.sql
-- 执行顺序: 5
-- 幂等: 是
-- 说明: CREATE OR REPLACE FUNCTION 可直接重复执行，不重建触发器、不动数据、不改 RLS。
--
-- 目的：让云端真实性闸门与前端口径一致。
--   脚本 1 的 lst_enforce_listing_integrity() 只认 evidence_no，导致用户已经
--   选择凭证类型、上传凭证图片、勾选承诺和价格有效期后，仍报：
--     invalid input syntax? 不是；真实报错是
--     "真实性信息不完整：需真实性承诺 + 凭证类型 + 凭证编号 + 价格有效期"
--   脚本 4 虽然新增了 evidence_images 列，但没改触发器，所以生产仍按旧规则拒绝。
--
-- 新规则（与 utils/listing-policy.js truthCheck 完全对齐）：
--   真实性承诺 + 凭证类型 +（凭证编号 或 凭证图片）+ 价格有效期 即可提交；
--   INSERT 仍然强制 offline + pending，用户只提交给管理员审核，不会直接公开。
--

-- =============================================================================
-- Part 1. 替换触发器函数：凭证图片可作为有效凭证
--   只替换函数体；现有 trg_listings_integrity_ins/upd 自动引用新版本。
-- =============================================================================
CREATE OR REPLACE FUNCTION lst_enforce_listing_integrity()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin       boolean := lst_is_admin();
  v_content_chg boolean;
  v_has_evidence boolean;
BEGIN
  -- 联系方式永不公开展示
  NEW.show_phone := false;

  -- 凭证编号或凭证图片二选一即可；空字符串、NULL、'[]' 都视为没有图片凭证。
  v_has_evidence := COALESCE(NEW.evidence_no, '') <> ''
                 OR (NEW.evidence_images IS NOT NULL
                     AND btrim(NEW.evidence_images) <> ''
                     AND btrim(NEW.evidence_images) <> '[]');

  IF TG_OP = 'INSERT' THEN
    -- 归属不可伪造
    IF auth.uid() IS NOT NULL THEN
      NEW.owner_id := auth.uid();
    END IF;
    -- 任何来源新发布都先下架 + 待核验，审核只能走 UPDATE
    NEW.status       := 'offline';
    NEW.audit_status := 'pending';
    NEW.audit_note   := '';
    NEW.audited_by   := NULL;
    NEW.audited_at   := NULL;
    -- 真实性闸门（服务端版，对齐 utils/listing-policy.js truthCheck）
    IF NEW.truth_pledged IS NOT TRUE
       OR COALESCE(NEW.evidence_type, '') = ''
       OR NOT v_has_evidence
       OR COALESCE(NEW.price_valid_until, '') = '' THEN
      RAISE EXCEPTION '真实性信息不完整：需真实性承诺 + 凭证类型 + （凭证编号或凭证图片）+ 价格有效期'
        USING ERRCODE = '23514';
    END IF;
    -- 身份必填：决定联系分流
    IF COALESCE(NEW.publisher_kind, '') = '' OR COALESCE(NEW.publisher_type, '') = '' THEN
      RAISE EXCEPTION '发布者身份未标注：必须标明中介/二房东/托管代运营/房东等身份'
        USING ERRCODE = '23514';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- 审核留痕只允许管理员写
  IF NOT v_admin THEN
    IF NEW.audit_status IN ('approved', 'rejected')
       AND NEW.audit_status IS DISTINCT FROM OLD.audit_status THEN
      NEW.audit_status := OLD.audit_status;
    END IF;
    NEW.audit_note := OLD.audit_note;
    NEW.audited_by := OLD.audited_by;
    NEW.audited_at := OLD.audited_at;
  ELSIF NEW.audit_status IS DISTINCT FROM OLD.audit_status
        AND NEW.audit_status IN ('approved', 'rejected') THEN
    NEW.audited_by := auth.uid();
    NEW.audited_at := now();
  END IF;

  -- 实质内容变更 → 已核验房源自动回退待核验（防低价引流）
  -- 注意：evidence_images 刻意不列入 v_content_chg，避免仅改凭证图片就回退审核。
  IF NOT v_admin THEN
    v_content_chg :=
         NEW.price             IS DISTINCT FROM OLD.price
      OR NEW.price_unit        IS DISTINCT FROM OLD.price_unit
      OR NEW.price_valid_until IS DISTINCT FROM OLD.price_valid_until
      OR NEW.publisher_type    IS DISTINCT FROM OLD.publisher_type
      OR NEW.publisher_kind    IS DISTINCT FROM OLD.publisher_kind
      OR NEW.evidence_type     IS DISTINCT FROM OLD.evidence_type
      OR NEW.evidence_no       IS DISTINCT FROM OLD.evidence_no
      OR NEW.truth_pledged     IS DISTINCT FROM OLD.truth_pledged
      OR NEW.title             IS DISTINCT FROM OLD.title
      OR NEW.area              IS DISTINCT FROM OLD.area
      OR NEW.images            IS DISTINCT FROM OLD.images;
    IF v_content_chg AND OLD.audit_status = 'approved' THEN
      NEW.audit_status := 'pending';
      NEW.audit_note   := '内容变更，待重新核验';
      NEW.audited_by   := NULL;
      NEW.audited_at   := NULL;
    END IF;
    -- 已核验房源不得被非管理员移除真实性要素（同样允许图片凭证）
    IF NEW.audit_status = 'approved' AND (
         NEW.truth_pledged IS NOT TRUE
      OR COALESCE(NEW.evidence_type, '') = ''
      OR NOT v_has_evidence
      OR COALESCE(NEW.price_valid_until, '') = '' ) THEN
      RAISE EXCEPTION '已核验房源不得移除真实性凭证' USING ERRCODE = '23514';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION lst_enforce_listing_integrity() IS
  '房源真实性/审核态服务端兜底：凭证编号或凭证图片二选一；禁止自审通过；改价自动回 pending；电话恒不公开';


-- =============================================================================
-- Part 2. 验证查询（每条单独提交）
-- =============================================================================

-- 2.1 函数体应包含 evidence_images，且不再出现旧错误文案（应返回 1 行 / 0 行）
-- SELECT count(*) AS has_evidence_images_version
-- FROM pg_proc
-- WHERE proname = 'lst_enforce_listing_integrity'
--   AND pg_get_functiondef(oid) LIKE '%evidence_images%';
--
-- SELECT count(*) AS old_message_left
-- FROM pg_proc
-- WHERE proname = 'lst_enforce_listing_integrity'
--   AND pg_get_functiondef(oid) LIKE '%需真实性承诺 + 凭证类型 + 凭证编号 + 价格有效期%';

-- 2.2 两个 BEFORE 触发器仍绑定在 listings 上（应返回 2 行）
-- SELECT tgname, tgrelid::regclass AS tbl
-- FROM pg_trigger
-- WHERE tgname IN ('trg_listings_integrity_ins', 'trg_listings_integrity_upd')
--   AND NOT tgisinternal;

-- 2.3 新发布仍强制待核验（抽样，不应有 pending 却 published 的行）
-- SELECT count(*) AS bad_public_pending
-- FROM listings
-- WHERE audit_status = 'pending' AND status = 'published';
