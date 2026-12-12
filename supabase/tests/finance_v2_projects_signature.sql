-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 3.1 (decisão #13): projeto e geração do financeiro na assinatura do contrato (§5.1/5.3).
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE TEMP TABLE ps_fixture (admin_id uuid, prospect_id uuid, supplier_id uuid, seller_id uuid, product_id uuid, pid uuid, project_id uuid, today date);
INSERT INTO ps_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),NULL,NULL,(now() AT TIME ZONE 'America/Sao_Paulo')::date;
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM ps_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM ps_fixture;
INSERT INTO public.prospects(id,name,segment) SELECT prospect_id,'LOCAL Cliente','b2b' FROM ps_fixture;
INSERT INTO public.suppliers(id,name) SELECT supplier_id,'LOCAL Parque' FROM ps_fixture;
INSERT INTO public.sellers(id,name) SELECT seller_id,'LOCAL Vendedor' FROM ps_fixture;
INSERT INTO public.products(id,name,type,unit_price,cost_price) SELECT product_id,'LOCAL Cachoeira','waterfall',150,100 FROM ps_fixture;
GRANT SELECT,UPDATE ON ps_fixture TO authenticated;
-- Só para as conferências deste teste (rollback); a checagem final retira.
GRANT SELECT ON public.finance_projects, public.finance_pendencies TO authenticated;
CREATE POLICY local_test_read ON public.finance_projects FOR SELECT TO authenticated USING (true);
CREATE POLICY local_test_read ON public.finance_pendencies FOR SELECT TO authenticated USING (true);

-- Condições inválidas são recusadas.
DO $$ BEGIN
 BEGIN PERFORM finance_private.validate_conditions('[{"percent":90,"base":"signature"}]'); RAISE EXCEPTION 'ASSERT: soma 90%% aceita';
 EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
 BEGIN PERFORM finance_private.validate_conditions('[{"percent":100,"base":"amanha"}]'); RAISE EXCEPTION 'ASSERT: base inválida aceita';
 EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
 PERFORM finance_private.validate_conditions(NULL);
 PERFORM pg_temp.check_true(finance_private.client_due_rule('3_months_before')=jsonb_build_object('base','trip_start','offset_months',-3),'regra do editor: 3 meses antes');
 PERFORM pg_temp.check_true(finance_private.rule_due('{"base":"trip_start","offset_months":-3}','2026-12-03','2027-03-10','2027-03-12',NULL)='2026-12-10','3 meses antes');
 PERFORM pg_temp.check_true(finance_private.rule_due('{"base":"service_day","offset_days":-1}',NULL,'2027-03-10','2027-03-12','2027-03-11')='2027-03-10','1 dia antes do passeio');
 PERFORM pg_temp.check_true(finance_private.rule_due('{"base":null}','2026-12-03','2027-03-10','2027-03-12',NULL) IS NULL,'caso a caso sem data');
