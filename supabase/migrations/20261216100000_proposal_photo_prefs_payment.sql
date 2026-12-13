-- Decisão #53: proposta visual, fechamento — fotos por proposta e forma de pagamento no "Como pagar".

CREATE TABLE IF NOT EXISTS public.proposal_photo_prefs (
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope ~ '^(day:[0-9]+|stay:.+)$'),
  photo_order text[] NOT NULL DEFAULT '{}',
  hidden text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid(),
  PRIMARY KEY (proposal_id, scope)
);
ALTER TABLE public.proposal_photo_prefs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS proposal_photo_prefs_admin ON public.proposal_photo_prefs;
CREATE POLICY proposal_photo_prefs_admin ON public.proposal_photo_prefs FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
REVOKE ALL ON public.proposal_photo_prefs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proposal_photo_prefs TO authenticated;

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
      ) x), '[]'::jsonb),
    -- Decisão #53: fotos por proposta (ordem e escondidas) e a forma de pagamento de cada parcela, pela posição (a leitura pública da proposta não leva a forma).
    'photos', coalesce((SELECT jsonb_object_agg(scope, jsonb_build_object('order', to_jsonb(photo_order), 'hidden', to_jsonb(hidden)))
                         FROM public.proposal_photo_prefs WHERE proposal_id = pid), '{}'::jsonb),
    'installment_methods', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', m.name, 'card_installments', inst->>'card_installments') ORDER BY ord)
        FROM public.proposals p
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p.payment_terms->'installments') = 'array' THEN p.payment_terms->'installments' ELSE '[]'::jsonb END) WITH ORDINALITY AS x(inst, ord)
        LEFT JOIN public.finance_payment_methods m ON m.id::text = inst->>'payment_method_id'
       WHERE p.id = pid), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_public_proposal_extras(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_proposal_extras(text) TO anon, authenticated;
