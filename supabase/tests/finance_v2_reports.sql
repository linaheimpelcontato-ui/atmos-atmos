-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 7.1 (decisão #17): DRE gerencial com os números de set/2026 da planilha, detalhe da célula, fluxo de caixa,
-- resultado do projeto (DAS rateado, comissão final), checklist, fechar com trava, reabrir só sócio, painel e filtros salvos.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.err(r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF r#>>'{error,code}' IS DISTINCT FROM code THEN RAISE EXCEPTION 'ASSERT: % esperava % → %',label,code,r; END IF; END $$;
CREATE FUNCTION pg_temp.qerr(a text,p jsonb,st text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM public.finance_query_v1(a,p); RAISE EXCEPTION 'ASSERT: % esperava erro %',label,st;
EXCEPTION WHEN OTHERS THEN IF SQLSTATE<>st THEN RAISE EXCEPTION 'ASSERT: % esperava % → % %',label,st,SQLSTATE,SQLERRM; END IF; END $$;
CREATE FUNCTION pg_temp.tver(i uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.financial_transactions WHERE id=i $$;
CREATE FUNCTION pg_temp.pver(i uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.finance_projects WHERE id=i $$;
CREATE FUNCTION pg_temp.acc(c text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.chart_of_accounts WHERE code=c $$;
CREATE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.sub',u::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true); $$;
CREATE FUNCTION pg_temp.pay(i uuid,v text,d date,bank uuid,k text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN RETURN pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',i,'expected_version',pg_temp.tver(i),'amount',v,
 'effective_date',d,'bank_account_id',bank,'payment_method','Pix'),k),k); END $$;

CREATE TEMP TABLE rp_fixture (admin_id uuid, staff_id uuid, bank_id uuid, prospect_id uuid, proposal_id uuid, project_id uuid, seller_id uuid, ids jsonb DEFAULT '{}');
INSERT INTO rp_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM rp_fixture;
INSERT INTO auth.users(id,email) SELECT staff_id,staff_id::text||'@example.invalid' FROM rp_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM rp_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT staff_id,'admin'::app_role FROM rp_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT staff_id,ARRAY['financeiro'] FROM rp_fixture;
INSERT INTO public.bank_accounts(id,name,bank,initial_balance,initial_balance_date) SELECT bank_id,'LOCAL Nubank PJ','Nubank',0,'2026-09-01' FROM rp_fixture;
INSERT INTO public.prospects(id,name,segment) SELECT prospect_id,'LOCAL Galápagos','b2b' FROM rp_fixture;
INSERT INTO public.sellers(id,name) SELECT seller_id,'LOCAL Vendedor' FROM rp_fixture;
INSERT INTO public.proposals(id,title,segment,prospect_id,seller_id,num_people,atmos_service,status)
 SELECT proposal_id,'LOCAL Galápagos','b2b',prospect_id,seller_id,20,'{"seller_commission_percent":10}','approved' FROM rp_fixture;
INSERT INTO public.finance_projects(id,name,kind,proposal_id,prospect_id,segment,start_date,end_date,status)
 SELECT project_id,'LOCAL Galápagos · Cliente','proposal',proposal_id,prospect_id,'b2b','2026-09-01','2026-10-31','open' FROM rp_fixture;
GRANT SELECT,UPDATE ON rp_fixture TO authenticated;

SELECT pg_temp.as_user((SELECT admin_id FROM rp_fixture));
SET LOCAL ROLE authenticated;

-- Set/2026 da planilha: receita 130.050,00 (projeto), custo direto 50.590,46 (projeto), despesa 3.601,90 (empresa); DAS 6% = 7.803,00.
DO $$ DECLARE f record; t jsonb; v jsonb:='{}'; BEGIN SELECT * INTO f FROM rp_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('project_id',f.project_id,'type','receivable','description','LOCAL Venda Galápagos',
  'amount','130050.00','due_date','2026-09-10','competence_date','2026-09-01','prospect_id',f.prospect_id,'account_id',pg_temp.acc('1.01.001')),'local-rp-1'),'receita');
 v:=v||jsonb_build_object('rec',t->>'id');
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('project_id',f.project_id,'type','payable','description','LOCAL Hospedagem',
  'amount','50590.46','due_date','2026-09-15','competence_date','2026-09-01','counterparty_label','LOCAL Pousada','account_id',pg_temp.acc('3.01.001')),'local-rp-2'),'custo');
 v:=v||jsonb_build_object('cost',t->>'id');
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Contador',
  'amount','3601.90','due_date','2026-09-20','competence_date','2026-09-01','counterparty_label','LOCAL Contador','account_id',pg_temp.acc('4.01.001'),'scope','corporate'),'local-rp-3'),'despesa');
 v:=v||jsonb_build_object('exp',t->>'id');
 PERFORM pg_temp.pay((v->>'rec')::uuid,'130050.00','2026-09-10',f.bank_id,'local-rp-4');
 PERFORM pg_temp.pay((v->>'cost')::uuid,'50590.46','2026-09-15',f.bank_id,'local-rp-5');
 PERFORM pg_temp.pay((v->>'exp')::uuid,'3601.90','2026-09-20',f.bank_id,'local-rp-6');
 UPDATE rp_fixture SET ids=v;
