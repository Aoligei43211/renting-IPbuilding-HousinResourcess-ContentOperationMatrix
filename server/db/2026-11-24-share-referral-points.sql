-- migration: 2026-11-24-share-referral-points.sql
-- 执行顺序: 9
-- 幂等: 是
-- 幂等说明: 全部使用 IF NOT EXISTS / CREATE OR REPLACE / ON CONFLICT，重复执行不改动已有数据
-- 说明: 分享归因 + 积分账本。只新增列/表/函数，不改已有表结构语义、不动 listings、不改已有 RLS。
--
-- 目的（主管理员视角）：
--   1) 每个用户有唯一分享码，转发卡片 / 小程序码带 ?ref=分享码；
--   2) 归因口径 = 首次绑定邀请人（不可改）+ 同时记录末次分享来源（防抢客、可追溯）；
--   3) 漏斗可查：谁分享 → 谁打开 → 谁登录 → 谁发布房源 → 谁留资；
--   4) 积分账本：主管理员可给全体用户或指定用户加/减积分，每次变动留痕（谁操作、为什么、余额多少）。
--      积分的「消耗规则」本期不落地，只做准备，后续单独加脚本。
--
-- 安全边界：
--   - 新表全部开启 RLS 且 0 条 policy，客户端不能直接读；只能通过 SECURITY DEFINER 函数拿聚合结果。
--   - 管理员函数内部校验 app_role()='owner'，不依赖前端判断。
--   - 归因只返回脱敏姓名（首字 + **）+ uid 后 4 位，不返回手机号、不返回对方完整 uid。
--   - 匿名访问只允许写「打开」事件，且同一访客同一分享码当天只记一条，防止刷量。

-- =============================================================================
-- Part 1. profiles 增加分享码
-- =============================================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS share_code text;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_share_code_key
  ON public.profiles (share_code)
  WHERE share_code IS NOT NULL;

COMMENT ON COLUMN public.profiles.share_code IS '分享码（8-10 位大写），分享链接 ?ref= 使用；由 ensure_share_code() 懒生成';

