-- Decisão #59: pipelines novos — eventos movem o card, só para a frente, Perdido não sai sozinho,
-- etapa depois do contrato pela situação real, login cria o card, etiquetas.
BEGIN;
INSERT INTO auth.users (id, email, aud, role) VALUES
 ('a1111111-1111-4111-8111-111111111111','cliente.pipe@example.invalid','authenticated','authenticated'),
 ('a2222222-2222-4222-8222-222222222222','login.pipe@example.invalid','authenticated','authenticated');
INSERT INTO public.profiles (id, full_name) VALUES ('a2222222-2222-4222-8222-222222222222','Pessoa Login')
  ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;

CREATE OR REPLACE FUNCTION pg_temp.stage_of(p_email text) RETURNS text LANGUAGE sql AS $$
  SELECT s.key FROM public.prospects p JOIN public.pipeline_stages s ON s.id = p.stage_id
   WHERE lower(p.email) = lower(p_email) ORDER BY p.created_at LIMIT 1 $$;

-- 1) pedido do site com roteiro pronto: card nasce em Pedido recebido, com a etiqueta do roteiro
INSERT INTO public.quote_requests (user_name, user_email, user_phone, items, answers, status, language)
VALUES ('Cliente Pipe', 'cliente.pipe@example.invalid', '+55 11 90000-0001',
        '[{"type":"itinerary","id":"x","name":"Roteiro Jurássico"}]', '{}', 'pending', 'pt');
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_pedido' THEN RAISE EXCEPTION 'ASSERT pedido: %', pg_temp.stage_of('cliente.pipe@example.invalid'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.prospects WHERE email = 'cliente.pipe@example.invalid' AND 'Roteiro pronto: Roteiro Jurássico' = ANY (tags)) THEN RAISE EXCEPTION 'ASSERT etiqueta do roteiro'; END IF; END $$;

-- 2) proposta publicada → Proposta enviada
INSERT INTO public.proposals (id, title, prospect_id, segment, num_people, status, start_date, end_date)
SELECT 'a3333333-3333-4333-8333-333333333333', 'Proposta Pipe', id, 'b2c', 1, 'draft', current_date + 90, current_date + 93
  FROM public.prospects WHERE email = 'cliente.pipe@example.invalid';
UPDATE public.proposals SET published_at = now() WHERE id = 'a3333333-3333-4333-8333-333333333333';
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_proposta' THEN RAISE EXCEPTION 'ASSERT proposta enviada'; END IF; END $$;

-- 3) novo pedido não volta o card (só para a frente)
INSERT INTO public.quote_requests (user_name, user_email, items, answers, status, language)
VALUES ('Cliente Pipe', 'cliente.pipe@example.invalid', '[]', '{}', 'pending', 'pt');
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_proposta' THEN RAISE EXCEPTION 'ASSERT voltou para trás'; END IF;
  IF (SELECT count(*) FROM public.prospects WHERE lower(email) = 'cliente.pipe@example.invalid') <> 1 THEN RAISE EXCEPTION 'ASSERT card duplicado'; END IF; END $$;

-- 4) comentário do cliente → Em ajustes + "Pediu alteração"
INSERT INTO public.proposal_feedback (proposal_id, type, content) VALUES ('a3333333-3333-4333-8333-333333333333', 'comment', 'Trocar o dia 2');
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_ajustes' THEN RAISE EXCEPTION 'ASSERT em ajustes'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.prospects WHERE email = 'cliente.pipe@example.invalid' AND 'Pediu alteração' = ANY (tags)) THEN RAISE EXCEPTION 'ASSERT etiqueta alteração'; END IF; END $$;

-- 5) contrato assinado, viagem longe e nada pago → Contrato assinado
UPDATE public.proposals SET contract_status = 'signed' WHERE id = 'a3333333-3333-4333-8333-333333333333';
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_contrato' THEN RAISE EXCEPTION 'ASSERT contrato: %', pg_temp.stage_of('cliente.pipe@example.invalid'); END IF; END $$;

