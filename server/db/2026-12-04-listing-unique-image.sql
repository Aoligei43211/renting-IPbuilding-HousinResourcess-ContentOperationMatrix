-- migration: 2026-12-04-listing-unique-image.sql
-- 执行顺序: 18
-- 幂等: 是
-- 幂等说明: ALTER TABLE 用 DO + information_schema 判列；CREATE OR REPLACE FUNCTION；DROP TRIGGER IF EXISTS + CREATE TRIGGER；不动存量数据。
--
-- 需求：同一套房源（任一房间图片相同或高度相似）只能有一条房源；
--       以谁先上架为准，后面同一套图片既不允许上架、也不允许再发布。
--       出租（合租/整租）与出售统一口径；下架/删除后释放占用，可重新发布。
--
-- 判重依据（图片内容指纹，随房源提交存 listings.image_fps，与 images 顺序一一对应）：
--   s = SHA-256 精确指纹：图片字节完全一致即相同（换账号、换时间上传都逃不掉）；
--   p = dHash 64bit 感知指纹：压缩、改尺寸、轻微调色后仍相近，识别同一张图的变体。
-- 判定「同一张图」= s 相同 或 p 汉明距离 <= 6；
-- 判定「同一套房」= 两套房源有任意一张图满足上述条件。
--
-- 占用时机（按用户确认）：审核上架才占用。多条同图房源可同时待审核；
--   管理员通过其中一条（published+approved）后，其余同图房源上架被拒；
--   已有同图房源在架时，再发布同图房源直接被拒。
-- 占用释放：只认 status='published' AND audit_status='approved' 为占用；
--   下架（offline）或删除后自动释放，别人可用同一套图片重新发布。
--
-- 存量数据：323 套导入房源无 image_fps（列默认 '[]'），用 images 路径完全相同兜底判重。
--
-- 触发器字典序（BEFORE UPDATE，按名字升序执行）：
--   trg_listings_integrity_upd → trg_listings_offline_review → trg_listings_publish_gate
--   → trg_listings_unique_image_upd（本脚本，u 在 p 之后，最后执行）
-- 保证本触发器看到的是前面闸门处理完的最终 NEW 状态。
--
-- 执行：一条一条跑（不要多语句一起提交）。

-- ---------- 1. 新增 image_fps 列 ----------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = 'image_fps'
  ) THEN
    ALTER TABLE public.listings ADD COLUMN image_fps text NOT NULL DEFAULT '[]';
  END IF;
END $$;

COMMENT ON COLUMN public.listings.image_fps IS
  '房源图片内容指纹 JSON 数组 [{s:sha256,p:dhash16},...]，与 images 顺序一一对应；用于同一套房源判重';

-- ---------- 2. JSON 安全解析辅助（text -> jsonb 数组，坏值当空数组） ----------
CREATE OR REPLACE FUNCTION public.listing_jsonb_array(p text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p IS NULL OR p = '' THEN RETURN '[]'::jsonb; END IF;
  IF jsonb_typeof(p::jsonb) = 'array' THEN RETURN p::jsonb; END IF;
  RETURN '[]'::jsonb;
EXCEPTION WHEN OTHERS THEN
  RETURN '[]'::jsonb;  -- 历史脏值（非 JSON）当空数组，不让判重函数整条报错
END;
$$;

-- ---------- 3. 感知指纹汉明距离（16 位 hex = 64 bit） ----------
-- 长度不等或空值返回 999（远大于阈值，视为不同）。
CREATE OR REPLACE FUNCTION public.listing_dhash_dist(a text, b text)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN a IS NULL OR b IS NULL OR length(a) <> 16 OR length(b) <> 16 THEN 999
    ELSE bit_count(
      (('x' || a)::bit(64)) # (('x' || b)::bit(64))
    )::integer
  END;
$$;

-- ---------- 4. 冲突检测：给定房源的指纹+图片路径，找已上架的同图房源 id ----------
-- 返回冲突房源 id（无冲突返回 NULL）。p_exclude 为自己的 id（上架时用，排除自己）。
-- 只查 published+approved —— 这是「占用」的唯一状态，下架/删除即释放。
CREATE OR REPLACE FUNCTION public.listing_image_conflict(
  p_fps text, p_images text, p_exclude bigint
) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.id
  FROM public.listings l
  WHERE l.status = 'published'
    AND l.audit_status = 'approved'
    AND (p_exclude IS NULL OR l.id <> p_exclude)
    AND (
      -- ① 存量兜底：图片路径完全相同（无指纹的老房源之间靠这个判重）
      EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(public.listing_jsonb_array(p_images)) a
        JOIN jsonb_array_elements_text(public.listing_jsonb_array(l.images)) b ON a = b
      )
      OR
      -- ② 精确指纹 + ③ 感知指纹：任一图片满足其一即视为同一套房
      EXISTS (
        SELECT 1
        FROM jsonb_array_elements(public.listing_jsonb_array(p_fps)) f
        JOIN jsonb_array_elements(public.listing_jsonb_array(l.image_fps)) g
          ON (
            (f->>'s' IS NOT NULL AND f->>'s' <> '' AND f->>'s' = g->>'s')
            OR public.listing_dhash_dist(f->>'p', g->>'p') <= 6
          )
      )
    )
  ORDER BY l.id
  LIMIT 1;
