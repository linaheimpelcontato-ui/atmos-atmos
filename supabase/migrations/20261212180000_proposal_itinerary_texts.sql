-- Decisão #36 (proposta visual, parte A): itinerário editável por dia e textos padrão por proposta.
BEGIN;

-- Linhas do itinerário de cada dia: horário opcional + texto, na ordem que a ATMOS deixar.
-- item_id liga a linha sugerida ao item do dia (só informativo: apagar a linha não tira o item dos valores).
CREATE TABLE public.proposal_itinerary_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  day_number integer NOT NULL CHECK (day_number BETWEEN 1 AND 60),
  position integer NOT NULL CHECK (position >= 0),
  time_label text CHECK (time_label IS NULL OR length(time_label) <= 20),
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 300),
  item_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX proposal_itinerary_lines_day ON public.proposal_itinerary_lines (proposal_id, day_number, position);
-- Dias que a ATMOS já editou (mesmo que tenha apagado todas as linhas): sem marca, o dia mostra as linhas sugeridas.
CREATE TABLE public.proposal_itinerary_days (
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  day_number integer NOT NULL CHECK (day_number BETWEEN 1 AND 60),
  PRIMARY KEY (proposal_id, day_number)
);

-- Textos padrão (Configurações) e a troca por proposta.
CREATE TABLE public.proposal_text_defaults (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]{2,40}$'),
  label text NOT NULL,
  text text NOT NULL CHECK (length(text) <= 2000),
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.proposal_text_defaults (key, label, text, sort_order) VALUES
 ('opening_title', 'Título da abertura', 'Chapada.', 1),
 ('opening_phrase', 'Frase da abertura e do rodapé', 'A natureza não espera. A Chapada te chama.', 2),
 ('curation_top', 'Curadoria · linha de cima', 'Curadoria de Experiências na Chapada dos Veadeiros', 3),
 ('curation_main', 'Curadoria · texto principal (a última frase aparece em destaque)', 'Somos mais que uma agência de turismo. Somos um convite para viver a Chapada de forma autêntica, profunda e transformadora.', 4),
 ('curation_support', 'Curadoria · texto de apoio', 'Cada roteiro é desenhado para conectar você à essência do Cerrado.', 5),
 ('curation_closing', 'Curadoria · fechamento', 'Embarque nessa atmosfera.', 6),
 ('stay_phrase', 'Estadia · frase da hospedagem', 'Um refúgio de paz e sofisticação, escolhido a dedo para que seu descanso seja tão extraordinário quanto suas aventuras na Chapada.', 7),
 ('not_included', 'Não incluso', 'Passagens aéreas, despesas pessoais, seguro viagem e refeições opcionais que não estejam descritas no roteiro.', 8),
 ('contract_text', 'Contrato', 'Para confirmar sua viagem, solicitamos a assinatura digital do contrato de prestação de serviços. Ao assinar, você garante sua reserva e todos os detalhes do roteiro acima.', 9)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE public.proposal_texts (
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  key text NOT NULL REFERENCES public.proposal_text_defaults(key) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) <= 2000),
  PRIMARY KEY (proposal_id, key)
);

ALTER TABLE public.proposal_itinerary_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_itinerary_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_text_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_texts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage itinerary lines" ON public.proposal_itinerary_lines FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins manage itinerary days" ON public.proposal_itinerary_days FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins manage text defaults" ON public.proposal_text_defaults FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins manage proposal texts" ON public.proposal_texts FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proposal_itinerary_lines, public.proposal_itinerary_days, public.proposal_texts TO authenticated;
GRANT SELECT, UPDATE ON public.proposal_text_defaults TO authenticated;

-- Leitura pública: mesma regra da proposta (publicada, ou equipe), pelo link.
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
               LEFT JOIN public.proposal_texts t ON t.key = d.key AND t.proposal_id = pid)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_public_proposal_extras(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_proposal_extras(text) TO anon, authenticated;

COMMIT;