-- 6) datas mandam: 30 dias antes → Pré-viagem; no início → Em viagem; depois do fim → Pós-viagem
SELECT set_config('atmos.system_write','on',true); -- montagem do teste: a trava da decisão #66 não vale aqui
UPDATE public.proposals SET start_date = current_date + 10, end_date = current_date + 12 WHERE id = 'a3333333-3333-4333-8333-333333333333';
SELECT set_config('atmos.system_write','off',true);
SELECT public.pipeline_daily();
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_pre_viagem' THEN RAISE EXCEPTION 'ASSERT pré-viagem'; END IF; END $$;
SELECT set_config('atmos.system_write','on',true); -- montagem do teste: a trava da decisão #66 não vale aqui
UPDATE public.proposals SET start_date = current_date - 1, end_date = current_date + 1 WHERE id = 'a3333333-3333-4333-8333-333333333333';
SELECT set_config('atmos.system_write','off',true);
SELECT public.pipeline_daily();
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_em_viagem' THEN RAISE EXCEPTION 'ASSERT em viagem'; END IF; END $$;
SELECT set_config('atmos.system_write','on',true); -- montagem do teste: a trava da decisão #66 não vale aqui
UPDATE public.proposals SET start_date = current_date - 3, end_date = current_date - 1 WHERE id = 'a3333333-3333-4333-8333-333333333333';
SELECT set_config('atmos.system_write','off',true);
SELECT public.pipeline_daily();
DO $$ BEGIN IF pg_temp.stage_of('cliente.pipe@example.invalid') <> 'b2c_pos_viagem' THEN RAISE EXCEPTION 'ASSERT pós-viagem'; END IF; END $$;

-- 7) Perdido não sai com evento automático
INSERT INTO public.quote_requests (user_name, user_email, items, answers, status, language)
VALUES ('Perdido Pipe', 'perdido.pipe@example.invalid', '[]', '{}', 'pending', 'pt');
SELECT public.pipeline_move((SELECT id FROM public.prospects WHERE email = 'perdido.pipe@example.invalid'), 'b2c_perdido', 'teste', false);
INSERT INTO public.quote_requests (user_name, user_email, items, answers, status, language)
VALUES ('Perdido Pipe', 'perdido.pipe@example.invalid', '[]', '{}', 'pending', 'pt');
DO $$ BEGIN IF pg_temp.stage_of('perdido.pipe@example.invalid') <> 'b2c_perdido' THEN RAISE EXCEPTION 'ASSERT saiu de perdido'; END IF; END $$;

-- 8) Sem resposta volta no próximo evento
-- Arrastar para fora de "Perdido" limpa o motivo (decisão #65).
UPDATE public.prospects SET lost_reason = 'Data' WHERE email = 'perdido.pipe@example.invalid';
UPDATE public.prospects SET stage_id = (SELECT id FROM public.pipeline_stages WHERE key = 'b2c_atendimento') WHERE email = 'perdido.pipe@example.invalid';
DO $$ BEGIN IF (SELECT lost_reason FROM public.prospects WHERE email = 'perdido.pipe@example.invalid') IS NOT NULL THEN RAISE EXCEPTION 'ASSERT motivo da perda ficou'; END IF; END $$;
SELECT public.pipeline_move((SELECT id FROM public.prospects WHERE email = 'perdido.pipe@example.invalid'), 'b2c_sem_resposta', 'teste', false);
INSERT INTO public.quote_requests (user_name, user_email, items, answers, status, language)
VALUES ('Perdido Pipe', 'perdido.pipe@example.invalid', '[]', '{}', 'pending', 'pt');
DO $$ BEGIN IF pg_temp.stage_of('perdido.pipe@example.invalid') <> 'b2c_pedido' THEN RAISE EXCEPTION 'ASSERT sem resposta não voltou'; END IF; END $$;

-- 9) formulário B2B → Formulário recebido, com datas sugeridas
INSERT INTO public.imersao_leads (nome, email, telefone, empresa, cargo, tipo_grupo, num_participantes, quando)
VALUES ('Empresa Pipe', 'empresa.pipe@example.invalid', '11 90000-0009', 'Empresa X', 'RH', 'corporativo', '20', 'Maio de 2027');
DO $$ BEGIN IF pg_temp.stage_of('empresa.pipe@example.invalid') <> 'b2b_form_recebido' THEN RAISE EXCEPTION 'ASSERT formulário B2B'; END IF;
  IF (SELECT suggested_dates FROM public.prospects WHERE email = 'empresa.pipe@example.invalid') IS DISTINCT FROM 'Maio de 2027' THEN RAISE EXCEPTION 'ASSERT datas sugeridas'; END IF; END $$;

