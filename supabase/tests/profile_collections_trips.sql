-- Decisão #66 (J4–J6): coleções, link público, coleção coletiva, perfil público e cartões de Minhas viagens.
BEGIN;
INSERT INTO auth.users (id, email, aud, role) VALUES ('d1111111-1111-4111-8111-111111111111','dona.col@example.invalid','authenticated','authenticated'),
 ('d2222222-2222-4222-8222-222222222222','amigo.col@example.invalid','authenticated','authenticated');
INSERT INTO public.profiles (id, full_name, phone) VALUES ('d1111111-1111-4111-8111-111111111111','Ana Souza Lima','+5561900000001'),('d2222222-2222-4222-8222-222222222222','Beto Prado','+5561900000002')
 ON CONFLICT (id) DO UPDATE SET full_name = excluded.full_name, phone = excluded.phone;
INSERT INTO public.products (id, name, type, is_active) VALUES ('d3333333-3333-4333-8333-333333333331','Cachoeira Col A','waterfall',true),('d3333333-3333-4333-8333-333333333332','Cachoeira Col B','waterfall',true),('d3333333-3333-4333-8333-333333333333','Cachoeira Inativa','waterfall',false);
INSERT INTO public.prospects (id, name, email, segment) VALUES ('d4444444-4444-4444-8444-444444444444','Ana','Dona.Col@example.invalid','b2c');
INSERT INTO public.proposals (id, title, prospect_id, segment, num_people, contract_status, status, start_date, end_date, published_at, contract_url) VALUES
 ('d5555555-5555-4555-8555-555555555551','Negociando','d4444444-4444-4444-8444-444444444444','b2c',2,NULL,'negotiating',current_date+90,current_date+92,now(),NULL),
 ('d5555555-5555-4555-8555-555555555552','Rascunho','d4444444-4444-4444-8444-444444444444','b2c',2,NULL,'draft',current_date+90,current_date+92,NULL,NULL),
 ('d5555555-5555-4555-8555-555555555553','Confirmada','d4444444-4444-4444-8444-444444444444','b2c',2,'signed','approved',current_date+30,current_date+32,now(),'https://exemplo.invalid/contrato.pdf'),
 ('d5555555-5555-4555-8555-555555555554','Realizada','d4444444-4444-4444-8444-444444444444','b2c',2,'signed','approved',current_date-30,current_date-28,now(),NULL),
 ('d5555555-5555-4555-8555-555555555555','Cancelada','d4444444-4444-4444-8444-444444444444','b2c',2,'cancelled','rejected',current_date+40,current_date+42,NULL,NULL);
