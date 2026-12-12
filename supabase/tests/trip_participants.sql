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
ROLLBACK;
