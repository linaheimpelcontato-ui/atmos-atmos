-- Decisão #66, partes J8 (o que é editável por proposta) e J11 (visitas sem login, só contagem).
BEGIN;

-- ── Título do dia e "Neste dia", por proposta ───────────────────────────────────────────────
CREATE TABLE public.proposal_day_display (
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  day_number integer NOT NULL CHECK (day_number BETWEEN 1 AND 60),
  title text CHECK (length(title) <= 120),
  highlights text[] CHECK (highlights IS NULL OR cardinality(highlights) <= 12),
  PRIMARY KEY (proposal_id, day_number)
);
ALTER TABLE public.proposal_day_display ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage proposal day display" ON public.proposal_day_display FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
REVOKE ALL ON public.proposal_day_display FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proposal_day_display TO authenticated;
-- Conteúdo da proposta: também trava com o contrato assinado. As fotos (e a capa) continuam livres.
CREATE TRIGGER signed_proposal_child_lock BEFORE INSERT OR UPDATE OR DELETE ON public.proposal_day_display FOR EACH ROW EXECUTE FUNCTION finance_private.signed_proposal_child_lock();

ALTER TABLE public.proposal_photo_prefs DROP CONSTRAINT proposal_photo_prefs_scope_check;
ALTER TABLE public.proposal_photo_prefs ADD CONSTRAINT proposal_photo_prefs_scope_check CHECK (scope ~ '^(cover|day:[0-9]+|stay:.+)$');

DO $$ DECLARE d text; n text; BEGIN
  d := pg_get_functiondef('public.public_proposal_extras_base(text)'::regprocedure);
  n := replace(d, $r$    'texts', (SELECT$r$, $r$    'days', coalesce((SELECT jsonb_agg(jsonb_build_object('day_number', day_number, 'title', title, 'highlights', to_jsonb(highlights)) ORDER BY day_number)
                       FROM public.proposal_day_display WHERE proposal_id = pid), '[]'::jsonb),
    'texts', (SELECT$r$);
  IF n = d THEN RAISE EXCEPTION 'extras mudou (dias): revisar esta migration'; END IF; d := n;
  n := replace(d, $r$'detail', d.detail, 'icon'$r$, $r$'detail', coalesce(o.detail, d.detail), 'own_detail', o.detail IS NOT NULL, 'icon'$r$);
  IF n = d THEN RAISE EXCEPTION 'extras mudou (incluso): revisar esta migration'; END IF;
  EXECUTE n;
END $$;

-- ── Visitas sem login: só números por dia e por página. Sem IP, sem identificador, sem nada da pessoa. ──
CREATE TABLE public.site_visits_daily (
  day date NOT NULL,
  page text NOT NULL,
  visitors integer NOT NULL DEFAULT 0,
  views integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page)
);
ALTER TABLE public.site_visits_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_visits_daily FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.site_visit(p_page text, p_first_today boolean, p_first_page boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE d date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF auth.uid() IS NOT NULL OR p_page IS NULL OR p_page NOT IN ('inicio','roteiros','roteiro','cachoeiras','experiencias','hospedagens','servicos','explorar','duvidas','outras') THEN RETURN; END IF;
  INSERT INTO public.site_visits_daily AS v (day, page, visitors, views)
    VALUES (d, '*', coalesce(p_first_today, false)::int, 1), (d, p_page, coalesce(p_first_page, false)::int, 1)
  ON CONFLICT (day, page) DO UPDATE SET visitors = v.visitors + excluded.visitors, views = v.views + 1;
END $$;

CREATE FUNCTION public.admin_site_visits(p_from date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT public.has_admin_segment('b2c') THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'since', (SELECT min(day) FROM public.site_visits_daily),
    'days', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'visitors', visitors, 'views', views) ORDER BY day), '[]'::jsonb) FROM public.site_visits_daily WHERE page = '*' AND day >= p_from),
    'pages', (SELECT coalesce(jsonb_agg(x ORDER BY x.visitors DESC, x.page), '[]'::jsonb) FROM (SELECT page, sum(visitors)::int AS visitors, sum(views)::int AS views FROM public.site_visits_daily WHERE page <> '*' AND day >= p_from GROUP BY page) x),
    'new_accounts', (SELECT count(*) FROM public.profiles WHERE created_at >= p_from));
END $$;
REVOKE ALL ON FUNCTION public.site_visit(text, boolean, boolean), public.admin_site_visits(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_visit(text, boolean, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_site_visits(date) TO authenticated;
COMMIT;
