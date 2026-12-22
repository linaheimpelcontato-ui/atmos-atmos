-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 8.5 (decisão #18 item 5): cobrança e avisos — configuração (só sócio), lembrete antes da parcela com a chave
-- Pix, aviso de atraso, recibo ao receber, resumo diário à equipe, fila idempotente, reserva/marcação de envio,
-- perfis e rotina diária.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.err(r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF r#>>'{error,code}' IS DISTINCT FROM code THEN RAISE EXCEPTION 'ASSERT: % esperava % → %',label,code,r; END IF; END $$;
CREATE FUNCTION pg_temp.q(a text,p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb; BEGIN r:=public.finance_query_v1(a,p); IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: query % → %',a,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.qerr(a text,p jsonb,label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN r:=public.finance_query_v1(a,p);
 IF r#>>'{error,code}'='MODULE_FORBIDDEN' THEN RETURN; END IF;
 RAISE EXCEPTION 'ASSERT: % esperava recusa → %',label,r;
EXCEPTION WHEN insufficient_privilege THEN RETURN;
END $$;
CREATE FUNCTION pg_temp.cerr(a text,p jsonb,k text,label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN r:=public.finance_command_v1(a,p,k);
 IF r#>>'{error,code}'='MODULE_FORBIDDEN' THEN RETURN; END IF;
 RAISE EXCEPTION 'ASSERT: % esperava recusa → %',label,r;
EXCEPTION WHEN insufficient_privilege THEN RETURN;
END $$;
CREATE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.sub',u::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true); $$;
CREATE FUNCTION pg_temp.sver() RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.finance_billing_settings WHERE singleton $$;
CREATE FUNCTION pg_temp.msgs(t uuid) RETURNS SETOF public.finance_billing_messages LANGUAGE sql SECURITY DEFINER AS $$
 SELECT * FROM public.finance_billing_messages WHERE transaction_id=t ORDER BY created_at $$;
CREATE FUNCTION pg_temp.msg(k text) RETURNS public.finance_billing_messages LANGUAGE sql SECURITY DEFINER AS $$
 SELECT * FROM public.finance_billing_messages WHERE dedupe_key=k $$;
CREATE FUNCTION pg_temp.routine() RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_private.daily_routine() $$;
CREATE FUNCTION pg_temp.settle(t uuid,b uuid,u uuid,v numeric) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
 INSERT INTO public.finance_settlements(transaction_id,amount,kind,bank_account_id,effective_date,created_by,payment_method)
 VALUES (t,v,'payment',b,(now() AT TIME ZONE 'America/Sao_Paulo')::date,u,'Pix') RETURNING id $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $$;

CREATE TEMP TABLE tx_fixture (admin_id uuid, fin_id uuid, acc_id uuid, bank_id uuid, client_id uuid, nomail_id uuid, project_id uuid,
 t_soon uuid, t_late uuid, t_far uuid, t_nomail uuid, t_paid uuid, t_payable uuid);
INSERT INTO tx_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
 gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT u,u::text||'@example.invalid' FROM tx_fixture,unnest(ARRAY[admin_id,fin_id,acc_id]) u;
INSERT INTO public.user_roles(user_id,role) SELECT u,'admin'::app_role FROM tx_fixture,unnest(ARRAY[admin_id,fin_id,acc_id]) u;
INSERT INTO public.admin_permissions(user_id,allowed_modules,finance_role) SELECT fin_id,ARRAY['financeiro'],'financeiro' FROM tx_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules,finance_role) SELECT acc_id,ARRAY['financeiro'],'contabilidade' FROM tx_fixture;
INSERT INTO public.bank_accounts(id,name,account_type,initial_balance,is_active) SELECT bank_id,'LOCAL Banco Cobrança','checking',0,true FROM tx_fixture;
INSERT INTO public.prospects(id,name,email,segment) SELECT client_id,'LOCAL Cliente Cobrança','cliente.local@example.invalid','b2c' FROM tx_fixture;
INSERT INTO public.prospects(id,name,segment) SELECT nomail_id,'LOCAL Cliente Sem Email','b2c' FROM tx_fixture;
INSERT INTO public.finance_projects(id,name,kind,segment,status) SELECT project_id,'LOCAL Viagem Cobrança','manual','b2c','open' FROM tx_fixture;
INSERT INTO public.financial_transactions(id,type,description,amount,due_date,status,prospect_id,project_id,finance_managed)
 SELECT t_soon,'receivable','LOCAL Parcela 2/2',1000,pg_temp.today()+3,'pending',client_id,project_id,true FROM tx_fixture
 UNION ALL SELECT t_late,'receivable','LOCAL Parcela 1/2',250.5,pg_temp.today()-1,'pending',client_id,project_id,true FROM tx_fixture
 UNION ALL SELECT t_far,'receivable','LOCAL Parcela longe',300,pg_temp.today()+5,'pending',client_id,NULL,true FROM tx_fixture
 UNION ALL SELECT t_nomail,'receivable','LOCAL Parcela sem email',400,pg_temp.today()+3,'pending',nomail_id,NULL,true FROM tx_fixture
 UNION ALL SELECT t_paid,'receivable','LOCAL Sinal',500,pg_temp.today(),'pending',client_id,project_id,true FROM tx_fixture
 UNION ALL SELECT t_payable,'payable','LOCAL Fornecedor atrasado',80,pg_temp.today()-2,'pending',NULL,NULL,true FROM tx_fixture;
UPDATE public.financial_transactions SET counterparty_label='LOCAL Fornecedor' WHERE id=(SELECT t_payable FROM tx_fixture);
GRANT SELECT ON tx_fixture TO authenticated;
SELECT pg_temp.as_user((SELECT admin_id FROM tx_fixture));
SET LOCAL ROLE authenticated;

-- 1. Desligado: nada é gerado. Configuração validada e só do sócio.
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 d:=pg_temp.ok(public.finance_command_v1('billing.run','{}','local-bill-01'),'rodar desligado');
 PERFORM pg_temp.check_true(d->>'enabled'='false' AND (d->>'created')::int=0,'desligado: '||d::text);
 PERFORM pg_temp.err(public.finance_command_v1('billing.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'enabled',true),'local-bill-02'),
  'INVALID_REQUEST','ativar sem remetente');
 PERFORM pg_temp.err(public.finance_command_v1('billing.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'team_emails',jsonb_build_array('não é email')),'local-bill-03'),
  'INVALID_REQUEST','e-mail da equipe inválido');
 PERFORM pg_temp.err(public.finance_command_v1('billing.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'reminder_days',jsonb_build_array(61)),'local-bill-04'),
  'INVALID_REQUEST','dias fora de 0-60');
 PERFORM pg_temp.err(public.finance_command_v1('billing.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'reminder_body',''),'local-bill-05'),
  'INVALID_REQUEST','texto vazio');
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.cerr('billing.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'enabled',false),'local-bill-06','Financeiro não configura');
 PERFORM pg_temp.as_user(f.admin_id);
 d:=pg_temp.ok(public.finance_command_v1('billing.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'enabled',true,
  'sender_email','financeiro@example.invalid','pix_key','00.000.000/0001-00','pix_key_type','cnpj',
  'team_emails',jsonb_build_array('Equipe@Example.invalid','socia@example.invalid'),'reminder_days',jsonb_build_array(3,0),'overdue_days',jsonb_build_array(1,7)),'local-bill-07'),'ativar');
 PERFORM pg_temp.check_true(d->>'enabled'='true' AND d->>'enabled_at' IS NOT NULL AND d->'reminder_days'='[0,3]'::jsonb
  AND d->'team_emails' @> '["equipe@example.invalid"]'::jsonb,'config: '||d::text);
END $$;

-- 2. Recebimento depois de ativar gera recibo; rodar gera lembrete, atraso, ignorado e resumo; repetir não duplica.
DO $$ DECLARE f record; d jsonb; m public.finance_billing_messages; BEGIN SELECT * INTO f FROM tx_fixture;
 PERFORM pg_temp.settle(f.t_paid,f.bank_id,f.admin_id,500);
 d:=pg_temp.ok(public.finance_command_v1('billing.run','{}','local-bill-08'),'rodar');
 PERFORM pg_temp.check_true((d->>'created')::int>=5,'criadas: '||d::text);
 SELECT * INTO m FROM pg_temp.msgs(f.t_soon);
 PERFORM pg_temp.check_true(m.kind='lembrete' AND m.status='pendente' AND m.recipient='cliente.local@example.invalid'
  AND m.subject LIKE '%R$ 1.000,00%' AND m.body LIKE '%00.000.000/0001-00%' AND m.body LIKE '%LOCAL Viagem Cobrança%','lembrete: '||row_to_json(m)::text);
 SELECT * INTO m FROM pg_temp.msgs(f.t_late);
 PERFORM pg_temp.check_true(m.kind='atraso' AND m.body LIKE '%R$ 250,50%' AND m.body LIKE '%(1 dia(s) atrás)%','atraso: '||row_to_json(m)::text);
 PERFORM pg_temp.check_true(NOT EXISTS(SELECT 1 FROM pg_temp.msgs(f.t_far)),'5 dias antes não gera lembrete');
 SELECT * INTO m FROM pg_temp.msgs(f.t_nomail);
 PERFORM pg_temp.check_true(m.status='ignorado' AND m.reason='Cliente sem e-mail no cadastro.','sem e-mail: '||row_to_json(m)::text);
 SELECT * INTO m FROM pg_temp.msgs(f.t_paid) WHERE kind='recibo';
 PERFORM pg_temp.check_true(m.body LIKE '%Falta pagar: %' AND m.body NOT LIKE '%{falta_pagar}%','recibo diz o que falta (decisão #67): '||m.body);
 PERFORM pg_temp.check_true(m.status='pendente' AND m.subject LIKE '%R$ 500,00%','recibo: '||row_to_json(m)::text);
 PERFORM pg_temp.check_true(NOT EXISTS(SELECT 1 FROM pg_temp.msgs(f.t_paid) WHERE kind='lembrete'),'parcela paga (dia 0) não recebe lembrete');
 m:=pg_temp.msg('resumo:'||pg_temp.today());
 PERFORM pg_temp.check_true(m.recipient LIKE '%equipe@example.invalid%' AND m.body LIKE '%[VENCIDA] A pagar · LOCAL Fornecedor · LOCAL Fornecedor atrasado · R$ 80,00%'
  AND m.body LIKE '%A receber · LOCAL Cliente Cobrança · LOCAL Parcela 2/2%','resumo: '||m.body);
 d:=pg_temp.ok(public.finance_command_v1('billing.run','{}','local-bill-09'),'rodar de novo');
 PERFORM pg_temp.check_true((d->>'created')::int=0,'repetir não duplica: '||d::text);
END $$;

-- 3. Reserva e marcação: pendentes saem uma vez; falha volta para nova tentativa; estado inválido recusado.
DO $$ DECLARE f record; d jsonb; ids uuid[]; v_soon uuid; v_late uuid; BEGIN SELECT * INTO f FROM tx_fixture;
 d:=pg_temp.ok(public.finance_command_v1('billing.claim','{"limit":100}','local-bill-10'),'reservar');
 SELECT array_agg((x->>'id')::uuid) INTO ids FROM jsonb_array_elements(d->'messages') x;
 SELECT id INTO v_soon FROM pg_temp.msgs(f.t_soon); SELECT id INTO v_late FROM pg_temp.msgs(f.t_late);
 PERFORM pg_temp.check_true(v_soon=ANY(ids) AND v_late=ANY(ids) AND d->>'from_email'='financeiro@example.invalid','reserva: '||d::text);
 PERFORM pg_temp.check_true(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(d->'messages') x WHERE (x->>'id')::uuid=(SELECT id FROM pg_temp.msgs(f.t_nomail))),'ignorado não sai');
 d:=pg_temp.ok(public.finance_command_v1('billing.claim','{"limit":100}','local-bill-11'),'reservar de novo');
 PERFORM pg_temp.check_true(jsonb_array_length(d->'messages')=0,'nada pendente');
 PERFORM pg_temp.err(public.finance_command_v1('billing.mark',jsonb_build_object('results',jsonb_build_array(jsonb_build_object('id',v_soon,'status','pendente'))),'local-bill-12'),
  'INVALID_REQUEST','estado inválido');
 PERFORM pg_temp.ok(public.finance_command_v1('billing.mark',jsonb_build_object('results',jsonb_build_array(
  jsonb_build_object('id',v_soon,'status','simulado'),jsonb_build_object('id',v_late,'status','falhou','error','Provedor respondeu 500'))),'local-bill-13'),'marcar');
 PERFORM pg_temp.check_true((SELECT status FROM pg_temp.msgs(f.t_soon))='simulado' AND (SELECT sent_at FROM pg_temp.msgs(f.t_soon)) IS NOT NULL,'simulado');
 PERFORM pg_temp.check_true((SELECT reason FROM pg_temp.msgs(f.t_late))='Provedor respondeu 500','falha registrada');
 d:=pg_temp.ok(public.finance_command_v1('billing.claim','{"limit":100}','local-bill-14'),'nova tentativa');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(d->'messages') x WHERE (x->>'id')::uuid=v_late),'falha volta à fila');
 d:=pg_temp.q('billing.messages',jsonb_build_object('kind','lembrete'));
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(d->'rows') x WHERE (x->>'id')::uuid=v_soon AND x->>'transaction_description'='LOCAL Parcela 2/2')
  AND d#>>'{settings,pix_key}'='00.000.000/0001-00','registro: '||(d->'settings')::text);
END $$;

-- 4. Perfis e entradas protegidas.
DO $$ DECLARE f record; r jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.ok(public.finance_command_v1('billing.run','{}','local-bill-15'),'Financeiro processa');
 PERFORM pg_temp.as_user(f.acc_id);
 PERFORM pg_temp.qerr('billing.messages','{}','Contabilidade não vê o registro');
 PERFORM pg_temp.cerr('billing.run','{}','local-bill-16','Contabilidade não processa');
 PERFORM pg_temp.as_user(f.admin_id);
 BEGIN
  r:=public.finance_billing_cron_v1('claim','{}');
  RAISE EXCEPTION 'ASSERT: entrada da rotina aberta a usuário logado';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 -- Rotina diária: custos fixos + mensagens, sem duplicar; sem segredo no Vault não chama a finance-api.
 r:=pg_temp.routine();
 PERFORM pg_temp.check_true((r#>>'{billing,created}')::int=0 AND r->'dispatch_request'='null'::jsonb,'rotina: '||r::text);
END $$;

-- 5. Com os segredos no Vault, a rotina chama /billing/send com o segredo e, para passar pelo
--    verify_jwt do gateway, com a chave anon em Authorization e apikey.
RESET ROLE;
DO $$ DECLARE r jsonb; h jsonb; u text; BEGIN
 PERFORM vault.create_secret('http://127.0.0.1:9/functions/v1/finance-api/','finance_api_url');
 PERFORM vault.create_secret('cron-local','finance_cron_secret');
 PERFORM vault.create_secret('anon-local','finance_api_anon_key');
 r:=pg_temp.routine();
 PERFORM pg_temp.check_true(r->>'dispatch_request' IS NOT NULL,'rotina com Vault chama a API: '||r::text);
 SELECT q.url, q.headers INTO u, h FROM net.http_request_queue q WHERE q.id=(r->>'dispatch_request')::bigint;
 PERFORM pg_temp.check_true(u='http://127.0.0.1:9/functions/v1/finance-api/billing/send','url: '||coalesce(u,'-'));
 PERFORM pg_temp.check_true(h->>'x-finance-cron-secret'='cron-local' AND h->>'Authorization'='Bearer anon-local'
  AND h->>'apikey'='anon-local','cabeçalhos: '||coalesce(h::text,'-'));
END $$;

ROLLBACK;
