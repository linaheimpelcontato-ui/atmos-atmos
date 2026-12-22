-- Decisão #38: vagas, convite e fichas dos participantes (organizador, convidado, vagas esgotadas, privacidade).
BEGIN;
-- fixture: dois usuários, uma proposta assinada de 3 pessoas com cliente = organizador
INSERT INTO auth.users (id, email, aud, role) VALUES ('11111111-1111-4111-8111-111111111111','org@example.invalid','authenticated','authenticated'),
 ('22222222-2222-4222-8222-222222222222','conv@example.invalid','authenticated','authenticated');
INSERT INTO public.prospects (id, name, email, segment) VALUES ('33333333-3333-4333-8333-333333333333','Org Teste','ORG@example.invalid','b2c');
INSERT INTO public.proposals (id, title, prospect_id, segment, num_people, contract_status, status, start_date, end_date)
 VALUES ('44444444-4444-4444-8444-444444444444','Viagem Teste','33333333-3333-4333-8333-333333333333','b2c',3,'signed','approved','2027-02-01','2027-02-04');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","email":"org@example.invalid","role":"authenticated"}',true);
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE t jsonb := public.my_trips()->0; BEGIN IF NOT (t->>'is_organizer')::boolean OR (t->>'my_slot')::int <> 1 OR jsonb_array_length(t->'group') <> 3 OR t->>'invite_code' IS NULL THEN RAISE EXCEPTION 'ASSERT organizador: %', t; END IF; END $$;
-- organizador preenche a vaga 3 por outra pessoa (criança)
DO $$ BEGIN IF public.trip_form_save('44444444-4444-4444-8444-444444444444',3,'{"full_name":"Criança","document_type":"cpf","document":"000","birth_date":"2018-01-01","dietary":"Nenhuma","emergency_name":"Org","emergency_phone":"119","terms_accepted":true}')->>'status' <> 'completa' THEN RAISE EXCEPTION 'ASSERT ficha pelo organizador'; END IF; END $$;
-- convidado entra pelo link (o código vem do link; aqui é lido como postgres)
RESET ROLE;
SELECT set_config('test.code',(SELECT invite_code FROM public.trip_invites WHERE proposal_id='44444444-4444-4444-8444-444444444444'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","email":"conv@example.invalid","role":"authenticated"}',true);
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN IF (public.trip_join(current_setting('test.code'))->>'slot')::int <> 2 THEN RAISE EXCEPTION 'ASSERT convidado na vaga 2'; END IF; END $$;
DO $$ BEGIN PERFORM public.trip_form_save('44444444-4444-4444-8444-444444444444',2,'{"full_name":"Convidado","document_type":"cpf","document":"111","birth_date":"1990-01-01","phone":"11","email":"conv@example.invalid","dietary":"Vegano","emergency_name":"X","emergency_phone":"1","terms_accepted":true}'); END $$;
DO $$ BEGIN PERFORM public.trip_form_get('44444444-4444-4444-8444-444444444444',3); RAISE EXCEPTION 'ASSERT convidado leu ficha de outro'; EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END $$;
DO $$ BEGIN PERFORM public.trip_join(current_setting('test.code')); END $$;
DO $$ DECLARE t jsonb := public.my_trips()->0; BEGIN IF t->>'my_status' <> 'completa' OR t->'group' <> 'null'::jsonb OR t->>'invite_code' IS NOT NULL THEN RAISE EXCEPTION 'ASSERT convidado não vê o grupo: %', t; END IF; END $$;
-- vagas esgotadas: terceiro usuário não entra
RESET ROLE;
INSERT INTO auth.users (id, email, aud, role) VALUES ('55555555-5555-4555-8555-555555555555','x@example.invalid','authenticated','authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"55555555-5555-4555-8555-555555555555","email":"x@example.invalid","role":"authenticated"}',true);
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',true);
DO $$ BEGIN PERFORM public.trip_join(current_setting('test.code')); RAISE EXCEPTION 'ASSERT entrou com vagas esgotadas'; EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; RAISE NOTICE 'recusado: %', SQLERRM; END $$;
-- leitura direta da tabela é negada a quem não é admin
DO $$ DECLARE n int; BEGIN SELECT count(*) INTO n FROM public.trip_participants; IF n > 0 THEN RAISE EXCEPTION 'ASSERT leitura direta'; END IF; END $$;
RESET ROLE;
DO $$ BEGIN IF (SELECT string_agg(public.trip_slot_status(t), ',' ORDER BY slot) FROM public.trip_participants t WHERE proposal_id='44444444-4444-4444-8444-444444444444') <> 'aguardando,completa,completa' THEN RAISE EXCEPTION 'ASSERT status das vagas'; END IF; END $$;

-- Decisão #66: convidado abre pelo código do convite, sem nenhum valor, até o organizador ligar.
SELECT set_config('atmos.system_write','on',true);
UPDATE public.proposals SET published_at = now(), slug = 'viagem-teste-convidado', total = 7777, subtotal = 7777, discount_fixed = 11, notes = 'Total 7777', show_price_breakdown = true,
  calculation_version = 'atmos-2026-09-v1', contract_url = 'https://contrato.example.invalid/7777',
  atmos_service = '{"price_per_person_day":7777,"description":"Serviço"}', payment_terms = '{"installments":[{"label":"Sinal","percent":30,"due_rule":"on_booking"}]}'
 WHERE id = '44444444-4444-4444-8444-444444444444';
INSERT INTO public.proposal_day_items (proposal_id, day_number, item_index, category, item_name, value, value_text, quantity) VALUES ('44444444-4444-4444-8444-444444444444',1,0,'Experiências','Passeio',7777,'R$ 7777',1);
SELECT set_config('atmos.system_write','off',true);
SELECT set_config('request.jwt.claims','{"role":"anon"}',true), set_config('request.jwt.claim.sub','',true);
SET LOCAL ROLE anon;
DO $$ DECLARE r jsonb := public.get_public_proposal(current_setting('test.code')); x jsonb := public.get_public_proposal_extras(current_setting('test.code')); BEGIN
  IF r IS NULL OR NOT (r->>'guest')::boolean OR NOT (r->>'values_hidden')::boolean OR r->'proposal_day_items'->0->>'item_name' <> 'Passeio' THEN RAISE EXCEPTION 'ASSERT convidado abre o roteiro: %', r; END IF;
  IF (r || x)::text LIKE '%7777%' OR r->>'total' IS NOT NULL OR r->>'share_token' IS NOT NULL OR jsonb_typeof(r->'payment_terms') <> 'null' OR jsonb_array_length(x->'installment_methods') <> 0 THEN RAISE EXCEPTION 'ASSERT valor chegou ao convidado: % %', r, x; END IF;
  IF (public.get_public_proposal('viagem-teste-convidado')->>'total')::numeric <> 7777 THEN RAISE EXCEPTION 'ASSERT página do cliente'; END IF;
  IF public.trip_invite_info(current_setting('test.code'))::text LIKE '%viagem-teste-convidado%' THEN RAISE EXCEPTION 'ASSERT convite entrega o endereço da proposta'; END IF;
END $$;
DO $$ BEGIN PERFORM public.public_proposal_base('x'); RAISE EXCEPTION 'ASSERT função interna aberta'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","email":"conv@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN IF public.my_trips()->0->>'share_link' <> current_setting('test.code') THEN RAISE EXCEPTION 'ASSERT link do convidado'; END IF; END $$;
DO $$ BEGIN PERFORM public.trip_invite_set_values('44444444-4444-4444-8444-444444444444', true); RAISE EXCEPTION 'ASSERT convidado ligou os valores'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","email":"org@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE r jsonb; BEGIN
  IF public.my_trips()->0->>'share_link' <> 'viagem-teste-convidado' THEN RAISE EXCEPTION 'ASSERT link do organizador'; END IF;
  PERFORM public.trip_invite_set_values('44444444-4444-4444-8444-444444444444', true);
  r := public.get_public_proposal(current_setting('test.code'));
  IF (r->>'values_hidden')::boolean OR (r->>'total')::numeric <> 7777 OR r->>'contract_url' IS NOT NULL OR (r->'proposal_day_items'->0->>'value')::numeric <> 7777 THEN RAISE EXCEPTION 'ASSERT valores ligados: %', r; END IF;
END $$;
RESET ROLE;
ROLLBACK;
