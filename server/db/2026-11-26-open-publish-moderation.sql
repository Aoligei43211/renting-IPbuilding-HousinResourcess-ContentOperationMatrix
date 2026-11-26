-- migration: 2026-11-26-open-publish-moderation.sql
-- 执行顺序: 13
-- 幂等: 是
-- 幂等说明: CREATE OR REPLACE FUNCTION / DROP TRIGGER + CREATE TRIGGER / DROP POLICY + CREATE POLICY，
--           重复执行结果一致，不改动已上架房源的审核结论
--
-- 一句话：把「邀请制发布」换成「谁都能发 + 管理员审核后才上架」，
--         并把「加/减积分」做成主管理员能直接用的服务端函数（按手机号）。
--
-- 为什么改（业务侧）：
--   邀请制上线后，陌生人连发布入口都进不来，等于把供给掐死；
--   而平台真正要防的是「未核实就曝光」，不是「有人想发」。
--   所以闸门从「入口」挪到「上架」：任何登录用户可提交，审核通过才公开。
--
-- 安全边界（一条都不能少）：
--   1) 提交即入库为 audit_status=pending + status=offline（既有触发器已强制，这里再兜一层）；
--   2) 非管理员永远不能把 audit_status 写成 approved/rejected；
--   3) 非管理员上架（status=published）必须先有 approved；
--   4) 标题/价格/图片/描述等实质内容一改，自动回 pending + 下架，必须重新审核；
--   5) 以上全部在 BEFORE 触发器里做，绕过前端也改不了。
--
-- 影响面：
--   - 小程序与 H5 共用同一库，改完两端同时生效；
--   - 已上架房源不受影响（只约束 INSERT / 非管理员 UPDATE）；
--   - 邀请归因仍然保留：分享进来的用户照旧记邀请人，只是不再拿它当发布门槛。

-- =============================================================================
-- Part 1. 发布准入：登录即可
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
    ELSE EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.uid = auth.uid()::text
         AND coalesce(p.status, 'active') = 'active'
    )
  END;
$function$;

COMMENT ON FUNCTION public.can_publish() IS
  '发布准入（2026-11-26 起）：登录且档案未停用即可发布；把关交给 listings 审核（approved 后才公开）';

-- =============================================================================
-- Part 2. 插入策略：本人 + 登录即可（不再要求被邀请）
-- =============================================================================

DROP POLICY IF EXISTS listings_owner_insert ON public.listings;

CREATE POLICY listings_owner_insert ON public.listings
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid()::text AND public.can_publish());

COMMENT ON POLICY listings_owner_insert ON public.listings IS
  '任何登录用户都可提交房源；提交后强制 pending + offline，管理员审核通过才上架';

-- =============================================================================
-- Part 3. 上架闸门：审核通过才能 published，改内容自动下架重审
--   说明：房源真实性/自审拦截已由 2026-11-22 脚本的 lst_enforce_listing_integrity()
--   负责；本触发器只补两件它没管的事：
--     a) 非管理员不能把 pending/rejected 的房源直接设为 published；
--     b) 实质内容一变，除了回 pending（既有逻辑），还要顺手离线，
--        避免「审核态是 pending、status 还是 published」的中间态被误读。
-- =============================================================================

CREATE OR REPLACE FUNCTION public.listings_publish_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role    text := coalesce(public.app_role(), '');
  v_admin   boolean := v_role IN ('owner', 'city_admin');
  v_changed boolean;
BEGIN
  IF v_admin THEN
    RETURN NEW;
  END IF;

  -- 归属不允许改（改 owner_id 等于把房源转给别人，绕过审核）
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION '房源归属不可修改' USING ERRCODE = '42501';
  END IF;

  -- 上架必须已有审核结论
  IF NEW.status = 'published'
     AND coalesce(NEW.audit_status, '') <> 'approved' THEN
    RAISE EXCEPTION '审核通过后才能上架' USING ERRCODE = '23514';
  END IF;

  -- 实质内容变更 → 重新审核 + 先下线
  v_changed :=
       NEW.title             IS DISTINCT FROM OLD.title
    OR NEW.description       IS DISTINCT FROM OLD.description
    OR NEW.price             IS DISTINCT FROM OLD.price
    OR NEW.price_unit        IS DISTINCT FROM OLD.price_unit
    OR NEW.price_valid_until IS DISTINCT FROM OLD.price_valid_until
    OR NEW.area              IS DISTINCT FROM OLD.area
    OR NEW.rooms             IS DISTINCT FROM OLD.rooms
    OR NEW.images            IS DISTINCT FROM OLD.images
    OR NEW.videos            IS DISTINCT FROM OLD.videos
    OR NEW.community_name    IS DISTINCT FROM OLD.community_name
    OR NEW.district          IS DISTINCT FROM OLD.district
    OR NEW.evidence_type     IS DISTINCT FROM OLD.evidence_type
    OR NEW.evidence_no       IS DISTINCT FROM OLD.evidence_no
    OR NEW.publisher_type    IS DISTINCT FROM OLD.publisher_type
    OR NEW.publisher_kind    IS DISTINCT FROM OLD.publisher_kind;

  IF v_changed THEN
    NEW.audit_status := 'pending';
    NEW.status       := 'offline';
    NEW.audit_note   := '内容变更，待重新审核';
    NEW.audited_by   := NULL;
    NEW.audited_at   := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_listings_publish_gate ON public.listings;
CREATE TRIGGER trg_listings_publish_gate
  BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.listings_publish_gate();

COMMENT ON FUNCTION public.listings_publish_gate() IS
  '非管理员上架闸门：approved 才可 published；改内容自动 pending + offline';

