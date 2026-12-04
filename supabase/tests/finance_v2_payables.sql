-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 4.1 (decisão #14): baixa pelo valor real, parcial, lote, taxa no recebimento, DAS, pago pela sócia, competência e telas.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
-- Leitura das funções internas só para conferência (o teste roda como usuário logado).
CREATE FUNCTION pg_temp.ds(i uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_private.display_status(x) FROM public.financial_transactions x WHERE id=i $$;
CREATE FUNCTION pg_temp.tv(i uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_private.title_value(x) FROM public.financial_transactions x WHERE id=i $$;
CREATE FUNCTION pg_temp.paid(i uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_private.paid_amount(i) $$;
CREATE FUNCTION pg_temp.pend(c text,i uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.finance_pendencies WHERE code=c AND transaction_id=i) $$;
CREATE TEMP TABLE pay_fixture (admin_id uuid, bank_id uuid, method_id uuid, supplier_id uuid, today date, month date, ids jsonb DEFAULT '{}', base numeric);
INSERT INTO pay_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),d,date_trunc('month',d)::date
FROM (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date d) x;
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM pay_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM pay_fixture;
INSERT INTO public.bank_accounts(id,name) SELECT bank_id,'LOCAL Banco' FROM pay_fixture;
INSERT INTO public.suppliers(id,name) SELECT supplier_id,'LOCAL Fornecedor' FROM pay_fixture;
-- Forma com taxa 2% à vista, 5% em 3x, 6x em branco (a verificar).
INSERT INTO public.finance_payment_methods(id,name,fee_percent,fee_fixed,installment_fees)
SELECT method_id,'LOCAL Crédito',2,0,'{"3":"5.00"}' FROM pay_fixture;
-- Só este teste: nenhum recebimento real do mês corrente no banco local, para o DAS partir do zero.
DELETE FROM public.finance_das_rates;
UPDATE public.finance_tax_settings SET das_rate=6.00,das_due_day=20;
-- Recebimentos que já existem no mês (dados de semente locais) entram na base do DAS.
UPDATE pay_fixture SET base=(SELECT coalesce(sum(CASE WHEN s.kind='payment' THEN s.amount ELSE -s.amount END),0) FROM public.finance_settlements s
 JOIN public.financial_transactions t ON t.id=s.transaction_id LEFT JOIN public.chart_of_accounts a ON a.id=t.account_id
 WHERE t.type IN ('receivable','commission_in') AND date_trunc('month',s.effective_date)=pay_fixture.month AND (a.id IS NULL OR a.nature='revenue'));
GRANT SELECT,UPDATE ON pay_fixture TO authenticated;

DO $$ BEGIN
 PERFORM pg_temp.check_true((SELECT settlement_partials AND unpaid_adjustments FROM finance_private.settings WHERE singleton),'parcial e ajustes ligados (D05)');
 PERFORM pg_temp.check_true((SELECT count(*)=2 FROM public.finance_partners WHERE name IN ('Lina','João')),'sócios cadastrados');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.finance_category_accounts WHERE key='taxas_pagamento' AND account_id IS NULL),'categoria Taxas de pagamento a verificar');
END $$;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM pay_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM pay_fixture),true);
SET LOCAL ROLE authenticated;

-- Competência padrão, Previsto → A vencer, parcial, quitar com diferença.
DO $$ DECLARE f record;r jsonb;t jsonb;v bigint;BEGIN SELECT * INTO f FROM pay_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Hotel','amount','1000.00',
  'due_date',f.today+5,'supplier_id',f.supplier_id,'scope','corporate'),'local-pay-1'),'criar a pagar');
 PERFORM pg_temp.check_true((SELECT competence_date FROM public.financial_transactions WHERE id=(t->>'id')::uuid)=date_trunc('month',f.today+5)::date,'competência = mês do vencimento');
 r:=pg_temp.ok(public.finance_query_v1('payables.list',jsonb_build_object('tab','payable','status','previsto')),'lista previsto');
 PERFORM pg_temp.check_true(r->'rows' @> jsonb_build_array(jsonb_build_object('id',t->>'id','display_status','previsto')),'nasce Previsto: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('transaction.confirm_values',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('transaction_id',t->>'id','expected_version',1))),'local-pay-2'),'conferir');
 v:=(SELECT finance_version FROM public.financial_transactions WHERE id=(t->>'id')::uuid);
 PERFORM pg_temp.check_true(pg_temp.ds((t->>'id')::uuid)='a_vencer','conferida → A vencer');
 r:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',v,'amount','400.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-pay-3'),'parcial');
 PERFORM pg_temp.check_true(r->>'status'='partial' AND r->>'balance'='600.00' AND r->>'display_status'='parcial','parcial: '||r::text);
 v:=(r->>'version')::bigint;
 r:=public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',v,'amount','650.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-pay-4');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','acima do saldo sem quitar: '||r::text);
 r:=public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',v,'amount','650.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix','close',true),'local-pay-5');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','quitar com diferença sem motivo: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',v,'amount','650.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix','close',true,'difference_reason','Diária extra'),'local-pay-6'),'quitar');
 PERFORM pg_temp.check_true(r->>'status'='paid' AND r->>'difference'='50.00' AND r->>'paid_amount'='1050.00','quitada com diferença: '||r::text);
 PERFORM pg_temp.check_true(pg_temp.tv((t->>'id')::uuid)=1050 AND (SELECT closure_reason FROM public.financial_transactions WHERE id=(t->>'id')::uuid)='Diária extra','DRE usa o realizado');
 r:=public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',(r->>'version')::bigint,'amount','1.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-pay-7');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_TRANSITION','conta quitada não recebe nova baixa: '||r::text);
 UPDATE pay_fixture SET ids=ids||jsonb_build_object('hotel',t->>'id');