-- =============================================================================
-- Part 2. 归因与积分表
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.share_events (
  id bigserial PRIMARY KEY,
  uid text NOT NULL,
  share_code text NOT NULL,
  channel text NOT NULL DEFAULT 'message',
  path text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS share_events_uid_idx ON public.share_events (uid, created_at DESC);
CREATE INDEX IF NOT EXISTS share_events_created_idx ON public.share_events (created_at DESC);

COMMENT ON TABLE public.share_events IS '分享行为流水：谁在什么时候用什么渠道分享了哪个页面';

CREATE TABLE IF NOT EXISTS public.referral_bindings (
  invitee_uid text PRIMARY KEY,
  inviter_uid text NOT NULL,
  first_code text NOT NULL,
  first_path text,
  bound_at timestamptz NOT NULL DEFAULT now(),
  last_code text,
  last_path text,
  last_at timestamptz
);

CREATE INDEX IF NOT EXISTS referral_bindings_inviter_idx ON public.referral_bindings (inviter_uid, bound_at DESC);

COMMENT ON TABLE public.referral_bindings IS '归因绑定：首次触达的邀请人永久锁定（invitee_uid 主键保证不可改），同时记录末次分享来源';

CREATE TABLE IF NOT EXISTS public.referral_events (
  id bigserial PRIMARY KEY,
  uid text NOT NULL,
  kind text NOT NULL,
  ref_code text,
  inviter_uid text,
  path text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS referral_events_inviter_idx ON public.referral_events (inviter_uid, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS referral_events_uid_idx ON public.referral_events (uid, created_at DESC);

COMMENT ON TABLE public.referral_events IS '归因事件漏斗：visit(打开,可用匿名访客ID) / login / publish / lead / deal';

CREATE TABLE IF NOT EXISTS public.points_accounts (
  uid text PRIMARY KEY,
  balance integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.points_accounts IS '积分余额。只允许通过积分 RPC 变更，客户端无直接写权限';

CREATE TABLE IF NOT EXISTS public.points_ledger (
  id bigserial PRIMARY KEY,
  uid text NOT NULL,
  delta integer NOT NULL,
  balance_after integer NOT NULL,
  reason text NOT NULL DEFAULT 'manual',
  note text,
  operator_uid text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS points_ledger_uid_idx ON public.points_ledger (uid, created_at DESC);
CREATE INDEX IF NOT EXISTS points_ledger_created_idx ON public.points_ledger (created_at DESC);

COMMENT ON TABLE public.points_ledger IS '积分流水：每笔变动记录操作人、原因、变动后余额，可追溯、不可改';

-- =============================================================================
-- Part 3. RLS：新表全部拒绝客户端直接访问（只走 SECURITY DEFINER 函数）
-- =============================================================================

ALTER TABLE public.share_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.points_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.points_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.share_events FROM anon, authenticated;
REVOKE ALL ON public.referral_bindings FROM anon, authenticated;
REVOKE ALL ON public.referral_events FROM anon, authenticated;
REVOKE ALL ON public.points_accounts FROM anon, authenticated;
REVOKE ALL ON public.points_ledger FROM anon, authenticated;

-- =============================================================================
-- Part 4. 脱敏工具
-- =============================================================================

CREATE OR REPLACE FUNCTION public.mask_name(p_name text, p_uid text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE
    WHEN coalesce(btrim(p_name), '') <> '' THEN left(btrim(p_name), 1) || '**'
    ELSE '用户' || right(coalesce(p_uid, ''), 4)
  END;
$function$;

COMMENT ON FUNCTION public.mask_name(text, text) IS '展示用脱敏：有昵称取首字+**，否则「用户」+uid后4位';

-- =============================================================================
-- Part 5. 分享码
-- =============================================================================

CREATE OR REPLACE FUNCTION public.ensure_share_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid()::text;
  v_code text;
  v_try integer := 0;
BEGIN
  IF coalesce(v_uid, '') = '' THEN
    RAISE EXCEPTION '请先登录后再分享';
  END IF;

  SELECT share_code INTO v_code FROM public.profiles WHERE uid = v_uid;
  IF coalesce(v_code, '') <> '' THEN
    RETURN v_code;
  END IF;

  LOOP
    v_try := v_try + 1;
    v_code := 'S' || upper(substr(md5(v_uid || clock_timestamp()::text || v_try::text), 1, 9));
    BEGIN
      UPDATE public.profiles SET share_code = v_code, updated_at = now() WHERE uid = v_uid;
      IF FOUND THEN
        RETURN v_code;
      END IF;
      RAISE EXCEPTION '账号档案不存在，请先登录后再试';
    EXCEPTION WHEN unique_violation THEN
      IF v_try >= 5 THEN
        RAISE EXCEPTION '分享码生成失败，请稍后重试';
      END IF;
    END;
  END LOOP;
END
$function$;

COMMENT ON FUNCTION public.ensure_share_code() IS '取当前用户分享码，无则生成（唯一，冲突自动重试）';

-- =============================================================================
-- Part 6. 分享行为 / 匿名打开 / 登录后归因
-- =============================================================================

CREATE OR REPLACE FUNCTION public.record_share(p_channel text DEFAULT 'message', p_path text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid()::text;
  v_code text;
BEGIN
  IF coalesce(v_uid, '') = '' THEN
    RAISE EXCEPTION '请先登录后再分享';
  END IF;
  v_code := public.ensure_share_code();

  INSERT INTO public.share_events (uid, share_code, channel, path)
  VALUES (v_uid, v_code, left(coalesce(nullif(btrim(p_channel), ''), 'message'), 16), left(coalesce(p_path, ''), 300));

  RETURN jsonb_build_object(
    'shareCode', v_code,
    'today', (SELECT count(*) FROM public.share_events WHERE uid = v_uid AND created_at >= date_trunc('day', now())),
    'total', (SELECT count(*) FROM public.share_events WHERE uid = v_uid)
  );
END
$function$;

COMMENT ON FUNCTION public.record_share(text, text) IS '记录一次分享行为（当前用户），返回分享码与今日/累计分享数';

-- 匿名打开：客户端生成访客ID，不暴露任何账号信息，同一访客同一码当天只记一条
CREATE OR REPLACE FUNCTION public.track_referral_visit(p_code text, p_visitor text, p_path text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_code text := btrim(coalesce(p_code, ''));
  v_visitor text := left(btrim(coalesce(p_visitor, '')), 40);
  v_inviter text;
  v_self text := auth.uid()::text;
BEGIN
  IF v_code = '' OR v_visitor = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'missing');
  END IF;

  SELECT uid INTO v_inviter FROM public.profiles WHERE share_code = v_code LIMIT 1;
  IF v_inviter IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unknown-code');
  END IF;
  IF coalesce(v_self, '') <> '' AND v_self = v_inviter THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'self');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.referral_events
    WHERE uid = 'anon:' || v_visitor
      AND kind = 'visit'
      AND ref_code = v_code
      AND created_at >= date_trunc('day', now())
  ) THEN
    RETURN jsonb_build_object('ok', true, 'deduped', true);
  END IF;

  -- 防刷上限：同一邀请人每天最多计 2000 次打开，超过后不再入库
  IF (SELECT count(*) FROM public.referral_events
       WHERE inviter_uid = v_inviter AND kind = 'visit'
         AND created_at >= date_trunc('day', now())) >= 2000 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'rate-limited');
  END IF;

  INSERT INTO public.referral_events (uid, kind, ref_code, inviter_uid, path)
  VALUES ('anon:' || v_visitor, 'visit', v_code, v_inviter, left(coalesce(p_path, ''), 300));

  RETURN jsonb_build_object('ok', true, 'deduped', false);
END
$function$;

COMMENT ON FUNCTION public.track_referral_visit(text, text, text) IS '匿名记录一次打开（访客ID维度，同一码当天去重），用于漏斗第一层';

CREATE OR REPLACE FUNCTION public.track_referral(p_code text, p_kind text DEFAULT 'login', p_path text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid()::text;
  v_code text := btrim(coalesce(p_code, ''));
  v_kind text := lower(btrim(coalesce(p_kind, 'login')));
  v_code_owner text;
  v_inviter text;
  v_first boolean := false;
  v_name text;
  v_first_code text;
BEGIN
  IF coalesce(v_uid, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no-session');
  END IF;
  IF v_kind NOT IN ('visit', 'login', 'publish', 'lead', 'deal') THEN
    v_kind := 'login';
  END IF;

  -- 解析本次 ref 属于谁；空 ref 允许（已绑定用户从无参入口发布/留资时仍要计入首次邀请人）
  IF v_code <> '' THEN
    SELECT uid INTO v_code_owner FROM public.profiles WHERE share_code = v_code LIMIT 1;
    IF v_code_owner IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'unknown-code');
    END IF;
    IF v_code_owner = v_uid THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'self');
    END IF;
  END IF;

  SELECT inviter_uid, first_code INTO v_inviter, v_first_code
    FROM public.referral_bindings WHERE invitee_uid = v_uid;

  IF v_inviter IS NULL THEN
    -- 首次绑定必须有 ref；没有 ref 的裸访问不产生邀请关系
    IF v_code_owner IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'no-code');
    END IF;
    v_first := true;
    v_inviter := v_code_owner;
    v_first_code := v_code;

    INSERT INTO public.referral_bindings
      (invitee_uid, inviter_uid, first_code, first_path, bound_at, last_code, last_path, last_at)
    VALUES
      (v_uid, v_inviter, v_code, left(coalesce(p_path, ''), 300), now(), v_code, left(coalesce(p_path, ''), 300), now());

    UPDATE public.profiles
       SET invited_by = v_inviter, updated_at = now()
     WHERE uid = v_uid AND coalesce(invited_by, '') = '';
  ELSE
    -- 已绑定：邀请人永不改写；只把「末次分享来源」记下来用于追溯
    UPDATE public.referral_bindings
       SET last_code = coalesce(nullif(v_code, ''), last_code),
           last_path = case when v_code <> '' then left(coalesce(p_path, ''), 300) else last_path end,
           last_at = case when v_code <> '' then now() else last_at end
     WHERE invitee_uid = v_uid;
  END IF;

  -- 事件一律记在首次邀请人名下，避免「后分享的人」抢走漏斗数据。
  -- 登录事件按天去重，避免每次冷启动都写一行；发布/留资每次都记。
  IF v_kind = 'login' AND EXISTS (
    SELECT 1 FROM public.referral_events
    WHERE uid = v_uid AND kind = 'login' AND created_at >= date_trunc('day', now())
  ) THEN
    NULL;
  ELSE
    INSERT INTO public.referral_events (uid, kind, ref_code, inviter_uid, path)
    VALUES (v_uid, v_kind, nullif(v_code, ''), v_inviter, left(coalesce(p_path, ''), 300));
  END IF;

  SELECT public.mask_name(p.display_name, p.uid) INTO v_name FROM public.profiles p WHERE p.uid = v_inviter;

  RETURN jsonb_build_object(
    'ok', true,
    'first', v_first,
    'inviter', coalesce(v_name, '邀请人'),
    'inviterCode', v_first_code,
    'kind', v_kind
  );
END
$function$;

COMMENT ON FUNCTION public.track_referral(text, text, text) IS '登录后归因：首次绑定邀请人不可改、记末次来源，并写入 login/publish/lead 事件';

-- =============================================================================
-- Part 7. 我的邀请与积分
-- =============================================================================

CREATE OR REPLACE FUNCTION public.my_growth()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid()::text;
  v_code text;
  v_children jsonb;
  v_points jsonb;
BEGIN
  IF coalesce(v_uid, '') = '' THEN
    RAISE EXCEPTION '请先登录';
  END IF;

  v_code := public.ensure_share_code();

  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'boundAt') DESC), '[]'::jsonb) INTO v_children
  FROM (
    SELECT jsonb_build_object(
      'name', public.mask_name(p.display_name, b.invitee_uid),
      'tail', right(b.invitee_uid, 4),
      'boundAt', b.bound_at,
      'lastAt', b.last_at,
      'opened', (SELECT count(*) FROM public.referral_events e
                  WHERE e.uid = b.invitee_uid AND e.kind = 'login'),
      'published', (SELECT count(*) FROM public.referral_events e
                     WHERE e.inviter_uid = b.inviter_uid AND e.uid = b.invitee_uid AND e.kind = 'publish'),
      'leads', (SELECT count(*) FROM public.referral_events e
                 WHERE e.inviter_uid = b.inviter_uid AND e.uid = b.invitee_uid AND e.kind = 'lead')
    ) AS x
    FROM public.referral_bindings b
    LEFT JOIN public.profiles p ON p.uid = b.invitee_uid
    WHERE b.inviter_uid = v_uid
    ORDER BY b.bound_at DESC
    LIMIT 100
  ) t;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'delta', l.delta,
    'balanceAfter', l.balance_after,
    'reason', l.reason,
    'note', l.note,
    'at', l.created_at
  ) ORDER BY l.created_at DESC), '[]'::jsonb) INTO v_points
  FROM (
    SELECT * FROM public.points_ledger WHERE uid = v_uid ORDER BY created_at DESC LIMIT 10
  ) l;

  RETURN jsonb_build_object(
    'shareCode', v_code,
    'points', coalesce((SELECT balance FROM public.points_accounts WHERE uid = v_uid), 0),
    'shares', (SELECT count(*) FROM public.share_events WHERE uid = v_uid),
    'invited', (SELECT count(*) FROM public.referral_bindings WHERE inviter_uid = v_uid),
    'children', v_children,
    'pointsLog', v_points
  );
