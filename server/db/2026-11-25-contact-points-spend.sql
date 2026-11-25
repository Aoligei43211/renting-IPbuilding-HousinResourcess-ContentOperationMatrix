-- migration: 2026-11-25-contact-points-spend.sql
-- 执行顺序: 10
-- 幂等: 是
-- 幂等说明: CREATE TABLE IF NOT EXISTS / CREATE OR REPLACE FUNCTION / GRANT 可重复执行，不改动已有账本数据
-- 说明: 积分消耗（联系房源扣减）。只新增 1 张幂等表与 1 个 RPC，不改脚本 9 的账本结构与加减积分口径。
--
-- =============================================================================
-- 积分消耗：联系房源时的扣减（个人主体提审版同步上线）
-- 规则（用户 2026-11-25 确认）：
--   1) 机构房源（publisher_kind='org'，含中介/二房东/托管等）：个人用户联系时
--      扣「被联系方」20 积分——优先扣本次链接的转载者（ref 分享码对应 uid），
--      没有转载者则扣房源发布者 owner_id；发起联系的个人用户不扣。
--   2) 个人房东房源（publisher_kind='person'）：个人用户联系时扣发起用户 20 积分；
--      房东发布者不扣（受理方是管理员，管理员也不扣）。
--   3) 每次联系最多扣一次（由幂等键 p_contact_key 保证），重复提交不重复扣。
-- 安全：扣费对象全部由服务端根据 listings / profiles 判定，客户端传 uid 一律忽略。
-- 幂等: 是
-- =============================================================================

-- Part 1. 扣减流水去重表（同一条咨询只扣一次）
CREATE TABLE IF NOT EXISTS public.points_spend_events (
  contact_key text PRIMARY KEY,
  uid text NOT NULL,
  delta integer NOT NULL,
  reason text NOT NULL DEFAULT 'contact',
  listing_id bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.points_spend_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.points_spend_events FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS points_spend_events_uid_idx ON public.points_spend_events (uid, created_at DESC);

COMMENT ON TABLE public.points_spend_events IS '积分消耗幂等表：contact_key 由客户端生成并随咨询一起提交，保证一次联系只扣一次';

-- Part 2. 消耗 RPC
CREATE OR REPLACE FUNCTION public.spend_points_for_contact(
  p_listing_id bigint,
  p_ref_code text DEFAULT '',
  p_contact_key text DEFAULT '',
  p_cost integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller text := auth.uid()::text;
  v_key text := left(btrim(coalesce(p_contact_key, '')), 80);
  v_code text := left(btrim(coalesce(p_ref_code, '')), 24);
  v_cost integer := least(greatest(coalesce(p_cost, 20), 1), 1000);
  v_kind text;
  v_owner text;
  v_target text;
  v_role text;
  v_bal integer;
  v_after integer;
  v_existing jsonb;
BEGIN
  IF coalesce(v_caller, '') = '' THEN
    RAISE EXCEPTION '请先登录后再联系';
  END IF;
  IF v_key = '' THEN
    RAISE EXCEPTION '缺少联系标识';
  END IF;

  -- 幂等：同一条咨询重复调用直接返回上次结果，不重复扣
  SELECT jsonb_build_object('ok', true, 'deduped', true, 'uid', uid, 'delta', delta, 'balance_after',
    (SELECT balance FROM public.points_accounts WHERE uid = uid))
    INTO v_existing
  FROM public.points_spend_events WHERE contact_key = v_key;
  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  SELECT publisher_kind, owner_id INTO v_kind, v_owner
  FROM public.listings WHERE id = p_listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '房源不存在';
  END IF;

  IF coalesce(v_kind, '') = 'org' THEN
    -- 机构房源：优先扣转载者（分享码持有人），否则扣发布者；发起用户不扣
    IF v_code <> '' THEN
      SELECT uid INTO v_target FROM public.profiles WHERE share_code = v_code LIMIT 1;
    END IF;
    IF coalesce(v_target, '') = '' THEN
      v_target := v_owner;
    END IF;
    v_role := 'org_side';
  ELSE
    -- 个人房东房源：扣发起联系的个人用户；房东与管理员不扣
    v_target := v_caller;
    v_role := 'visitor';
  END IF;

  IF coalesce(v_target, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no-target', 'role', v_role);
  END IF;

  -- 原子扣减：余额不足时不扣、不留负账，联系本身不阻断
  UPDATE public.points_accounts
     SET balance = balance - v_cost, updated_at = now()
   WHERE uid = v_target AND balance >= v_cost
  RETURNING balance INTO v_after;

  IF v_after IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'insufficient', 'role', v_role, 'target', v_target);
  END IF;

  INSERT INTO public.points_ledger (uid, delta, balance_after, reason, note, operator_uid)
  VALUES (v_target, -v_cost, v_after, 'contact_' || v_role,
          left(coalesce(p_listing_id::text, ''), 20) || ' / ' || v_key, v_caller);

  INSERT INTO public.points_spend_events (contact_key, uid, delta, reason, listing_id)
  VALUES (v_key, v_target, -v_cost, 'contact_' || v_role, p_listing_id);

  RETURN jsonb_build_object('ok', true, 'deduped', false, 'role', v_role,
                            'uid', v_target, 'delta', -v_cost, 'balance_after', v_after);
END
$function$;

COMMENT ON FUNCTION public.spend_points_for_contact(bigint, text, text, integer)
  IS '联系房源扣积分：机构房源扣转载者/发布者，个人房源扣发起用户；服务端判定扣费对象，幂等且原子';

-- Part 3. 授权（表保持 0 policy，客户端只走函数）
REVOKE ALL ON FUNCTION public.spend_points_for_contact(bigint, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.spend_points_for_contact(bigint, text, text, integer) TO authenticated, service_role;
