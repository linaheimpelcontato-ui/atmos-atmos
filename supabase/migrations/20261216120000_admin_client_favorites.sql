-- Decisão #56: favoritos do cliente (conta do site com o mesmo e-mail) no cadastro e no editor de propostas. Só leitura, só admin.
CREATE OR REPLACE FUNCTION public.admin_client_favorites(p_prospect uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE mail text; uid uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  SELECT lower(btrim(email)) INTO mail FROM public.prospects WHERE id = p_prospect;
  IF mail IS NULL OR mail = '' THEN RETURN jsonb_build_object('linked', false, 'items', '[]'::jsonb); END IF;
  SELECT id INTO uid FROM auth.users WHERE lower(email) = mail LIMIT 1;
  IF uid IS NULL THEN RETURN jsonb_build_object('linked', false, 'items', '[]'::jsonb); END IF;
  RETURN jsonb_build_object('linked', true, 'items', coalesce((
    SELECT jsonb_agg(jsonb_build_object('item_id', w.item_id, 'item_type', w.item_type, 'item_name', w.item_name, 'created_at', w.created_at)
           ORDER BY w.item_type, w.item_name)
      FROM public.wishlist_items w WHERE w.user_id = uid), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.admin_client_favorites(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_client_favorites(uuid) TO authenticated;
