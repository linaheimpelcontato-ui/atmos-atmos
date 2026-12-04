-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 4.2 (decisão #14 item 8, §5.4): custos fixos recorrentes.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
-- Conferência direta dos lançamentos gerados (o teste roda como usuário logado).
CREATE FUNCTION pg_temp.titles(rid text) RETURNS TABLE(id uuid,competence_date date,due_date date,amount numeric,status text,version bigint,description text,account_id uuid)
LANGUAGE sql SECURITY DEFINER AS $$ SELECT id,competence_date,due_date,amount,status,finance_version,description,account_id FROM public.financial_transactions
 WHERE origin_type='recurring' AND origin_id=rid ORDER BY competence_date $$;
CREATE TEMP TABLE rec_fixture (admin_id uuid, bank_id uuid, supplier_id uuid, month date, acc uuid, ids jsonb DEFAULT '{}');
INSERT INTO rec_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),date_trunc('month',(now() AT TIME ZONE 'America/Sao_Paulo')::date)::date,
 (SELECT id FROM public.chart_of_accounts WHERE code='4.01.001');
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM rec_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM rec_fixture;
INSERT INTO public.bank_accounts(id,name) SELECT bank_id,'LOCAL Banco' FROM rec_fixture;
INSERT INTO public.suppliers(id,name) SELECT supplier_id,'LOCAL Contador' FROM rec_fixture;
GRANT SELECT,UPDATE ON rec_fixture TO authenticated;
DO $$ BEGIN PERFORM pg_temp.check_true((SELECT acc IS NOT NULL FROM rec_fixture),'conta 4.01.001 Contabilidade existe'); END $$;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM rec_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM rec_fixture),true);
SET LOCAL ROLE authenticated;

-- Mensal desde 2 meses atrás, dia 31: lançamentos até o fim do mês seguinte (4), vencimento no último dia quando o mês é curto.
DO $$ DECLARE f record;r jsonb;n integer;t record;BEGIN SELECT * INTO f FROM rec_fixture;
 r:=public.finance_command_v1('recurring.save',jsonb_build_object('description','LOCAL Contabilidade','amount','800.00','due_day',31,'counterparty_label',''),'local-rec-0');
 PERFORM pg_temp.check_true(r#>>'{error,code}' IN ('FINANCIAL_DATA_REQUIRED','INVALID_REQUEST'),'sem fornecedor nem contraparte: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('recurring.save',jsonb_build_object('description','LOCAL Contabilidade','amount','800.00','due_day',31,
  'supplier_id',f.supplier_id,'account_id',f.acc,'start_month',(f.month-interval '2 months')::date),'local-rec-1'),'criar mensal');
 PERFORM pg_temp.check_true((r->>'created_titles')::int=4 AND r->>'status'='ativo','4 meses gerados: '||r::text);
 SELECT count(*) INTO n FROM pg_temp.titles(r->>'id');
 PERFORM pg_temp.check_true(n=4,'4 lançamentos');
 FOR t IN SELECT * FROM pg_temp.titles(r->>'id') LOOP
  PERFORM pg_temp.check_true(t.due_date=(t.competence_date+interval '1 month')::date-1 AND t.amount=800 AND t.account_id=f.acc,'dia 31 = último dia do mês: '||t.due_date);
 END LOOP;
 PERFORM pg_temp.check_true((SELECT max(competence_date) FROM pg_temp.titles(r->>'id'))=(f.month+interval '1 month')::date,'até o mês seguinte');
 -- Sincronizar de novo não duplica.
 PERFORM pg_temp.check_true((pg_temp.ok(public.finance_command_v1('recurring.sync','{}','local-rec-2'),'sync')->>'created_titles')::int=0,'sync idempotente');
 -- Os gerados nascem Previsto, sem projeto, na competência do mês.
 PERFORM pg_temp.check_true((pg_temp.ok(public.finance_query_v1('payables.list',jsonb_build_object('tab','payable','search','LOCAL Contabilidade')),'lista')->'rows')
  @> jsonb_build_array(jsonb_build_object('display_status','previsto','project_id',null)),'previsto e sem projeto');
 UPDATE rec_fixture SET ids=ids||jsonb_build_object('monthly',r->>'id','monthly_version',r->'version');
END $$;

