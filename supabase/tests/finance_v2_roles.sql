-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 8.1 (decisão #18): perfis Financeiro, Contabilidade e Comercial, gestão pelo sócio e histórico de alterações.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.err(r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF r#>>'{error,code}' IS DISTINCT FROM code THEN RAISE EXCEPTION 'ASSERT: % esperava % → %',label,code,r; END IF; END $$;
CREATE FUNCTION pg_temp.qerr(a text,p jsonb,st text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM public.finance_query_v1(a,p); RAISE EXCEPTION 'ASSERT: % esperava erro %',label,st;
EXCEPTION WHEN OTHERS THEN IF SQLSTATE<>st OR SQLERRM LIKE 'ASSERT:%' THEN RAISE EXCEPTION 'ASSERT: % esperava % → % %',label,st,SQLSTATE,SQLERRM; END IF; END $$;
CREATE FUNCTION pg_temp.cerr(a text,p jsonb,k text,label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN r:=public.finance_command_v1(a,p,k);
 IF r#>>'{error,code}'='MODULE_FORBIDDEN' THEN RETURN; END IF;
 RAISE EXCEPTION 'ASSERT: % esperava MODULE_FORBIDDEN → %',label,r;
EXCEPTION WHEN insufficient_privilege THEN RETURN; END $$;
CREATE FUNCTION pg_temp.q(a text,p jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.finance_query_v1(a,p)->'data' $$;
CREATE FUNCTION pg_temp.tver(i uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.financial_transactions WHERE id=i $$;
CREATE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.sub',u::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true); $$;

CREATE TEMP TABLE ro_fixture (admin_id uuid, fin_id uuid, acc_id uuid, com_id uuid, bank_id uuid, prospect_id uuid,
 seller_id uuid, other_seller uuid, prop_mine uuid, prop_other uuid, proj_mine uuid, proj_other uuid, tx uuid);
INSERT INTO ro_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
 gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),NULL;
INSERT INTO auth.users(id,email) SELECT u,u::text||'@example.invalid' FROM ro_fixture,unnest(ARRAY[admin_id,fin_id,acc_id,com_id]) u;
INSERT INTO public.user_roles(user_id,role) SELECT u,'admin'::app_role FROM ro_fixture,unnest(ARRAY[admin_id,fin_id,acc_id,com_id]) u;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT fin_id,ARRAY['financeiro'] FROM ro_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT acc_id,ARRAY['financeiro'] FROM ro_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT com_id,ARRAY['financeiro'] FROM ro_fixture;
INSERT INTO public.bank_accounts(id,name,bank,initial_balance,initial_balance_date) SELECT bank_id,'LOCAL Banco','Nubank',0,'2026-09-01' FROM ro_fixture;
INSERT INTO public.prospects(id,name,segment) SELECT prospect_id,'LOCAL Cliente','b2b' FROM ro_fixture;
INSERT INTO public.sellers(id,name) SELECT seller_id,'LOCAL Vendedora' FROM ro_fixture;
INSERT INTO public.sellers(id,name) SELECT other_seller,'LOCAL Outro' FROM ro_fixture;
INSERT INTO public.proposals(id,title,segment,prospect_id,seller_id,num_people,status)
 SELECT prop_mine,'LOCAL Minha','b2b',prospect_id,seller_id,4,'approved' FROM ro_fixture;
INSERT INTO public.proposals(id,title,segment,prospect_id,seller_id,num_people,status)
 SELECT prop_other,'LOCAL Outra','b2b',prospect_id,other_seller,4,'approved' FROM ro_fixture;
INSERT INTO public.finance_projects(id,name,kind,proposal_id,prospect_id,segment,status)
 SELECT proj_mine,'LOCAL Minha · Cliente','proposal',prop_mine,prospect_id,'b2b','open' FROM ro_fixture;
INSERT INTO public.finance_projects(id,name,kind,proposal_id,prospect_id,segment,status)
 SELECT proj_other,'LOCAL Outra · Cliente','proposal',prop_other,prospect_id,'b2b','open' FROM ro_fixture;
GRANT SELECT,UPDATE ON ro_fixture TO authenticated;
SET LOCAL ROLE authenticated;

-- 1. Perfil padrão: quem tem o módulo financeiro é Financeiro; sócio é Administrador.
DO $$ DECLARE f record; BEGIN SELECT * INTO f FROM ro_fixture;
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.check_true(pg_temp.q('me.role','{}')->>'role'='financeiro','módulo financeiro = Financeiro');
 PERFORM pg_temp.as_user(f.admin_id);
 PERFORM pg_temp.check_true(pg_temp.q('me.role','{}')->>'role'='admin','sócio = admin');
END $$;

-- 2. Só sócio gerencia perfis; regras de módulos.
DO $$ DECLARE f record; r jsonb; d jsonb; BEGIN SELECT * INTO f FROM ro_fixture;
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.cerr('team.role.save',jsonb_build_object('user_id',f.acc_id,'finance_role','contabilidade'),'ro-team-1','financeiro não gerencia perfis');
 PERFORM pg_temp.qerr('team.roles','{}','42501','financeiro não lista perfis');
 PERFORM pg_temp.qerr('audit.events','{}','42501','financeiro não vê histórico geral');
 PERFORM pg_temp.as_user(f.admin_id);
 d:=pg_temp.ok(public.finance_command_v1('team.role.save',jsonb_build_object('user_id',f.acc_id,'finance_role','contabilidade'),'ro-team-2'),'contabilidade');
 PERFORM pg_temp.check_true(d->>'effective_role'='contabilidade','perfil contabilidade gravado');
 PERFORM pg_temp.err(public.finance_command_v1('team.role.save',jsonb_build_object('user_id',f.com_id,'finance_role','comercial','seller_id',f.seller_id),'ro-team-3'),'DECISION_REQUIRED','sem outro módulo ficaria acesso total');
 PERFORM pg_temp.err(public.finance_command_v1('team.role.save',jsonb_build_object('user_id',f.admin_id,'finance_role','financeiro'),'ro-team-4'),'INVALID_REQUEST','sócio não ganha perfil');
 RESET ROLE; UPDATE public.admin_permissions SET allowed_modules=ARRAY['financeiro','b2b'] WHERE user_id=f.com_id; SET LOCAL ROLE authenticated;
 PERFORM pg_temp.as_user(f.admin_id);
 PERFORM pg_temp.err(public.finance_command_v1('team.role.save',jsonb_build_object('user_id',f.com_id,'finance_role','comercial'),'ro-team-5'),'INVALID_REQUEST','comercial exige vendedor');
 d:=pg_temp.ok(public.finance_command_v1('team.role.save',jsonb_build_object('user_id',f.com_id,'finance_role','comercial','seller_id',f.seller_id),'ro-team-6'),'comercial');
 PERFORM pg_temp.check_true(d->>'effective_role'='comercial' AND NOT (d->'allowed_modules') ? 'financeiro','comercial perde o módulo financeiro');
 r:=pg_temp.q('team.roles','{}');
 PERFORM pg_temp.check_true((SELECT x->>'effective_role' FROM jsonb_array_elements(r->'rows') x WHERE x->>'user_id'=f.acc_id::text)='contabilidade','lista de perfis');
 PERFORM pg_temp.check_true((SELECT (x->>'is_partner')::boolean FROM jsonb_array_elements(r->'rows') x WHERE x->>'user_id'=f.admin_id::text),'sócio marcado');
END $$;

-- 3. Financeiro lança; não edita plano de contas.
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM ro_fixture;
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.cerr('chart.save',jsonb_build_object('code','RO.1','name','Teste','nature','expense'),'ro-fin-1','financeiro não edita plano');
 d:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('project_id',f.proj_mine,'type','payable','description','LOCAL Guia',
  'amount','300.00','due_date','2026-12-20','competence_date','2026-12-01','counterparty_label','LOCAL Guia'),'ro-fin-2'),'financeiro lança');
 UPDATE ro_fixture SET tx=(d->>'id')::uuid;
END $$;

-- 4. Histórico: criação, mudança (antes/depois) e baixa, com quem e ação.
DO $$ DECLARE f record; h jsonb; c jsonb; a jsonb; BEGIN SELECT * INTO f FROM ro_fixture;
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.ok(public.finance_command_v1('transaction.patch',jsonb_build_object('transaction_id',f.tx,'expected_version',pg_temp.tver(f.tx),'invoice_number','NF-77'),'ro-fin-3'),'patch');
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',f.tx,'expected_version',pg_temp.tver(f.tx),'amount','300.00',
  'effective_date','2026-12-04','bank_account_id',f.bank_id,'payment_method','Pix'),'ro-fin-4'),'baixa');
 h:=pg_temp.q('transaction.history',jsonb_build_object('transaction_id',f.tx));
 c:=(SELECT x FROM jsonb_array_elements(h->'changes') x WHERE x->>'action'='transaction.patch' AND x->>'table'='financial_transactions');
 PERFORM pg_temp.check_true(c->'after'->>'invoice_number'='NF-77' AND c->'before' ? 'invoice_number' AND c->>'actor_id'=f.fin_id::text,'patch com antes/depois e quem');
 PERFORM pg_temp.check_true(NOT (c->'after') ? 'updated_at' AND NOT (c->'after') ? 'finance_version','sem campos técnicos');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(h->'changes') x WHERE x->>'action'='transaction.create' AND x->>'op'='insert' AND x->'after'->>'description'='LOCAL Guia'),'criação no histórico');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(h->'changes') x WHERE x->>'table'='finance_settlements' AND x->'after'->>'amount' IN ('300','300.00')),'baixa no histórico');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(h->'changes') x WHERE x->>'table'='finance_settlements'
  AND x->'names'->>(f.bank_id::text)=(SELECT name FROM public.bank_accounts WHERE id=f.bank_id)),'histórico traz o nome da conta bancária');
 PERFORM pg_temp.as_user(f.admin_id);
 a:=pg_temp.q('audit.events',jsonb_build_object('actor_id',f.fin_id,'action','transaction.patch'));
 PERFORM pg_temp.check_true(jsonb_array_length(a->'rows')=1 AND jsonb_array_length(a->'rows'->0->'changes')>=1,'histórico geral com mudanças do comando');
