-- migration: 2026-11-22-listing-identity-audit.sql
-- 执行顺序: 1
-- 幂等: 是
-- =============================================================================
-- 房源身份 / 真实性核验 / 联系分流 —— 云端数据库迁移脚本
-- 项目：河栋 · 本地房产租售小程序（原生微信小程序 + WorkBuddy Cloud / PostgreSQL）
-- 日期：2026-11-22
-- 目标数据库：PostgreSQL 12+（Supabase / PostgREST 风格，需已存在 auth.uid()）
-- =============================================================================
--
-- 【为什么需要这份脚本】
--   本仓库只保存小程序前端与 Node 服务，数据库表结构 / RLS / RPC 均在云端 SQL
--   编辑器里、不在 Git 中。2026-11-22 的前端改造新增了「发布者身份、真实性凭证、
--   管理员核验后上架、联系分流」四类业务规则，云端必须同步执行本脚本，否则：
--     - 新增列不存在 → 发布报错 / listListings 的 eq('audit_status') 报错
--     - 旧 RLS 只按 status 公开 → 未核验房源直接暴露
--     - 本人可 UPDATE 自己房源 → 可自行把 audit_status 写成 approved 绕过核验
--
-- 【执行方式】
--   在云端 SQL 编辑器里整段执行一次即可；脚本全程幂等，重复执行不会产生
--   重复列 / 重复策略 / 重复触发器。建议先在测试库执行「Part 7 验证查询」。
--   事务：若编辑器支持，可用 BEGIN; ... COMMIT; 包裹；单条失败不会留下半成品。
--
-- 【执行顺序】
--   Part 0 辅助函数 → Part 1 新增列 → Part 2 约束/索引 → Part 3 触发器
--   → Part 4 RLS 策略 → Part 5 旧数据迁移 → Part 6 可选列级视图 → Part 7 验证
--
-- 【重要：安全边界】
--   RLS 是行级过滤，无法隐藏列。前端已把公开读改成「显式列白名单」（不拉
--   building / business_phone / evidence_no 等），但恶意客户端仍可直接请求
--   select=*。要根治列泄漏，请启用 Part 6 的 listings_public 视图，并按注释
--   把公开读切到视图。两者叠加才叫「楼栋号与联系方式真正隐藏」。
--
-- 【回滚模板】（仅在需要整体撤销时手工执行，默认不执行）
--   DROP TRIGGER IF EXISTS trg_listings_integrity_ins ON listings;
--   DROP TRIGGER IF EXISTS trg_listings_integrity_upd ON listings;
--   DROP FUNCTION IF EXISTS lst_enforce_listing_integrity();
--   DROP FUNCTION IF EXISTS lst_admin_can_lead(text, text);
--   DROP FUNCTION IF EXISTS lst_scope_city(text);
--   DROP FUNCTION IF EXISTS lst_is_owner();
--   DROP FUNCTION IF EXISTS lst_is_admin();
--   DROP VIEW IF EXISTS listings_public;
--   -- 列与 policy 建议按需手工 DROP，避免误删业务数据。
-- =============================================================================


-- =============================================================================
-- Part 0. 辅助函数（SECURITY DEFINER，服务端判定角色，客户端不可伪造）
--   用 lst_ 前缀，避免与云端已有的 app_role()/app_cities()/app_can_city() 冲突。
--   SET search_path = public 防止 search_path 劫持；auth.uid() 为全限定名不受影响。
-- =============================================================================

-- 是否为主管理员 / 城市管理员（含禁用状态校验）
CREATE OR REPLACE FUNCTION lst_is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE uid = auth.uid()
      AND COALESCE(status, '') <> 'disabled'
      AND role IN ('owner', 'city_admin')
  );
$$;

-- 是否为主管理员（全国范围）
CREATE OR REPLACE FUNCTION lst_is_owner()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE uid = auth.uid()
      AND COALESCE(status, '') <> 'disabled'
      AND role = 'owner'
  );
$$;

-- 管理员是否可管理某城市：主管理员全国；城市管理员按 profiles.city_keys 收窄
CREATE OR REPLACE FUNCTION lst_scope_city(p_city text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE uid = auth.uid()
      AND COALESCE(status, '') <> 'disabled'
      AND role IN ('owner', 'city_admin')
      AND (
        role = 'owner'
        OR COALESCE(p_city, '') = ANY (COALESCE(city_keys, ARRAY[]::text[]))
      )
  );
