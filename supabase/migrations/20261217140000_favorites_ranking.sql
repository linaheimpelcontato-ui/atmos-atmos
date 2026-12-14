-- Decisão #62: relatório dos mais favoritados (só contagens, sem dado pessoal; só equipe B2C).
BEGIN;
CREATE OR REPLACE FUNCTION public.admin_favorites_ranking(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_type text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_admin_segment('b2c') THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    WITH fav AS (
      SELECT w.item_id, w.item_type, max(w.item_name) AS item_name, w.user_id, min(w.created_at) AS saved_at
        FROM public.wishlist_items w
       WHERE (p_from IS NULL OR w.created_at >= p_from) AND (p_to IS NULL OR w.created_at < p_to + 1)
         AND (p_type IS NULL OR w.item_type = p_type)
       GROUP BY w.item_id, w.item_type, w.user_id
    ), mail AS (
      SELECT u.id, lower(u.email) AS email FROM auth.users u WHERE u.id IN (SELECT user_id FROM fav)
    ), agg AS (
      SELECT f.item_id, f.item_type, max(f.item_name) AS item_name,
             count(*) AS savers,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.quote_requests q
                                             WHERE (q.user_id = f.user_id OR lower(q.user_email) = m.email) AND q.created_at >= f.saved_at)) AS orders,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id
                                             WHERE lower(btrim(c.email)) = m.email AND p.created_at >= f.saved_at)) AS proposals,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id
                                             WHERE lower(btrim(c.email)) = m.email AND p.contract_status = 'signed' AND p.created_at >= f.saved_at)) AS signed,
             max(f.saved_at) AS last_saved
        FROM fav f LEFT JOIN mail m ON m.id = f.user_id
       GROUP BY f.item_id, f.item_type
    )
    SELECT jsonb_agg(jsonb_build_object('item_id', item_id, 'item_type', item_type, 'item_name', item_name, 'savers', savers,
             'orders', orders, 'proposals', proposals, 'signed', signed, 'last_saved', last_saved)
             ORDER BY savers DESC, orders DESC, item_name)
      FROM agg), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.admin_favorites_ranking(date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_favorites_ranking(date, date, text) TO authenticated;
COMMIT;
