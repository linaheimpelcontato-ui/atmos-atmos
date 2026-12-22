-- Decisão #66 (J8, J11): título do dia, "Neste dia", subtexto do Incluso, capa e visitas sem login.
BEGIN;
INSERT INTO auth.users (id, email, aud, role) VALUES ('f1111111-1111-4111-8111-111111111111','equipe.dia@example.invalid','authenticated','authenticated'),('f2222222-2222-4222-8222-222222222222','cliente.dia@example.invalid','authenticated','authenticated');
INSERT INTO public.user_roles (user_id, role) VALUES ('f1111111-1111-4111-8111-111111111111','admin');
INSERT INTO public.prospects (id, name, email, segment) VALUES ('f3333333-3333-4333-8333-333333333333','Dia','cliente.dia@example.invalid','b2c');
INSERT INTO public.proposals (id, title, slug, prospect_id, segment, num_people, status, published_at) VALUES ('f4444444-4444-4444-8444-444444444444','Dia','teste-dia-display','f3333333-3333-4333-8333-333333333333','b2c',2,'negotiating',now());
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"f1111111-1111-4111-8111-111111111111","email":"equipe.dia@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','f1111111-1111-4111-8111-111111111111',true);
INSERT INTO public.proposal_day_display VALUES ('f4444444-4444-4444-8444-444444444444',1,'Chegada',ARRAY['Pôr do sol']);
INSERT INTO public.proposal_photo_prefs (proposal_id, scope, photo_order) VALUES ('f4444444-4444-4444-8444-444444444444','cover',ARRAY['https://x.invalid/1.jpg']);
INSERT INTO public.proposal_included_cards (proposal_id, key, enabled, detail) SELECT 'f4444444-4444-4444-8444-444444444444', key, true, 'Texto só daqui' FROM public.proposal_included_defaults WHERE active AND default_on ORDER BY sort_order LIMIT 1;
SELECT public.site_visit('inicio', true, true);
RESET ROLE; SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true), set_config('request.jwt.claim.sub','',true);
DO $$ DECLARE x jsonb := public.get_public_proposal_extras('teste-dia-display'); BEGIN
  IF x->'days'->0->>'title' <> 'Chegada' OR x->'days'->0->'highlights'->>0 <> 'Pôr do sol' OR x->'photos'->'cover' IS NULL OR NOT x->'included' @> '[{"detail":"Texto só daqui","own_detail":true}]' THEN RAISE EXCEPTION 'ASSERT extras: %', x; END IF;
  BEGIN PERFORM 1 FROM public.proposal_day_display; RAISE EXCEPTION 'ASSERT visitante leu a tabela'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.site_visits_daily; RAISE EXCEPTION 'ASSERT visitante leu as visitas'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('test.v', coalesce((SELECT visitors||','||views FROM public.site_visits_daily WHERE page='*' AND day=(now() AT TIME ZONE 'America/Sao_Paulo')::date),'0,0'), true);
SET LOCAL ROLE anon;
SELECT public.site_visit('inicio', true, true), public.site_visit('roteiros', false, true), public.site_visit('<script>', true, true);
RESET ROLE;
DO $$ DECLARE a int[] := string_to_array(current_setting('test.v'), ',')::int[]; r record; BEGIN
  SELECT * INTO r FROM public.site_visits_daily WHERE page='*' AND day=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
  IF r.visitors - a[1] <> 1 OR r.views - a[2] <> 2 THEN RAISE EXCEPTION 'ASSERT visitas: % -> %', a, r; END IF;
END $$;
UPDATE public.proposals SET contract_status = 'signed', status = 'approved' WHERE id = 'f4444444-4444-4444-8444-444444444444';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"f1111111-1111-4111-8111-111111111111","email":"equipe.dia@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','f1111111-1111-4111-8111-111111111111',true);
DO $$ BEGIN
  BEGIN UPDATE public.proposal_day_display SET title='X' WHERE proposal_id='f4444444-4444-4444-8444-444444444444'; RAISE EXCEPTION 'ASSERT mudou depois de assinada'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE public.proposal_photo_prefs SET photo_order = ARRAY['https://x.invalid/2.jpg'] WHERE proposal_id='f4444444-4444-4444-8444-444444444444' AND scope='cover';
  IF jsonb_array_length(public.admin_site_visits(current_date - 1)->'pages') < 2 THEN RAISE EXCEPTION 'ASSERT painel de visitas'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"f2222222-2222-4222-8222-222222222222","email":"cliente.dia@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','f2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN PERFORM public.admin_site_visits(current_date); RAISE EXCEPTION 'ASSERT cliente leu as visitas'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
ROLLBACK;
