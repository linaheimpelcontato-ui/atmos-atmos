-- Decisão #66 (2): o convidado vê o roteiro sem valores, a menos que o organizador ligue (Perfil, "O que cada pessoa vê").
-- O convidado abre /proposta/<código do convite>; o endereço normal da proposta não vai para ele.
BEGIN;

ALTER FUNCTION public.get_public_proposal(text) RENAME TO public_proposal_base;
ALTER FUNCTION public.get_public_proposal_extras(text) RENAME TO public_proposal_extras_base;
REVOKE ALL ON FUNCTION public.public_proposal_base(text), public.public_proposal_extras_base(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_public_proposal(p_token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_link text; v_show boolean; r jsonb; v_breakdown boolean;
BEGIN
  r := public.public_proposal_base(p_token);
  IF r IS NOT NULL THEN RETURN r; END IF;
  SELECT p.share_token::text, i.show_values INTO v_link, v_show
    FROM public.trip_invites i JOIN public.proposals p ON p.id = i.proposal_id
   WHERE i.invite_code = p_token AND p.contract_status = 'signed' AND p.published_at IS NOT NULL;
  IF v_link IS NULL THEN RETURN NULL; END IF;
  r := public.public_proposal_base(v_link);
  IF r IS NULL THEN RETURN NULL; END IF;
  -- Nada que leve ao endereço completo da proposta, mesmo para a equipe conferindo como convidado.
  r := r || jsonb_build_object('guest', true, 'values_hidden', NOT v_show, 'is_admin_view', false, 'share_token', NULL, 'contract_url', NULL);
  v_breakdown := v_show AND coalesce((r->>'show_price_breakdown')::boolean, false);
  IF NOT v_breakdown THEN
    r := r || jsonb_build_object(
      'proposal_day_items', (SELECT coalesce(jsonb_agg(x || '{"value":null,"value_text":null}'::jsonb ORDER BY o), '[]'::jsonb) FROM jsonb_array_elements(r->'proposal_day_items') WITH ORDINALITY e(x, o)),
      'atmos_service', CASE WHEN jsonb_typeof(r->'atmos_service') = 'object' THEN (r->'atmos_service') || '{"price_per_person_day":null}'::jsonb END);
  END IF;
  IF NOT v_show THEN
    -- As observações podem citar valores e condições: também não vão.
    r := r || '{"show_price_breakdown":false,"total":null,"subtotal":null,"discount_percent":null,"discount_fixed":null,"tax_percent":null,"tax_amount":null,
      "items_subtotal":null,"items_discount_amount":null,"net_per_person":null,"payment_terms":null,"notes":null}'::jsonb;
  END IF;
  RETURN r;
END $$;

CREATE FUNCTION public.get_public_proposal_extras(p_token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_link text; v_show boolean; r jsonb;
BEGIN
  r := public.public_proposal_extras_base(p_token);
  IF r IS NOT NULL THEN RETURN r; END IF;
  SELECT p.share_token::text, i.show_values INTO v_link, v_show
    FROM public.trip_invites i JOIN public.proposals p ON p.id = i.proposal_id
   WHERE i.invite_code = p_token AND p.contract_status = 'signed' AND p.published_at IS NOT NULL;
  IF v_link IS NULL THEN RETURN NULL; END IF;
  r := public.public_proposal_extras_base(v_link);
  IF r IS NULL OR v_show THEN RETURN r; END IF;
  RETURN r || jsonb_build_object('installment_methods', '[]'::jsonb,
    'stay', (SELECT coalesce(jsonb_agg(x || '{"value":null}'::jsonb ORDER BY o), '[]'::jsonb) FROM jsonb_array_elements(r->'stay') WITH ORDINALITY e(x, o)));
END $$;
REVOKE ALL ON FUNCTION public.get_public_proposal(text), public.get_public_proposal_extras(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_proposal(text), public.get_public_proposal_extras(text) TO anon, authenticated, service_role;

-- O organizador liga ou desliga os valores para os convidados.
CREATE FUNCTION public.trip_invite_set_values(p_proposal uuid, p_show boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE mail text := lower(coalesce(auth.jwt()->>'email', ''));
BEGIN
  UPDATE public.trip_invites i SET show_values = coalesce(p_show, false)
    FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id
   WHERE i.proposal_id = p_proposal AND p.id = i.proposal_id AND p.contract_status = 'signed' AND mail <> '' AND lower(c.email) = mail;
  IF NOT FOUND THEN RAISE EXCEPTION 'Só quem organizou a viagem pode mudar isto.' USING ERRCODE = '42501'; END IF;
  RETURN coalesce(p_show, false);
END $$;
REVOKE ALL ON FUNCTION public.trip_invite_set_values(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trip_invite_set_values(uuid, boolean) TO authenticated;

-- "Ver proposta": o organizador recebe o endereço da proposta; o convidado, o código do convite.
DO $$ DECLARE d text; a text := '''share_link'', coalesce(p.slug, p.share_token::text)'; BEGIN
  d := pg_get_functiondef('public.my_trips()'::regprocedure);
  IF position(a IN d) = 0 THEN RAISE EXCEPTION 'my_trips mudou'; END IF;
  EXECUTE replace(d, a, '''share_link'', CASE WHEN mail <> '''' AND lower(c.email) = mail THEN coalesce(p.slug, p.share_token::text) WHEN p.published_at IS NOT NULL THEN i.invite_code END');
  d := pg_get_functiondef('public.trip_invite_info(text)'::regprocedure);
  IF position(a IN d) = 0 THEN RAISE EXCEPTION 'trip_invite_info mudou'; END IF;
  EXECUTE replace(d, a, '''share_link'', CASE WHEN p.published_at IS NOT NULL THEN i.invite_code END');
END $$;

COMMIT;