-- Valor ajustável mês a mês; mudar o cadastro só leva os abertos do mês corrente em diante, sem baixa nem ajuste.
DO $$ DECLARE f record;r jsonb;cur record;nxt record;prev record;BEGIN SELECT * INTO f FROM rec_fixture;
 SELECT * INTO prev FROM pg_temp.titles(f.ids->>'monthly') WHERE competence_date=(f.month-interval '1 month')::date;
 SELECT * INTO cur FROM pg_temp.titles(f.ids->>'monthly') WHERE competence_date=f.month;
 SELECT * INTO nxt FROM pg_temp.titles(f.ids->>'monthly') WHERE competence_date=(f.month+interval '1 month')::date;
 -- Ajuste à mão do mês corrente (valor deste mês).
 PERFORM pg_temp.ok(public.finance_command_v1('transaction.adjust',jsonb_build_object('transaction_id',cur.id,'expected_version',cur.version,'amount','812.40',
  'reason','Valor da guia deste mês'),'local-rec-10'),'ajuste do mês');
 r:=pg_temp.ok(public.finance_command_v1('recurring.save',jsonb_build_object('id',f.ids->>'monthly','expected_version',f.ids->'monthly_version','amount','850.00','due_day',10),'local-rec-11'),'reajuste');
 PERFORM pg_temp.check_true((SELECT amount FROM pg_temp.titles(f.ids->>'monthly') WHERE id=nxt.id)=850
  AND (SELECT due_date FROM pg_temp.titles(f.ids->>'monthly') WHERE id=nxt.id)=(f.month+interval '1 month')::date+9,'mês seguinte acompanha o cadastro');
 PERFORM pg_temp.check_true((SELECT amount FROM pg_temp.titles(f.ids->>'monthly') WHERE id=cur.id)=812.40,'ajuste à mão preservado');
 PERFORM pg_temp.check_true((SELECT amount FROM pg_temp.titles(f.ids->>'monthly') WHERE id=prev.id)=800,'mês passado não muda');
 r:=public.finance_command_v1('recurring.save',jsonb_build_object('id',f.ids->>'monthly','expected_version',r->'version','start_month',f.month),'local-rec-12');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='ADJUSTMENT_REQUIRED','início com histórico não muda: '||r::text);
END $$;

-- Encerrar: lançamentos depois do fim são cancelados, o histórico fica; não dá para apagar cadastro com lançamento.
DO $$ DECLARE f record;r jsonb;v bigint;l jsonb;BEGIN SELECT * INTO f FROM rec_fixture;
 l:=pg_temp.ok(public.finance_query_v1('recurring.costs','{}'),'lista');
 SELECT (x->>'version')::bigint INTO v FROM jsonb_array_elements(l->'rows') x WHERE x->>'id'=f.ids->>'monthly';
 r:=public.finance_command_v1('recurring.delete',jsonb_build_object('id',f.ids->>'monthly','expected_version',v),'local-rec-20');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='ADJUSTMENT_REQUIRED','apagar com lançamentos recusado: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('recurring.save',jsonb_build_object('id',f.ids->>'monthly','expected_version',v,'end_month',f.month),'local-rec-21'),'encerrar');
 PERFORM pg_temp.check_true((SELECT status FROM pg_temp.titles(f.ids->>'monthly') WHERE competence_date=(f.month+interval '1 month')::date)='cancelled','depois do fim: cancelado');
 PERFORM pg_temp.check_true((SELECT count(*) FROM pg_temp.titles(f.ids->>'monthly'))=4,'histórico mantido');
 PERFORM pg_temp.check_true((SELECT status FROM pg_temp.titles(f.ids->>'monthly') WHERE competence_date=f.month)='pending','mês do fim continua');
 PERFORM pg_temp.check_true((pg_temp.ok(public.finance_command_v1('recurring.sync','{}','local-rec-22'),'sync')->>'created_titles')::int=0,'encerrado não gera');
END $$;

-- Trimestral e anual: só nos meses da frequência; cadastro sem lançamento pode ser apagado.
DO $$ DECLARE f record;r jsonb;a jsonb;BEGIN SELECT * INTO f FROM rec_fixture;
 r:=pg_temp.ok(public.finance_command_v1('recurring.save',jsonb_build_object('description','LOCAL Seguro','amount','300.00','due_day',5,'frequency','quarterly',
  'counterparty_label','LOCAL Seguradora','start_month',(f.month-interval '5 months')::date),'local-rec-30'),'trimestral');
 PERFORM pg_temp.check_true((r->>'created_titles')::int=3,'trimestral: meses -5, -2 e +1: '||r::text);
 a:=pg_temp.ok(public.finance_command_v1('recurring.save',jsonb_build_object('description','LOCAL Domínio','amount','120.00','due_day',15,'frequency','annual',
  'counterparty_label','LOCAL Registro','start_month',(f.month+interval '3 months')::date),'local-rec-31'),'anual futuro');
 PERFORM pg_temp.check_true((a->>'created_titles')::int=0 AND a->>'next_due' IS NULL,'anual que começa depois do mês seguinte ainda não gera');
 r:=pg_temp.ok(public.finance_query_v1('recurring.costs','{}'),'lista');
 PERFORM pg_temp.check_true((r->>'monthly_total')::numeric>=110,'custo mensal equivalente: 300/3 + 120/12: '||(r->>'monthly_total'));
 r:=pg_temp.ok(public.finance_command_v1('recurring.delete',jsonb_build_object('id',a->>'id','expected_version',a->'version'),'local-rec-32'),'apagar sem lançamento');
 PERFORM pg_temp.check_true((r->>'deleted')::boolean,'apagado');
END $$;

-- Leitura e gravação diretas fechadas.
DO $$ BEGIN
 BEGIN PERFORM 1 FROM public.finance_recurring_costs; RAISE EXCEPTION 'ASSERT: leitura direta de recorrentes';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM finance_private.recurring_sync(NULL); RAISE EXCEPTION 'ASSERT: função interna exposta';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
