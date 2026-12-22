-- Decisão #67: validação da hospedagem na linha, roteiros mais vistos e pedidos, parcelas e agenda nos e-mails.
BEGIN;
INSERT INTO auth.users (id, email, aud, role) VALUES ('f7111111-1111-4111-8111-111111111111','equipe.gap@example.invalid','authenticated','authenticated'),('f7222222-2222-4222-8222-222222222222','cliente.gap@example.invalid','authenticated','authenticated');
INSERT INTO public.user_roles (user_id, role) VALUES ('f7111111-1111-4111-8111-111111111111','admin');
INSERT INTO public.prospects (id, name, email, segment) VALUES ('f7333333-3333-4333-8333-333333333333','Gap Teste','cliente.gap@example.invalid','b2c');
INSERT INTO public.products (id, name, type, is_active, unit_price, source_id) VALUES
 ('f7555555-5555-4555-8555-555555555555','Pousada Gap','accommodation',true,0,'pousada-gap'),
 ('f7666666-6666-4666-8666-666666666666','Roteiro Gap','itinerary',true,0,'roteiro-gap'),
 ('f7777777-7777-4777-8777-777777777777','Roteiro Gap Inativo','itinerary',false,0,'roteiro-gap-inativo');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"f7111111-1111-4111-8111-111111111111","email":"equipe.gap@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','f7111111-1111-4111-8111-111111111111',true);