END $$;

-- Recebimento com taxa da forma (3x = 5%) e previsão do DAS (6%).
DO $$ DECLARE f record;r jsonb;t jsonb;das public.financial_transactions;fee public.financial_transactions;BEGIN SELECT * INTO f FROM pay_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Parcela cliente','amount','2000.00',
  'due_date',f.today,'counterparty_label','LOCAL Cliente','scope','corporate'),'local-pay-10'),'criar a receber');
 r:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','2000.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method_id',f.method_id,'card_installments',3),'local-pay-11'),'receber 3x');
 PERFORM pg_temp.check_true(r->>'status'='paid' AND r->>'fee_status'='lancada' AND r->>'fee_amount'='100.00','taxa 5%: '||r::text);
 SELECT * INTO fee FROM public.financial_transactions WHERE id=(r->>'fee_transaction_id')::uuid;
 PERFORM pg_temp.check_true(fee.type='payable' AND fee.status='paid' AND fee.amount=100 AND fee.origin_type='payment_fee','taxa como despesa paga na mesma data');
 PERFORM pg_temp.check_true((SELECT payment_method FROM public.finance_settlements WHERE id=(r->>'settlement_id')::uuid)='LOCAL Crédito','forma pelo nome do cadastro');
 SELECT * INTO das FROM public.financial_transactions WHERE source_key='finance_das:'||to_char(f.month,'YYYY-MM');
 PERFORM pg_temp.check_true(das.amount=round((f.base+2000)*0.06,2) AND das.competence_date=f.month AND das.due_date=(f.month+interval '1 month')::date+19
  AND (das.source_snapshot->>'estimate')::boolean,'DAS previsto 6% de 2000, dia 20 do mês seguinte: '||to_jsonb(das)::text);
 PERFORM pg_temp.check_true(pg_temp.ds(das.id)='previsto','DAS nasce previsto');
 UPDATE pay_fixture SET ids=ids||jsonb_build_object('rec',t->>'id','rec_settlement',r->>'settlement_id','fee',fee.id,'das',das.id);
END $$;

-- Taxa em branco para o nº de parcelas: pendência, sem conta de taxa; DAS soma o novo recebimento.
DO $$ DECLARE f record;r jsonb;t jsonb;BEGIN SELECT * INTO f FROM pay_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Parcela 6x','amount','500.00',
  'due_date',f.today,'counterparty_label','LOCAL Cliente','scope','corporate'),'local-pay-20'),'criar');
 r:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','500.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method_id',f.method_id,'card_installments',6),'local-pay-21'),'receber 6x');
 PERFORM pg_temp.check_true(r->>'fee_status'='a_verificar' AND r->'fee_transaction_id'='null','taxa a verificar: '||r::text);
 PERFORM pg_temp.check_true(pg_temp.pend('FEE_REQUIRED',(t->>'id')::uuid),'pendência de taxa');
 PERFORM pg_temp.check_true((SELECT amount FROM public.financial_transactions WHERE id=(f.ids->>'das')::uuid)=round((f.base+2500)*0.06,2),'DAS atualizado: + 500');
 -- Taxa informada à mão (editável antes de confirmar).
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Parcela taxa manual','amount','100.00',
  'due_date',f.today,'counterparty_label','LOCAL Cliente','scope','corporate'),'local-pay-22'),'criar');
 r:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','100.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method_id',f.method_id,'fee_amount','3.33'),'local-pay-23'),'taxa manual');
 PERFORM pg_temp.check_true(r->>'fee_amount'='3.33' AND r->>'fee_status'='lancada','taxa informada: '||r::text);
 UPDATE pay_fixture SET ids=ids||jsonb_build_object('rec_manual_fee',t->>'id','rec_manual_fee_settlement',r->>'settlement_id');
