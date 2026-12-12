-- Decisão #46 (proposta visual, parte B): cards do Incluso.
-- Lista padrão (Configurações) e a escolha por proposta (ligar/desligar e cards próprios).
-- Fica fora de public.proposals para não mudar a versão financeira da proposta.
BEGIN;

CREATE TABLE public.proposal_included_defaults (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{2,40}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  detail text CHECK (detail IS NULL OR length(detail) <= 300),
  icon text NOT NULL DEFAULT 'folha' CHECK (icon ~ '^[a-z0-9_]{2,20}$'),
  -- Cards que se preenchem pelos itens da proposta e só aparecem quando há item.
  auto text CHECK (auto IS NULL OR auto IN ('guides','transfer','vehicle4x4','waterfalls','snacks','experiences','insurance')),
  default_on boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.proposal_included_defaults (key, title, icon, auto, default_on, sort_order) VALUES
 ('guias', 'Guias especializados durante as trilhas', 'guias', 'guides', true, 1),
 ('transfer', 'Transfer aeroporto ↔ hospedagem', 'transfer', 'transfer', true, 2),
 ('x4', 'Veículos 4x4 adequados para off-road', 'x4', 'vehicle4x4', true, 3),
 ('ingresso', 'Ingressos e acessos a todas as cachoeiras', 'ingresso', 'waterfalls', true, 4),
 ('registro', 'Registros audiovisuais da experiência', 'registro', NULL, true, 5),
 ('drone', 'Filmagens de drone', 'drone', NULL, true, 6),
 ('lanche', 'Lanches de trilha inclusos todos os dias', 'lanche', 'snacks', true, 7),
 ('coord', 'Coordenação, staff e curadoria ATMOS', 'coord', NULL, true, 8),
 ('gastro', 'Experiências e curadoria gastronômica', 'gastro', 'experiences', true, 9),
 ('atend', 'Atendimento personalizado', 'atend', NULL, true, 10),
 ('kit', 'Welcome Kit para todos os integrantes', 'kit', NULL, true, 11),
 ('nf', 'Emissão de NF do roteiro completo', 'nf', NULL, true, 12),
 ('seguro', 'Seguro Aventura para participantes', 'seguro', 'insurance', true, 13),
 ('refeicoes', 'Todas as refeições inclusas', 'refeicoes', NULL, false, 14),
 ('hosp', 'Hospedagem fechada para o grupo', 'hosp', NULL, false, 15),
 ('tbc', 'Vivência Kalunga · turismo de base comunitária', 'tbc', NULL, false, 16)
ON CONFLICT (key) DO NOTHING;

-- Por proposta: troca do "ligado" de um card padrão, ou card próprio (custom = true, key 'c_...').
CREATE TABLE public.proposal_included_cards (
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z0-9_]{2,40}$'),
  enabled boolean NOT NULL DEFAULT true,
  custom boolean NOT NULL DEFAULT false,
  title text CHECK (title IS NULL OR length(btrim(title)) BETWEEN 1 AND 120),
  detail text CHECK (detail IS NULL OR length(detail) <= 300),
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (proposal_id, key),
  CHECK (NOT custom OR title IS NOT NULL)
);

ALTER TABLE public.proposal_included_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_included_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage included defaults" ON public.proposal_included_defaults FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins manage included cards" ON public.proposal_included_cards FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proposal_included_defaults, public.proposal_included_cards TO authenticated;

-- Leitura pública: a mesma função da parte A passa a devolver também os cards (só os ligados).
CREATE OR REPLACE FUNCTION public.get_public_proposal_extras(p_token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE pid uuid; pub timestamptz; is_admin boolean;
BEGIN
  SELECT id, published_at INTO pid, pub FROM public.proposals WHERE share_token::text = p_token OR slug = p_token LIMIT 1;
  IF pid IS NULL THEN RETURN NULL; END IF;
  is_admin := auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'::app_role);
  IF pub IS NULL AND NOT is_admin THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'itinerary', coalesce((SELECT jsonb_agg(jsonb_build_object('day_number', day_number, 'time', time_label, 'text', text, 'item_id', item_id) ORDER BY day_number, position)
                            FROM public.proposal_itinerary_lines WHERE proposal_id = pid), '[]'::jsonb),
    'edited_days', coalesce((SELECT jsonb_agg(day_number ORDER BY day_number) FROM public.proposal_itinerary_days WHERE proposal_id = pid), '[]'::jsonb),
    'texts', (SELECT jsonb_object_agg(d.key, coalesce(t.text, d.text)) FROM public.proposal_text_defaults d
               LEFT JOIN public.proposal_texts t ON t.key = d.key AND t.proposal_id = pid),
    'included', coalesce((
      SELECT jsonb_agg(c ORDER BY (c->>'sort')::numeric) FROM (
        SELECT jsonb_build_object('key', d.key, 'title', d.title, 'detail', d.detail, 'icon', d.icon, 'auto', d.auto, 'sort', d.sort_order) AS c
          FROM public.proposal_included_defaults d
          LEFT JOIN public.proposal_included_cards o ON o.proposal_id = pid AND o.key = d.key AND NOT o.custom
         WHERE d.active AND coalesce(o.enabled, d.default_on)
        UNION ALL
        SELECT jsonb_build_object('key', o.key, 'title', o.title, 'detail', o.detail, 'icon', 'folha', 'auto', NULL, 'sort', 1000 + o.sort_order)
          FROM public.proposal_included_cards o
         WHERE o.proposal_id = pid AND o.custom AND o.enabled
      ) x), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_public_proposal_extras(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_proposal_extras(text) TO anon, authenticated;

COMMIT;
