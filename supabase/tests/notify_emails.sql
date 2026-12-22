-- Decisão #60: e-mails do atendimento (desligados não nascem; ligados nascem uma vez com os campos)
-- e fila do ManyChat (uma vez por card; reservar e marcar só pelo servidor).
BEGIN;
UPDATE public.finance_billing_settings SET team_emails = ARRAY['equipe@example.invalid'] WHERE singleton;

-- desligado: nada nasce
INSERT INTO public.quote_requests (user_name, user_email, user_phone, items, answers, status, language)
VALUES ('Maria Teste', 'maria.notify@example.invalid', '61 98888-1111', '[]', '{}', 'pending', 'pt');
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.finance_billing_messages WHERE recipient = 'maria.notify@example.invalid') THEN RAISE EXCEPTION 'ASSERT desligado gerou e-mail'; END IF; END $$;

UPDATE public.notify_templates SET enabled = true;

-- pedido: cliente + equipe, com o número e o primeiro nome
INSERT INTO public.quote_requests (user_name, user_email, user_phone, items, answers, status, language)
VALUES ('Maria Teste', 'maria.notify@example.invalid', '61 98888-1111', '[]', '{}', 'pending', 'pt');
DO $$ DECLARE m record; BEGIN
  SELECT * INTO m FROM public.finance_billing_messages WHERE template_key = 'pedido_recebido' AND recipient = 'maria.notify@example.invalid';
  IF m.id IS NULL OR m.subject NOT LIKE 'Recebemos seu pedido ATM-%' OR m.body NOT LIKE 'Olá, Maria!%' OR m.status <> 'pendente' OR m.kind <> 'atendimento'
    THEN RAISE EXCEPTION 'ASSERT pedido recebido: %', row_to_json(m); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.finance_billing_messages WHERE template_key = 'equipe_novo_pedido' AND recipient = 'equipe@example.invalid')
    THEN RAISE EXCEPTION 'ASSERT e-mail da equipe'; END IF;
  IF EXISTS (SELECT 1 FROM public.finance_billing_messages WHERE kind = 'atendimento' AND body ~ '\{[a-z_]+\}') THEN RAISE EXCEPTION 'ASSERT campo sem trocar'; END IF;
END $$;

-- proposta publicada: e-mail com o link + ManyChat (campo e etiqueta), uma vez
INSERT INTO public.proposals (id, title, prospect_id, segment, num_people, status, start_date, end_date, valid_until)
SELECT 'c3333333-3333-4333-8333-333333333333', 'Chapada em Família', id, 'b2c', 2, 'draft', current_date + 60, current_date + 63, current_date + 10
  FROM public.prospects WHERE email = 'maria.notify@example.invalid';
UPDATE public.proposals SET published_at = now() WHERE id = 'c3333333-3333-4333-8333-333333333333';
UPDATE public.proposals SET published_at = NULL WHERE id = 'c3333333-3333-4333-8333-333333333333';
UPDATE public.proposals SET published_at = now() + interval '1 second' WHERE id = 'c3333333-3333-4333-8333-333333333333';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.finance_billing_messages WHERE template_key = 'proposta_pronta' AND body LIKE '%/proposta/%' AND body LIKE '%vale até%')
    THEN RAISE EXCEPTION 'ASSERT proposta pronta'; END IF;
  IF (SELECT count(*) FROM public.manychat_outbox WHERE name = 'B2C_PROPOSTA_ENVIADA') <> 1 THEN RAISE EXCEPTION 'ASSERT etiqueta uma vez'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.manychat_outbox WHERE action = 'set_field' AND name = 'link_proposta' AND value LIKE 'https://%/proposta/%')
    THEN RAISE EXCEPTION 'ASSERT campo link_proposta'; END IF;
END $$;

-- contrato assinado: cliente + equipe
UPDATE public.proposals SET contract_status = 'signed' WHERE id = 'c3333333-3333-4333-8333-333333333333';
DO $$ BEGIN IF (SELECT count(*) FROM public.finance_billing_messages WHERE template_key IN ('contrato_assinado','equipe_contrato')) <> 2
  THEN RAISE EXCEPTION 'ASSERT contrato assinado'; END IF; END $$;