-- 1. Hospedagem pelo salvamento real (proposal.save)
CREATE FUNCTION pg_temp.save(pid uuid, rooms jsonb, k text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb; BEGIN
  r := public.finance_command_v1('proposal.save', jsonb_strip_nulls(jsonb_build_object('proposal_id', pid, 'expected_version', (SELECT finance_version FROM public.proposals WHERE id = pid)))
    || jsonb_build_object('proposal', '{"title":"Gap","segment":"b2c","num_people":2,"num_days":2,"language":"pt"}'::jsonb, 'items', '[]'::jsonb, 'costs', '[]'::jsonb, 'days', '[]'::jsonb,
      'accommodations', jsonb_build_array(jsonb_build_object('id','f7888888-8888-4888-8888-888888888888','product_id','f7555555-5555-4555-8555-555555555555','num_nights',2,'is_selected',true,'payment_type','atmos','notes','','rooms',
        jsonb_build_array(jsonb_build_object('unit_label','Suíte','total_units',2,'max_capacity',2,'rooms',rooms))))), k);
  IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT save: %', r; END IF;
  RETURN (SELECT a.rooms#>'{0,rooms,0}' FROM public.proposal_accommodations a WHERE a.id = 'f7888888-8888-4888-8888-888888888888');
END $$;
DO $$ DECLARE base jsonb := '{"type":"duplo","capacity":2,"units":1,"price":500,"cost":400,"pricing_type":"per_room","available":true,"commission_percent":0}'; r jsonb; t0 text; pid uuid; BEGIN
  r := pg_temp.save(NULL, jsonb_build_array(base || '{"validated_at":"2020-01-01T00:00:00Z","validated_by":"x"}'), 'local-gap-0001');
  SELECT proposal_id INTO pid FROM public.proposal_accommodations WHERE id = 'f7888888-8888-4888-8888-888888888888';
  IF r ? 'validated_at' OR r->>'id' IS NULL THEN RAISE EXCEPTION 'ASSERT data forjada ou linha sem ID: %', r; END IF;
  base := base || jsonb_build_object('id', r->'id');
  r := pg_temp.save(pid, jsonb_build_array(base || '{"cost_validation":"new"}'), 'local-gap-0002'); t0 := r->>'validated_at';
  IF t0 IS NULL OR r->>'validated_by' <> 'f7111111-1111-4111-8111-111111111111' OR r ? 'cost_validation' THEN RAISE EXCEPTION 'ASSERT validar: %', r; END IF;
  r := pg_temp.save(pid, jsonb_build_array(base || '{"units":2,"price":600}'), 'local-gap-0003');
  IF r->>'validated_at' IS DISTINCT FROM t0 THEN RAISE EXCEPTION 'ASSERT quantidade e venda não derrubam: %', r; END IF;
  r := pg_temp.save(pid, jsonb_build_array(base || '{"cost":401}'), 'local-gap-0004');
  IF r ? 'validated_at' THEN RAISE EXCEPTION 'ASSERT custo novo derruba: %', r; END IF;
  r := pg_temp.save(pid, jsonb_build_array(base || '{"cost_validation":"new"}'), 'local-gap-0005');
  r := pg_temp.save(pid, jsonb_build_array(base || '{"cost_validation":null}'), 'local-gap-0006');
  IF r ? 'validated_at' THEN RAISE EXCEPTION 'ASSERT desmarcar: %', r; END IF;
END $$;
SELECT public.itinerary_view('roteiro-gap', true);  -- equipe não conta
RESET ROLE;
DO $$ DECLARE a public.proposal_accommodations; b public.proposal_accommodations; BEGIN
  SELECT * INTO a FROM public.proposal_accommodations WHERE id = 'f7888888-8888-4888-8888-888888888888'; b := a;
  b.rooms := jsonb_set(b.rooms, '{0,rooms,0,validated_at}', '"2026-01-01"');
  IF finance_private.hotel_identity(a) IS DISTINCT FROM finance_private.hotel_identity(b) THEN RAISE EXCEPTION 'ASSERT validar não muda a composição'; END IF;
END $$;

-- 2. Roteiros: visitante e cliente contam; equipe, inativo e endereço inventado não
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true), set_config('request.jwt.claim.sub','',true);
SELECT public.itinerary_view('roteiro-gap', true), public.itinerary_view('roteiro-gap', false), public.itinerary_view('roteiro-gap-inativo', true), public.itinerary_view('inventado', true);
RESET ROLE; SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"f7222222-2222-4222-8222-222222222222","email":"cliente.gap@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','f7222222-2222-4222-8222-222222222222',true);
SELECT public.itinerary_view('roteiro-gap', true);
DO $$ BEGIN PERFORM public.admin_itineraries_ranking(NULL); RAISE EXCEPTION 'ASSERT cliente leu o relatório'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
INSERT INTO public.quote_requests (user_name, user_email, user_phone, items, answers, status, language) VALUES
 ('Gap','pedido.gap@example.invalid','61 98888-2222','[{"type":"itinerary","id":"roteiro-gap","name":"Roteiro Gap"}]','{}','pending','pt'),
 ('Gap','pedido.gap@example.invalid','61 98888-2222','[{"type":"waterfall","id":"x","name":"X"},{"type":"itinerary","id":"roteiro-gap","name":"Roteiro Gap"}]','{}','pending','pt');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"f7111111-1111-4111-8111-111111111111","email":"equipe.gap@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','f7111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE r jsonb; BEGIN
  SELECT x INTO r FROM jsonb_array_elements(public.admin_itineraries_ranking(current_date - 1)) x WHERE x->>'name' = 'Roteiro Gap';
  IF (r->>'visitors')::int <> 2 OR (r->>'views')::int <> 3 OR (r->>'orders')::int <> 1 THEN RAISE EXCEPTION 'ASSERT relatório: %', r; END IF;
  IF public.admin_itineraries_ranking(NULL)::text LIKE '%Gap Inativo%' THEN RAISE EXCEPTION 'ASSERT inativo sem número aparece'; END IF;
  IF public.admin_site_visits(current_date - 1)::text LIKE '%roteiro:%' THEN RAISE EXCEPTION 'ASSERT roteiro misturado nas páginas'; END IF;
END $$;
RESET ROLE;

-- 3. E-mails: parcelas (fecham o total) e link da agenda
UPDATE public.notify_templates SET enabled = true WHERE key IN ('contrato_assinado','reuniao_confirmada');
INSERT INTO public.proposals (id, title, prospect_id, segment, num_people, status, start_date, end_date, total, payment_terms) VALUES
 ('f7444444-4444-4444-8444-444444444444','Gap','f7333333-3333-4333-8333-333333333333','b2c',2,'negotiating','2027-03-20','2027-03-22',1000.01,
  '{"installments":[{"label":"","percent":33.33,"due_rule":"on_booking"},{"label":"","percent":33.33,"due_rule":"1_months_before"},{"label":"","percent":33.34,"due_rule":"1_days_before"}]}');
UPDATE public.proposals SET total = 1000.01 WHERE id = 'f7444444-4444-4444-8444-444444444444';
UPDATE public.proposals SET contract_status = 'signed', status = 'approved' WHERE id = 'f7444444-4444-4444-8444-444444444444';
INSERT INTO public.calendar_events (title, event_date, event_type, segment, prospect_id, meeting_url) VALUES ('Reunião','2027-01-10 14:00-03','meeting','b2b','f7333333-3333-4333-8333-333333333333','https://meet.example.invalid/x');
DO $$ DECLARE b text; BEGIN
  SELECT body INTO b FROM public.finance_billing_messages WHERE template_key = 'contrato_assinado' AND recipient = 'cliente.gap@example.invalid';
  IF b IS NULL OR b NOT LIKE '%• R$ 333,30 até %• R$ 333,30 até 20/02/2027%• R$ 333,41 até 19/03/2027%' THEN RAISE EXCEPTION 'ASSERT parcelas: %', b; END IF;
  SELECT body INTO b FROM public.finance_billing_messages WHERE template_key = 'reuniao_confirmada' AND recipient = 'cliente.gap@example.invalid';
  IF b IS NULL OR b NOT LIKE '%dates=20270110T170000Z/20270110T180000Z%' THEN RAISE EXCEPTION 'ASSERT agenda: %', b; END IF;
END $$;
ROLLBACK;
