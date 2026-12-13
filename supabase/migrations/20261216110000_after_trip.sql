-- Decisão #55: Perfil, "Depois da viagem" — registros da viagem, Passaporte da Chapada, avaliação e indicação.
BEGIN;

-- Participa da viagem = tem vaga na viagem (organizador ocupa a vaga 1 pelo my_trips).
CREATE OR REPLACE FUNCTION public.trip_is_member(p_proposal uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = p_proposal AND x.user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.trip_is_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.trip_is_member(uuid) TO authenticated;

-- Registros da viagem: arquivo privado, pasta = id da proposta.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('trip-media', 'trip-media', false, 209715200,
        ARRAY['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS trip_media_admin_all ON storage.objects;
CREATE POLICY trip_media_admin_all ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'trip-media' AND public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (bucket_id = 'trip-media' AND public.has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS trip_media_member_read ON storage.objects;
CREATE POLICY trip_media_member_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'trip-media'
         AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
         AND public.trip_is_member(((storage.foldername(name))[1])::uuid));

-- Avaliação por viagem.
CREATE TABLE IF NOT EXISTS public.trip_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  testimonial text CHECK (testimonial IS NULL OR length(testimonial) <= 4000),
  publish boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, user_id)
);
ALTER TABLE public.trip_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS trip_reviews_admin ON public.trip_reviews;
CREATE POLICY trip_reviews_admin ON public.trip_reviews FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS trip_reviews_own_read ON public.trip_reviews;
CREATE POLICY trip_reviews_own_read ON public.trip_reviews FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.trip_reviews FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_reviews TO authenticated;

-- A pessoa grava a própria avaliação só por esta função (viagem realizada de que participa; "publicar" é da ATMOS).
CREATE OR REPLACE FUNCTION public.trip_review_save(p_proposal uuid, p_rating integer, p_testimonial text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE ended boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Entre na sua conta.' USING ERRCODE = '42501'; END IF;
  IF NOT public.trip_is_member(p_proposal) THEN RAISE EXCEPTION 'Você não participa desta viagem.' USING ERRCODE = '42501'; END IF;
  SELECT end_date < current_date INTO ended FROM public.proposals WHERE id = p_proposal;
  IF NOT coalesce(ended, false) THEN RAISE EXCEPTION 'A avaliação abre depois da viagem.' USING ERRCODE = '22023'; END IF;
  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN RAISE EXCEPTION 'Escolha de 1 a 5 estrelas.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.trip_reviews (proposal_id, user_id, rating, testimonial)
  VALUES (p_proposal, auth.uid(), p_rating, nullif(btrim(p_testimonial), ''))
  ON CONFLICT (proposal_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, testimonial = EXCLUDED.testimonial, updated_at = now();
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.trip_review_save(uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.trip_review_save(uuid, integer, text) TO authenticated;

-- Indicação: código pessoal e quem indicou.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS referral_code text,
  ADD COLUMN IF NOT EXISTS referred_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referred_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_referral_code_key ON public.profiles (referral_code) WHERE referral_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.my_referral_code() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE code text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  SELECT referral_code INTO code FROM public.profiles WHERE id = auth.uid();
  IF code IS NULL THEN
    LOOP
      code := lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      BEGIN
        UPDATE public.profiles SET referral_code = code WHERE id = auth.uid() AND referral_code IS NULL;
        EXIT;
      EXCEPTION WHEN unique_violation THEN END;
    END LOOP;
    SELECT referral_code INTO code FROM public.profiles WHERE id = auth.uid();
  END IF;
  RETURN code;
END $$;

-- Só conta para conta nova (criada há menos de 2 dias), uma vez, e nunca por si mesma.
CREATE OR REPLACE FUNCTION public.claim_referral(p_code text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE referrer uuid; created timestamptz;
BEGIN
  IF auth.uid() IS NULL OR p_code IS NULL THEN RETURN false; END IF;
  SELECT id INTO referrer FROM public.profiles WHERE referral_code = lower(btrim(p_code));
  IF referrer IS NULL OR referrer = auth.uid() THEN RETURN false; END IF;
  SELECT created_at INTO created FROM auth.users WHERE id = auth.uid();
  IF created IS NULL OR created < now() - interval '2 days' THEN RETURN false; END IF;
  UPDATE public.profiles SET referred_by = referrer, referred_at = now()
   WHERE id = auth.uid() AND referred_by IS NULL;
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.admin_referrals() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'referred_at', p.referred_at,
      'name', p.full_name, 'email', u.email,
      'by_name', r.full_name, 'by_email', ru.email) ORDER BY p.referred_at DESC)
      FROM public.profiles p
      JOIN auth.users u ON u.id = p.id
      LEFT JOIN public.profiles r ON r.id = p.referred_by
      LEFT JOIN auth.users ru ON ru.id = p.referred_by
     WHERE p.referred_by IS NOT NULL), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.my_referral_code(), public.claim_referral(text), public.admin_referrals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_referral_code(), public.claim_referral(text), public.admin_referrals() TO authenticated;

-- Tudo o que a aba precisa: viagens realizadas, passaporte e avaliações da pessoa.
CREATE OR REPLACE FUNCTION public.my_after_trip() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'trips', coalesce((
      SELECT jsonb_agg(jsonb_build_object('proposal_id', p.id, 'title', p.title, 'start_date', p.start_date, 'end_date', p.end_date,
               'review', (SELECT jsonb_build_object('rating', r.rating, 'testimonial', r.testimonial) FROM public.trip_reviews r WHERE r.proposal_id = p.id AND r.user_id = uid))
             ORDER BY p.end_date DESC)
        FROM public.proposals p
       WHERE p.end_date < current_date
         AND EXISTS (SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = p.id AND x.user_id = uid)), '[]'::jsonb),
    'passport', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'type', pr.type, 'visited_on', v.visited_on) ORDER BY v.visited_on NULLS LAST, pr.name)
        FROM public.products pr
        LEFT JOIN LATERAL (
          SELECT min(p.start_date + (i.day_number - 1)) AS visited_on
            FROM public.proposal_day_items i
            JOIN public.proposals p ON p.id = i.proposal_id
           WHERE i.catalog_item_id = pr.id AND i.day_number > 0
             AND p.end_date < current_date AND p.start_date IS NOT NULL
             AND EXISTS (SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = p.id AND x.user_id = uid)) v ON true
       WHERE pr.type IN ('waterfall', 'experience') AND (pr.is_active OR v.visited_on IS NOT NULL)), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.my_after_trip() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_after_trip() TO authenticated;

COMMIT;