-- 10) login no site cria o card em Login feito; favorito põe a etiqueta
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"a2222222-2222-4222-8222-222222222222","email":"login.pipe@example.invalid","role":"authenticated"}',true);
SELECT set_config('request.jwt.claim.sub','a2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN IF NOT coalesce((public.pipeline_site_login()->>'created')::boolean, false) THEN RAISE EXCEPTION 'ASSERT login criou card'; END IF; END $$;
DO $$ BEGIN IF coalesce((public.pipeline_site_login()->>'created')::boolean, false) THEN RAISE EXCEPTION 'ASSERT login duplicou card'; END IF; END $$;
RESET ROLE;
DO $$ BEGIN IF pg_temp.stage_of('login.pipe@example.invalid') <> 'b2c_login' THEN RAISE EXCEPTION 'ASSERT login feito'; END IF; END $$;
INSERT INTO public.wishlist_items (user_id, item_id, item_type, item_name) VALUES ('a2222222-2222-4222-8222-222222222222', 'x', 'waterfall', 'Cachoeira X');
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM public.prospects WHERE email = 'login.pipe@example.invalid' AND 'Wishlist iniciada' = ANY (tags)) THEN RAISE EXCEPTION 'ASSERT wishlist iniciada'; END IF; END $$;

-- 12) ManyChat: 1ª mensagem cria em Lead recebido; "Falar com a equipe" anda; site enviado anda; não volta
DO $$ DECLARE r jsonb; BEGIN
  r := public.manychat_inbound('{"name":"Zap Pipe","phone":"+55 61 98888-0001","contact_id":"mc-1","tags":[]}');
  IF r->>'action' <> 'created' OR r->>'stage' <> 'b2c_lead' THEN RAISE EXCEPTION 'ASSERT manychat lead: %', r; END IF;
  r := public.manychat_inbound('{"name":"Zap Pipe","phone":"61988880001","tags":["B2C_AGUARDANDO_ATENDIMENTO"]}');
  IF r->>'action' <> 'updated' THEN RAISE EXCEPTION 'ASSERT manychat mesmo card: %', r; END IF;
  r := public.manychat_inbound('{"name":"Zap Pipe","phone":"61988880001","event":"site_enviado"}');
  r := public.manychat_inbound('{"name":"Zap Pipe","phone":"61988880001","event":"lead"}');
  IF (SELECT s.key FROM public.prospects p JOIN public.pipeline_stages s ON s.id = p.stage_id WHERE p.manychat_contact_id = 'mc-1') <> 'b2c_site_enviado'
    THEN RAISE EXCEPTION 'ASSERT manychat só para a frente'; END IF;
  r := public.manychat_inbound('{"name":"Grupo Pipe","phone":"61988880002","segment":"b2b","event":"form_solicitado","datas_sugeridas":"12/05 10h"}');
  IF r->>'stage' <> 'b2b_form_solicitado' OR (SELECT suggested_dates FROM public.prospects WHERE id = (r->>'id')::uuid) <> '12/05 10h'
    THEN RAISE EXCEPTION 'ASSERT manychat b2b: %', r; END IF;
  BEGIN PERFORM public.manychat_inbound('{"name":"Sem fone"}'); RAISE EXCEPTION 'ASSERT sem telefone';
  EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END;
END $$;
DO $$ BEGIN IF has_function_privilege('authenticated', 'public.manychat_inbound(jsonb)', 'EXECUTE') OR has_function_privilege('anon', 'public.pipeline_move(uuid,text,text,boolean)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.manychat_enqueue(uuid,text,text,text,text)', 'EXECUTE') THEN RAISE EXCEPTION 'ASSERT função interna aberta'; END IF; END $$;

