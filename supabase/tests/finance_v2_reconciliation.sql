-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 6.1 (decisão #16): extrato com saldo final, sugestão de vínculo, uma linha para várias baixas, baixar e vincular,
-- taxa da maquininha no extrato líquido, lançamento pela linha, resumo do mês, fechar com diferença zero, trava e reabrir.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.err(r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF r#>>'{error,code}' IS DISTINCT FROM code THEN RAISE EXCEPTION 'ASSERT: % esperava % → %',label,code,r; END IF; END $$;
CREATE FUNCTION pg_temp.line(ext text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
 SELECT jsonb_build_object('id',id,'version',finance_version) FROM public.bank_reconciliation_lines WHERE external_id=ext $$;
CREATE FUNCTION pg_temp.tver(i uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.financial_transactions WHERE id=i $$;
CREATE FUNCTION pg_temp.tstatus(i uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT status FROM public.financial_transactions WHERE id=i $$;
CREATE FUNCTION pg_temp.pend(c text,i uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.finance_pendencies WHERE code=c AND transaction_id=i) $$;

CREATE TEMP TABLE rec_fixture (admin_id uuid, staff_id uuid, bank_id uuid, bank2_id uuid, supplier_id uuid, method_id uuid, ids jsonb DEFAULT '{}');
INSERT INTO rec_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM rec_fixture;
INSERT INTO auth.users(id,email) SELECT staff_id,staff_id::text||'@example.invalid' FROM rec_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM rec_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT staff_id,'admin'::app_role FROM rec_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT staff_id,ARRAY['financeiro'] FROM rec_fixture;
INSERT INTO public.bank_accounts(id,name,bank,initial_balance,initial_balance_date) SELECT bank_id,'LOCAL Nubank PJ','Nubank',1000,'2026-09-01' FROM rec_fixture;
INSERT INTO public.bank_accounts(id,name,bank) SELECT bank2_id,'LOCAL PagBank','PagBank' FROM rec_fixture;
INSERT INTO public.suppliers(id,name) SELECT supplier_id,'LOCAL Pousada Vila Natur' FROM rec_fixture;
INSERT INTO public.finance_payment_methods(id,name,fee_percent,fee_fixed) SELECT method_id,'LOCAL Débito',2,0 FROM rec_fixture;
GRANT SELECT,UPDATE ON rec_fixture TO authenticated;

DO $$ BEGIN
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.finance_category_accounts c JOIN public.chart_of_accounts a ON a.id=c.account_id
  WHERE c.key='rendimento_bancario' AND a.code='5.01.001'),'categoria rendimento → 5.01.001');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.finance_category_accounts WHERE key='tarifas_bancarias' AND account_id IS NULL),'categoria tarifa a verificar');
END $$;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM rec_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM rec_fixture),true);
SET LOCAL ROLE authenticated;

-- Contas e baixas que o extrato vai encontrar.
DO $$ DECLARE f record; t jsonb; v_ids jsonb:='{}'; BEGIN SELECT * INTO f FROM rec_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Hospedagem','amount','300.00',
  'due_date','2026-09-04','supplier_id',f.supplier_id,'scope','corporate'),'local-rec-t1'),'P1'); v_ids:=v_ids||jsonb_build_object('p1',t->>'id');
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Sinal','amount','2000.00',
  'due_date','2026-09-10','counterparty_label','LOCAL Cliente','scope','corporate'),'local-rec-t2'),'R1'); v_ids:=v_ids||jsonb_build_object('r1',t->>'id');
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Guia A','amount','200.00',
  'due_date','2026-09-12','counterparty_label','LOCAL Guia A','scope','corporate'),'local-rec-t3'),'P2'); v_ids:=v_ids||jsonb_build_object('p2',t->>'id');
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Guia B','amount','300.00',
  'due_date','2026-09-12','counterparty_label','LOCAL Guia B','scope','corporate'),'local-rec-t4'),'P3'); v_ids:=v_ids||jsonb_build_object('p3',t->>'id');
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Parcela cartão','amount','1000.00',
  'due_date','2026-09-25','counterparty_label','LOCAL Cliente','scope','corporate'),'local-rec-t5'),'R2'); v_ids:=v_ids||jsonb_build_object('r2',t->>'id');
 -- P2 e P3 pagos num Pix só (baixa em lote).
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.batch',jsonb_build_object('items',jsonb_build_array(
   jsonb_build_object('transaction_id',v_ids->>'p2','expected_version',pg_temp.tver((v_ids->>'p2')::uuid)),
   jsonb_build_object('transaction_id',v_ids->>'p3','expected_version',pg_temp.tver((v_ids->>'p3')::uuid))),
  'effective_date','2026-09-12','bank_account_id',f.bank_id,'payment_method','Pix'),'local-rec-t6'),'lote');
 UPDATE rec_fixture SET ids=v_ids;