END $$;

-- 1. DRE gerencial: seções, subtotais e % da receita bruta.
DO $$ DECLARE d jsonb; s jsonb; sub jsonb; BEGIN
 d:=pg_temp.ok(public.finance_query_v1('report.dre_v2',jsonb_build_object('from','2026-09-01','to','2026-10-31')),'dre');
 PERFORM pg_temp.check_true(d->'months'='["2026-09","2026-10"]'::jsonb,'meses');
 SELECT jsonb_object_agg(x->>'key',x) INTO s FROM jsonb_array_elements(d->'sections') x;
 SELECT jsonb_object_agg(x->>'key',x) INTO sub FROM jsonb_array_elements(d->'subtotals') x;
 PERFORM pg_temp.check_true(s#>>'{revenue,total}'='130050.00' AND s#>>'{revenue,months,2026-09}'='130050.00' AND s#>>'{revenue,months,2026-10}'='0','receita bruta '||(s->'revenue')::text);
 PERFORM pg_temp.check_true(s#>>'{deduction,total}'='-7803.00','DAS '||(s->'deduction')::text);
 PERFORM pg_temp.check_true(s#>>'{cost,total}'='-50590.46' AND s#>>'{expense,total}'='-3601.90','custos e despesas');
 PERFORM pg_temp.check_true(sub#>>'{net_result,total}'='68054.64','resultado líquido 68.054,64 → '||(sub->'net_result')::text);
 PERFORM pg_temp.check_true(sub#>>'{contribution,total}'='71656.54' AND s#>>'{revenue,percent}'='100.00' AND s#>>'{deduction,percent}'='-6.00','margem e %');
 PERFORM pg_temp.check_true(s#>>'{revenue,label}'='Receita bruta' AND s#>>'{cost,rows,0,code}'='3.01.001','rótulo e linha');
 -- Base caixa dá o mesmo em set (tudo pago no mês), sem o DAS (não pago).
 d:=pg_temp.ok(public.finance_query_v1('report.dre_v2',jsonb_build_object('from','2026-09-01','to','2026-09-30','basis','cash')),'dre caixa');
 SELECT jsonb_object_agg(x->>'key',x) INTO sub FROM jsonb_array_elements(d->'subtotals') x;
 PERFORM pg_temp.check_true(sub#>>'{net_result,total}'='75857.64','caixa sem DAS');
 -- Filtro de projeto e de segmento.
 d:=pg_temp.ok(public.finance_query_v1('report.dre_v2',jsonb_build_object('from','2026-09-01','to','2026-09-30','project_id',(SELECT project_id FROM rp_fixture))),'dre projeto');
 SELECT jsonb_object_agg(x->>'key',x) INTO sub FROM jsonb_array_elements(d->'subtotals') x;
 PERFORM pg_temp.check_true(sub#>>'{net_result,total}'='79459.54','projeto: sem despesa da empresa nem DAS');
 -- Detalhe da célula.
 d:=pg_temp.ok(public.finance_query_v1('report.dre_detail',jsonb_build_object('from','2026-09-01','to','2026-10-31','account_id',pg_temp.acc('3.01.001'),'month','2026-09')),'detalhe');
 PERFORM pg_temp.check_true(d->>'total'='-50590.46' AND jsonb_array_length(d->'rows')=1 AND d#>>'{rows,0,project_name}'='LOCAL Galápagos · Cliente','detalhe da célula');
 d:=pg_temp.ok(public.finance_query_v1('report.dre_detail',jsonb_build_object('from','2026-09-01','to','2026-10-31','section','net_result')),'detalhe resultado');
 PERFORM pg_temp.check_true(d->>'total'='68054.64','detalhe do resultado soma o total');
 PERFORM pg_temp.qerr('report.dre_v2',jsonb_build_object('from','2026-01-01','to','2029-12-31'),'22023','período > 36 meses');
END $$;

-- 2. Fluxo de caixa mensal: realizado e saldo; diário com saldo de abertura.
DO $$ DECLARE c jsonb; BEGIN
 c:=pg_temp.ok(public.finance_query_v1('report.cash_projection',jsonb_build_object('from','2026-09-01','to','2026-10-31','granularity','month','bank_account_id',(SELECT bank_id FROM rp_fixture))),'fluxo');
 PERFORM pg_temp.check_true(c#>>'{periods,0,inflow_realized}'='130050.00' AND c#>>'{periods,0,outflow_realized}'='54192.36' AND c#>>'{periods,0,closing}'='75857.64','set '||(c->'periods'->0)::text);
 PERFORM pg_temp.check_true(c#>>'{periods,1,opening}'='75857.64' AND c#>>'{banks,0,closing}'='75857.64','saldo da conta');
 c:=pg_temp.ok(public.finance_query_v1('report.cash_projection',jsonb_build_object('from','2026-09-12','to','2026-09-16','granularity','day','bank_account_id',(SELECT bank_id FROM rp_fixture))),'diário');
 PERFORM pg_temp.check_true(c->>'opening'='130050.00' AND jsonb_array_length(c->'periods')=5 AND c#>>'{periods,3,outflow_realized}'='50590.46' AND c#>>'{periods,4,closing}'='79459.54','diário '||c::text);
END $$;

-- 3. Resultado do projeto: DAS rateado, previsto × realizado, comissão final.
DO $$ DECLARE r jsonb; BEGIN
 r:=pg_temp.ok(public.finance_query_v1('project.result',jsonb_build_object('project_id',(SELECT project_id FROM rp_fixture))),'resultado');
 PERFORM pg_temp.check_true(r#>>'{realized,revenue}'='130050.00' AND r#>>'{realized,das}'='7803.00' AND r#>>'{realized,costs}'='50590.46','realizado '||(r->'realized')::text);
 PERFORM pg_temp.check_true(r#>>'{realized,contribution}'='71656.54' AND r#>>'{realized,margin_percent}'='55.10','margem');
 PERFORM pg_temp.check_true(r#>>'{planned,das}'='7803.00' AND r#>>'{das_allocation,0,allocated}'='7803.00','DAS previsto e rateio');
 PERFORM pg_temp.check_true(r#>>'{seller_commission,final}'='7165.65' AND r#>>'{seller_commission,settled}'='false','comissão final '||(r->'seller_commission')::text);
 PERFORM pg_temp.check_true(r->>'ready_to_close'='false' AND (SELECT NOT (x->>'ok')::boolean FROM jsonb_array_elements(r->'checklist') x WHERE x->>'key'='documents'),'checklist incompleto');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'accounts')=2,'consolidado por conta');
END $$;

-- 4. Rateio: outro recebimento no mesmo mês sem projeto divide o DAS.
DO $$ DECLARE f record; t jsonb; r jsonb; BEGIN SELECT * INTO f FROM rp_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Outra venda','amount','130050.00',
  'due_date','2026-09-25','competence_date','2026-09-01','counterparty_label','LOCAL Outro','account_id',pg_temp.acc('1.01.001'),'scope','corporate'),'local-rp-7'),'outra');
 PERFORM pg_temp.pay((t->>'id')::uuid,'130050.00','2026-09-25',f.bank_id,'local-rp-8');
 r:=pg_temp.ok(public.finance_query_v1('project.result',jsonb_build_object('project_id',f.project_id)),'rateio');
 PERFORM pg_temp.check_true(r#>>'{realized,das}'='7803.00' AND r#>>'{das_allocation,0,das}'='15606.00','metade do DAS do mês '||(r->'das_allocation')::text);
 -- Desfaz o recebimento extra para seguir com os números da planilha.
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.correct',jsonb_build_object('settlement_id',(SELECT id FROM public.finance_settlements WHERE transaction_id=(t->>'id')::uuid),
  'expected_version',pg_temp.tver((t->>'id')::uuid),'amount','130050.00','reason','teste'),'local-rp-9'),'estorno');
END $$;

-- 5. Acertar a comissão, pagar, conferir documentos e fechar; trava; reabrir só sócio.
DO $$ DECLARE f record; r jsonb; c uuid; BEGIN SELECT * INTO f FROM rp_fixture;
 PERFORM pg_temp.err(public.finance_command_v1('project.close',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id)),'local-rp-10'),'INVALID_TRANSITION','fechar incompleto');
 r:=pg_temp.ok(public.finance_command_v1('project.commission',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id)),'local-rp-11'),'comissão');
 c:=(r#>>'{seller_commission,transaction_id}')::uuid;
 PERFORM pg_temp.check_true(r#>>'{seller_commission,current}'='7165.65' AND r#>>'{seller_commission,settled}'='true','comissão criada e acertada');
 PERFORM pg_temp.check_true((SELECT seller_id=f.seller_id AND type='commission_out' FROM public.financial_transactions WHERE id=c),'conta da comissão');
 -- Acertar de novo não duplica.
 r:=pg_temp.ok(public.finance_command_v1('project.commission',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id)),'local-rp-12'),'comissão 2');
 PERFORM pg_temp.check_true((SELECT count(*) FROM public.financial_transactions WHERE project_id=f.project_id AND origin_type='seller_commission' AND status<>'cancelled')=1,'sem duplicar');
 PERFORM pg_temp.pay(c,'7165.65','2026-10-05',f.bank_id,'local-rp-13');
 UPDATE rp_fixture SET ids=ids||jsonb_build_object('commission',c);
END $$;

-- Atalho do teste: documentos conferidos e pendências resolvidas (as telas da Etapa 5 fazem isso).
RESET ROLE;
UPDATE public.financial_transactions SET document_status='conferido' WHERE project_id=(SELECT project_id FROM rp_fixture);
UPDATE public.finance_pendencies SET situation='resolvido' WHERE project_id=(SELECT project_id FROM rp_fixture)
 OR transaction_id IN (SELECT id FROM public.financial_transactions WHERE project_id=(SELECT project_id FROM rp_fixture));
SELECT pg_temp.as_user((SELECT admin_id FROM rp_fixture));
SET LOCAL ROLE authenticated;

DO $$ DECLARE f record; r jsonb; BEGIN SELECT * INTO f FROM rp_fixture;
 r:=pg_temp.ok(public.finance_query_v1('project.result',jsonb_build_object('project_id',f.project_id)),'pronto');
 PERFORM pg_temp.check_true(r->>'ready_to_close'='true','pronto para fechar '||(r->'checklist')::text);
 PERFORM pg_temp.check_true(r#>>'{realized,profit}'='64490.89','lucro após comissão');
 r:=pg_temp.ok(public.finance_command_v1('project.close',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id)),'local-rp-14'),'fechar');
 PERFORM pg_temp.check_true(r->>'status'='closed' AND r->>'closed_margin_percent'='55.10','fechado com margem travada');
 PERFORM pg_temp.err(public.finance_command_v1('transaction.create',jsonb_build_object('project_id',f.project_id,'type','payable','description','LOCAL Extra',
  'amount','10.00','due_date','2026-10-30','counterparty_label','X'),'local-rp-15'),'INVALID_TRANSITION','lançamento novo em projeto fechado');
 PERFORM pg_temp.err(public.finance_command_v1('settlement.correct',jsonb_build_object('settlement_id',(SELECT id FROM public.finance_settlements WHERE transaction_id=(f.ids->>'cost')::uuid),
  'expected_version',pg_temp.tver((f.ids->>'cost')::uuid),'amount','50590.46','reason','teste'),'local-rp-16'),'INVALID_TRANSITION','estorno em projeto fechado');
 PERFORM pg_temp.err(public.finance_command_v1('project.save',jsonb_build_object('id',f.project_id,'expected_version',pg_temp.pver(f.project_id),'status','open'),'local-rp-17'),'INVALID_REQUEST','reabrir pelo salvar (projeto da proposta)');
 -- Nome e observação continuam editáveis.
 PERFORM pg_temp.ok(public.finance_command_v1('project.save',jsonb_build_object('id',f.project_id,'expected_version',pg_temp.pver(f.project_id),'notes','ok'),'local-rp-18'),'observação');
END $$;

SELECT pg_temp.as_user((SELECT staff_id FROM rp_fixture));
DO $$ DECLARE f record; BEGIN SELECT * INTO f FROM rp_fixture;
 PERFORM pg_temp.err(public.finance_command_v1('project.reopen',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),'reason','x'),'local-rp-19'),'MODULE_FORBIDDEN','reabrir sem ser sócio');
END $$;
SELECT pg_temp.as_user((SELECT admin_id FROM rp_fixture));
DO $$ DECLARE f record; r jsonb; BEGIN SELECT * INTO f FROM rp_fixture;
 PERFORM pg_temp.err(public.finance_command_v1('project.reopen',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id)),'local-rp-20'),'INVALID_REQUEST','reabrir sem motivo');
 r:=pg_temp.ok(public.finance_command_v1('project.reopen',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),'reason','Ajuste de nota'),'local-rp-21'),'reabrir');
 PERFORM pg_temp.check_true(r->>'status'='open','reaberto');
 r:=pg_temp.ok(public.finance_query_v1('project.result',jsonb_build_object('project_id',f.project_id)),'eventos');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'events')=4 AND r#>>'{events,0,event}'='reopen','histórico (2 acertos, fechar, reabrir)');