-- rotina diária: falta 1 mês no dia certo; repetir não duplica
SELECT set_config('atmos.system_write','on',true); -- montagem do teste: a trava da decisão #66 não vale aqui
UPDATE public.proposals SET start_date = current_date + 30, end_date = current_date + 33 WHERE id = 'c3333333-3333-4333-8333-333333333333';
SELECT set_config('atmos.system_write','off',true);
SELECT public.notify_daily();
SELECT public.notify_daily();
DO $$ BEGIN IF (SELECT count(*) FROM public.finance_billing_messages WHERE template_key = 'falta_1_mes') <> 1 THEN RAISE EXCEPTION 'ASSERT falta 1 mês'; END IF; END $$;

-- decisão #66: ficha pendente do convidado, 7 dias antes do prazo; o link da proposta com valores não vai para ele
INSERT INTO auth.users (id, email, aud, role) VALUES ('c4444444-4444-4444-8444-444444444444','convidado.aviso@example.invalid','authenticated','authenticated');
UPDATE public.notify_templates SET enabled = true, body = body || ' {link_proposta}' WHERE key IN ('falta_sua_ficha','complete_ficha');
UPDATE public.site_settings SET participant_form_deadline_days = 23 WHERE true;
INSERT INTO public.trip_invites (proposal_id) VALUES ('c3333333-3333-4333-8333-333333333333') ON CONFLICT DO NOTHING;
INSERT INTO public.trip_participants (proposal_id, slot, user_id) VALUES ('c3333333-3333-4333-8333-333333333333', 2, 'c4444444-4444-4444-8444-444444444444');
SELECT public.notify_daily();
SELECT public.notify_daily();
DO $$ DECLARE b text; BEGIN
  IF (SELECT count(*) FROM public.finance_billing_messages WHERE template_key = 'falta_sua_ficha' AND recipient = 'convidado.aviso@example.invalid') <> 1 THEN RAISE EXCEPTION 'ASSERT ficha do convidado'; END IF;
  SELECT string_agg(body, ' ') INTO b FROM public.finance_billing_messages WHERE recipient = 'convidado.aviso@example.invalid';
  IF b LIKE '%/proposta/%' OR b NOT LIKE '%/viagem/%' THEN RAISE EXCEPTION 'ASSERT link com valores no e-mail do convidado: %', b; END IF;
END $$;

-- reservar e marcar só com a chave de serviço
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.finance_billing_cron_v1('mc_claim', '{}'); RAISE EXCEPTION 'ASSERT mc_claim aberto';
EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END $$;
DO $$ BEGIN IF has_function_privilege('authenticated', 'public.notify_enqueue(text,text,jsonb,text,uuid,uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.notify_daily()', 'EXECUTE') THEN RAISE EXCEPTION 'ASSERT função interna aberta'; END IF; END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
DO $$ DECLARE c jsonb; ids text[]; BEGIN
  c := public.finance_billing_cron_v1('mc_claim', '{"limit":10}')->'data'->'items';
  IF jsonb_array_length(c) < 2 THEN RAISE EXCEPTION 'ASSERT mc_claim: %', c; END IF;
  IF jsonb_array_length(public.finance_billing_cron_v1('mc_claim', '{"limit":10}')->'data'->'items') <> 0 THEN RAISE EXCEPTION 'ASSERT reservado duas vezes'; END IF;
  PERFORM public.finance_billing_cron_v1('mc_mark', jsonb_build_object('results',
    (SELECT jsonb_agg(jsonb_build_object('id', x->>'id', 'status', 'simulated')) FROM jsonb_array_elements(c) x)));
  IF EXISTS (SELECT 1 FROM public.manychat_outbox WHERE status IN ('queued','sending')) THEN RAISE EXCEPTION 'ASSERT marcar'; END IF;
END $$;
ROLLBACK;
