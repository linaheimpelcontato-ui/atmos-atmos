-- Decisão #62: ranking de favoritos (contagens, pedido e proposta depois de salvar; só equipe B2C).
BEGIN;
INSERT INTO auth.users (id, email, instance_id, aud, role) VALUES
  ('f1111111-1111-4111-8111-111111111111', 'fav.um@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('f2222222-2222-4222-8222-222222222222', 'fav.dois@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('f3333333-3333-4333-8333-333333333333', 'fav.admin@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
INSERT INTO public.user_roles (user_id, role) VALUES ('f3333333-3333-4333-8333-333333333333', 'admin');
INSERT INTO public.wishlist_items (user_id, item_id, item_type, item_name, created_at) VALUES
  ('f1111111-1111-4111-8111-111111111111', 'cach-x', 'waterfall', 'Cachoeira X', now() - interval '2 days'),
  ('f2222222-2222-4222-8222-222222222222', 'cach-x', 'waterfall', 'Cachoeira X', now() - interval '2 days'),
  ('f2222222-2222-4222-8222-222222222222', 'exp-y', 'experience', 'Experiência Y', now() - interval '2 days');
INSERT INTO public.quote_requests (user_id, user_name, user_email, user_phone, items, answers, status, language)
VALUES ('f1111111-1111-4111-8111-111111111111', 'Um', 'fav.um@example.invalid', '61 9', '[]', '{}', 'pending', 'pt');
SELECT set_config('request.jwt.claims', '{"sub":"f1111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.admin_favorites_ranking(); RAISE EXCEPTION 'ASSERT aberto a cliente';
EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"f3333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
  r := public.admin_favorites_ranking(current_date - 7, current_date, NULL);
  IF r->0->>'item_id' <> 'cach-x' OR (r->0->>'savers')::int <> 2 OR (r->0->>'orders')::int <> 1 THEN RAISE EXCEPTION 'ASSERT ranking: %', r; END IF;
  IF r::text ~ 'example.invalid' THEN RAISE EXCEPTION 'ASSERT vazou e-mail'; END IF;
  IF jsonb_array_length(public.admin_favorites_ranking(NULL, NULL, 'experience')) <> 1 THEN RAISE EXCEPTION 'ASSERT filtro de categoria'; END IF;
  IF jsonb_array_length(public.admin_favorites_ranking(current_date + 1, NULL, NULL)) <> 0 THEN RAISE EXCEPTION 'ASSERT filtro de período'; END IF;
END $$;
ROLLBACK;