-- 13) decisão #66: nomes do ManyChat, alteração com texto, TIPO_B2B, login de empresa sem card duplicado
DO $$ DECLARE r jsonb; n int; BEGIN
  IF (SELECT array_agg(m.name || '=' || coalesce(m.value, '')) FROM public.manychat_outbox m JOIN public.prospects p ON p.id = m.prospect_id
       WHERE p.email = 'cliente.pipe@example.invalid' AND m.name = 'roteiro_escolhido') IS DISTINCT FROM ARRAY['roteiro_escolhido=Roteiro Jurássico'] THEN RAISE EXCEPTION 'ASSERT roteiro_escolhido'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.manychat_outbox m JOIN public.prospects p ON p.id = m.prospect_id WHERE p.email = 'cliente.pipe@example.invalid' AND m.name = 'pedido_numero' AND m.value LIKE 'ATM-%') THEN RAISE EXCEPTION 'ASSERT pedido_numero'; END IF;
  IF (SELECT change_request FROM public.prospects WHERE email = 'cliente.pipe@example.invalid') IS NULL THEN RAISE EXCEPTION 'ASSERT texto da alteração (página da proposta)'; END IF;
  r := public.manychat_inbound('{"name":"Zero Pipe","phone":"61988880003","tags":["B2C_AGUARDAND0_ATENDIMENTO"]}');
  IF r->>'stage' <> 'b2c_aguardando' THEN RAISE EXCEPTION 'ASSERT aguardando com zero: %', r; END IF;
  r := public.manychat_inbound('{"name":"Zero Pipe","phone":"61988880003","tags":["B2C_PEDIU_ALTERACAO"],"alteracao_pedido":"Trocar o dia 2","roteiro_escolhido":"3D Clássico"}');
  IF r->>'stage' <> 'b2c_ajustes' OR (SELECT change_request FROM public.prospects WHERE id = (r->>'id')::uuid) <> 'Trocar o dia 2'
     OR NOT (SELECT tags @> ARRAY['Pediu alteração','Roteiro pronto: 3D Clássico'] FROM public.prospects WHERE id = (r->>'id')::uuid) THEN RAISE EXCEPTION 'ASSERT alteração: %', r; END IF;
  r := public.manychat_inbound('{"name":"Tipo Pipe","phone":"61988880004","email":"tipo.pipe@example.invalid","tags":["TIPO_B2B"]}');
  IF r->>'stage' <> 'b2b_lead' THEN RAISE EXCEPTION 'ASSERT TIPO_B2B: %', r; END IF;
END $$;
INSERT INTO auth.users (id, email, aud, role) VALUES ('a4444444-4444-4444-8444-444444444444','tipo.pipe@example.invalid','authenticated','authenticated'),
 ('a5555555-5555-4555-8555-555555555555','equipe.pipe@example.invalid','authenticated','authenticated');
INSERT INTO public.user_roles (user_id, role) VALUES ('a5555555-5555-4555-8555-555555555555','admin');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"a4444444-4444-4444-8444-444444444444","email":"tipo.pipe@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','a4444444-4444-4444-8444-444444444444',true);
DO $$ BEGIN IF NOT coalesce((public.pipeline_site_login()->>'b2b')::boolean, false) THEN RAISE EXCEPTION 'ASSERT login de empresa'; END IF; END $$;
SELECT set_config('request.jwt.claims','{"sub":"a5555555-5555-4555-8555-555555555555","email":"equipe.pipe@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','a5555555-5555-4555-8555-555555555555',true);
SELECT public.pipeline_assume(id), public.pipeline_schedule_meeting(id, '2027-01-10 15:30-03', 'https://meet.example.invalid/x') FROM public.prospects WHERE email = 'tipo.pipe@example.invalid';
RESET ROLE;
DO $$ DECLARE got text[]; BEGIN
  IF EXISTS (SELECT 1 FROM public.prospects WHERE segment = 'b2c' AND email = 'tipo.pipe@example.invalid') THEN RAISE EXCEPTION 'ASSERT card B2C duplicado'; END IF;
  SELECT array_agg(m.action || ':' || m.name || coalesce('=' || m.value, '') ORDER BY m.name) INTO got FROM public.manychat_outbox m JOIN public.prospects p ON p.id = m.prospect_id WHERE p.email = 'tipo.pipe@example.invalid';
  IF NOT got @> ARRAY['add_tag:B2B_LOGIN_FEITO','remove_tag:B2B_AGUARDAND0_ATENDIMENTO','set_field:b2b_reuniao_data=10/01/2027','set_field:b2b_reuniao_hora=15:30','set_field:b2b_reuniao_link=https://meet.example.invalid/x'] THEN RAISE EXCEPTION 'ASSERT fila B2B: %', got; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.manychat_outbox m JOIN public.prospects p ON p.id = m.prospect_id WHERE p.email = 'login.pipe@example.invalid' AND m.name = 'B2C_LOGIN_FEITO') AND
     (SELECT coalesce(phone, manychat_contact_id) FROM public.prospects WHERE email = 'login.pipe@example.invalid') IS NOT NULL THEN RAISE EXCEPTION 'ASSERT login de card novo'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"a2222222-2222-4222-8222-222222222222","email":"login.pipe@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','a2222222-2222-4222-8222-222222222222',true);

-- 11) funções de equipe recusam quem não é admin
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.pipeline_assume((SELECT id FROM public.prospects WHERE email = 'login.pipe@example.invalid')); RAISE EXCEPTION 'ASSERT assumir sem permissão';
EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END $$;
DO $$ BEGIN PERFORM public.admin_pipeline_card_extras('b2c'); RAISE EXCEPTION 'ASSERT extras sem permissão';
EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END $$;
RESET ROLE;
ROLLBACK;
