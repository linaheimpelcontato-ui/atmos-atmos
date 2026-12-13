-- Decisão #57 (regra 9): a Estadia da página do cliente ganha as linhas da hospedagem (unidade, ocupação, pessoas, noites, camas; valor só com o detalhamento ligado).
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
       WHERE p.id = pid), '[]'::jsonb),
    -- Decisão #57 (regra 9): linhas da hospedagem para a Estadia. Sem custo; valor só com o detalhamento de preços ligado.
    'segment', (SELECT segment FROM public.proposals WHERE id = pid),
    'stay', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'product_id', a.product_id, 'payment_type', a.payment_type, 'nights', a.num_nights,
               'unit', u->>'unit_label', 'modality', r->>'type', 'units', (r->>'units')::int,
               'people', (r->>'units')::int * greatest(coalesce((r->>'capacity')::int, 1), 1),
               'beds', CASE WHEN jsonb_typeof(u->'beds') = 'object' THEN u->'beds' END,
               'value', CASE WHEN p.show_price_breakdown THEN round(coalesce((r->>'price')::numeric, 0) * (r->>'units')::numeric * a.num_nights
                               * CASE WHEN r->>'pricing_type' = 'per_person' THEN greatest(coalesce((r->>'capacity')::numeric, 1), 1) ELSE 1 END, 2) END)
             ORDER BY a.checkin_date NULLS LAST, a.created_at, uo, ro)
        FROM public.proposal_accommodations a
        JOIN public.proposals p ON p.id = a.proposal_id
        CROSS JOIN LATERAL jsonb_array_elements(CASE
               WHEN jsonb_typeof(a.rooms) = 'array' AND a.rooms #> '{0,rooms}' IS NOT NULL THEN a.rooms
               WHEN jsonb_typeof(a.rooms) = 'array' THEN jsonb_build_array(jsonb_build_object('rooms', a.rooms))
               ELSE '[]'::jsonb END) WITH ORDINALITY AS uu(u, uo)
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u->'rooms') = 'array' THEN u->'rooms' ELSE '[]'::jsonb END) WITH ORDINALITY AS rr(r, ro)
       WHERE a.proposal_id = pid AND a.is_selected
         AND coalesce((r->>'available')::boolean, true)
         AND coalesce(r->>'units', '') ~ '^[0-9]+$' AND (r->>'units')::int > 0), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_public_proposal_extras(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_proposal_extras(text) TO anon, authenticated;
