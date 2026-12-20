-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 8.2 (decisão #18): cancelamento parcial e total do projeto, reembolso, multa, crédito do cliente, sinal de fornecedor
-- devolvido ou perdido, e baixa com crédito do cliente (com estorno devolvendo o saldo).
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.err(r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF r#>>'{error,code}' IS DISTINCT FROM code THEN RAISE EXCEPTION 'ASSERT: % esperava % → %',label,code,r; END IF; END $$;
CREATE FUNCTION pg_temp.q(a text,p jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.finance_query_v1(a,p)->'data' $$;
CREATE FUNCTION pg_temp.tver(i uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.financial_transactions WHERE id=i $$;
CREATE FUNCTION pg_temp.pver(i uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.finance_projects WHERE id=i $$;
CREATE FUNCTION pg_temp.tx(i uuid) RETURNS public.financial_transactions LANGUAGE sql SECURITY DEFINER AS $$ SELECT * FROM public.financial_transactions WHERE id=i $$;
CREATE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.sub',u::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true); $$;
CREATE FUNCTION pg_temp.title(k text,typ text,descr text,amount text,due text,proj uuid,pros uuid,sup uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE d jsonb; BEGIN
 d:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_strip_nulls(jsonb_build_object('project_id',proj,'type',typ,'description',descr,'amount',amount,
  'due_date',due,'competence_date','2026-12-01','prospect_id',pros,'supplier_id',sup,'counterparty_label',CASE WHEN pros IS NULL AND sup IS NULL THEN 'LOCAL X' END)),k),k);
 RETURN (d->>'id')::uuid; END $$;
CREATE FUNCTION pg_temp.pay(i uuid,v text,bank uuid,k text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN RETURN pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',i,'expected_version',pg_temp.tver(i),'amount',v,
 'effective_date','2026-12-02','bank_account_id',bank,'payment_method','Pix'),k),k); END $$;

CREATE TEMP TABLE cx (admin_id uuid, bank_id uuid, prospect_id uuid, supplier_id uuid, project_id uuid, project2 uuid, ids jsonb DEFAULT '{}');
INSERT INTO cx SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM cx;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM cx;
INSERT INTO public.bank_accounts(id,name,bank,initial_balance,initial_balance_date) SELECT bank_id,'LOCAL Banco','Nubank',0,'2026-12-01' FROM cx;
INSERT INTO public.prospects(id,name,segment) SELECT prospect_id,'LOCAL Cliente','b2c' FROM cx;
INSERT INTO public.suppliers(id,name) SELECT supplier_id,'LOCAL Hotel' FROM cx;
INSERT INTO public.finance_projects(id,name,kind,prospect_id,segment,status) SELECT project_id,'LOCAL Viagem · Cliente','manual',prospect_id,'b2c','open' FROM cx;
INSERT INTO public.finance_projects(id,name,kind,prospect_id,segment,status) SELECT project2,'LOCAL Nova viagem · Cliente','manual',prospect_id,'b2c','open' FROM cx;
GRANT SELECT,UPDATE ON cx TO authenticated;
SELECT pg_temp.as_user((SELECT admin_id FROM cx));
SET LOCAL ROLE authenticated;

-- Contas: sinal recebido 400 de 1000, saldo 600 em aberto; hotel 500 com sinal pago 200; guia 300 e transporte 100 em aberto.
DO $$ DECLARE f record; v jsonb:='{}'; BEGIN SELECT * INTO f FROM cx;
 v:=v||jsonb_build_object('rec1',pg_temp.title('local-cx-1','receivable','LOCAL Parcela 1','1000.00','2026-12-05',f.project_id,f.prospect_id,NULL));
 v:=v||jsonb_build_object('rec2',pg_temp.title('local-cx-2','receivable','LOCAL Parcela 2','600.00','2026-12-20',f.project_id,f.prospect_id,NULL));
 v:=v||jsonb_build_object('hotel',pg_temp.title('local-cx-3','payable','LOCAL Hotel','500.00','2026-12-06',f.project_id,NULL,f.supplier_id));
 v:=v||jsonb_build_object('guide',pg_temp.title('local-cx-4','payable','LOCAL Guia','300.00','2026-12-21',f.project_id,NULL,NULL));
 v:=v||jsonb_build_object('transp',pg_temp.title('local-cx-5','payable','LOCAL Transporte','100.00','2026-12-21',f.project_id,NULL,NULL));
 PERFORM pg_temp.pay((v->>'rec1')::uuid,'400.00',f.bank_id,'local-cx-6');
 PERFORM pg_temp.pay((v->>'hotel')::uuid,'200.00',f.bank_id,'local-cx-7');
 UPDATE cx SET ids=v;
END $$;

-- 1. Resumo para o assistente.
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM cx;
 d:=pg_temp.q('project.cancel_draft',jsonb_build_object('project_id',f.project_id));
 PERFORM pg_temp.check_true(d->>'received'='400.00' AND jsonb_array_length(d->'titles')=5 AND d->>'client_credit_balance'='0','resumo: '||d::text);
END $$;

-- 2. Cancelamento parcial: só o guia sai; projeto continua aberto.
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM cx;
 d:=pg_temp.ok(public.finance_command_v1('project.cancel',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),
  'reason','Cliente tirou o passeio guiado','total',false,'cancel_ids',jsonb_build_array(f.ids->>'guide')),'local-cx-8'),'parcial');
 PERFORM pg_temp.check_true(d->>'status'='open' AND (d->>'cancelled')::int=1,'parcial: '||d::text);
 PERFORM pg_temp.check_true((pg_temp.tx((f.ids->>'guide')::uuid)).status='cancelled','guia cancelado');
 PERFORM pg_temp.err(public.finance_command_v1('project.cancel',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),
  'reason','x','total',false,'cancel_ids',jsonb_build_array(f.ids->>'rec1')),'local-cx-9'),'ADJUSTMENT_REQUIRED','conta com baixa não se cancela');