END
$function$;

COMMENT ON FUNCTION public.my_growth() IS '我的邀请：分享码、邀请人数、被邀请人进度、积分余额与最近流水';

-- =============================================================================
-- Part 8. 主管理员：全员漏斗
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_growth_overview(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role text := public.app_role();
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 300);
  v_totals jsonb;
  v_inviters jsonb;
  v_shares jsonb;
  v_points_top jsonb;
  v_points_log jsonb;
BEGIN
  -- 注意：app_role() 对未登录返回 NULL，NULL <> 'owner' 不成立，会绕过校验
  IF coalesce(v_role, '') <> 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以查看邀请归因与积分总览';
  END IF;

  SELECT jsonb_build_object(
    'users', (SELECT count(*) FROM public.profiles),
    'shareUsers', (SELECT count(DISTINCT uid) FROM public.share_events),
    'shares', (SELECT count(*) FROM public.share_events),
    'bound', (SELECT count(*) FROM public.referral_bindings),
    'opened', (SELECT count(DISTINCT uid) FROM public.referral_events WHERE kind = 'visit'),
    'logged', (SELECT count(DISTINCT uid) FROM public.referral_events WHERE kind = 'login'),
    'published', (SELECT count(DISTINCT uid) FROM public.referral_events WHERE kind = 'publish'),
    'leads', (SELECT count(DISTINCT uid) FROM public.referral_events WHERE kind = 'lead'),
    'pointsIssued', (SELECT coalesce(sum(delta), 0) FROM public.points_ledger),
    'pointsBalance', (SELECT coalesce(sum(balance), 0) FROM public.points_accounts)
  ) INTO v_totals;

  WITH base AS (
    SELECT p.uid,
           p.display_name,
           (SELECT count(*) FROM public.share_events s WHERE s.uid = p.uid) AS shares,
           (SELECT count(*) FROM public.referral_bindings b WHERE b.inviter_uid = p.uid) AS invited,
           (SELECT count(DISTINCT e.uid) FROM public.referral_events e
             WHERE e.inviter_uid = p.uid AND e.kind = 'login') AS logged,
           (SELECT count(DISTINCT e.uid) FROM public.referral_events e
             WHERE e.inviter_uid = p.uid AND e.kind = 'publish') AS published,
           (SELECT count(DISTINCT e.uid) FROM public.referral_events e
             WHERE e.inviter_uid = p.uid AND e.kind = 'lead') AS leads,
           coalesce((SELECT a.balance FROM public.points_accounts a WHERE a.uid = p.uid), 0) AS points
    FROM public.profiles p
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', public.mask_name(z.display_name, z.uid),
    'tail', right(z.uid, 4),
    'shares', z.shares,
    'invited', z.invited,
    'logged', z.logged,
    'published', z.published,
    'leads', z.leads,
    'points', z.points
  ) ORDER BY z.invited DESC, z.shares DESC), '[]'::jsonb)
  INTO v_inviters
  FROM (
    SELECT * FROM base
    WHERE shares > 0 OR invited > 0
    ORDER BY invited DESC, shares DESC
    LIMIT v_limit
  ) z;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', public.mask_name(p.display_name, s.uid),
    'tail', right(s.uid, 4),
    'channel', s.channel,
    'path', s.path,
    'at', s.created_at
  ) ORDER BY s.created_at DESC), '[]'::jsonb)
  INTO v_shares
  FROM (
    SELECT * FROM public.share_events ORDER BY created_at DESC LIMIT 20
  ) s
  LEFT JOIN public.profiles p ON p.uid = s.uid;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'tail', right(a.uid, 4),
    'name', public.mask_name(p.display_name, a.uid),
    'balance', a.balance,
    'updatedAt', a.updated_at
  ) ORDER BY a.balance DESC), '[]'::jsonb)
  INTO v_points_top
  FROM (
    SELECT * FROM public.points_accounts ORDER BY balance DESC LIMIT 50
  ) a
  LEFT JOIN public.profiles p ON p.uid = a.uid;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'tail', right(l.uid, 4),
    'name', public.mask_name(p.display_name, l.uid),
    'delta', l.delta,
    'balanceAfter', l.balance_after,
    'reason', l.reason,
    'note', l.note,
    'at', l.created_at
  ) ORDER BY l.created_at DESC), '[]'::jsonb)
  INTO v_points_log
  FROM (
    SELECT * FROM public.points_ledger ORDER BY created_at DESC LIMIT 30
  ) l
  LEFT JOIN public.profiles p ON p.uid = l.uid;

  RETURN jsonb_build_object(
    'totals', v_totals,
    'inviters', v_inviters,
    'recentShares', v_shares,
    'pointsTop', v_points_top,
    'recentPoints', v_points_log
  );