END $$;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM ps_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM ps_fixture),true);
-- Conta do Lanche como no cadastro inicial (decisão #25: salvar só a condição tem de mantê-la).
UPDATE public.finance_category_accounts SET account_id=(SELECT id FROM public.chart_of_accounts WHERE code='3.01.005') WHERE key='lanche';
SET LOCAL ROLE authenticated;

-- Proposta B2B, 2 pessoas, 3 dias (10–12/03/2027), sem imposto, comissão do vendedor 10%.
-- Dia 1: cachoeira 2 × 150 (custo 100, fornecedor). Dia 2: lanche avulso 80 (custo 50, sem fornecedor).
-- Serviço ATMOS 100 × 2 × 3 = 600. Total 980; custos 250; lucro antes da comissão 730; comissão 73.
DO $$ DECLARE f record;r jsonb;BEGIN SELECT * INTO f FROM ps_fixture;
 r:=public.finance_command_v1('proposal.save',jsonb_build_object(
  'proposal',jsonb_build_object('title','LOCAL Etapa 3','segment','b2b','prospect_id',f.prospect_id,'seller_id',f.seller_id,'num_people',2,'num_days',3,
   'start_date','2027-03-10','end_date','2027-03-12','language','pt','tax_percent',0,
   'atmos_service',jsonb_build_object('price_per_person_day',100,'seller_commission_percent',10,'internal_costs','[]'::jsonb)),
  'items',jsonb_build_array(
   jsonb_build_object('day_number',1,'day_label','Dia 1','category','Cachoeira/Ingressos','item_name','LOCAL Cachoeira','catalog_item_id',f.product_id,
    'supplier_id',f.supplier_id,'item_index',0,'quantity',2,'value',150,'cost_price',100,'commission_percent',0),
   jsonb_build_object('day_number',2,'day_label','Dia 2','category','Serviços','item_name','LOCAL Lanche','item_index',0,'quantity',1,'value',80,'cost_price',50,'commission_percent',0)),
  'costs','[]'::jsonb,'days','[]'::jsonb,'accommodations','[]'::jsonb),'local-ps-create');
 PERFORM pg_temp.check_true(NOT r ? 'error','save: '||r::text);
 UPDATE ps_fixture SET pid=(r#>>'{data,id}')::uuid;
END $$;

DO $$ DECLARE f record;d jsonb;c jsonb;o jsonb;BEGIN SELECT * INTO f FROM ps_fixture;
 PERFORM pg_temp.check_true((SELECT total FROM public.proposals WHERE id=f.pid)=980,'total 980');
 d:=public.finance_query_v1('proposal.financial_draft',jsonb_build_object('proposal_id',f.pid))->'data';
 PERFORM pg_temp.check_true(d->'pending_items' @> '[{"code":"SUPPLIER_REQUIRED"}]' AND NOT d->'pending_items' @> '[{"code":"TOTAL_REVIEW_REQUIRED"}]','origens v2 sem revisão de total: '||(d->'pending_items')::text);
 -- Sem assinatura: parcela "na assinatura" fica sem data; as demais seguem o padrão B2B (§5.3).
 SELECT value INTO c FROM jsonb_array_elements(d->'conditions') WHERE value->>'origin'='customer_principal';
 PERFORM pg_temp.check_true(jsonb_array_length(c->'installments')=3 AND c#>>'{installments,0,amount}'='98.00' AND c#>>'{installments,1,amount}'='392.00'
  AND c#>>'{installments,2,amount}'='490.00' AND c#>'{installments,0,due_date}'='null' AND c#>>'{installments,1,due_date}'='2026-12-10'
  AND c#>>'{installments,2,due_date}'='2027-03-03','padrão B2B 10/40/50: '||c::text);
 SELECT value INTO o FROM jsonb_array_elements(d->'origins') WHERE value->>'origin_type'='seller_commission';
 PERFORM pg_temp.check_true(o->>'amount'='73.00' AND (o->>'estimate')::boolean,'comissão do vendedor sobre o lucro antes da comissão: '||o::text);
 -- Antes da assinatura nada vai para o financeiro.
 c:=public.finance_command_v1('plan.preview',jsonb_build_object('proposal_id',f.pid,'expected_version',d->'proposal_version','conditions',d->'conditions'),'local-ps-prev-0');
 c:=public.finance_command_v1('plan.confirm',jsonb_build_object('preview_id',c#>>'{data,preview_id}','plan_hash',c#>>'{data,plan_hash}','expected_version',d->'proposal_version'),'local-ps-conf-0');
 PERFORM pg_temp.check_true(c#>>'{error,code}'='INVALID_TRANSITION','sem contrato assinado não confirma: '||c::text);
 PERFORM pg_temp.check_true(NOT EXISTS(SELECT 1 FROM public.financial_transactions WHERE proposal_id=f.pid),'nenhuma conta antes da assinatura');
END $$;

RESET ROLE;
UPDATE public.proposals SET contract_status='signed' WHERE id=(SELECT pid FROM ps_fixture);
SET LOCAL ROLE authenticated;

DO $$ DECLARE f record;d jsonb;c jsonb;p jsonb;r jsonb;v_acc uuid;BEGIN SELECT * INTO f FROM ps_fixture;
 PERFORM pg_temp.check_true((SELECT contract_signed_on FROM public.proposals WHERE id=f.pid)=f.today,'data da assinatura gravada');
 r:=public.finance_query_v1('signed.contracts','{}')->'data';
 PERFORM pg_temp.check_true(r->'rows' @> jsonb_build_array(jsonb_build_object('proposal_id',f.pid)),'contrato assinado a lançar: '||r::text);
 d:=public.finance_query_v1('proposal.financial_draft',jsonb_build_object('proposal_id',f.pid))->'data';
 PERFORM pg_temp.check_true(d#>>'{project,name}'='LOCAL Etapa 3 · LOCAL Cliente' AND d#>'{project,id}'='null','nome do projeto sugerido: '||(d->'project')::text);
 SELECT value INTO c FROM jsonb_array_elements(d->'conditions') WHERE value->>'origin'='customer_principal';
 PERFORM pg_temp.check_true(c#>>'{installments,0,due_date}'=f.today::text,'na assinatura = data da assinatura: '||c::text);
 SELECT value INTO c FROM jsonb_array_elements(d->'conditions') c0(value) WHERE value->>'origin' LIKE 'service_cost:%'
  AND (SELECT value->>'category_key' FROM jsonb_array_elements(d->'origins') WHERE value->>'key'=c0.value->>'origin')='cachoeiras';
 PERFORM pg_temp.check_true(c#>>'{installments,0,due_date}'='2027-03-09' AND c#>>'{installments,0,amount}'='200.00','cachoeira 100%% 1 dia antes do passeio: '||c::text);
 SELECT value INTO c FROM jsonb_array_elements(d->'conditions') WHERE value->>'origin'='seller_commission';
 PERFORM pg_temp.check_true(c#>>'{installments,0,due_date}'='2027-03-12','comissão do vendedor vence no fim: '||c::text);

 p:=public.finance_command_v1('plan.preview',jsonb_build_object('proposal_id',f.pid,'expected_version',d->'proposal_version','conditions',d->'conditions'),'local-ps-prev-1');
 PERFORM pg_temp.check_true(NOT p ? 'error' AND (p#>>'{data,ready}')::boolean,'pendência de cadastro/vencimento não bloqueia: '||p::text);
 PERFORM pg_temp.check_true(p#>'{data,pending_items}' @> '[{"code":"DUE_DATE_REQUIRED","amount":"50.00"}]','lanche sem data vira pendência: '||(p#>'{data,pending_items}')::text);
 PERFORM pg_temp.check_true(jsonb_array_length(p#>'{data,lines}')=5,'3 parcelas do cliente + cachoeira + comissão (lanche sem data fica fora): '||jsonb_array_length(p#>'{data,lines}'));
 r:=public.finance_command_v1('plan.confirm',jsonb_build_object('preview_id',p#>>'{data,preview_id}','plan_hash',p#>>'{data,plan_hash}','expected_version',d->'proposal_version'),'local-ps-conf-1');
 PERFORM pg_temp.check_true(NOT r ? 'error','confirmação: '||r::text);
 UPDATE ps_fixture SET project_id=(SELECT id FROM public.finance_projects WHERE proposal_id=f.pid);
 SELECT * INTO f FROM ps_fixture;
 PERFORM pg_temp.check_true(f.project_id IS NOT NULL AND (SELECT kind FROM public.finance_projects WHERE id=f.project_id)='proposal','projeto criado na confirmação');
 PERFORM pg_temp.check_true((SELECT count(*) FROM public.financial_transactions WHERE proposal_id=f.pid AND project_id=f.project_id)=5,'contas ligadas ao projeto');
 SELECT account_id INTO v_acc FROM public.finance_category_accounts WHERE key='cachoeiras';
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.financial_transactions WHERE proposal_id=f.pid AND origin_type='service_cost' AND account_id=v_acc AND due_date='2027-03-09' AND supplier_id=f.supplier_id),'cachoeira com conta padrão da categoria');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.financial_transactions WHERE proposal_id=f.pid AND type='commission_out' AND amount=73 AND seller_id=f.seller_id),'comissão do vendedor prevista');
 PERFORM pg_temp.check_true((SELECT count(*) FROM public.finance_pendencies WHERE proposal_id=f.pid AND automatic AND project_id=f.project_id)=2
  AND EXISTS(SELECT 1 FROM public.finance_pendencies WHERE proposal_id=f.pid AND code='DUE_DATE_REQUIRED' AND kind='conta_pagar' AND amount=50),
  'pendências automáticas: '||(SELECT jsonb_agg(item) FROM public.finance_pendencies WHERE proposal_id=f.pid)::text);

 -- Repetir com o vencimento do lanche definido: só a conta nova nasce; nada duplica.
 d:=jsonb_set(d,'{conditions}',(SELECT jsonb_agg(CASE WHEN x->'installments'->0->>'due_date' IS NULL AND x->>'origin' LIKE 'service_cost:%'
  THEN jsonb_set(x,'{installments,0,due_date}','"2027-03-11"') ELSE x END) FROM jsonb_array_elements(d->'conditions') x));
 p:=public.finance_command_v1('plan.preview',jsonb_build_object('proposal_id',f.pid,'expected_version',d->'proposal_version','conditions',d->'conditions'),'local-ps-prev-2');
 r:=public.finance_command_v1('plan.confirm',jsonb_build_object('preview_id',p#>>'{data,preview_id}','plan_hash',p#>>'{data,plan_hash}','expected_version',d->'proposal_version'),'local-ps-conf-2');
 PERFORM pg_temp.check_true(NOT r ? 'error','segunda confirmação: '||r::text);
 PERFORM pg_temp.check_true((SELECT count(*) FROM public.financial_transactions WHERE proposal_id=f.pid)=6
  AND EXISTS(SELECT 1 FROM public.financial_transactions WHERE proposal_id=f.pid AND due_date='2027-03-11' AND counterparty_label='A verificar' AND project_id=f.project_id),
  'conta do lanche nasce com fornecedor a verificar');
 PERFORM pg_temp.check_true((SELECT count(*) FROM public.finance_pendencies WHERE proposal_id=f.pid)=2,'pendências não duplicam');
 -- Etapa 3.2: a pendência de vencimento fecha sozinha quando a conta passa a existir; a de fornecedor aponta para a conta.
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.finance_pendencies d JOIN public.financial_transactions t ON t.id=d.transaction_id
   WHERE d.proposal_id=f.pid AND d.code='DUE_DATE_REQUIRED' AND d.situation='resolvido' AND d.resolved_at IS NOT NULL AND t.due_date='2027-03-11'),
  'vencimento definido resolve a pendência: '||(SELECT jsonb_agg(jsonb_build_object('code',code,'situation',situation,'tx',transaction_id)) FROM public.finance_pendencies WHERE proposal_id=f.pid)::text);
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.finance_pendencies d JOIN public.financial_transactions t ON t.id=d.transaction_id
   WHERE d.proposal_id=f.pid AND d.code='SUPPLIER_REQUIRED' AND d.situation='pendente' AND t.due_date='2027-03-11'),'pendência de fornecedor ligada à conta nova');
 -- Decisão #32: ligar o fornecedor à conta fecha a pendência "Fornecedor a verificar".
 SELECT jsonb_build_object('id',t.id,'v',t.finance_version) INTO r FROM public.finance_pendencies d JOIN public.financial_transactions t ON t.id=d.transaction_id
   WHERE d.proposal_id=f.pid AND d.code='SUPPLIER_REQUIRED' AND d.situation='pendente' LIMIT 1;
 r:=public.finance_command_v1('transaction.supplier',jsonb_build_object('transaction_id',r->>'id','expected_version',(r->>'v')::bigint,
   'supplier_id',(SELECT id FROM public.suppliers ORDER BY created_at LIMIT 1)),'local-ps-supplier-1');
 PERFORM pg_temp.check_true((r#>>'{data,pendencies_resolved}')::int=1 AND NOT EXISTS(SELECT 1 FROM public.finance_pendencies WHERE proposal_id=f.pid AND code='SUPPLIER_REQUIRED' AND situation='pendente'),
  'ligar fornecedor fecha a pendência: '||r::text);
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.financial_transactions WHERE id=(r#>>'{data,transaction_id}')::uuid AND supplier_id IS NOT NULL AND counterparty_label IS NOT NULL),'conta ganha o fornecedor');
 r:=public.finance_command_v1('transaction.supplier',jsonb_build_object('transaction_id',(SELECT id FROM public.financial_transactions WHERE proposal_id=f.pid AND type='receivable' LIMIT 1),
   'expected_version',(SELECT finance_version FROM public.financial_transactions WHERE proposal_id=f.pid AND type='receivable' LIMIT 1),'supplier_id',(SELECT id FROM public.suppliers LIMIT 1)),'local-ps-supplier-2');
 PERFORM pg_temp.check_true(r->'data' IS NULL AND r::text LIKE '%INVALID_REQUEST%','fornecedor só em conta a pagar: '||r::text);
 r:=public.finance_query_v1('signed.contracts','{}')->'data';
 PERFORM pg_temp.check_true(NOT r->'rows' @> jsonb_build_array(jsonb_build_object('proposal_id',f.pid)),'lançado sai da lista');
 r:=public.finance_query_v1('project.detail',jsonb_build_object('project_id',f.project_id))->'data';
 PERFORM pg_temp.check_true(jsonb_array_length(r->'titles')=6 AND jsonb_array_length(r->'pendencies')=2 AND r->>'receivable'='980.00' AND r->>'payable'='323.00','detalhe do projeto: '||r::text);
END $$;

-- Projeto manual e lançamento novo no projeto.
DO $$ DECLARE f record;r jsonb;v_proj jsonb;BEGIN SELECT * INTO f FROM ps_fixture;
 v_proj:=public.finance_command_v1('project.save','{"name":"LOCAL Pré-produção","start_date":"2027-01-10"}','local-ps-proj-1')->'data';
 PERFORM pg_temp.check_true(v_proj->>'kind'='manual' AND v_proj->>'status'='open','projeto manual: '||v_proj::text);
 r:=public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL visita técnica','amount','120.00','due_date','2027-01-15',
  'counterparty_label','LOCAL Pousada','project_id',v_proj->>'id'),'local-ps-tx-1');
 PERFORM pg_temp.check_true(NOT r ? 'error' AND EXISTS(SELECT 1 FROM public.financial_transactions WHERE id=(r#>>'{data,id}')::uuid AND project_id=(v_proj->>'id')::uuid AND finance_scope='operation'),'lançamento no projeto manual: '||r::text);
 r:=public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL extra','amount','300.00','due_date','2027-03-12',
  'prospect_id',f.prospect_id,'project_id',f.project_id),'local-ps-tx-2');
 PERFORM pg_temp.check_true(NOT r ? 'error' AND EXISTS(SELECT 1 FROM public.financial_transactions WHERE id=(r#>>'{data,id}')::uuid AND proposal_id=f.pid AND project_id=f.project_id),'extra no projeto da proposta: '||r::text);
 r:=public.finance_command_v1('project.save',jsonb_build_object('id',f.project_id,'expected_version',(SELECT finance_version FROM public.finance_projects WHERE id=f.project_id),'start_date','2027-01-01'),'local-ps-proj-2');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','datas do projeto da proposta vêm da proposta: '||r::text);
 r:=public.finance_command_v1('project.save',jsonb_build_object('id',v_proj->>'id','expected_version',(v_proj->>'version')::bigint,'status','closed'),'local-ps-proj-3');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_TRANSITION','fechamento fica para a Etapa 7: '||r::text);
 r:=public.finance_query_v1('projects','{"status":"open"}')->'data';
 PERFORM pg_temp.check_true(r->'rows' @> jsonb_build_array(jsonb_build_object('id',f.project_id),jsonb_build_object('id',v_proj->>'id')),'lista de projetos');
 r:=public.finance_command_v1('category_account.save',jsonb_build_object('id',(SELECT id FROM public.finance_category_accounts WHERE key='lanche'),
  'expected_version',(SELECT finance_version FROM public.finance_category_accounts WHERE key='lanche'),'payment_conditions','[{"percent":90,"base":"signature"}]'::jsonb),'local-ps-cat-1');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','condição que não soma 100%% recusada');
 r:=public.finance_command_v1('category_account.save',jsonb_build_object('id',(SELECT id FROM public.finance_category_accounts WHERE key='lanche'),
  'expected_version',(SELECT finance_version FROM public.finance_category_accounts WHERE key='lanche'),'payment_conditions','[{"percent":100,"base":"service_day","label":"No dia"}]'::jsonb),'local-ps-cat-2');
 PERFORM pg_temp.check_true(r#>'{data,payment_conditions}'='[{"percent":100,"base":"service_day","label":"No dia"}]','condição gravada: '||r::text);
 -- Decisão #25 (3): salvar só a condição não apaga a conta do plano da categoria.
 PERFORM pg_temp.check_true((r#>>'{data,account_id}')::uuid IS NOT DISTINCT FROM (SELECT id FROM public.chart_of_accounts WHERE code='3.01.005'),'conta da categoria mantida: '||r::text);
END $$;

-- Não-admin não lê projetos nem pendências diretamente.
RESET ROLE;
DROP POLICY local_test_read ON public.finance_projects;
DROP POLICY local_test_read ON public.finance_pendencies;
REVOKE SELECT ON public.finance_projects, public.finance_pendencies FROM authenticated;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM 1 FROM public.finance_projects; RAISE EXCEPTION 'ASSERT: leitura direta de projetos';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM 1 FROM public.finance_pendencies; RAISE EXCEPTION 'ASSERT: leitura direta de pendências';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
