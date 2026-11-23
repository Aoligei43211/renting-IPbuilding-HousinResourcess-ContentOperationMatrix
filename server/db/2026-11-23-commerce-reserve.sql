-- migration: 2026-11-23-commerce-reserve.sql
-- 执行顺序: 3
-- 幂等: 是
-- =============================================================================
-- 商业化预留（纯结构，零功能）—— 云端数据库迁移脚本
-- 项目：河栋 · 本地房产租售小程序
-- 日期：2026-11-23
-- 目标数据库：PostgreSQL 12+（WorkBuddy 云服务托管 PostgreSQL）
-- =============================================================================
--
-- 【本脚本做什么】
--   只建结构占位：三张空表 + 两个关联字段 + 两个会员字段。
--   不建任何 policy、不授予任何 DML 权限、不写触发器、不接支付、不碰资金。
--
-- 【本脚本不做什么（重要）】
--   ✗ 不存金额、佣金比例、收款账号、渠道流水号、支付凭证
--   ✗ 不存合同正文、签署人身份证、电子签名、CA 证书序列号
--   ✗ 不建"平台收款再打款"的任何表或字段（那是二清红线，见 docs/LAUNCH.md）
--   ✗ 不改 leads.status 现有状态机（new/contacted/toured/deal/lost 已够用）
--
-- 【为什么现在只做这个】
--   线上签约要 CA/时间戳/网签备案资质；佣金分账要支付牌照或持牌分账机构 +
--   地方住建资金监管账户；两者都是资质问题不是技术问题。零交易量时先建功能
--   等于用最贵成本验证最不确定假设。先把结构占位，等当前第 4 关真机 + 首批
--   真实成交跑通、资质办下来后再逐块开放。
--
-- 【执行方式】
--   WorkBuddy 云服务 SQL 通道是 prepared statement，一次只能提交一条语句。
--   按下面 Part 逐条提交；合成多条会报 DATABASE_42601。
--   本脚本全程幂等，重复执行不会产生重复列/约束/策略。
--
-- 【安全边界】
--   三张新表 ENABLE RLS 后不建任何 policy —— PostgreSQL 默认拒绝所有访问。
--   同时显式 REVOKE 掉 anon/authenticated 的 ALL 权限，防止云端默认授权。
--   将来上线功能必须新建 versioned 脚本单独加 policy + SECURITY DEFINER RPC，
--   不允许直接给这三张表开客户端写权限。
-- =============================================================================


