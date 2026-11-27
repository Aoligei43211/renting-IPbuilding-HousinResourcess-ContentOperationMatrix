-- migration: 2026-11-27-offline-back-to-audit.sql
-- 执行顺序: 15
-- 幂等: 是
-- 幂等说明: CREATE OR REPLACE FUNCTION + DROP TRIGGER IF EXISTS / CREATE TRIGGER；
--           末尾 UPDATE 只挑「status=offline 且 audit_status=approved」的存量行，执行后不再命中。
--
-- 一句话：房源从「在架」被下架时，审核态必须一起回到 pending，重新核验通过后才能再次上架。
--
-- 为什么改（线上故障）：
--   用户点了「下架」后，在「我的房源 → 待审核」和后台「房源核验 → 待核验」都找不到这套房。
--   根因不是查询过滤，而是数据本身：下架只写了 status='offline'，
--   audit_status 仍是 'approved'，两个待审核列表都按 audit_status='pending' 查，自然查不到。
--   实测库里两条已下架房源（id 22 / 13）都是 approved+offline。
--
-- 口径（与「审核通过才公开」一致）：
--   1) published → offline：无论发布者还是管理员操作，都回 pending + 清空审核留痕；
--   2) 已经 pending / rejected 的房源再次下架，不覆盖原有原因；
--   3) 核验通过走「audit_status=approved 且 status=published」同一次 UPDATE，
--      本触发器看到 NEW.status 不是 offline，不会把审核结论又打回去；
--   4) 上架仍受 listings_publish_gate 约束，不能靠本脚本绕过审核。
--
-- 触发器顺序说明：PostgreSQL 多个 BEFORE UPDATE 触发器按名字字典序执行。
--   trg_listings_integrity_upd（i）→ trg_listings_offline_review（o）→ trg_listings_publish_gate（p）。
--   非管理员的 integrity 触发器会把 audit_note 复原成旧值，所以本触发器必须排在它之后。

CREATE OR REPLACE FUNCTION public.listings_offline_to_pending()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- 只处理「从在架变成下架」；新建、改价、上下架之外的更新都不碰
  IF OLD.status IS DISTINCT FROM 'published' OR NEW.status IS DISTINCT FROM 'offline' THEN
    RETURN NEW;
  END IF;

  -- 已经待核验 / 已驳回的，保留原审核态和原因，不覆盖
  IF coalesce(NEW.audit_status, '') IN ('pending', 'rejected') THEN
    RETURN NEW;
  END IF;

  NEW.audit_status := 'pending';
  NEW.audit_note   := '已下架，重新上架需核验';
  NEW.audited_by   := NULL;
  NEW.audited_at   := NULL;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.listings_offline_to_pending() IS
  '下架即回待核验：published→offline 时清空审核结论，重新上架必须再审核';

DROP TRIGGER IF EXISTS trg_listings_offline_review ON public.listings;
CREATE TRIGGER trg_listings_offline_review
  BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.listings_offline_to_pending();

-- 存量数据：历史上只下架、没回审核态的房源，一次性补进待核验队列。
-- 只改 offline+approved 的行；在架房源、已驳回房源都不动。
-- 用 DO + SET LOCAL session_replication_role 单事务绕过触发器：
-- 否则 trg_listings_integrity_upd 会把非管理员提交的 audit_note 复原成旧值
-- （线上实测：审核态改对了，备注却还写着「管理员核验通过」）。
DO $$
BEGIN
  EXECUTE 'SET LOCAL session_replication_role = replica';
  UPDATE public.listings
     SET audit_status = 'pending',
         audit_note   = '已下架，重新上架需核验',
         audited_by   = NULL,
         audited_at   = NULL
   WHERE status = 'offline'
     AND coalesce(audit_status, '') = 'approved';
  EXECUTE 'SET LOCAL session_replication_role = origin';
END $$;

-- 执行后自检：应返回 0 行（库里不再有「已下架却仍显示已核验」的房源）
--   SELECT id, title FROM public.listings WHERE status='offline' AND audit_status='approved';