$$;

-- ---------- 5. 触发器函数：发布时（INSERT）挡 ----------
-- 新增房源若与已上架房源同图，直接拒绝发布（「后面同一套不允许发布」）。
CREATE OR REPLACE FUNCTION public.listing_unique_image_ins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_hit bigint;
BEGIN
  -- 无图片无从判重，放行（真实性闸门另有凭证约束）
  IF NEW.images IS NULL OR NEW.images = '' OR NEW.images = '[]' THEN
    RETURN NEW;
  END IF;
  v_hit := public.listing_image_conflict(NEW.image_fps, NEW.images, NULL);
  IF v_hit IS NOT NULL THEN
    RAISE EXCEPTION '该套房源图片已由房源 #% 上架，同一套房源不能重复发布（以先上架者为准）', v_hit
      USING ERRCODE = '23514', HINT = '请改用自己的真实房源图片；如原房源已下架，可稍后重试';
  END IF;
  RETURN NEW;
END $$;

-- ---------- 6. 触发器函数：上架时（UPDATE → published+approved）挡 ----------
-- 只在本行「即将成为已上架」时检查，排除自己；其余同图房源若已占用则拒绝上架。
CREATE OR REPLACE FUNCTION public.listing_unique_image_upd()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_hit bigint;
BEGIN
  IF NEW.status <> 'published' OR NEW.audit_status <> 'approved' THEN
    RETURN NEW;
  END IF;
  IF NEW.images IS NULL OR NEW.images = '' OR NEW.images = '[]' THEN
    RETURN NEW;
  END IF;
  v_hit := public.listing_image_conflict(NEW.image_fps, NEW.images, NEW.id);
  IF v_hit IS NOT NULL THEN
    RAISE EXCEPTION '该套房源图片已由房源 #% 上架，同一套房源不能重复上架（以先上架者为准）', v_hit
      USING ERRCODE = '23514', HINT = '请把本条驳回；若占用房源已下架，可重新上架本条';
  END IF;
  RETURN NEW;
END $$;

-- ---------- 7. 绑定触发器（先 DROP 再 CREATE，保证幂等） ----------
DROP TRIGGER IF EXISTS trg_listings_unique_image_ins ON public.listings;
CREATE TRIGGER trg_listings_unique_image_ins
  BEFORE INSERT ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.listing_unique_image_ins();

DROP TRIGGER IF EXISTS trg_listings_unique_image_upd ON public.listings;
CREATE TRIGGER trg_listings_unique_image_upd
  BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.listing_unique_image_upd();

-- ---------- 8. 验证查询 ----------
-- 列存在：
--   SELECT column_name, data_type, column_default FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='listings' AND column_name='image_fps';
-- 函数与触发器：
--   SELECT tgname, pg_get_triggerdef(t.oid) FROM pg_trigger t
--   WHERE NOT t.tgisinternal AND tgrelid='public.listings'::regclass ORDER BY tgname;
-- 感知距离自测（应为 0）：
--   SELECT public.listing_dhash_dist('0000000000000000','0000000000000000');
-- 路径判重自测：找一条已上架房源，用它的 images 试插一条应报 23514：
--   -- 见 docs/RESTORE.md 的回归用例