SELECT set_config('atmos.system_write','on',true);
INSERT INTO public.proposal_day_items (proposal_id, day_number, category, item_index, item_name, catalog_item_id) VALUES ('d5555555-5555-4555-8555-555555555554',1,'Cachoeiras',0,'A','d3333333-3333-4333-8333-333333333331');
SELECT set_config('atmos.system_write','',true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"d1111111-1111-4111-8111-111111111111","email":"dona.col@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
INSERT INTO public.wishlist_items (user_id, item_id, item_type, item_name) VALUES ('d1111111-1111-4111-8111-111111111111','d3333333-3333-4333-8333-333333333331','waterfall','A antigo');
DO $$ DECLARE c uuid; s text; t jsonb; st text; BEGIN
  SELECT string_agg(x->>'status' || CASE WHEN x->>'contract_url' IS NOT NULL THEN '+contrato' ELSE '' END, ',') INTO st FROM jsonb_array_elements(public.my_trip_cards()) x;
  IF st <> 'confirmada+contrato,negociacao,realizada,cancelada' THEN RAISE EXCEPTION 'ASSERT cartões: %', st; END IF;
  PERFORM public.my_trips(); PERFORM public.trip_invite_sent('d5555555-5555-4555-8555-555555555553');
  IF NOT (public.my_trip_cards()->0->>'invited')::boolean THEN RAISE EXCEPTION 'ASSERT convite enviado'; END IF;
  c := public.collection_save(NULL, 'Viagem de Julho!');
  PERFORM public.collection_set_item(c, 'd3333333-3333-4333-8333-333333333331', true);
  BEGIN PERFORM public.collection_set_item(c, 'd3333333-3333-4333-8333-333333333332', true); RAISE EXCEPTION 'ASSERT pôs sem favoritar'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF public.my_collections()->0->'items'->0->>'name' <> 'Cachoeira Col A' THEN RAISE EXCEPTION 'ASSERT nome do catálogo'; END IF;
  IF public.public_collection('viagem-de-julho') IS NOT NULL THEN RAISE EXCEPTION 'ASSERT coleção privada aberta'; END IF;
  s := public.collection_share(c, true, false);
  IF s <> 'viagem-de-julho' THEN RAISE EXCEPTION 'ASSERT endereço: %', s; END IF;
  PERFORM set_config('test.col', c::text, true), set_config('test.perfil', public.profile_share(true), true);
END $$;
SELECT set_config('request.jwt.claims','{"sub":"d2222222-2222-4222-8222-222222222222","email":"amigo.col@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','d2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN
  BEGIN PERFORM public.shared_collection_set_item('viagem-de-julho','d3333333-3333-4333-8333-333333333332',true); RAISE EXCEPTION 'ASSERT amigo pôs sem permissão'; EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN PERFORM public.collection_share(current_setting('test.col')::uuid, false, false); RAISE EXCEPTION 'ASSERT amigo mexeu no link'; EXCEPTION WHEN no_data_found THEN NULL; END;
  PERFORM public.collection_delete(current_setting('test.col')::uuid);
  IF jsonb_array_length(public.my_trip_cards()) <> 0 OR public.my_collections() <> '[]'::jsonb THEN RAISE EXCEPTION 'ASSERT amigo vê o que é da dona'; END IF;
  BEGIN PERFORM 1 FROM public.favorite_collections; RAISE EXCEPTION 'ASSERT leitura direta'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"d1111111-1111-4111-8111-111111111111","email":"dona.col@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
SELECT public.collection_share(current_setting('test.col')::uuid, true, true);
SELECT set_config('request.jwt.claims','{"sub":"d2222222-2222-4222-8222-222222222222","email":"amigo.col@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','d2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN
  PERFORM public.shared_collection_set_item('viagem-de-julho','d3333333-3333-4333-8333-333333333332',true);
  BEGIN PERFORM public.shared_collection_set_item('viagem-de-julho','d3333333-3333-4333-8333-333333333333',true); RAISE EXCEPTION 'ASSERT item inativo'; EXCEPTION WHEN no_data_found THEN NULL; END;
  PERFORM public.shared_collection_set_item('viagem-de-julho','d3333333-3333-4333-8333-333333333331',false);
END $$;
RESET ROLE; SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true), set_config('request.jwt.claim.sub','',true);
DO $$ DECLARE c jsonb := public.public_collection('viagem-de-julho'); p jsonb := public.public_profile(current_setting('test.perfil')); BEGIN
  IF jsonb_array_length(c->'items') <> 2 OR c->>'owner' <> 'Ana' OR NOT c->'items' @> '[{"added_by":"Beto"}]' THEN RAISE EXCEPTION 'ASSERT coleção pública: %', c; END IF;
  IF p->>'name' <> 'Ana Souza Lima' OR jsonb_array_length(p->'collections') <> 1 OR p::text ~ '5561|@|Confirmada|Realizada' OR (SELECT count(*) FROM jsonb_object_keys(p)) <> 4 THEN RAISE EXCEPTION 'ASSERT perfil público: %', p; END IF;
  BEGIN PERFORM public.my_trip_cards(); RAISE EXCEPTION 'ASSERT visitante chamou'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE; SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"d1111111-1111-4111-8111-111111111111","email":"dona.col@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
DELETE FROM public.wishlist_items WHERE user_id = 'd1111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF jsonb_array_length(public.my_collections()->0->'items') <> 1 THEN RAISE EXCEPTION 'ASSERT tirar dos favoritos tira da coleção'; END IF;
  PERFORM public.collection_share(current_setting('test.col')::uuid, false, true), public.profile_share(false);
  IF public.public_collection('viagem-de-julho') IS NOT NULL OR public.public_profile(current_setting('test.perfil')) IS NOT NULL THEN RAISE EXCEPTION 'ASSERT link desligado'; END IF;
END $$;
ROLLBACK;