END
$function$;

COMMENT ON FUNCTION public.admin_growth_overview(integer) IS '主管理员：分享→打开→登录→发布→留资 全员漏斗 + 积分总览（均为脱敏展示）';

-- =============================================================================
-- Part 9. 主管理员：积分加减
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_adjust_points(
  p_uids text[] DEFAULT NULL,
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
  v_uid text := auth.uid()::text;
  v_count integer := 0;
  v_all boolean;
BEGIN
  -- 未登录时 app_role() 返回 NULL，必须 coalesce，否则校验被绕过
  IF coalesce(public.app_role(), '') <> 'owner' THEN
    RAISE EXCEPTION '只有主管理员可以调整积分';
  END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION '积分变动不能为 0';
  END IF;
  IF abs(p_delta) > 100000 THEN
    RAISE EXCEPTION '单次调整幅度过大（上限 10 万）';
  END IF;

  v_all := (p_uids IS NULL OR cardinality(p_uids) = 0);

  WITH targets AS (
    SELECT p.uid
    FROM public.profiles p
    WHERE coalesce(p.status, 'active') = 'active'
      AND (v_all OR p.uid = ANY (p_uids))
  ), upserted AS (
    INSERT INTO public.points_accounts (uid, balance, updated_at)
    SELECT uid, p_delta, now() FROM targets
    ON CONFLICT (uid) DO UPDATE
      SET balance = public.points_accounts.balance + EXCLUDED.balance,
          updated_at = now()
    RETURNING uid, balance
  ), logged AS (
    INSERT INTO public.points_ledger (uid, delta, balance_after, reason, note, operator_uid)
    SELECT uid, p_delta, balance,
           left(coalesce(nullif(btrim(p_reason), ''), 'manual'), 40),
           left(coalesce(p_note, ''), 200),
           v_uid
    FROM upserted
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM logged;

  RETURN jsonb_build_object(
    'ok', true,
    'count', v_count,
    'delta', p_delta,
    'scope', CASE WHEN v_all THEN 'all' ELSE 'picked' END
  );
END
$function$;

COMMENT ON FUNCTION public.admin_adjust_points(text[], integer, text, text) IS '主管理员加/减积分：p_uids 为空=全体正常用户；每次变动写流水（操作人/原因/余额）';

-- =============================================================================
-- Part 10. 授权（只给函数，不给表）
-- =============================================================================

REVOKE ALL ON FUNCTION public.ensure_share_code() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_share(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.track_referral_visit(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.track_referral(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_growth() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_growth_overview(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_adjust_points(text[], integer, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.ensure_share_code() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_share(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.track_referral_visit(text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.track_referral(text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_growth() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_growth_overview(integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_adjust_points(text[], integer, text, text) TO authenticated, service_role;

-- =============================================================================
-- Part 11. 验证（执行后逐条跑）
--   11.1 新表 5 张、RLS 全开、0 policy
--     SELECT c.relname, c.relrowsecurity,
--            (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname) AS policies
--       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--      WHERE n.nspname = 'public'
--        AND c.relname IN ('share_events','referral_bindings','referral_events','points_accounts','points_ledger');
--     -- 期望：5 行，relrowsecurity = true，policies = 0
--
--   11.2 函数就位
--     SELECT proname FROM pg_proc
--      WHERE proname IN ('ensure_share_code','record_share','track_referral_visit','track_referral',
--                        'my_growth','admin_growth_overview','admin_adjust_points','mask_name')
--      ORDER BY proname;
--     -- 期望：8 行
--
--   11.3 客户端不能直接读账本（应报权限不足）
--     SELECT count(*) FROM public.points_ledger;
--
--   11.4 分享码列与唯一索引
--     SELECT column_name FROM information_schema.columns
--      WHERE table_schema='public' AND table_name='profiles' AND column_name='share_code';
--     SELECT indexname FROM pg_indexes WHERE tablename='profiles' AND indexname='profiles_share_code_key';
-- =============================================================================
