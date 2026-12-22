-- Decisão #67: diferenças achadas ao reler os documentos originais.
BEGIN;
CREATE FUNCTION pg_temp.patch(p_fn text, p_old text, p_new text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE d text := pg_get_functiondef(p_fn::regprocedure);
BEGIN
  IF position(p_old IN d) = 0 THEN RAISE EXCEPTION 'trecho não encontrado em %: %', p_fn, left(p_old, 80); END IF;
  EXECUTE replace(d, p_old, p_new);
END $f$;

-- ── 1. Hospedagem: validação do custo na linha, pelo ID dela ─────────────────────────────────
-- Formato: rooms = [{unit_label, rooms:[{id, cost, ..., validated_at, validated_by}]}].
-- "cost_validation" = "new" valida agora; null desmarca; ausente mantém se custo, modalidade, cobrança e fornecedor não mudaram.
CREATE FUNCTION finance_private.room_cost_validation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE u jsonb; r jsonb; o jsonb; b jsonb; v_rooms jsonb; v_units jsonb := '[]'; v_same boolean := false;
BEGIN
  -- O salvamento da proposta é um upsert: na linha que já existe, quem decide é a passagem de UPDATE.
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.proposal_accommodations WHERE id = NEW.id) THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.rooms IS NOT DISTINCT FROM OLD.rooms AND NEW.product_id IS NOT DISTINCT FROM OLD.product_id AND NEW.supplier_id IS NOT DISTINCT FROM OLD.supplier_id THEN RETURN NEW; END IF;
    v_same := NEW.product_id IS NOT DISTINCT FROM OLD.product_id AND NEW.supplier_id IS NOT DISTINCT FROM OLD.supplier_id;
  END IF;
  IF jsonb_typeof(NEW.rooms) IS DISTINCT FROM 'array' OR NOT coalesce(NEW.rooms->0 ? 'rooms', false) THEN RETURN NEW; END IF;
  FOR u IN SELECT value FROM jsonb_array_elements(NEW.rooms) LOOP
    IF jsonb_typeof(u->'rooms') IS DISTINCT FROM 'array' THEN v_units := v_units || jsonb_build_array(u); CONTINUE; END IF;
    v_rooms := '[]';
    FOR r IN SELECT value FROM jsonb_array_elements(u->'rooms') LOOP
      b := (r - 'cost_validation' - 'validated_at' - 'validated_by') || jsonb_build_object('id', coalesce(nullif(r->>'id', ''), gen_random_uuid()::text));
      IF r->>'cost_validation' = 'new' THEN
        b := b || jsonb_build_object('validated_at', now(), 'validated_by', auth.uid());
      ELSIF v_same AND NOT (r ? 'cost_validation' AND r->>'cost_validation' IS NULL) AND jsonb_typeof(OLD.rooms) = 'array' THEN
        SELECT x INTO o FROM jsonb_array_elements(OLD.rooms) ou, jsonb_array_elements(CASE WHEN jsonb_typeof(ou->'rooms') = 'array' THEN ou->'rooms' ELSE '[]' END) x
         WHERE x->>'id' = b->>'id' AND x->>'validated_at' IS NOT NULL
           AND (x->>'cost')::numeric IS NOT DISTINCT FROM (b->>'cost')::numeric
           AND x->>'type' IS NOT DISTINCT FROM b->>'type' AND x->>'pricing_type' IS NOT DISTINCT FROM b->>'pricing_type' LIMIT 1;
        IF FOUND THEN b := b || jsonb_build_object('validated_at', o->'validated_at', 'validated_by', o->'validated_by'); END IF;
      END IF;
      v_rooms := v_rooms || jsonb_build_array(b);
    END LOOP;
    v_units := v_units || jsonb_build_array(u || jsonb_build_object('rooms', v_rooms));
  END LOOP;
  NEW.rooms := v_units;
  RETURN NEW;
END $$;
-- O nome vem antes dos outros gatilhos na ordem alfabética: eles já veem a linha pronta.
CREATE TRIGGER a_room_cost_validation BEFORE INSERT OR UPDATE ON public.proposal_accommodations
  FOR EACH ROW EXECUTE FUNCTION finance_private.room_cost_validation();