END $$;

-- 3. Total exige destinar todo o recebido; não aceita destinar mais que o recebido.
DO $$ DECLARE f record; BEGIN SELECT * INTO f FROM cx;
 PERFORM pg_temp.err(public.finance_command_v1('project.cancel',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),
  'reason','Cancelou','total',true,'penalty_amount','100.00'),'local-cx-10'),'DECISION_REQUIRED','total sem destinar tudo');
 PERFORM pg_temp.err(public.finance_command_v1('project.cancel',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),
  'reason','Cancelou','total',false,'refund_amount','500.00','refund_due_date','2026-12-30'),'local-cx-11'),'INVALID_REQUEST','reembolso maior que o recebido');
END $$;

-- 4. Total: reembolso 100, multa 50, crédito 250; sinal do hotel: 150 devolvidos.
DO $$ DECLARE f record; d jsonb; r public.financial_transactions; BEGIN SELECT * INTO f FROM cx;
 d:=pg_temp.ok(public.finance_command_v1('project.cancel',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),
  'reason','Cliente desistiu','total',true,'refund_amount','100.00','refund_due_date','2026-12-30','penalty_amount','50.00','credit_amount','250.00',
  'suppliers',jsonb_build_array(jsonb_build_object('transaction_id',f.ids->>'hotel','outcome','returned','amount','150.00','due_date','2026-12-28'))),'local-cx-12'),'total');
 PERFORM pg_temp.check_true(d->>'status'='cancelled' AND (d->>'cancelled')::int=2 AND (d->>'closed')::int=2,'total: '||d::text);
 PERFORM pg_temp.check_true((pg_temp.tx((f.ids->>'rec2')::uuid)).status='cancelled' AND (pg_temp.tx((f.ids->>'transp')::uuid)).status='cancelled','abertas canceladas');
 PERFORM pg_temp.check_true((pg_temp.tx((f.ids->>'rec1')::uuid)).closed_at IS NOT NULL AND (pg_temp.tx((f.ids->>'hotel')::uuid)).closed_at IS NOT NULL,'parciais encerradas');
 r:=pg_temp.tx((d->>'refund_transaction_id')::uuid);
 PERFORM pg_temp.check_true(r.type='payable' AND r.amount=100 AND r.prospect_id=f.prospect_id AND r.due_date='2026-12-30' AND r.account_id IS NULL,'reembolso a pagar ao cliente, conta a verificar');
 r:=pg_temp.tx((d#>>'{suppliers,0,receivable_id}')::uuid);
 PERFORM pg_temp.check_true(r.type='receivable' AND r.amount=150 AND r.supplier_id=f.supplier_id,'devolução a receber do fornecedor');
 PERFORM pg_temp.check_true(pg_temp.q('client.credits',jsonb_build_object('prospect_id',f.prospect_id))->>'balance'='250.00','crédito do cliente 250');
 PERFORM pg_temp.check_true(jsonb_array_length(pg_temp.q('project.cancel_draft',jsonb_build_object('project_id',f.project_id))->'cancellations')=2,'dois cancelamentos registrados');
 PERFORM pg_temp.err(public.finance_command_v1('project.cancel',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),
  'reason','de novo','total',true),'local-cx-13'),'INVALID_TRANSITION','projeto cancelado não cancela de novo');
END $$;