END $$;

-- 6. Painel de gestão.
DO $$ DECLARE r jsonb; BEGIN
 r:=pg_temp.ok(public.finance_query_v1('management.panel',jsonb_build_object('from','2026-09-01','to','2026-10-31','segment','b2b')),'painel');
 PERFORM pg_temp.check_true(r#>>'{revenue,period}'='130050.00','faturamento do período (b2b)');
 PERFORM pg_temp.check_true(r#>>'{tickets,0,segment}'='b2b' AND r#>>'{tickets,0,per_person}'='6502.50' AND r#>>'{tickets,0,projects}'='1','ticket por pessoa '||(r->'tickets')::text);
 PERFORM pg_temp.check_true(r ? 'cash' AND r ? 'pipeline' AND r ? 'next_30' AND r ? 'overdue' AND r#>>'{closed_projects,count}'='0','blocos do painel');
 PERFORM pg_temp.qerr('management.panel',jsonb_build_object('segment','x'),'22023','segmento inválido');
END $$;

-- 7. Filtros salvos: por usuário e tela, com nome.
DO $$ DECLARE r jsonb; fid uuid; BEGIN
 r:=pg_temp.ok(public.finance_command_v1('filter.save',jsonb_build_object('screen','contas','name','Vencidos Galápagos','filters','{"status":"vencido"}'::jsonb),'local-rp-22'),'salvar filtro');
 fid:=(r->>'id')::uuid;
 r:=pg_temp.ok(public.finance_command_v1('filter.save',jsonb_build_object('screen','contas','name','Vencidos Galápagos','filters','{"status":"pago"}'::jsonb),'local-rp-23'),'sobrescrever');
 PERFORM pg_temp.check_true((r->>'id')::uuid=fid AND r#>>'{filters,status}'='pago','mesmo nome atualiza');
 r:=pg_temp.ok(public.finance_query_v1('filters',jsonb_build_object('screen','contas')),'listar');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'rows')=1,'lista do usuário');
 PERFORM pg_temp.err(public.finance_command_v1('filter.save',jsonb_build_object('screen','Contas!','name','x','filters','{}'::jsonb),'local-rp-24'),'INVALID_REQUEST','tela inválida');
 UPDATE rp_fixture SET ids=ids||jsonb_build_object('filter',fid);
END $$;
SELECT pg_temp.as_user((SELECT staff_id FROM rp_fixture));
DO $$ DECLARE f record; r jsonb; BEGIN SELECT * INTO f FROM rp_fixture;
 r:=pg_temp.ok(public.finance_query_v1('filters',jsonb_build_object('screen','contas')),'outro usuário');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'rows')=0,'não vê filtro alheio');
 PERFORM pg_temp.err(public.finance_command_v1('filter.delete',jsonb_build_object('filter_id',f.ids->>'filter'),'local-rp-25'),'NOT_FOUND','não apaga filtro alheio');
END $$;
SELECT pg_temp.as_user((SELECT admin_id FROM rp_fixture));
DO $$ DECLARE f record; BEGIN SELECT * INTO f FROM rp_fixture;
 PERFORM pg_temp.ok(public.finance_command_v1('filter.delete',jsonb_build_object('filter_id',f.ids->>'filter'),'local-rp-26'),'apagar filtro');
END $$;

-- Conexões da API carregam safeupdate: nenhuma função do financeiro pode ter DELETE sem WHERE
-- (os testes rodam como postgres, sem a extensão; achado na conferência da 7.2).
DO $$ DECLARE bad text; BEGIN
 SELECT string_agg(DISTINCT p.proname, ', ') INTO bad
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace,
      regexp_matches(p.prosrc, '(delete\s+from\s+[a-z_."]+[^;]*;)', 'gi') m
 WHERE n.nspname IN ('finance_private','public') AND m[1] !~* '\mwhere\M';
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'DELETE sem WHERE (safeupdate recusa): %', bad; END IF;
END $$;

ROLLBACK;