-- A conferência antiga da hospedagem compara a composição: ID e validação da linha não contam como mudança.
CREATE FUNCTION finance_private.rooms_plain(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN jsonb_typeof(p) = 'array' AND coalesce(p->0 ? 'rooms', false) THEN
    (SELECT jsonb_agg(CASE WHEN jsonb_typeof(u->'rooms') = 'array' THEN u || jsonb_build_object('rooms',
        (SELECT coalesce(jsonb_agg(r - 'id' - 'validated_at' - 'validated_by' - 'cost_validation' ORDER BY ro), '[]') FROM jsonb_array_elements(u->'rooms') WITH ORDINALITY y(r, ro))) ELSE u END ORDER BY uo)
       FROM jsonb_array_elements(p) WITH ORDINALITY x(u, uo)) ELSE p END $$;
SELECT pg_temp.patch('finance_private.hotel_identity(public.proposal_accommodations)', $$'rooms',a.rooms$$, $$'rooms',finance_private.rooms_plain(a.rooms)$$);
-- A leitura da proposta montava a mesma identidade por conta própria; passa a usar a função.
SELECT pg_temp.patch((SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'finance_private'::regnamespace AND p.proname = 'proposal_snapshot'),
  $$jsonb_build_object('id',a.id,'product_id',a.product_id,'supplier_id',a.supplier_id,'checkin_date',a.checkin_date,'checkout_date',a.checkout_date,'is_selected',a.is_selected,'num_nights',a.num_nights,'payment_type',a.payment_type,'rooms',a.rooms)$$,
  $$finance_private.hotel_identity(a)$$);
REVOKE ALL ON FUNCTION finance_private.room_cost_validation(), finance_private.rooms_plain(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION finance_private.rooms_plain(jsonb) TO authenticated;

-- ── 2. Roteiros mais vistos e mais pedidos (só contagens; a equipe não conta) ────────────────
CREATE FUNCTION public.itinerary_view(p_slug text, p_first boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text IN ('admin', 'guide')) THEN RETURN; END IF;
  SELECT id INTO v_id FROM public.products WHERE type = 'itinerary' AND is_active AND (source_id = p_slug OR id::text = p_slug) LIMIT 1;
  IF v_id IS NULL THEN RETURN; END IF;
  INSERT INTO public.site_visits_daily AS v (day, page, visitors, views)
    VALUES ((now() AT TIME ZONE 'America/Sao_Paulo')::date, 'roteiro:' || v_id, coalesce(p_first, false)::int, 1)
  ON CONFLICT (day, page) DO UPDATE SET visitors = v.visitors + excluded.visitors, views = v.views + 1;
END $$;
SELECT pg_temp.patch('public.admin_site_visits(date)', $$WHERE page <> '*' AND day >= p_from$$, $$WHERE page <> '*' AND page NOT LIKE 'roteiro:%' AND day >= p_from$$);

CREATE FUNCTION public.admin_itineraries_ranking(p_from date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT public.has_admin_segment('b2c') THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.orders DESC, x.visitors DESC, x.name) FROM (
    SELECT p.id, p.name, p.is_active AS active,
      coalesce((SELECT sum(visitors) FROM public.site_visits_daily v WHERE v.page = 'roteiro:' || p.id AND (p_from IS NULL OR v.day >= p_from)), 0)::int AS visitors,
      coalesce((SELECT sum(views) FROM public.site_visits_daily v WHERE v.page = 'roteiro:' || p.id AND (p_from IS NULL OR v.day >= p_from)), 0)::int AS views,
      (SELECT count(*) FROM public.quote_requests q WHERE (p_from IS NULL OR (q.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= p_from)
        -- O roteiro pedido é o primeiro item; os outros são os favoritos da pessoa.
        AND jsonb_typeof(q.items) = 'array' AND q.items->0->>'type' = 'itinerary'
        AND (q.items->0->>'id' IN (p.id::text, p.source_id) OR q.items->0->>'name' = p.name))::int AS orders
    FROM public.products p WHERE p.type = 'itinerary') x WHERE x.active OR x.views > 0 OR x.orders > 0), '[]');
END $$;
REVOKE ALL ON FUNCTION public.itinerary_view(text, boolean), public.admin_itineraries_ranking(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.itinerary_view(text, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_itineraries_ranking(date) TO authenticated;

-- ── 3. Cobrança: 3 dias antes e no dia; atraso 1 dia depois; recibo com o que falta ──────────
ALTER TABLE public.finance_billing_settings ALTER COLUMN reminder_days SET DEFAULT '{0,3}', ALTER COLUMN overdue_days SET DEFAULT '{1}',
  ALTER COLUMN receipt_body SET DEFAULT E'Olá, {cliente}!\n\nConfirmamos o recebimento de {valor} em {data_pagamento}, referente a "{descricao}" ({projeto}).\n\nFalta pagar: {falta_pagar}.\n\nObrigado!\n\nEquipe ATMOS';
UPDATE public.finance_billing_settings SET reminder_days = '{0,3}', overdue_days = '{1}'
 WHERE updated_by IS NULL AND NOT enabled AND reminder_days = '{3}' AND overdue_days = '{1,7}';
UPDATE public.finance_billing_settings SET receipt_body = replace(receipt_body, E'\n\nObrigado!', E'\n\nFalta pagar: {falta_pagar}.\n\nObrigado!')
 WHERE receipt_body = E'Olá, {cliente}!\n\nConfirmamos o recebimento de {valor} em {data_pagamento}, referente a "{descricao}" ({projeto}).\n\nObrigado!\n\nEquipe ATMOS';

-- Saldo do cliente no mesmo projeto (ou só na conta, quando ela não tem projeto).
CREATE FUNCTION finance_private.client_open_balance(p_tx uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN s > 0 THEN finance_private.brl(s) ELSE 'nada, está tudo pago' END FROM (
    SELECT coalesce(sum(greatest(o.amount - finance_private.paid_amount(o.id), 0)), 0) AS s
      FROM public.financial_transactions t JOIN public.financial_transactions o
        ON o.id = t.id OR (t.project_id IS NOT NULL AND o.project_id = t.project_id AND o.prospect_id = t.prospect_id)
     WHERE t.id = p_tx AND o.type = 'receivable' AND o.closed_at IS NULL AND o.status NOT IN ('paid', 'cancelled', 'canceled')) z $$;
REVOKE ALL ON FUNCTION finance_private.client_open_balance(uuid) FROM PUBLIC, anon, authenticated;
DO $$ DECLARE f text := (SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'finance_private'::regnamespace AND p.proname = 'billing_enqueue'); BEGIN
  PERFORM pg_temp.patch(f, $q$'data_pagamento',to_char(x.effective_date,'DD/MM/YYYY'),$q$, $q$'data_pagamento',to_char(x.effective_date,'DD/MM/YYYY'),'falta_pagar',finance_private.client_open_balance(x.transaction_id),$q$);
END $$;

-- ── 4. E-mails: parcelas no contrato assinado e link para a agenda na reunião ────────────────
CREATE FUNCTION finance_private.installments_text(p public.proposals) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH r AS (
    SELECT o, (t->>'percent')::numeric AS pct, round(p.total * (t->>'percent')::numeric / 100, 2) AS v,
           finance_private.rule_due(t, coalesce(p.contract_signed_on, (now() AT TIME ZONE 'America/Sao_Paulo')::date), p.start_date, p.end_date, NULL) AS due
      FROM jsonb_array_elements(finance_private.client_rules(p)) WITH ORDINALITY x(t, o)
  ), f AS (
    -- A última parcela fecha o total, para os centavos baterem.
    SELECT o, due, CASE WHEN o = max(o) OVER () AND sum(pct) OVER () = 100 THEN p.total - (sum(v) OVER () - v) ELSE v END AS v FROM r
  )
  SELECT string_agg('• ' || finance_private.brl(v) || coalesce(' até ' || to_char(due, 'DD/MM/YYYY'), ''), E'\n' ORDER BY o) FROM f $$;
REVOKE ALL ON FUNCTION finance_private.installments_text(public.proposals) FROM PUBLIC, anon, authenticated;
SELECT pg_temp.patch('public.notify_on_proposal()', $$    v := public.notify_proposal_vars(NEW.id);
    PERFORM public.notify_enqueue('contrato_assinado'$$, $$    v := public.notify_proposal_vars(NEW.id);
    -- Só monta as parcelas se o e-mail estiver ligado; um erro aqui nunca derruba a assinatura.
    IF EXISTS (SELECT 1 FROM public.notify_templates WHERE key = 'contrato_assinado' AND enabled) THEN
      BEGIN v := v || jsonb_build_object('parcelas', finance_private.installments_text(NEW));
      EXCEPTION WHEN others THEN RAISE WARNING 'parcelas do e-mail: %', SQLERRM; END;
    END IF;
    PERFORM public.notify_enqueue('contrato_assinado'$$);
SELECT pg_temp.patch('public.notify_on_meeting()', $$'link_reuniao', coalesce(NEW.meeting_url, 'enviaremos pelo WhatsApp')$$,
  $$'link_reuniao', coalesce(NEW.meeting_url, 'enviaremos pelo WhatsApp'),
      -- A agenda do Google exige um fim: 1 hora, que a pessoa pode mudar.
      'link_agenda', 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Reuni%C3%A3o%20ATMOS&dates='
        || to_char(NEW.event_date AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') || '/' || to_char((NEW.event_date + interval '1 hour') AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISS"Z"')$$);
UPDATE public.notify_templates SET body = E'Olá, {nome}!\n\nContrato assinado: a viagem {roteiro} ({inicio} a {fim}) está confirmada.\n\nParcelas:\n{parcelas}\n\nOs pagamentos e as fichas dos participantes ficam no seu perfil: {link_perfil}\n\nEquipe ATMOS'
 WHERE key = 'contrato_assinado' AND body = E'Olá, {nome}!\n\nContrato assinado: a viagem {roteiro} ({inicio} a {fim}) está confirmada. As parcelas e as fichas dos participantes ficam no seu perfil: {link_perfil}\n\nEquipe ATMOS';
UPDATE public.notify_templates SET body = E'Olá, {nome}!\n\nNossa reunião está confirmada para {data_reuniao}.\nLink da chamada: {link_reuniao}\nColocar na agenda: {link_agenda}\n\nAté lá!\nEquipe ATMOS'
 WHERE key = 'reuniao_confirmada' AND body = E'Olá, {nome}!\n\nNossa reunião está confirmada para {data_reuniao}.\nLink da chamada: {link_reuniao}\n\nAté lá!\nEquipe ATMOS';
COMMIT;
