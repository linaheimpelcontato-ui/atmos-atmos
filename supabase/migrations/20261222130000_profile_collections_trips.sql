-- Decisão #66, partes J4–J6 (PDF "Perfil do usuário"): foto e capa, perfil público, coleções de favoritos e
-- "Minhas viagens" com propostas em negociação, realizadas e canceladas.
BEGIN;

-- ── Perfil: foto, capa e página pública ─────────────────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN avatar_path text CHECK (avatar_path IS NULL OR avatar_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  ADD COLUMN cover_path text CHECK (cover_path IS NULL OR cover_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  ADD COLUMN public_slug text CHECK (public_slug IS NULL OR public_slug ~ '^[a-z0-9-]{3,60}$'),
  ADD COLUMN public_enabled boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX profiles_public_slug_key ON public.profiles (public_slug) WHERE public_slug IS NOT NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-photos', 'profile-photos', false, 8388608, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;
CREATE POLICY profile_photos_own ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Pedaço de endereço a partir de um nome ("Viagem de julho" → viagem-de-julho).
CREATE FUNCTION public.slug_text(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT btrim(left(btrim(regexp_replace(lower(translate(coalesce(p, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')), '[^a-z0-9]+', '-', 'g'), '-'), 40), '-') $$;

-- ── Coleções ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.favorite_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  slug text UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,60}$'),
  is_public boolean NOT NULL DEFAULT false,
  collaborative boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT is_public OR slug IS NOT NULL)
);
CREATE INDEX favorite_collections_owner ON public.favorite_collections (owner_id);
CREATE TABLE public.favorite_collection_items (
  collection_id uuid NOT NULL REFERENCES public.favorite_collections(id) ON DELETE CASCADE,
  item_id text NOT NULL CHECK (length(item_id) <= 120),
  item_type text NOT NULL,
  item_name text NOT NULL,
  added_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, item_id)
);
-- Leitura e gravação só pelas funções abaixo.
ALTER TABLE public.favorite_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorite_collection_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.favorite_collections, public.favorite_collection_items FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.first_name_of(p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT coalesce(nullif(split_part(btrim(full_name), ' ', 1), ''), 'Viajante') FROM public.profiles WHERE id = p_user $$;

CREATE FUNCTION public.collection_json(c public.favorite_collections) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object('name', c.name, 'slug', c.slug, 'is_public', c.is_public, 'collaborative', c.collaborative,
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.item_id, 'type', i.item_type, 'name', i.item_name,
        'added_by', CASE WHEN i.added_by <> c.owner_id THEN public.first_name_of(i.added_by) END, 'mine', i.added_by = auth.uid()) ORDER BY i.created_at DESC, i.item_id)
      FROM public.favorite_collection_items i WHERE i.collection_id = c.id), '[]'::jsonb)) $$;

CREATE FUNCTION public.my_collections() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT coalesce(jsonb_agg(public.collection_json(c) || jsonb_build_object('id', c.id) ORDER BY c.created_at), '[]'::jsonb)
    FROM public.favorite_collections c WHERE c.owner_id = auth.uid() $$;

CREATE FUNCTION public.collection_save(p_id uuid, p_name text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v uuid; v_name text := btrim(coalesce(p_name, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta' USING ERRCODE = '42501'; END IF;
  IF length(v_name) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Dê um nome de até 60 letras à coleção' USING ERRCODE = '22023'; END IF;
  IF p_id IS NULL THEN
    IF (SELECT count(*) FROM public.favorite_collections WHERE owner_id = auth.uid()) >= 50 THEN RAISE EXCEPTION 'Limite de 50 coleções' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.favorite_collections (owner_id, name) VALUES (auth.uid(), v_name) RETURNING id INTO v;
  ELSE
    UPDATE public.favorite_collections SET name = v_name WHERE id = p_id AND owner_id = auth.uid() RETURNING id INTO v;
    IF v IS NULL THEN RAISE EXCEPTION 'Coleção não encontrada' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v;
END $$;

CREATE FUNCTION public.collection_delete(p_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  DELETE FROM public.favorite_collections WHERE id = p_id AND owner_id = auth.uid() $$;

-- Põe ou tira um favorito próprio de uma coleção própria (a pessoa também tira o que um amigo pôs).
CREATE FUNCTION public.collection_set_item(p_id uuid, p_item text, p_on boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.favorite_collections WHERE id = p_id AND owner_id = auth.uid()) THEN RAISE EXCEPTION 'Coleção não encontrada' USING ERRCODE = 'P0002'; END IF;
  IF NOT p_on THEN DELETE FROM public.favorite_collection_items WHERE collection_id = p_id AND item_id = p_item; RETURN; END IF;
  INSERT INTO public.favorite_collection_items (collection_id, item_id, item_type, item_name, added_by)
    SELECT p_id, w.item_id, w.item_type, coalesce((SELECT p.name FROM public.products p WHERE p.id::text = w.item_id OR p.source_id = w.item_id LIMIT 1), left(w.item_name, 200)), auth.uid()
      FROM public.wishlist_items w WHERE w.user_id = auth.uid() AND w.item_id = p_item
  ON CONFLICT DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.favorite_collection_items WHERE collection_id = p_id AND item_id = p_item) THEN
    RAISE EXCEPTION 'Salve o item nos favoritos antes' USING ERRCODE = '22023'; END IF;
END $$;

CREATE FUNCTION public.collection_share(p_id uuid, p_public boolean, p_collaborative boolean) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE c public.favorite_collections; base text; s text;
BEGIN
  SELECT * INTO c FROM public.favorite_collections WHERE id = p_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Coleção não encontrada' USING ERRCODE = 'P0002'; END IF;
  s := c.slug;
  IF p_public AND s IS NULL THEN
    base := public.slug_text(c.name); IF length(base) < 3 THEN base := 'colecao'; END IF;
    s := base;
    WHILE EXISTS (SELECT 1 FROM public.favorite_collections WHERE slug = s) LOOP s := base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5); END LOOP;
  END IF;
  UPDATE public.favorite_collections SET slug = s, is_public = p_public, collaborative = p_public AND p_collaborative WHERE id = p_id;
  RETURN CASE WHEN p_public THEN s END;
END $$;

CREATE FUNCTION public.public_collection(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT public.collection_json(c) || jsonb_build_object('owner', public.first_name_of(c.owner_id), 'is_owner', coalesce(c.owner_id = auth.uid(), false))
    FROM public.favorite_collections c WHERE c.slug = p_slug AND c.is_public $$;

-- Coleção coletiva: quem tem o link e está logado põe itens do catálogo do site e tira só os que pôs.
CREATE FUNCTION public.shared_collection_set_item(p_slug text, p_item text, p_on boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE c public.favorite_collections;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.favorite_collections WHERE slug = p_slug AND is_public AND collaborative FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta coleção não aceita itens de amigos' USING ERRCODE = 'P0002'; END IF;
  IF NOT p_on THEN DELETE FROM public.favorite_collection_items WHERE collection_id = c.id AND item_id = p_item AND added_by = auth.uid(); RETURN; END IF;
  IF (SELECT count(*) FROM public.favorite_collection_items WHERE collection_id = c.id) >= 300 THEN RAISE EXCEPTION 'A coleção está cheia' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.favorite_collection_items (collection_id, item_id, item_type, item_name, added_by)
    SELECT c.id, p_item, p.type, p.name, auth.uid() FROM public.products p
     WHERE (p.id::text = p_item OR p.source_id = p_item) AND p.is_active AND p.type IN ('waterfall','experience','accommodation','service','itinerary') LIMIT 1
  ON CONFLICT DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.favorite_collection_items WHERE collection_id = c.id AND item_id = p_item) THEN RAISE EXCEPTION 'Item não encontrado no site' USING ERRCODE = 'P0002'; END IF;
END $$;

-- Tirou dos favoritos: sai das próprias coleções (o que um amigo pôs fica).
CREATE FUNCTION public.collection_on_unfavorite() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public.favorite_collection_items i USING public.favorite_collections c
   WHERE c.id = i.collection_id AND c.owner_id = OLD.user_id AND i.added_by = OLD.user_id AND i.item_id = OLD.item_id;
  RETURN OLD;
END $$;
CREATE TRIGGER collection_on_unfavorite AFTER DELETE ON public.wishlist_items FOR EACH ROW EXECUTE FUNCTION public.collection_on_unfavorite();

-- ── Perfil público: nome, coleções públicas e Passaporte. Nunca viagens, datas ou contato. ──
CREATE FUNCTION public.profile_share(p_on boolean) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE s text; base text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta' USING ERRCODE = '42501'; END IF;
  SELECT public_slug, public.slug_text(split_part(btrim(coalesce(full_name, '')), ' ', 1)) INTO s, base FROM public.profiles WHERE id = auth.uid();
  IF p_on AND s IS NULL THEN s := coalesce(nullif(base, ''), 'viajante') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8); END IF;
  UPDATE public.profiles SET public_slug = s, public_enabled = p_on WHERE id = auth.uid();
  RETURN CASE WHEN p_on THEN s END;
END $$;

CREATE FUNCTION public.public_profile(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object('name', coalesce(nullif(btrim(u.full_name), ''), 'Viajante'),
    'collections', coalesce((SELECT jsonb_agg(public.collection_json(c) ORDER BY c.created_at) FROM public.favorite_collections c WHERE c.owner_id = u.id AND c.is_public), '[]'::jsonb),
    'passport_total', (SELECT count(*) FROM public.products WHERE type IN ('waterfall','experience') AND is_active),
    'passport', coalesce((SELECT jsonb_agg(DISTINCT pr.name) FROM public.trip_participants x JOIN public.proposals p ON p.id = x.proposal_id
        JOIN public.proposal_day_items i ON i.proposal_id = p.id AND i.day_number > 0 JOIN public.products pr ON pr.id = i.catalog_item_id
       WHERE x.user_id = u.id AND p.end_date < current_date AND p.contract_status = 'signed' AND pr.type IN ('waterfall','experience')), '[]'::jsonb))
    FROM public.profiles u WHERE u.public_slug = p_slug AND u.public_enabled $$;

-- ── Minhas viagens ──────────────────────────────────────────────────────────────────────────
ALTER TABLE public.trip_invites ADD COLUMN invited_at timestamptz;
CREATE FUNCTION public.trip_invite_sent(p_proposal uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE public.trip_invites i SET invited_at = now() FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id
   WHERE i.proposal_id = p_proposal AND p.id = p_proposal AND p.contract_status = 'signed'
     AND coalesce(auth.jwt()->>'email', '') <> '' AND lower(c.email) = lower(auth.jwt()->>'email') $$;

-- Tudo o que a pessoa tem com a ATMOS, para os cartões. A viagem confirmada continua vindo de my_trips (vagas e convite).
CREATE FUNCTION public.my_trip_cards() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH me AS (SELECT auth.uid() AS uid, lower(coalesce(auth.jwt()->>'email', '')) AS mail),
  mine AS (
    SELECT p.*, (me.mail <> '' AND lower(c.email) = me.mail) AS organizer, c.assigned_to, c.human_attendance
      FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id CROSS JOIN me
     WHERE me.uid IS NOT NULL AND ((me.mail <> '' AND lower(c.email) = me.mail)
        OR (p.contract_status IN ('signed','cancelled') AND EXISTS (SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = p.id AND x.user_id = me.uid))))
  SELECT coalesce(jsonb_agg(jsonb_build_object('proposal_id', m.id, 'title', m.title, 'start_date', m.start_date, 'end_date', m.end_date,
      'slots', greatest(coalesce(m.num_people, 1), 1), 'is_organizer', m.organizer,
      'status', CASE WHEN m.contract_status = 'cancelled' THEN 'cancelada' WHEN m.contract_status = 'signed' AND m.end_date < current_date THEN 'realizada'
                     WHEN m.contract_status = 'signed' THEN 'confirmada' ELSE 'negociacao' END,
      'sent_at', CASE WHEN m.organizer AND m.contract_status IS DISTINCT FROM 'signed' THEN m.published_at END,
      'valid_until', CASE WHEN m.organizer AND m.contract_status IS DISTINCT FROM 'signed' THEN m.valid_until END,
      'share_link', CASE WHEN m.organizer AND m.published_at IS NOT NULL THEN coalesce(m.slug, m.share_token::text) END,
      'contract_url', CASE WHEN m.organizer AND m.contract_status = 'signed' AND m.contract_url ~ '^https://' THEN m.contract_url END,
      'invited', EXISTS (SELECT 1 FROM public.trip_invites i WHERE i.proposal_id = m.id AND i.invited_at IS NOT NULL),
      'attendant', CASE WHEN m.organizer AND m.human_attendance THEN (SELECT split_part(btrim(full_name), ' ', 1) FROM public.profiles WHERE id = m.assigned_to) END,
      'stay', (SELECT string_agg(DISTINCT pr.name, ' · ') FROM public.proposal_accommodations a JOIN public.products pr ON pr.id = a.product_id WHERE a.proposal_id = m.id AND a.is_selected),
      'cover', (SELECT jsonb_build_object('id', coalesce(pr.source_id, pr.id::text), 'type', pr.type) FROM public.proposal_day_items i JOIN public.products pr ON pr.id = i.catalog_item_id
                 WHERE i.proposal_id = m.id AND i.day_number > 0 AND pr.type IN ('waterfall','experience') ORDER BY i.day_number, i.item_index LIMIT 1))
    ORDER BY CASE WHEN m.contract_status = 'signed' AND (m.end_date IS NULL OR m.end_date >= current_date) THEN 0 WHEN m.contract_status IS DISTINCT FROM 'signed' AND m.contract_status IS DISTINCT FROM 'cancelled' THEN 1
                  WHEN m.contract_status = 'signed' THEN 2 ELSE 3 END, m.start_date), '[]'::jsonb)
  FROM mine m
  WHERE m.contract_status IN ('signed','cancelled') OR (m.published_at IS NOT NULL AND m.status IS DISTINCT FROM 'rejected') $$;

-- Recibos: os recebimentos válidos de cada parcela.
DO $$ DECLARE d text; n text; BEGIN
  d := pg_get_functiondef('public.my_trip_payments(uuid)'::regprocedure);
  n := replace(d, $r$'paid', finance_private.paid_amount(t.id)::text,$r$, $r$'paid', finance_private.paid_amount(t.id)::text,
               'receipts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'date', s.effective_date, 'amount', s.amount::text, 'method', s.payment_method) ORDER BY s.effective_date, s.id), '[]'::jsonb)
                  FROM public.finance_settlements s WHERE s.transaction_id = t.id AND s.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.finance_settlements r WHERE r.reverses_id = s.id)),$r$);
  IF n = d THEN RAISE EXCEPTION 'my_trip_payments mudou: revisar esta migration'; END IF;
  EXECUTE n;
END $$;

REVOKE ALL ON FUNCTION public.slug_text(text), public.first_name_of(uuid), public.collection_json(public.favorite_collections), public.collection_on_unfavorite(),
  public.my_collections(), public.collection_save(uuid, text), public.collection_delete(uuid), public.collection_set_item(uuid, text, boolean),
  public.collection_share(uuid, boolean, boolean), public.public_collection(text), public.shared_collection_set_item(text, text, boolean),
  public.profile_share(boolean), public.public_profile(text), public.trip_invite_sent(uuid), public.my_trip_cards() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_collections(), public.collection_save(uuid, text), public.collection_delete(uuid), public.collection_set_item(uuid, text, boolean),
  public.collection_share(uuid, boolean, boolean), public.shared_collection_set_item(text, text, boolean), public.profile_share(boolean),
  public.trip_invite_sent(uuid), public.my_trip_cards() TO authenticated;
GRANT EXECUTE ON FUNCTION public.public_collection(text), public.public_profile(text) TO anon, authenticated;
COMMIT;