END $$;

-- Estorno total do recebimento desfaz a taxa e recalcula o DAS.
DO $$ DECLARE f record;r jsonb;BEGIN SELECT * INTO f FROM pay_fixture;
 r:=pg_temp.ok(public.finance_command_v1('settlement.correct',jsonb_build_object('settlement_id',f.ids->>'rec_manual_fee_settlement',
  'expected_version',(SELECT finance_version FROM public.financial_transactions WHERE id=(f.ids->>'rec_manual_fee')::uuid),'amount','100.00','reason','Lançado em dobro'),'local-pay-24'),'estorno');
 PERFORM pg_temp.check_true(r->>'status'='pending','recebimento volta a aberto: '||r::text);
 PERFORM pg_temp.check_true((SELECT status FROM public.financial_transactions WHERE origin_type='payment_fee' AND origin_id=f.ids->>'rec_manual_fee_settlement')='cancelled'
  AND (SELECT pg_temp.paid(id) FROM public.financial_transactions WHERE origin_type='payment_fee' AND origin_id=f.ids->>'rec_manual_fee_settlement')=0,'taxa estornada e cancelada');
 PERFORM pg_temp.check_true((SELECT amount FROM public.financial_transactions WHERE id=(f.ids->>'das')::uuid)=round((f.base+2500)*0.06,2),'DAS sem o recebimento estornado');
END $$;

-- Valor real da guia substitui a previsão; novos recebimentos não mexem mais.
DO $$ DECLARE f record;r jsonb;t jsonb;BEGIN SELECT * INTO f FROM pay_fixture;
 r:=pg_temp.ok(public.finance_command_v1('das.confirm',jsonb_build_object('transaction_id',f.ids->>'das',
  'expected_version',(SELECT finance_version FROM public.financial_transactions WHERE id=(f.ids->>'das')::uuid),'amount','149.90'),'local-pay-30'),'DAS real');
 PERFORM pg_temp.check_true(r->>'amount'='149.90','DAS real gravado');
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Depois da guia','amount','1000.00',
  'due_date',f.today,'counterparty_label','LOCAL Cliente','scope','corporate'),'local-pay-31'),'criar');
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','1000.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-pay-32'),'receber');
 PERFORM pg_temp.check_true((SELECT amount=149.90 AND NOT (source_snapshot->>'estimate')::boolean AND description NOT LIKE '%previsão%'
  FROM public.financial_transactions WHERE id=(f.ids->>'das')::uuid),'DAS confirmado não muda');
END $$;

-- Pago pela sócia: sem saída bancária, gera reembolso a pagar (6.04); recebimento pela sócia é recusado.
DO $$ DECLARE f record;r jsonb;t jsonb;lina uuid;rf public.financial_transactions;BEGIN SELECT * INTO f FROM pay_fixture;
 r:=pg_temp.ok(public.finance_query_v1('partners','{}'),'sócios');
 SELECT (x->>'id')::uuid INTO lina FROM jsonb_array_elements(r->'rows') x WHERE x->>'name'='Lina';
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Passagem','amount','300.00',
  'due_date',f.today,'supplier_id',f.supplier_id,'scope','corporate'),'local-pay-40'),'criar');
 r:=public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','300.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'partner_id',lina),'local-pay-41');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','banco e sócia juntos: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','300.00',
  'effective_date',f.today,'partner_id',lina),'local-pay-42'),'pago pela sócia');
 SELECT * INTO rf FROM public.financial_transactions WHERE id=(r->>'refund_transaction_id')::uuid;
 PERFORM pg_temp.check_true(r->>'status'='paid' AND rf.amount=300 AND rf.counterparty_label='Lina' AND rf.status='pending'
  AND (SELECT code FROM public.chart_of_accounts WHERE id=rf.account_id)='6.04.001','reembolso a pagar à sócia: '||r::text);
 PERFORM pg_temp.check_true((SELECT bank_account_id IS NULL AND payment_method='Pago pela sócia' FROM public.finance_settlements WHERE id=(r->>'settlement_id')::uuid),'sem conta bancária');
 r:=public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',f.ids->>'rec','expected_version',1,'amount','1.00',
  'effective_date',f.today,'partner_id',lina),'local-pay-43');
 PERFORM pg_temp.check_true(r ? 'error','recebimento pela sócia recusado');
END $$;