$$;

-- 管理员是否可读某条线索：
--   主管理员全国可读；城市管理员按线索 city 或 owner_code 里的 ADMIN::<城市> 收窄。
--   'ADMIN::北京' 从第 8 个字符起是城市名（A1 D2 M3 I4 N5 :6 :7 北8）。
CREATE OR REPLACE FUNCTION lst_admin_can_lead(p_city text, p_owner_code text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE uid = auth.uid()
      AND COALESCE(status, '') <> 'disabled'
      AND role IN ('owner', 'city_admin')
      AND (
        role = 'owner'
        OR COALESCE(p_city, '') = ANY (COALESCE(city_keys, ARRAY[]::text[]))
        OR (
          COALESCE(p_owner_code, '') LIKE 'ADMIN::%'
          AND substring(p_owner_code from 8) = ANY (COALESCE(city_keys, ARRAY[]::text[]))
        )
      )
  );
$$;

COMMENT ON FUNCTION lst_is_admin() IS '房源核验：是否主管理员/城市管理员（服务端判定）';
COMMENT ON FUNCTION lst_admin_can_lead(text, text) IS '线索受理：管理员按城市或 ADMIN::<城市> 受理码收窄';


-- =============================================================================
-- Part 1. 新增列（IF NOT EXISTS，可重复执行）
--   命名与前端 utils/listings.js createListing 落库字段一一对应。
-- =============================================================================

-- ---------- listings：发布者身份 ----------
ALTER TABLE listings ADD COLUMN IF NOT EXISTS publisher_type   text;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS publisher_kind   text;
-- ---------- listings：真实性凭证 ----------
ALTER TABLE listings ADD COLUMN IF NOT EXISTS evidence_type    text;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS evidence_no      text;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS truth_pledged    boolean NOT NULL DEFAULT false;
-- ---------- listings：敏感信息（仅留存 / 后台核验可见，不对外展示）----------
ALTER TABLE listings ADD COLUMN IF NOT EXISTS building         text;
-- ---------- listings：合规必载事项（前端 createListing 会写 disclosure，原表缺列）----------
ALTER TABLE listings ADD COLUMN IF NOT EXISTS disclosure       text NOT NULL DEFAULT '';

-- ---------- listings：核验状态机 ----------
ALTER TABLE listings ADD COLUMN IF NOT EXISTS audit_status     text NOT NULL DEFAULT 'pending';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS audit_note       text NOT NULL DEFAULT '';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS audited_by       text;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS audited_at       timestamptz;

COMMENT ON COLUMN listings.publisher_type  IS '发布者身份 key：landlord/owner/subletter/operator/agent/renovation/auction/asset_auction';
COMMENT ON COLUMN listings.publisher_kind  IS 'person=个人房东(咨询归管理员) / org=机构(咨询归推送者)；决定联系分流';
COMMENT ON COLUMN listings.evidence_type   IS '真实性凭证类型 key：verify_code/entrust/property_cert/business_license/auction_notice/other';
COMMENT ON COLUMN listings.evidence_no     IS '凭证编号，敏感：仅后台核验可见，禁止出现在公开读结果';
COMMENT ON COLUMN listings.truth_pledged   IS '发布者真实性承诺（真实房源、真实价格、实景图、面积口径如实）';
COMMENT ON COLUMN listings.building        IS '楼栋号/门牌，敏感：仅发布留存与后台核验，找房端严禁展示';
COMMENT ON COLUMN listings.disclosure     IS '合规说明（必载事项+AI标识），随房源公开展示';
COMMENT ON COLUMN listings.audit_status    IS 'pending 待核验 / approved 已核验可公开 / rejected 驳回';
COMMENT ON COLUMN listings.audit_note      IS '审核备注（含"价格已修改，待重新核验"等系统留痕）';
COMMENT ON COLUMN listings.audited_by      IS '审核人 uid，由触发器强制写 auth.uid()，客户端不可伪造';
COMMENT ON COLUMN listings.audited_at      IS '审核时间，由触发器强制写 now()';

-- ---------- leads / inquiries：联系分流路由 ----------
ALTER TABLE leads     ADD COLUMN IF NOT EXISTS contact_route text NOT NULL DEFAULT 'publisher';
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS contact_route text NOT NULL DEFAULT 'publisher';
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS owner_code    text;