END $$;

-- 5. Contabilidade: só leitura e exportação; sem propostas.
DO $$ DECLARE f record; n int; BEGIN SELECT * INTO f FROM ro_fixture;
 PERFORM pg_temp.as_user(f.acc_id);
 PERFORM pg_temp.check_true(pg_temp.q('me.role','{}')->>'role'='contabilidade','me.role contabilidade');
 PERFORM pg_temp.cerr('transaction.create',jsonb_build_object('type','payable','description','LOCAL X','amount','1.00','due_date','2026-12-20','counterparty_label','X'),'ro-acc-1','contabilidade não lança');
 PERFORM pg_temp.cerr('settlement.create',jsonb_build_object('transaction_id',f.tx,'expected_version',pg_temp.tver(f.tx),'amount','1.00','effective_date','2026-12-04','bank_account_id',f.bank_id),'ro-acc-2','contabilidade não baixa');
 PERFORM pg_temp.ok(public.finance_command_v1('filter.save',jsonb_build_object('screen','contas-pagar','name','LOCAL','filters','{}'::jsonb),'ro-acc-3'),'contabilidade salva filtro');
 PERFORM pg_temp.check_true(pg_temp.q('payables.list',jsonb_build_object('tab','payable')) IS NOT NULL,'contabilidade lê contas');
 PERFORM pg_temp.check_true(jsonb_array_length(pg_temp.q('transaction.history',jsonb_build_object('transaction_id',f.tx))->'changes')>0,'contabilidade lê histórico do lançamento');
 PERFORM pg_temp.qerr('proposal.result',jsonb_build_object('proposal_id',f.prop_mine),'42501','contabilidade sem resultado de proposta');
 PERFORM pg_temp.qerr('signed.contracts','{}','42501','contabilidade sem contratos');
 SELECT count(*) INTO n FROM public.proposals WHERE id IN (f.prop_mine,f.prop_other);
 PERFORM pg_temp.check_true(n=0,'contabilidade não lê propostas');
 PERFORM pg_temp.as_user(f.fin_id);
 SELECT count(*) INTO n FROM public.proposals WHERE id IN (f.prop_mine,f.prop_other);
 PERFORM pg_temp.check_true(n=2,'financeiro continua lendo propostas');