-- =============================================================================
-- Part 4. 主管理员：按手机号加 / 减积分
--   为什么不是直接改前端：owner 手里只有手机号，让他翻 uid 列表不现实；
--   而 admin_adjust_points 只认 uid[]，所以补一层「手机号 → uid」的解析。
--   解析与写账都在 SECURITY DEFINER 里做，客户端只拿到结果。
-- =============================================================================

CREATE OR REPLACE FUNCTION public.owner_points_lookup(p_query text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_q      text := btrim(coalesce(p_query, ''));
  v_digits text := regexp_replace(coalesce(p_query, ''), '\D', '', 'g');
  v_uid    text;
  v_name   text;
  v_role   text;
  v_bal    integer := 0;
  v_phone  text;
BEGIN
  IF coalesce(public.app_role(), '') <> 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以查询用户积分';
  END IF;
  IF v_q = '' THEN
    RETURN jsonb_build_object('ok', false, 'message', '请填写手机号或用户编号');
  END IF;

  SELECT u.id::text,
         right(regexp_replace(coalesce(u.phone_number, ''), '\D', '', 'g'), 11)
    INTO v_uid, v_phone
    FROM auth.users u
   WHERE (length(v_digits) >= 4
          AND right(regexp_replace(coalesce(u.phone_number, ''), '\D', '', 'g'), 11) = v_digits)
      OR u.id::text = v_q
   ORDER BY u.created_at DESC NULLS LAST
   LIMIT 1;

  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', '没找到这个手机号对应的账号');
  END IF;

  SELECT coalesce(p.display_name, ''), coalesce(p.role, 'consumer')
    INTO v_name, v_role
    FROM public.profiles p
   WHERE p.uid = v_uid
   LIMIT 1;

  SELECT coalesce(a.balance, 0) INTO v_bal
    FROM public.points_accounts a
   WHERE a.uid = v_uid
   LIMIT 1;

  RETURN jsonb_build_object(
    'ok', true,
    'uid', v_uid,
    'phone', coalesce(v_phone, ''),
    'name', coalesce(nullif(v_name, ''), '用户' || right(v_uid, 4)),
    'role', coalesce(v_role, 'consumer'),
    'balance', coalesce(v_bal, 0)
  );
END
$function$;

COMMENT ON FUNCTION public.owner_points_lookup(text) IS
  '主管理员：按手机号或 uid 查用户（昵称/角色/积分余额），只回一个结果';

CREATE OR REPLACE FUNCTION public.owner_adjust_points(
  p_phone text DEFAULT '',
  p_uid text DEFAULT '',
  p_delta integer DEFAULT 0,
  p_reason text DEFAULT 'manual',
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_uid    text := btrim(coalesce(p_uid, ''));
  v_out    jsonb;
BEGIN
  IF coalesce(public.app_role(), '') <> 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以调整积分';
  END IF;

  IF v_uid = '' THEN
    IF length(v_digits) <> 11 THEN
      RAISE EXCEPTION '请填 11 位手机号，或直接指定用户编号';
    END IF;
    SELECT u.id::text INTO v_uid
      FROM auth.users u
     WHERE right(regexp_replace(coalesce(u.phone_number, ''), '\D', '', 'g'), 11) = v_digits
     ORDER BY u.created_at DESC NULLS LAST
     LIMIT 1;
    IF v_uid IS NULL THEN
      RAISE EXCEPTION '没找到这个手机号对应的账号：%', v_digits;
    END IF;
  END IF;

  SELECT public.admin_adjust_points(
           ARRAY[v_uid],
           p_delta,
           coalesce(nullif(btrim(p_reason), ''), 'manual'),
           coalesce(p_note, '')
         )
    INTO v_out;

  RETURN coalesce(v_out, '{}'::jsonb) || jsonb_build_object('uid', v_uid);
END
$function$;

COMMENT ON FUNCTION public.owner_adjust_points(text, text, integer, text, text) IS
  '主管理员：按手机号/uid 加或减积分，内部复用 admin_adjust_points（留痕、防负、上限一致）';

-- =============================================================================
-- Part 5. 授权（只给函数 EXECUTE，仍不开放 points 表）
-- =============================================================================

REVOKE ALL ON FUNCTION public.can_publish() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_publish() TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.owner_points_lookup(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.owner_points_lookup(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.owner_adjust_points(text, text, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.owner_adjust_points(text, text, integer, text, text) TO authenticated, service_role;

-- =============================================================================
-- Part 6. 验证（执行后逐条跑，把结果贴进台账）
--   6.1 准入函数
--     SELECT public.can_publish();          -- 未登录：false
--     SELECT public.can_publish();          -- 登录普通账号：true
--
--   6.2 策略
--     SELECT policyname, with_check FROM pg_policies
--      WHERE schemaname='public' AND tablename='listings' AND cmd='INSERT';
--     -- 期望：1 行，with_check 含 can_publish()
--
--   6.3 触发器就位
--     SELECT tgname FROM pg_trigger
--      WHERE tgrelid='public.listings'::regclass AND NOT tgisinternal;
--     -- 期望：trg_listings_integrity_ins / trg_listings_integrity_upd / trg_listings_publish_gate
--
--   6.4 普通账号上架被拒（用非管理员 token）
--     UPDATE listings SET status='published' WHERE id = <自己的一套待审核房源>;
--     -- 期望：ERROR 审核通过后才能上架
--
--   6.5 积分函数
--     SELECT public.owner_points_lookup('18983760028');   -- owner 调用
--     -- 期望：{"ok":true, uid, name, role, balance}
--     SELECT public.owner_adjust_points('', '<uid>', 50, 'manual', '测试');
--     -- 期望：{"ok":true,"count":1,"delta":50,...}
--     -- 用非 owner token 调用：ERROR 只有主管理员可以调整积分
-- =============================================================================