COMMENT ON COLUMN leads.contact_route     IS 'publisher=直达推送者 / admin=城市或主管理员受理（个人房东）';
COMMENT ON COLUMN inquiries.contact_route IS '同 leads.contact_route，便于后台按待受理筛选';
COMMENT ON COLUMN inquiries.owner_code    IS '受理方编码：机构为发布者 uid，个人房东为 ADMIN::<城市>';


-- =============================================================================
-- Part 2. 约束与索引（DO 块保证幂等）
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_audit_status_chk') THEN
    ALTER TABLE listings ADD CONSTRAINT listings_audit_status_chk
      CHECK (audit_status IN ('pending', 'approved', 'rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_publisher_kind_chk') THEN
    ALTER TABLE listings ADD CONSTRAINT listings_publisher_kind_chk
      CHECK (publisher_kind IS NULL OR publisher_kind IN ('person', 'org'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_publisher_type_chk') THEN
    ALTER TABLE listings ADD CONSTRAINT listings_publisher_type_chk
      CHECK (publisher_type IS NULL OR publisher_type IN (
        'landlord','owner','subletter','operator','agent','renovation','auction','asset_auction'
      ));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_evidence_type_chk') THEN
    ALTER TABLE listings ADD CONSTRAINT listings_evidence_type_chk
      CHECK (evidence_type IS NULL OR evidence_type IN (
        'verify_code','entrust','property_cert','business_license','auction_notice','other'
      ));
  END IF;
  -- 已公开（approved）的房源必须完整具备真实性要素，防止绕过前端校验直接落库
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_approved_truth_chk') THEN
    ALTER TABLE listings ADD CONSTRAINT listings_approved_truth_chk
      CHECK (
        audit_status <> 'approved' OR (
          truth_pledged IS TRUE
          AND COALESCE(evidence_type, '') <> ''
          AND COALESCE(evidence_no, '') <> ''
          AND COALESCE(price_valid_until, '') <> ''
          AND COALESCE(publisher_kind, '') <> ''
        )
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leads_contact_route_chk') THEN
    ALTER TABLE leads ADD CONSTRAINT leads_contact_route_chk
      CHECK (contact_route IN ('publisher', 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inquiries_contact_route_chk') THEN
    ALTER TABLE inquiries ADD CONSTRAINT inquiries_contact_route_chk
      CHECK (contact_route IN ('publisher', 'admin'));
  END IF;
END $$;

-- 公开读与管理端审核队列的复合索引
CREATE INDEX IF NOT EXISTS idx_listings_public_feed
  ON listings (status, audit_status, city, vertical, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_listings_audit_queue
  ON listings (audit_status, city, created_at DESC)
  WHERE audit_status = 'pending';
CREATE INDEX IF NOT EXISTS idx_listings_owner
  ON listings (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_admin_route
  ON leads (contact_route, city, created_at DESC)
  WHERE contact_route = 'admin';


-- =============================================================================
-- Part 3. 触发器：服务端兜底（最关键）
--   前端的所有「强制勾选 / 待核验 / 隐藏电话」都可被绕过，这里在数据库层兜死：
--     INSERT：一律 offline + pending；真实性要素不全直接拒绝；show_phone=false；
--             owner_id 强制取 auth.uid()；审核留痕清空。
--     UPDATE：非管理员不得写 approved/rejected、不得写审核留痕；
--             改价/改身份/改凭证/改标题/改面积/改图片 → 自动回 pending 重新核验；
--             管理员写审核结论时，audited_by/audited_at 由服务端覆盖（防伪造）；
--             show_phone 恒 false；updated_at 由服务端维护。
-- =============================================================================

CREATE OR REPLACE FUNCTION lst_enforce_listing_integrity()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin       boolean := lst_is_admin();
  v_content_chg boolean;
BEGIN
  -- (1) 联系方式永不公开展示（用户明确要求：楼栋号与联系方式隐藏）
  NEW.show_phone := false;

  IF TG_OP = 'INSERT' THEN
    -- (2) 归属不可伪造
    IF auth.uid() IS NOT NULL THEN
      NEW.owner_id := auth.uid();
    END IF;
    -- (3) 任何来源（含管理员）新发布的房源一律先下架 + 待核验，审核只能走 UPDATE
    NEW.status       := 'offline';
    NEW.audit_status := 'pending';
    NEW.audit_note   := '';
    NEW.audited_by   := NULL;
    NEW.audited_at   := NULL;
    -- (4) 真实性闸门（服务端版，对齐 utils/listing-policy.js truthCheck）
    IF NEW.truth_pledged IS NOT TRUE
       OR COALESCE(NEW.evidence_type, '') = ''
       OR COALESCE(NEW.evidence_no, '') = ''
       OR COALESCE(NEW.price_valid_until, '') = '' THEN
      RAISE EXCEPTION '真实性信息不完整：需真实性承诺 + 凭证类型 + 凭证编号 + 价格有效期'
        USING ERRCODE = '23514';
    END IF;
    -- (5) 身份必填：决定联系分流，缺失则拒绝
    IF COALESCE(NEW.publisher_kind, '') = '' OR COALESCE(NEW.publisher_type, '') = '' THEN
      RAISE EXCEPTION '发布者身份未标注：必须标明中介/二房东/托管代运营/房东等身份'
        USING ERRCODE = '23514';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- ---------------- UPDATE ----------------
  -- (6) 审核留痕只允许管理员写，且结论由服务端落 audited_by/audited_at
  IF NOT v_admin THEN
    -- 禁止非管理员把审核态改成 approved / rejected（撤销越权写入，回到旧值）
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

  -- (7) 实质内容变更 → 已核验房源自动回退待核验（防「低价引流、高价成交」/ 换图换身份）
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
    -- (8) 已核验房源不得被非管理员绕过真实性要素
    IF NEW.audit_status = 'approved' AND (
         NEW.truth_pledged IS NOT TRUE
      OR COALESCE(NEW.evidence_no, '') = ''
      OR COALESCE(NEW.evidence_type, '') = ''
      OR COALESCE(NEW.price_valid_until, '') = '' ) THEN
      RAISE EXCEPTION '已核验房源不得移除真实性凭证' USING ERRCODE = '23514';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_listings_integrity_ins ON listings;
CREATE TRIGGER trg_listings_integrity_ins
  BEFORE INSERT ON listings
  FOR EACH ROW EXECUTE FUNCTION lst_enforce_listing_integrity();

DROP TRIGGER IF EXISTS trg_listings_integrity_upd ON listings;
CREATE TRIGGER trg_listings_integrity_upd
  BEFORE UPDATE ON listings
  FOR EACH ROW EXECUTE FUNCTION lst_enforce_listing_integrity();

COMMENT ON FUNCTION lst_enforce_listing_integrity() IS
  '房源真实性/审核态服务端兜底：禁止自审通过、改价自动回 pending、电话恒不公开';


-- =============================================================================
-- Part 4. RLS 策略重放（DROP + CREATE，幂等）
--   说明：多条 SELECT policy 之间是 OR 关系。
--     A 公开读：仅 status=published AND audit_status=approved（未核验不曝光）
--     B 本人：可读/写自己的全部状态房源（管理端「我的房源」）
--     C 管理员：按城市收窄，可读/审核本城（主管理员全国）
--   注意：启用 RLS 不会改变表级 GRANT，历史已配置的 GRANT 保持不变。
-- =============================================================================

ALTER TABLE listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads     ENABLE ROW LEVEL SECURITY;
ALTER TABLE inquiries ENABLE ROW LEVEL SECURITY;

-- ---------- listings ----------
-- 关键：PostgreSQL 多条同命令 policy 之间是 OR 关系。云端历史上已存在较宽松的
-- 公开读策略（如 USING(status='published')），若只 ADD 不清理，新的
-- 「published + approved」收紧会被 OR 架空，未核验房源仍然曝光。
-- 因此先清空 listings 上的全部旧策略，再按下面 6 条完整重建（覆盖公开/本人/管理员）。
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'listings'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.listings', r.policyname);
  END LOOP;
END $$;

CREATE POLICY listings_public_read ON listings
  FOR SELECT TO anon, authenticated
  USING (status = 'published' AND audit_status = 'approved');

CREATE POLICY listings_owner_select ON listings
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY listings_owner_insert ON listings
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

-- 本人可改价 / 上下架（真实权限在 Part 3 触发器里被约束，不得自审通过）
CREATE POLICY listings_owner_update ON listings
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY listings_admin_select ON listings
  FOR SELECT TO authenticated
  USING (lst_is_admin() AND lst_scope_city(city));

CREATE POLICY listings_admin_update ON listings
  FOR UPDATE TO authenticated
  USING (lst_is_admin() AND lst_scope_city(city))
  WITH CHECK (lst_is_admin() AND lst_scope_city(city));

-- ---------- leads：管理员受理个人房东（ADMIN::<城市>）咨询 ----------
-- 保留历史「本人 owner_code 可读 / 匿名可 INSERT」策略，仅补管理员受理策略。
DROP POLICY IF EXISTS leads_admin_read ON leads;
CREATE POLICY leads_admin_read ON leads
  FOR SELECT TO authenticated
  USING (lst_admin_can_lead(city, owner_code));

-- ---------- inquiries：同上 ----------
DROP POLICY IF EXISTS inquiries_admin_read ON inquiries;
CREATE POLICY inquiries_admin_read ON inquiries
  FOR SELECT TO authenticated
  USING (lst_admin_can_lead(city, owner_code));

GRANT SELECT, INSERT, UPDATE ON listings  TO authenticated;
GRANT SELECT                  ON listings  TO anon;
GRANT SELECT, INSERT, UPDATE ON leads     TO authenticated;
GRANT SELECT, INSERT          ON leads     TO anon;
GRANT SELECT, INSERT, UPDATE ON inquiries TO authenticated;
GRANT SELECT, INSERT          ON inquiries TO anon;
GRANT EXECUTE ON FUNCTION lst_is_admin(), lst_is_owner(), lst_scope_city(text),
                          lst_admin_can_lead(text, text)
  TO anon, authenticated;


-- =============================================================================
-- Part 5. 旧数据迁移（安全默认：一律待核验，不自动公开）
--   audit_status 已带 DEFAULT 'pending'，旧行自动为待核验，符合「上架房源都真实」。
--   这里补 publisher_type / publisher_kind，保证旧房源补核验后能正确分流。
-- =============================================================================

UPDATE listings
SET publisher_type = CASE COALESCE(source_type, '')
      WHEN 'landlord' THEN 'landlord'
      WHEN 'owner'    THEN 'owner'
      WHEN 'agent'    THEN 'agent'
      ELSE 'landlord' END,
    publisher_kind = CASE COALESCE(source_type, '')
      WHEN 'agent' THEN 'org'
      ELSE 'person' END
WHERE publisher_type IS NULL OR publisher_kind IS NULL;

-- 旧数据没有凭证，保持 pending，管理员须在后台逐条核验后再上架。
-- 【人工确认后按需执行，默认注释掉】批量补核验模板（务必先人工核对真实性！）：
-- UPDATE listings
-- SET audit_status = 'approved',
--     status = 'published',
--     evidence_type = 'other',
--     evidence_no = '历史房源人工核验-' || id::text,
--     truth_pledged = true,
--     price_valid_until = '以合同为准',
--     audit_note = '历史数据批量补核验（已人工核对）',
--     audited_by = auth.uid(),
--     audited_at = now()
-- WHERE audit_status = 'pending' AND created_at < now() - interval '1 day';


-- =============================================================================
-- Part 6. 【可选强化】列级隐藏视图 —— 根治「select=* 拿到敏感列」
--   前端已用显式列白名单，但恶意客户端仍可直接请求原表 select=*（RLS 只管行）。
--   启用方式：
--     ① 执行本段创建视图；
--     ② 把 utils/listings.js 的 listListings / getListing 的 from('listings')
--        改为 from('listings_public')（PUBLIC_COLUMNS 已与视图列一致）。
--   视图内已 WHERE 限定 published+approved，且不含任何敏感列；security_barrier
--   防止谓词下推绕过。视图以定义者权限运行，不依赖调用者的 RLS，故安全。
-- =============================================================================

DROP VIEW IF EXISTS listings_public;
CREATE VIEW listings_public WITH (security_barrier = true) AS
SELECT
  id, owner_id, city, district, community_id, community_name, lat, lng,
  vertical, publisher_type, publisher_kind, source_type,
  title, price, price_unit, area, area_type, rooms, floor, orientation,
  decoration, term_months, move_in, facilities, school_zone,
  -- 合规必载事项（可公开展示）
  verify_code, license_no, agency_name, agent_name,
  description, disclosure, images, videos, voice,
  status, audit_status, compliance_passed, price_valid_until,
  created_at, updated_at
FROM listings
WHERE status = 'published' AND audit_status = 'approved';
-- 明确排除：building / business_phone / show_phone / evidence_type / evidence_no /
--           truth_pledged / audit_note / audited_by / audited_at / owner_name / owner_type

COMMENT ON VIEW listings_public IS
  '公开找房只读视图：仅已核验上架房源，且不含楼栋号、电话、凭证编号等敏感列';

GRANT SELECT ON listings_public TO anon, authenticated;


-- =============================================================================
-- Part 7. 验证查询（执行后逐条核对）
--   建议把下面 7 组查询的结果贴回交付记录。
-- =============================================================================

-- 7.1 新增列是否齐全（应返回 13 行：listings 11 + leads 1 + inquiries 1）
-- SELECT table_name, column_name, data_type, column_default
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND (
--     (table_name = 'listings'  AND column_name IN (
--        'publisher_type','publisher_kind','evidence_type','evidence_no','truth_pledged',
--        'building','disclosure','audit_status','audit_note','audited_by','audited_at')) OR
--     (table_name IN ('leads','inquiries') AND column_name = 'contact_route')
--   )
-- ORDER BY table_name, column_name;

-- 7.2 RLS 策略清单（应含 listings_public_read / listings_owner_update /
--     listings_admin_update / leads_admin_read / inquiries_admin_read）
-- SELECT tablename, policyname, cmd, roles FROM pg_policies
-- WHERE schemaname = 'public' AND tablename IN ('listings','leads','inquiries')
-- ORDER BY tablename, policyname;
--
-- 7.2b 【人工核对】leads / inquiries 的历史 SELECT 策略是否过宽：
--   本脚本对这两张表只「追加」管理员受理策略，保留了历史策略。请确认历史
--   SELECT policy 不含 USING(true) 之类的全放行（否则联系信息与线索会越权可见）。
-- SELECT tablename, policyname, qual FROM pg_policies
-- WHERE schemaname = 'public' AND tablename IN ('leads','inquiries') AND cmd = 'SELECT'
-- ORDER BY tablename, policyname;

-- 7.3 触发器与函数（应返回 2 个触发器 + 5 个函数）
-- SELECT tgname, tgtype FROM pg_trigger
-- WHERE tgrelid = 'listings'::regclass AND NOT tgisinternal;
-- SELECT proname FROM pg_proc WHERE proname LIKE 'lst_%' ORDER BY proname;

-- 7.4 房源状态分布（应看到公开数 = published+approved，其余为 pending）
-- SELECT status, audit_status, count(*)
-- FROM listings GROUP BY status, audit_status ORDER BY status, audit_status;

-- 7.5 越权自审测试（用非管理员会话执行，应报错或被触发器打回 pending）
-- UPDATE listings SET audit_status = 'approved' WHERE id = '<自己的房源id>' RETURNING audit_status;
-- 期望：触发器撤销越权写入，audit_status 仍为 pending / 原值。

-- 7.6 管理员审核（用管理员会话执行，应成功且 audited_by = 当前 uid）
-- UPDATE listings
-- SET audit_status = 'approved', status = 'published', audit_note = '凭证已核验'
-- WHERE id = '<待核验房源id>' RETURNING audit_status, audited_by, audited_at;
-- 注意：approved 前必须已具备 truth_pledged / evidence_type / evidence_no /
--       price_valid_until / publisher_kind，否则 listings_approved_truth_chk 会拒绝。

-- 7.7 个人房东咨询受理（管理员应能查到 owner_code LIKE 'ADMIN::%' 的线索）
-- SELECT id, owner_code, contact_route, city FROM leads
-- WHERE contact_route = 'admin' ORDER BY created_at DESC LIMIT 10;

-- =============================================================================
-- 验收清单
--   [ ] 7.1 列齐全      [ ] 7.2 策略齐全    [ ] 7.3 触发器/函数齐全
--   [ ] 7.4 旧数据均为 pending，无裸奔 approved
--   [ ] 7.5 非管理员无法自审通过
--   [ ] 7.6 管理员审核成功且留痕由服务端写入
--   [ ] 7.7 个人房东咨询能被城市/主管理员看到
--   [ ] 前端发布 → 后台核验队列可见 → 通过后地图可检索 → 详情页无楼栋/电话
-- =============================================================================