END $$;

-- 6. Comercial: só o resultado dos próprios projetos.
DO $$ DECLARE f record; l jsonb; BEGIN SELECT * INTO f FROM ro_fixture;
 PERFORM pg_temp.as_user(f.com_id);
 l:=pg_temp.q('projects','{}');
 PERFORM pg_temp.check_true(jsonb_array_length(l->'rows')=1 AND l->'rows'->0->>'id'=f.proj_mine::text,'comercial vê só o seu projeto');
 PERFORM pg_temp.check_true(pg_temp.q('project.result',jsonb_build_object('project_id',f.proj_mine)) ? 'project','resultado do próprio projeto');
 PERFORM pg_temp.qerr('project.result',jsonb_build_object('project_id',f.proj_other),'42501','projeto de outro vendedor');
 -- Vendedor só com o B2B vê o resultado do próprio projeto B2C (verificação geral, decisão #65).
 RESET ROLE; UPDATE public.proposals SET segment='b2c' WHERE id IN (f.prop_mine,f.prop_other); SET LOCAL ROLE authenticated;
 PERFORM pg_temp.check_true(pg_temp.q('project.result',jsonb_build_object('project_id',f.proj_mine)) ? 'project','resultado do próprio projeto de outro segmento');
 PERFORM pg_temp.qerr('project.result',jsonb_build_object('project_id',f.proj_other),'42501','projeto de outro vendedor de outro segmento');
 RESET ROLE; UPDATE public.proposals SET segment='b2b' WHERE id IN (f.prop_mine,f.prop_other); SET LOCAL ROLE authenticated;
 PERFORM pg_temp.qerr('project.detail',jsonb_build_object('project_id',f.proj_mine),'42501','comercial sem detalhe de contas');
 PERFORM pg_temp.qerr('payables.list','{}','42501','comercial sem contas');
 PERFORM pg_temp.ok(public.finance_command_v1('filter.save',jsonb_build_object('screen','relatorio-projetos','name','LOCAL','filters','{}'::jsonb),'ro-com-1'),'comercial salva filtro');
 PERFORM pg_temp.cerr('project.save',jsonb_build_object('name','LOCAL X','segment','b2b'),'ro-com-2','comercial não cria projeto');
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.check_true(jsonb_array_length(pg_temp.q('projects','{}')->'rows')>=2,'financeiro vê todos');
END $$;

ROLLBACK;
