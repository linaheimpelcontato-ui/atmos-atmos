-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 1: plano de contas com 6 naturezas, excluir/inativar, conta bancária digital e saldo de abertura.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE TEMP TABLE reg_fixture (admin_id uuid, used_account uuid, used_bank uuid);
INSERT INTO reg_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM reg_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin' FROM reg_fixture;
INSERT INTO public.chart_of_accounts(id,code,name,type,nature) SELECT used_account,'REG.USED','Synthetic used','expense','cost' FROM reg_fixture;
INSERT INTO public.bank_accounts(id,name) SELECT used_bank,'Synthetic used bank' FROM reg_fixture;
INSERT INTO public.financial_transactions(account_id,bank_account_id,type,description,amount,due_date)
SELECT used_account,used_bank,'payable','Synthetic usage',10,current_date FROM reg_fixture;
GRANT SELECT ON reg_fixture TO authenticated;
SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM reg_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM reg_fixture),true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE f record;r jsonb;aid uuid;bid uuid;v bigint;BEGIN
 SELECT * INTO f FROM reg_fixture;
 -- Planilha importada: 28 contas, 6 naturezas, Não DRE fora da DRE.
 PERFORM pg_temp.check_true((SELECT count(*) FROM public.chart_of_accounts WHERE code ~ '^[1-6]\.0[1-6]\.0') >= 28,'spreadsheet accounts seeded');
 PERFORM pg_temp.check_true((SELECT nature='non_dre' AND NOT in_dre AND type='neutral' FROM public.chart_of_accounts WHERE code='6.02.001'),'aporte is non-DRE');
 PERFORM pg_temp.check_true((SELECT nature='deduction' AND type='expense' AND classification_key='Impostos sobre receita|DAS' FROM public.chart_of_accounts WHERE code='2.01.001'),'DAS is deduction with key');

 -- Criar com natureza e campos da planilha.
 r:=public.finance_command_v1('chart.save',jsonb_build_object('code','REG.1','name','Receita financeira teste','nature','financial_income','dre_group','Resultado financeiro','management_category','Receita financeira','subcategory','Teste'),'reg-chart-create');
 PERFORM pg_temp.check_true(r->'error' IS NULL,'chart create: '||r::text);
 aid:=(r#>>'{data,id}')::uuid;
 PERFORM pg_temp.check_true(r#>>'{data,type}'='income' AND (r#>>'{data,in_dre}')::boolean,'type derived from nature');
 -- Cliente antigo (só type) continua funcionando.
 r:=public.finance_command_v1('chart.save',jsonb_build_object('code','REG.2','name','Legacy client','type','income'),'reg-chart-legacy');
 PERFORM pg_temp.check_true(r#>>'{data,nature}'='revenue','legacy type maps to revenue: '||r::text);
 -- Natureza inválida recusada.
 r:=public.finance_command_v1('chart.save',jsonb_build_object('code','REG.3','name','Bad','nature','commission'),'reg-chart-bad');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','invalid nature rejected');
 -- Mudar natureza de conta sem uso: ok. De conta usada: recusa.
 r:=public.finance_command_v1('chart.save',jsonb_build_object('id',aid,'expected_version',1,'nature','non_dre'),'reg-chart-nature');
 PERFORM pg_temp.check_true(r#>>'{data,type}'='neutral' AND NOT (r#>>'{data,in_dre}')::boolean,'unused account nature change: '||r::text);
 r:=public.finance_command_v1('chart.save',jsonb_build_object('id',f.used_account,'expected_version',1,'nature','expense'),'reg-chart-used-nature');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='ADJUSTMENT_REQUIRED','used account nature locked');
 -- Excluir: sem uso apaga; com uso pede inativar; versão errada conflita.
 SELECT finance_version INTO v FROM public.chart_of_accounts WHERE id=aid;
 r:=public.finance_command_v1('chart.delete',jsonb_build_object('id',aid,'expected_version',v+5),'reg-chart-del-conflict');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='VERSION_CONFLICT','delete version conflict');
 r:=public.finance_command_v1('chart.delete',jsonb_build_object('id',aid,'expected_version',v),'reg-chart-del');
 PERFORM pg_temp.check_true(r->'error' IS NULL AND NOT EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE id=aid),'unused account deleted: '||r::text);
 r:=public.finance_command_v1('chart.delete',jsonb_build_object('id',f.used_account,'expected_version',1),'reg-chart-del-used');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='ADJUSTMENT_REQUIRED','used account must be deactivated');
 r:=public.finance_command_v1('chart.save',jsonb_build_object('id',f.used_account,'expected_version',1,'is_active',false),'reg-chart-deactivate');
 PERFORM pg_temp.check_true(r->'error' IS NULL AND NOT (r#>>'{data,is_active}')::boolean,'used account deactivated');

 -- Conta bancária: tipo digital e saldo de abertura com data.
 r:=public.finance_command_v1('bank.account.save',jsonb_build_object('name','Synthetic digital','account_type','digital','initial_balance','1234.56','initial_balance_date','2026-09-01'),'reg-bank-create');
 PERFORM pg_temp.check_true(r#>>'{data,account_type}'='digital' AND r#>>'{data,initial_balance}'='1234.56' AND r#>>'{data,initial_balance_date}'='2026-09-01','digital bank with opening balance: '||r::text);
 bid:=(r#>>'{data,id}')::uuid;
 r:=public.finance_command_v1('bank.account.save',jsonb_build_object('name','Bad balance','initial_balance','12,50'),'reg-bank-bad');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','malformed balance rejected');
 r:=public.finance_command_v1('bank.account.delete',jsonb_build_object('id',f.used_bank,'expected_version',1),'reg-bank-del-used');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='ADJUSTMENT_REQUIRED','used bank must be deactivated');
 r:=public.finance_command_v1('bank.account.delete',jsonb_build_object('id',bid,'expected_version',1),'reg-bank-del');
 PERFORM pg_temp.check_true(r->'error' IS NULL AND NOT EXISTS(SELECT 1 FROM public.bank_accounts WHERE id=bid),'unused bank deleted: '||r::text);

 -- Listagens trazem os campos novos.
 r:=public.finance_query_v1('chart.accounts','{"limit":200}');
 PERFORM pg_temp.check_true(r#>'{data,items,0}' ? 'nature' OR r#>'{data,0}' ? 'nature' OR r::text LIKE '%"nature"%','chart list exposes nature');
 r:=public.finance_query_v1('bank.accounts','{"limit":200}');
 PERFORM pg_temp.check_true(r::text LIKE '%initial_balance_date%','bank list exposes opening balance date');
END $$;
ROLLBACK;