END $$;

-- 1. Importar com saldo final (OFX): 7 linhas, saldo do mês preenchido.
DO $$ DECLARE f record; r jsonb; BEGIN SELECT * INTO f FROM rec_fixture;
 r:=pg_temp.ok(public.finance_command_v1('bank.preview',jsonb_build_object('bank_account_id',f.bank_id,'file_sha256',repeat('b',64),'source_name','setembro.ofx',
  'ledger_balance','3091.48','ledger_date','2026-09-30','rows',jsonb_build_array(
   jsonb_build_object('source_row',1,'date','2026-09-05','amount','300.00','direction','debit','description','PIX ENVIADO POUSADA VILA NATUR','external_id','LOC-A1'),
   jsonb_build_object('source_row',2,'date','2026-09-10','amount','2000.00','direction','credit','description','PIX RECEBIDO LOCAL CLIENTE','external_id','LOC-A2'),
   jsonb_build_object('source_row',3,'date','2026-09-12','amount','500.00','direction','debit','description','PIX ENVIADO GUIAS','external_id','LOC-A3'),
   jsonb_build_object('source_row',4,'date','2026-09-30','amount','12.98','direction','credit','description','RENDIMENTO','external_id','LOC-A4'),
   jsonb_build_object('source_row',5,'date','2026-09-15','amount','1.50','direction','debit','description','TARIFA PIX','external_id','LOC-A5'),
   jsonb_build_object('source_row',6,'date','2026-09-20','amount','100.00','direction','debit','description','TRANSF PAGBANK','external_id','LOC-A6'),
   jsonb_build_object('source_row',7,'date','2026-09-25','amount','980.00','direction','credit','description','VENDA DEBITO','external_id','LOC-A7'))),
  'local-rec-1'),'prévia');
 PERFORM pg_temp.check_true(r->>'ledger_balance'='3091.48' AND (r->>'ledger_date')='2026-09-30' AND (r->>'closed_month_rows')::int=0,'prévia com saldo: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('bank.confirm',jsonb_build_object('batch_id',r->>'batch_id'),'local-rec-2'),'confirmar');
 PERFORM pg_temp.check_true((r->>'imported')::int=7 AND (r->>'month_balance_set')::boolean,'importou 7 e saldo do mês: '||r::text);
 r:=pg_temp.ok(public.finance_query_v1('bank.months',jsonb_build_object('bank_account_id',f.bank_id,'from','2026-09','to','2026-09')),'meses');
 PERFORM pg_temp.check_true(r#>>'{rows,0,bank_balance}'='3091.48' AND r#>>'{rows,0,balance_source}'='ofx' AND (r#>>'{rows,0,unmatched_lines}')::int=7,'saldo do banco pelo OFX: '||r::text);
END $$;

-- 2. Sugestões: valor, data e nome; a linha de 500 não tem sugestão exata (são duas baixas).
DO $$ DECLARE f record; r jsonb; l jsonb; BEGIN SELECT * INTO f FROM rec_fixture;
 r:=pg_temp.ok(public.finance_query_v1('bank.statement',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09')),'extrato');
 SELECT x INTO l FROM jsonb_array_elements(r->'lines') x WHERE x->>'external_id'='LOC-A1';
 PERFORM pg_temp.check_true(l#>>'{suggestion,transaction_id}'=f.ids->>'p1' AND (l#>>'{suggestion,exact}')::boolean AND (l#>>'{suggestion,name_match}')::boolean
  AND (l->>'unique_exact')::boolean AND l#>>'{suggestion,kind}'='title','sugestão exata e única por valor, data e nome: '||l::text);
 SELECT x INTO l FROM jsonb_array_elements(r->'lines') x WHERE x->>'external_id'='LOC-A3';
 PERFORM pg_temp.check_true(NOT (l->>'unique_exact')::boolean AND (l->>'exact_count')::int=0,'Pix de duas baixas sem sugestão exata: '||l::text);
 PERFORM pg_temp.check_true(jsonb_array_length(r->'unmatched_settlements')=2,'baixas sem linha: '||(r->'unmatched_settlements')::text);
 r:=pg_temp.ok(public.finance_query_v1('bank.suggestions',jsonb_build_object('line_id',l->>'id')),'candidatos');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'candidates')>=2,'candidatos da linha de 500');
END $$;

-- 3. Confirmar sugestões em lote (baixar e vincular), soma errada recusada, uma linha para duas baixas.
DO $$ DECLARE f record; r jsonb; a jsonb; b jsonb; s jsonb; BEGIN SELECT * INTO f FROM rec_fixture;
 a:=pg_temp.line('LOC-A1'); b:=pg_temp.line('LOC-A2');
 r:=pg_temp.ok(public.finance_command_v1('bank.match_batch',jsonb_build_object('items',jsonb_build_array(
   jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,'allocations',jsonb_build_array(
    jsonb_build_object('transaction_id',f.ids->>'p1','expected_version',pg_temp.tver((f.ids->>'p1')::uuid)))),
   jsonb_build_object('line_id',b->>'id','expected_version',(b->>'version')::int,'allocations',jsonb_build_array(
    jsonb_build_object('transaction_id',f.ids->>'r1','expected_version',pg_temp.tver((f.ids->>'r1')::uuid)))))),'local-rec-3'),'lote de vínculos');
 PERFORM pg_temp.check_true((r->>'count')::int=2 AND (r#>>'{items,0,settlement_created}')::boolean,'baixou e vinculou: '||r::text);
 PERFORM pg_temp.check_true(pg_temp.tstatus((f.ids->>'p1')::uuid)='paid' AND pg_temp.tstatus((f.ids->>'r1')::uuid)='paid','contas pagas pela data da linha');
 PERFORM pg_temp.check_true((SELECT effective_date FROM public.finance_settlements WHERE transaction_id=(f.ids->>'p1')::uuid)='2026-09-05','data da baixa = data da linha');
 -- Linha de 500 = 200 + 300 (baixas que já existem).
 r:=pg_temp.ok(public.finance_query_v1('bank.statement',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09')),'extrato');
 s:=r->'unmatched_settlements'; a:=pg_temp.line('LOC-A3');
 PERFORM pg_temp.err(public.finance_command_v1('bank.match',jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,
  'allocations',jsonb_build_array(jsonb_build_object('settlement_id',s#>>'{0,settlement_id}'))),'local-rec-4'),'INVALID_REQUEST','soma errada');
 r:=pg_temp.ok(public.finance_command_v1('bank.match',jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,
  'allocations',jsonb_build_array(jsonb_build_object('settlement_id',s#>>'{0,settlement_id}'),jsonb_build_object('settlement_id',s#>>'{1,settlement_id}'))),'local-rec-5'),'duas baixas');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'match_ids')=2 AND NOT (r->>'settlement_created')::boolean,'uma linha, duas baixas: '||r::text);
 -- Recebimento no débito: extrato líquido (1000 − taxa 2% = 980) → a taxa entra no vínculo.
 a:=pg_temp.line('LOC-A7');
 r:=pg_temp.ok(public.finance_command_v1('bank.match',jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,
  'payment_method_id',f.method_id,'allocations',jsonb_build_array(jsonb_build_object('transaction_id',f.ids->>'r2','expected_version',pg_temp.tver((f.ids->>'r2')::uuid),
  'amount','1000.00'))),'local-rec-6'),'débito líquido');
 PERFORM pg_temp.check_true((r->>'fee_included')::boolean AND jsonb_array_length(r->'match_ids')=2,'taxa incluída no vínculo: '||r::text);
END $$;

-- 4. Lançamento pela linha: rendimento, tarifa, transferência entre contas.
DO $$ DECLARE f record; r jsonb; a jsonb; BEGIN SELECT * INTO f FROM rec_fixture;
 a:=pg_temp.line('LOC-A4');
 PERFORM pg_temp.err(public.finance_command_v1('bank.line.create',jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,'kind','tarifa'),'local-rec-7'),
  'INVALID_REQUEST','tarifa num crédito');
 r:=pg_temp.ok(public.finance_command_v1('bank.line.create',jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,'kind','rendimento'),'local-rec-8'),'rendimento');
 PERFORM pg_temp.check_true((SELECT a2.code FROM public.financial_transactions t JOIN public.chart_of_accounts a2 ON a2.id=t.account_id WHERE t.id=(r->>'transaction_id')::uuid)='5.01.001'
  AND pg_temp.tstatus((r->>'transaction_id')::uuid)='paid','rendimento na 5.01.001, já recebido');
 PERFORM pg_temp.check_true(NOT pg_temp.pend('RECEIPT_NFSE',(r->>'transaction_id')::uuid),'rendimento não pede NFS-e');
 a:=pg_temp.line('LOC-A5');
 r:=pg_temp.ok(public.finance_command_v1('bank.line.create',jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,'kind','tarifa'),'local-rec-9'),'tarifa');
 PERFORM pg_temp.check_true((r->>'account_missing')::boolean AND NOT pg_temp.pend('DOC_MISSING',(r->>'transaction_id')::uuid),'tarifa com conta a verificar e sem pendência: '||r::text);
 a:=pg_temp.line('LOC-A6');
 r:=pg_temp.ok(public.finance_command_v1('bank.line.create',jsonb_build_object('line_id',a->>'id','expected_version',(a->>'version')::int,'kind','transferencia',
  'target_bank_account_id',f.bank2_id),'local-rec-10'),'transferência');
 PERFORM pg_temp.check_true((SELECT bank_account_id FROM public.finance_settlements WHERE id=(r->>'pair_settlement_id')::uuid)=f.bank2_id,'outra perna na PagBank');
 r:=pg_temp.ok(public.finance_query_v1('bank.months',jsonb_build_object('bank_account_id',f.bank2_id,'from','2026-09','to','2026-09')),'meses PagBank');
 PERFORM pg_temp.check_true(r#>>'{rows,0,inflows}'='100.00' AND (r#>>'{rows,0,unmatched_settlements}')::int=1,'entrada de 100 na PagBank, sem linha: '||r::text);
END $$;

-- 5. Resumo igual à aba: abertura 1000, entradas 3000, saídas 921,50, rendimento 12,98, calculado = banco = 3.091,48.
DO $$ DECLARE f record; r jsonb; BEGIN SELECT * INTO f FROM rec_fixture;
 r:=pg_temp.ok(public.finance_query_v1('bank.statement',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09')),'extrato')->'summary';
 PERFORM pg_temp.check_true(r->>'opening'='1000.00' AND r->>'inflows'='3000.00' AND r->>'outflows'='921.50' AND r->>'income'='12.98'
  AND r->>'calculated'='3091.48' AND r->>'difference'='0.00' AND r->>'situation'='conferido' AND (r->>'unmatched_lines')::int=0
  AND (r->>'unmatched_settlements')::int=0,'resumo do mês: '||r::text);
 r:=pg_temp.ok(public.finance_query_v1('bank.months',jsonb_build_object('bank_account_id',f.bank_id,'from','2026-08','to','2026-08')),'agosto');
 PERFORM pg_temp.check_true(r#>>'{rows,0,situation}'='antes_abertura','mês antes do saldo de abertura');
END $$;

-- 6. Fechar só com diferença zero; trava do mês fechado; reabrir só sócio, com motivo.
DO $$ DECLARE f record; r jsonb; a jsonb; t jsonb; v int; BEGIN SELECT * INTO f FROM rec_fixture;
 v:=(pg_temp.ok(public.finance_query_v1('bank.months',jsonb_build_object('bank_account_id',f.bank_id,'from','2026-09','to','2026-09')),'v')#>>'{rows,0,version}')::int;
 r:=pg_temp.ok(public.finance_command_v1('bank.month.balance',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',v,'bank_balance','3000.00'),'local-rec-11'),'saldo digitado');
 PERFORM pg_temp.check_true(r->>'difference'='-91.48' AND r->>'situation'='diferenca' AND r->>'balance_source'='manual','diferença: '||r::text);
 PERFORM pg_temp.err(public.finance_command_v1('bank.month.close',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',(r->>'version')::int),'local-rec-12'),
  'ADJUSTMENT_REQUIRED','fechar com diferença');
 r:=pg_temp.ok(public.finance_command_v1('bank.month.balance',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',(r->>'version')::int,'bank_balance','3091.48'),'local-rec-13'),'saldo certo');
 r:=pg_temp.ok(public.finance_command_v1('bank.month.close',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',(r->>'version')::int),'local-rec-14'),'fechar');
 PERFORM pg_temp.check_true(r->>'situation'='fechado' AND r->>'closed_at' IS NOT NULL,'mês fechado');
 -- Travas: baixa com data no mês, desfazer vínculo, saldo.
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Atrasado','amount','50.00',
  'due_date','2026-09-28','counterparty_label','LOCAL X','scope','corporate'),'local-rec-15'),'conta nova');
 PERFORM pg_temp.err(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',pg_temp.tver((t->>'id')::uuid),
  'amount','50.00','effective_date','2026-09-28','bank_account_id',f.bank_id,'payment_method','Pix'),'local-rec-16'),'INVALID_TRANSITION','baixa em mês fechado');
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',pg_temp.tver((t->>'id')::uuid),
  'amount','50.00','effective_date','2026-09-28','bank_account_id',f.bank2_id,'payment_method','Pix'),'local-rec-17'),'outra conta não está fechada');
 a:=pg_temp.line('LOC-A3');
 PERFORM pg_temp.err(public.finance_command_v1('bank.undo',jsonb_build_object('line_id',a->>'id','reason','teste'),'local-rec-18'),'INVALID_TRANSITION','desfazer em mês fechado');
 PERFORM pg_temp.err(public.finance_command_v1('bank.month.balance',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',(r->>'version')::int,'bank_balance','1.00'),'local-rec-19'),
  'INVALID_TRANSITION','saldo de mês fechado');
 -- Extrato que cruza o mês fechado: a linha de setembro é pulada.
 r:=pg_temp.ok(public.finance_command_v1('bank.preview',jsonb_build_object('bank_account_id',f.bank_id,'file_sha256',repeat('c',64),'source_name','cruzado.csv',
  'rows',jsonb_build_array(jsonb_build_object('source_row',1,'date','2026-09-29','amount','9.00','direction','debit','description','ATRASADA','external_id','LOC-B1'),
   jsonb_build_object('source_row',2,'date','2026-10-02','amount','9.00','direction','debit','description','OUTUBRO','external_id','LOC-B2'))),'local-rec-20'),'prévia cruzada');
 PERFORM pg_temp.check_true((r->>'closed_month_rows')::int=1,'prévia avisa a linha de mês fechado');
 r:=pg_temp.ok(public.finance_command_v1('bank.confirm',jsonb_build_object('batch_id',r->>'batch_id'),'local-rec-21'),'confirmar cruzado');
 PERFORM pg_temp.check_true((r->>'imported')::int=1 AND (r->>'closed_skipped')::int=1 AND (r->>'duplicates')::int=0,'pulou a linha do mês fechado: '||r::text);
END $$;

-- Reabrir: usuário com módulos (Financeiro) não reabre.
SELECT set_config('request.jwt.claim.sub',(SELECT staff_id::text FROM rec_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',staff_id,'role','authenticated')::text FROM rec_fixture),true);
DO $$ DECLARE f record; v int; BEGIN SELECT * INTO f FROM rec_fixture;
 v:=(pg_temp.ok(public.finance_query_v1('bank.months',jsonb_build_object('bank_account_id',f.bank_id,'from','2026-09','to','2026-09')),'v')#>>'{rows,0,version}')::int;
 PERFORM pg_temp.err(public.finance_command_v1('bank.month.reopen',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',v,'reason','Lançar atrasado'),'local-rec-22'),
  'MODULE_FORBIDDEN','financeiro não reabre');
END $$;
SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM rec_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM rec_fixture),true);
DO $$ DECLARE f record; r jsonb; a jsonb; v int; BEGIN SELECT * INTO f FROM rec_fixture;
 v:=(pg_temp.ok(public.finance_query_v1('bank.months',jsonb_build_object('bank_account_id',f.bank_id,'from','2026-09','to','2026-09')),'v')#>>'{rows,0,version}')::int;
 PERFORM pg_temp.err(public.finance_command_v1('bank.month.reopen',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',v,'reason',' '),'local-rec-23'),
  'INVALID_REQUEST','reabrir sem motivo');
 r:=pg_temp.ok(public.finance_command_v1('bank.month.reopen',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09','expected_version',v,'reason','Lançar atrasado'),'local-rec-24'),'reabrir');
 PERFORM pg_temp.check_true(r->>'situation'='conferido','reaberto: '||r::text);
 r:=pg_temp.ok(public.finance_query_v1('bank.statement',jsonb_build_object('bank_account_id',f.bank_id,'month','2026-09')),'histórico');
 PERFORM pg_temp.check_true((SELECT array_agg(x->>'event' ORDER BY ord) FROM jsonb_array_elements(r->'events') WITH ORDINALITY e(x,ord))=ARRAY['reopen','close','balance','balance','balance'],
  'histórico registrado: '||(r->'events')::text);
 -- Desfazer a linha de duas baixas: os dois vínculos saem, as baixas ficam.
 a:=pg_temp.line('LOC-A3');
 r:=pg_temp.ok(public.finance_command_v1('bank.undo',jsonb_build_object('line_id',a->>'id','reason','Vínculo errado'),'local-rec-25'),'desfazer');
 PERFORM pg_temp.check_true((r->>'count')::int=2 AND pg_temp.tstatus((f.ids->>'p2')::uuid)='paid','desfez os dois vínculos e manteve as baixas: '||r::text);
 PERFORM pg_temp.check_true((SELECT status FROM public.bank_reconciliation_lines WHERE id=(a->>'id')::uuid)='unmatched','linha volta a sem vínculo');
END $$;

-- Funções internas e tabelas novas não ficam expostas.
DO $$ BEGIN
 BEGIN PERFORM finance_private.bank_match_v2('{}'); RAISE EXCEPTION 'ASSERT: função interna exposta';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.finance_bank_months(bank_account_id,month) SELECT bank_id,'2026-10-01' FROM rec_fixture; RAISE EXCEPTION 'ASSERT: gravação direta permitida';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