-- 5. Crédito usado numa viagem nova; não passa do saldo; estorno devolve o saldo.
DO $$ DECLARE f record; t uuid; d jsonb; BEGIN SELECT * INTO f FROM cx;
 t:=pg_temp.title('local-cx-14','receivable','LOCAL Nova viagem','300.00','2026-12-15',f.project2,f.prospect_id,NULL);
 PERFORM pg_temp.err(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t,'expected_version',pg_temp.tver(t),'amount','260.00',
  'effective_date','2026-12-04','client_credit',true),'local-cx-15'),'INVALID_REQUEST','acima do crédito');
 PERFORM pg_temp.err(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t,'expected_version',pg_temp.tver(t),'amount','100.00',
  'effective_date','2026-12-04','client_credit',true,'bank_account_id',f.bank_id),'local-cx-16'),'INVALID_REQUEST','crédito não usa banco');
 d:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t,'expected_version',pg_temp.tver(t),'amount','250.00',
  'effective_date','2026-12-04','client_credit',true),'local-cx-17'),'baixa com crédito');
 PERFORM pg_temp.check_true((SELECT payment_method FROM public.finance_settlements WHERE id=(d->>'settlement_id')::uuid)='Crédito do cliente','forma Crédito do cliente');
 PERFORM pg_temp.check_true(pg_temp.q('client.credits',jsonb_build_object('prospect_id',f.prospect_id))->>'balance'='0.00','crédito consumido');
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.correct',jsonb_build_object('settlement_id',d->>'settlement_id','expected_version',pg_temp.tver(t),
  'amount','250.00','reason','teste'),'local-cx-18'),'estorno');
 PERFORM pg_temp.check_true(pg_temp.q('client.credits',jsonb_build_object('prospect_id',f.prospect_id))->>'balance'='250.00','estorno devolve o crédito');
 PERFORM pg_temp.check_true(jsonb_array_length(pg_temp.q('client.credits','{}')->'rows')>=1,'lista de créditos');
END $$;

-- 6. Viagem cancelada (decisão #65): o cancelamento total, feito por quem só tem o financeiro, tira a viagem do calendário,
--    do portal do guia e dos lembretes (contrato "cancelled"), recolhe a proposta e leva o card para Perdido com o motivo.
RESET ROLE;
CREATE TEMP TABLE tc (fin_id uuid, prospect_id uuid, proposal_id uuid, project_id uuid);
INSERT INTO tc SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
GRANT SELECT ON tc TO authenticated;
INSERT INTO auth.users(id,email) SELECT fin_id,fin_id::text||'@example.invalid' FROM tc;
INSERT INTO public.user_roles(user_id,role) SELECT fin_id,'admin'::app_role FROM tc;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT fin_id,ARRAY['financeiro'] FROM tc;
INSERT INTO public.prospects(id,name,segment,stage_id) SELECT prospect_id,'LOCAL Viagem cancelada','b2c',(SELECT id FROM public.pipeline_stages WHERE key='b2c_contrato') FROM tc;
INSERT INTO public.proposals(id,title,prospect_id,segment,num_people,status,start_date,end_date,published_at)
 SELECT proposal_id,'LOCAL Viagem cancelada',prospect_id,'b2c',1,'negotiating','2027-03-10','2027-03-12',now() FROM tc;
UPDATE public.proposals SET contract_status='signed' WHERE id=(SELECT proposal_id FROM tc);
INSERT INTO public.finance_projects(id,name,kind,proposal_id,prospect_id,segment,created_by) SELECT project_id,'LOCAL Viagem cancelada','proposal',proposal_id,prospect_id,'b2c',fin_id FROM tc;
SELECT pg_temp.as_user(fin_id) FROM tc;
SET LOCAL ROLE authenticated;
DO $$ DECLARE f record; BEGIN SELECT * INTO f FROM tc;
 PERFORM pg_temp.ok(public.finance_command_v1('project.cancel',jsonb_build_object('project_id',f.project_id,'expected_version',pg_temp.pver(f.project_id),
  'reason','Cliente adoeceu','total',true),'local-cx-30'),'cancelamento pelo Financeiro');
END $$;
-- A marca de gravação do sistema não fica ligada: o Financeiro continua sem editar proposta.
DO $$ DECLARE f record; BEGIN SELECT * INTO f FROM tc;
 PERFORM pg_temp.check_true(coalesce(current_setting('atmos.system_write',true),'')='','marca do sistema desligada');
 BEGIN UPDATE public.proposals SET title='x' WHERE id=f.proposal_id;
  IF FOUND THEN RAISE EXCEPTION 'ASSERT: Financeiro editou proposta'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ DECLARE p public.proposals; c record; BEGIN
 SELECT * INTO p FROM public.proposals WHERE id=(SELECT proposal_id FROM tc);
 PERFORM pg_temp.check_true(p.contract_status='cancelled' AND p.status='rejected' AND p.published_at IS NULL AND p.contract_signed_on IS NOT NULL,'proposta da viagem cancelada');
 SELECT s.key,x.lost_reason INTO c FROM public.prospects x JOIN public.pipeline_stages s ON s.id=x.stage_id WHERE x.id=p.prospect_id;
 PERFORM pg_temp.check_true(c.key='b2c_perdido' AND c.lost_reason='Viagem cancelada: Cliente adoeceu','card em Perdido com o motivo: '||coalesce(c.key,'-')||' '||coalesce(c.lost_reason,'-'));
END $$;

ROLLBACK;
