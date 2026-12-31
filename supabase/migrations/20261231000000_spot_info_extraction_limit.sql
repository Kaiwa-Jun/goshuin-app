-- extract-spot-info の1日の回数の台帳（claim_spot_research と同じ形）
--
-- spot_info_extractions: メモから寺社の情報を取り出した回数だけを数える。メモの中身は保存しない。
-- ポリシーを作らない = anon / authenticated からは読めず書けない（service role だけ）
CREATE TABLE public.spot_info_extractions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_spot_info_extractions_user_created
  ON public.spot_info_extractions (user_id, created_at DESC);

ALTER TABLE public.spot_info_extractions ENABLE ROW LEVEL SECURITY;

-- 数えて1行入れるのを、本人ごとのロックの中で1回でやる（別々にすると、同時の呼び出しが上限を抜ける）。
-- 上限に達していたら false
CREATE FUNCTION public.claim_spot_info_extraction(p_user UUID, p_since TIMESTAMPTZ, p_limit INT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('spot_info_extraction:' || p_user::text, 0));
  IF (SELECT count(*) FROM spot_info_extractions
      WHERE user_id = p_user AND created_at >= p_since) >= p_limit THEN
    RETURN false;
  END IF;
  INSERT INTO spot_info_extractions (user_id) VALUES (p_user);
  RETURN true;
END;
$$;

-- service role（extract-spot-info）だけが呼べる
REVOKE EXECUTE ON FUNCTION public.claim_spot_info_extraction(UUID, TIMESTAMPTZ, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_spot_info_extraction(UUID, TIMESTAMPTZ, INT) TO service_role;