-- Baixa em lote: tudo ou nada; edição em lote da competência.
DO $$ DECLARE f record;r jsonb;a jsonb;b jsonb;BEGIN SELECT * INTO f FROM pay_fixture;
 a:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Lote A','amount','10.00',
  'due_date',f.today-2,'supplier_id',f.supplier_id,'scope','corporate'),'local-pay-50'),'A');
 b:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Lote B','amount','20.00',
  'due_date',f.today+2,'supplier_id',f.supplier_id,'scope','corporate'),'local-pay-51'),'B');
 PERFORM pg_temp.check_true(pg_temp.ds((a->>'id')::uuid)='vencido','vencido automático');
 r:=pg_temp.ok(public.finance_query_v1('payables.summary','{}'),'painel');
 PERFORM pg_temp.check_true((r#>>'{payable,overdue,count}')::int>=1 AND r ? 'expected_month_end_balance' AND r#>'{payable,due_7}' ? 'amount','painel: '||r::text);
 r:=public.finance_command_v1('settlement.batch',jsonb_build_object('effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix',
  'items',jsonb_build_array(jsonb_build_object('transaction_id',a->>'id','expected_version',1),jsonb_build_object('transaction_id',b->>'id','expected_version',99))),'local-pay-52');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='VERSION_CONFLICT','lote com versão errada: '||r::text);
 PERFORM pg_temp.check_true((SELECT status FROM public.financial_transactions WHERE id=(a->>'id')::uuid)='pending','nada baixado no lote recusado');
 r:=pg_temp.ok(public.finance_command_v1('settlement.batch',jsonb_build_object('effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix',
  'items',jsonb_build_array(jsonb_build_object('transaction_id',a->>'id','expected_version',1),jsonb_build_object('transaction_id',b->>'id','expected_version',1))),'local-pay-53'),'lote');
 PERFORM pg_temp.check_true((r->>'count')::int=2 AND (SELECT bool_and(status='paid') FROM public.financial_transactions WHERE id IN ((a->>'id')::uuid,(b->>'id')::uuid)),'lote baixado');
 r:=pg_temp.ok(public.finance_command_v1('transaction.batch_patch',jsonb_build_object('competence_date',(f.month-interval '1 month')::date,
  'items',jsonb_build_array(jsonb_build_object('transaction_id',a->>'id','expected_version',(SELECT finance_version FROM public.financial_transactions WHERE id=(a->>'id')::uuid)))),'local-pay-54'),'lote competência');
 PERFORM pg_temp.check_true((SELECT competence_date FROM public.financial_transactions WHERE id=(a->>'id')::uuid)=(f.month-interval '1 month')::date,'competência editada em lote');
 r:=pg_temp.ok(public.finance_query_v1('payables.list',jsonb_build_object('tab','payable','window','overdue')),'lista vencidos');
 PERFORM pg_temp.check_true(NOT r->'rows' @> jsonb_build_array(jsonb_build_object('id',a->>'id')),'paga sai dos vencidos');
 r:=pg_temp.ok(public.finance_query_v1('payables.list',jsonb_build_object('tab','receivable','search','parcela 6x')),'busca');
 PERFORM pg_temp.check_true((r->>'total')::int=1,'busca por descrição: '||r::text);
END $$;

-- Parâmetros: alíquota por competência recalcula a previsão; conflito de versão.
DO $$ DECLARE f record;r jsonb;BEGIN SELECT * INTO f FROM pay_fixture;
 r:=pg_temp.ok(public.finance_query_v1('tax.settings','{}'),'parâmetros');
 PERFORM pg_temp.check_true(r->>'das_rate'='6.00' AND (r->>'das_due_day')::int=20,'alíquota padrão: '||r::text);
 r:=public.finance_command_v1('tax_settings.save',jsonb_build_object('expected_version',(r->>'version')::bigint+5,'das_due_day',15),'local-pay-60');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='VERSION_CONFLICT','conflito: '||r::text);
 -- Mês anterior sem recebimentos: só grava a alíquota.
 r:=pg_temp.ok(public.finance_command_v1('das_rate.save',jsonb_build_object('competence_month',(f.month-interval '1 month')::date,'rate','4.50'),'local-pay-61'),'alíquota do mês');
 PERFORM pg_temp.check_true(r->'rates' @> jsonb_build_array(jsonb_build_object('rate','4.50')),'alíquota por competência');
 r:=pg_temp.ok(public.finance_command_v1('partner.save',jsonb_build_object('name','LOCAL Sócio'),'local-pay-62'),'novo sócio');
 PERFORM pg_temp.check_true(r->>'name'='LOCAL Sócio','sócio criado');
END $$;

-- Gravação e leitura direta continuam fechadas.
DO $$ BEGIN
 BEGIN PERFORM 1 FROM public.finance_partners; RAISE EXCEPTION 'ASSERT: leitura direta de sócios';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM 1 FROM public.finance_tax_settings; RAISE EXCEPTION 'ASSERT: leitura direta de parâmetros do DAS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM finance_private.settle_v2('{}'); RAISE EXCEPTION 'ASSERT: função interna exposta';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