-- =============================================================================
-- Part 1a. contracts —— 合同占位（无正文、无金额、无身份信息）
-- =============================================================================
CREATE TABLE IF NOT EXISTS contracts (
  id          bigserial PRIMARY KEY,
  owner_id    text,
  listing_id  text,
  lead_id     text,
  city        text,
  vertical    text,
  kind        text NOT NULL DEFAULT 'reserved',
  state       text NOT NULL DEFAULT 'reserved',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE contracts IS
  '合同占位表：仅存关联与阶段，不含合同正文/金额/身份证/签名。未来接第三方电子签时才扩列。';
COMMENT ON COLUMN contracts.state IS
  'reserved 占位 / draft 拟稿 / signing 签署中 / signed 已签 / void 作废；默认 reserved，当前无任何写入路径。';
COMMENT ON COLUMN contracts.kind IS
  'reserved 占位 / rent 租赁 / sale 买卖；默认 reserved。';

-- =============================================================================
-- Part 1b. payouts —— 分账占位（无金额、无收款账号、无渠道流水）
-- =============================================================================
CREATE TABLE IF NOT EXISTS payouts (
  id          bigserial PRIMARY KEY,
  contract_id text,
  owner_id    text,
  state       text NOT NULL DEFAULT 'reserved',
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE payouts IS
  '分账占位表：仅存关联与阶段。金额/收款账号/渠道流水一律不建列——资金必须走持牌机构，不进平台库。';
COMMENT ON COLUMN payouts.state IS
  'reserved 占位 / pending 待持牌机构回调 / done 完成 / reversed 冲正；默认 reserved。';

-- =============================================================================
-- Part 1c. memberships —— 会员占位（无价格、无支付记录）
-- =============================================================================
CREATE TABLE IF NOT EXISTS memberships (
  id          bigserial PRIMARY KEY,
  owner_id    text,
  tier        text NOT NULL DEFAULT 'free',
  state       text NOT NULL DEFAULT 'reserved',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE memberships IS
  '会员占位表：仅存等级与阶段。价格/订单/支付流水不建列，收费走平台自收服务费，不碰分账。';
COMMENT ON COLUMN memberships.tier IS
  'free / org 机构版 / master 主管理员版；默认 free，当前无任何写入路径。';
COMMENT ON COLUMN memberships.state IS
  'reserved 占位 / active 生效 / expired 到期 / revoked 撤销；默认 reserved。';

-- =============================================================================
-- Part 2. 三张表的 RLS —— 不开 policy 即默认全拒绝
-- =============================================================================
ALTER TABLE contracts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE payouts     ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON contracts, payouts, memberships FROM anon, authenticated;

-- =============================================================================
-- Part 3. 约束（DO 块幂等；白名单防止将来误写任意值）
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contracts_state_chk') THEN
    ALTER TABLE contracts ADD CONSTRAINT contracts_state_chk
      CHECK (state IN ('reserved','draft','signing','signed','void'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contracts_kind_chk') THEN
    ALTER TABLE contracts ADD CONSTRAINT contracts_kind_chk
      CHECK (kind IN ('reserved','rent','sale'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payouts_state_chk') THEN
    ALTER TABLE payouts ADD CONSTRAINT payouts_state_chk
      CHECK (state IN ('reserved','pending','done','reversed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'memberships_tier_chk') THEN
    ALTER TABLE memberships ADD CONSTRAINT memberships_tier_chk
      CHECK (tier IN ('free','org','master'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'memberships_state_chk') THEN
    ALTER TABLE memberships ADD CONSTRAINT memberships_state_chk
      CHECK (state IN ('reserved','active','expired','revoked'));
  END IF;
END $$;

-- =============================================================================
-- Part 4. leads / inquiries 加 contract_id 锚点（不改现有 status 状态机）
-- =============================================================================
ALTER TABLE leads     ADD COLUMN IF NOT EXISTS contract_id text;
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS contract_id text;

COMMENT ON COLUMN leads.contract_id IS
  '未来合同关联锚点，默认 NULL。现有 status 状态机(new/contacted/toured/deal/lost)保持不变。';
COMMENT ON COLUMN inquiries.contract_id IS
  '同 leads.contract_id；站内咨询转签约时的占位关联。';

-- =============================================================================
-- Part 5. profiles 加会员字段（默认 free；当前无任何 UI 读写）
-- =============================================================================
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS member_tier    text NOT NULL DEFAULT 'free';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS org_license_no text NOT NULL DEFAULT '';

COMMENT ON COLUMN profiles.member_tier IS
  '预留会员等级：free/org/master。当前无 UI 暴露、无 RPC 写入；上线会员制时必须走服务端 RPC，禁止客户端直改。';
COMMENT ON COLUMN profiles.org_license_no IS
  '预留机构营业执照号。仅占位，不上线核验流程前不写入真实证照。';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_member_tier_chk') THEN
    ALTER TABLE profiles ADD CONSTRAINT profiles_member_tier_chk
      CHECK (member_tier IN ('free','org','master'));
  END IF;
END $$;

-- =============================================================================
-- Part 6. 验证查询（执行后逐条核对；均为只读）
-- =============================================================================
-- 6.1 三张表都已建且 RLS 开启、无任何 policy（应返回 3 行，policyname 列全空）
-- SELECT c.relname, c.relrowsecurity AS rls_on, p.policyname
-- FROM pg_class c
-- LEFT JOIN pg_policies p ON p.tablename = c.relname
-- WHERE c.relname IN ('contracts','payouts','memberships')
-- ORDER BY c.relname;
--
-- 6.2 匿名/登录用户都没有这三张表的权限（应返回 0 行）
-- SELECT table_name, grantee, privilege_type
-- FROM information_schema.table_privileges
-- WHERE table_name IN ('contracts','payouts','memberships')
--   AND grantee IN ('anon','authenticated');
--
-- 6.3 敏感列确实不存在（以下查询应全部报错 column does not exist）
-- SELECT amount FROM payouts;              -- 期望：列不存在
-- SELECT receiver_account FROM payouts;    -- 期望：列不存在
-- SELECT channel_txn_id FROM payouts;      -- 期望：列不存在
-- SELECT contract_body FROM contracts;     -- 期望：列不存在
-- SELECT id_no FROM contracts;             -- 期望：列不存在
-- SELECT signature FROM contracts;         -- 期望：列不存在
-- SELECT price FROM memberships;           -- 期望：列不存在
--
-- 6.4 五个新增列与约束齐全（应返回 4 行 + 5 行）
-- SELECT table_name, column_name, column_default
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND (
--     (table_name IN ('leads','inquiries') AND column_name = 'contract_id') OR
--     (table_name = 'profiles' AND column_name IN ('member_tier','org_license_no'))
--   ) ORDER BY table_name, column_name;
-- SELECT conname FROM pg_constraint
-- WHERE conname IN ('contracts_state_chk','contracts_kind_chk','payouts_state_chk',
--                   'memberships_tier_chk','memberships_state_chk','profiles_member_tier_chk')
-- ORDER BY conname;
--
-- 6.5 三张表都是空的（应返回 0/0/0）
-- SELECT (SELECT count(*) FROM contracts) AS contracts,
--        (SELECT count(*) FROM payouts) AS payouts,
--        (SELECT count(*) FROM memberships) AS memberships;

-- =============================================================================
-- 验收清单
--   [ ] 6.1 三张表 RLS 开启且无 policy
--   [ ] 6.2 anon/authenticated 权限为零
--   [ ] 6.3 金额/账号/流水/合同正文/身份证/签名/价格 7 类敏感列全部不存在
--   [ ] 6.4 四个新列 + 六个约束齐全
--   [ ] 6.5 三张表均为空
--   [ ] 真机主流程未回归：发布→核验→上架→留资→线索状态机全部照旧
-- =============================================================================
