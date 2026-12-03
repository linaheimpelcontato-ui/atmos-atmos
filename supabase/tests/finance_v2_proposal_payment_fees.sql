-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 2.3 (decisão #11): forma de pagamento e taxa por parcela (§5.14 itens 7.1 e 7.2).
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE TEMP TABLE pf_fixture (admin_id uuid, pid uuid, pix uuid, credit uuid, fixed uuid);
INSERT INTO pf_fixture SELECT gen_random_uuid(),NULL,gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM pf_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM pf_fixture;
INSERT INTO public.finance_payment_methods(id,name,fee_percent,fee_fixed,installment_fees)
 SELECT pix,'LOCAL Pix',0,NULL::numeric,'{}'::jsonb FROM pf_fixture
 UNION ALL SELECT credit,'LOCAL Crédito',4.99,NULL,'{"12":22.59}' FROM pf_fixture
 UNION ALL SELECT fixed,'LOCAL Boleto',1,2.5,'{}' FROM pf_fixture;
GRANT SELECT,UPDATE ON pf_fixture TO authenticated;

-- Cálculo puro: total 1.000.
DO $$ DECLARE f record;r jsonb;BEGIN SELECT * INTO f FROM pf_fixture;
 r:=finance_private.proposal_payment_fees(1000,jsonb_build_object('installments',jsonb_build_array(
  jsonb_build_object('percent',30,'payment_method_id',f.pix,'fee_payer','atmos'),
  jsonb_build_object('percent',70,'payment_method_id',f.credit,'card_installments',12,'fee_payer','client'))));
 PERFORM pg_temp.check_true((r->>'atmos_fees')::numeric=0 AND (r->>'client_surcharges')::numeric=158.13,'12x 22,59% de 700 repassado ao cliente: '||r::text);
 PERFORM pg_temp.check_true((r#>>'{lines,1,amount_due}')::numeric=858.13 AND r#>>'{lines,1,status}'='ok','acréscimo na parcela: '||r::text);
 -- Nº de parcelas sem taxa cadastrada → a verificar (conta 0); quem paga em branco → conta como ATMOS.
 r:=finance_private.proposal_payment_fees(1000,jsonb_build_object('installments',jsonb_build_array(
  jsonb_build_object('percent',50,'payment_method_id',f.credit,'card_installments',6),
  jsonb_build_object('percent',50,'payment_method_id',f.credit),
  jsonb_build_object('percent',0,'payment_method_id',f.fixed,'fee_payer','atmos'))));
 PERFORM pg_temp.check_true((r->>'missing_rates')::int=1 AND r#>>'{lines,0,status}'='rate_missing' AND (r#>>'{lines,0,fee}')::numeric=0,'6x sem taxa = a verificar: '||r::text);
 PERFORM pg_temp.check_true((r->>'atmos_fees')::numeric=24.95+2.5 AND (r->>'undefined_payer')::int=2,'à vista 4,99% + taxa fixa, a definir conta como ATMOS: '||r::text);
 -- Parcela sem forma não tem taxa.
 r:=finance_private.proposal_payment_fees(1000,'{"installments":[{"percent":100}]}');
 PERFORM pg_temp.check_true((r->>'atmos_fees')::numeric=0 AND r#>>'{lines,0,status}'='no_method','sem forma: '||r::text);
END $$;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM pf_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM pf_fixture),true);
SET LOCAL ROLE authenticated;
CREATE FUNCTION pg_temp.save(pid uuid,terms jsonb,k text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
 RETURN public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=pid),
  'proposal',jsonb_build_object('title','LOCAL taxas','segment','b2c','num_people',1,'num_days',1,'language','pt','tax_percent',0,'payment_terms',terms),
  'items','[{"day_number":1,"day_label":"Dia 1","category":"Experiências","item_name":"LOCAL passeio","item_index":0,"quantity":1,"value":1000,"cost_price":400,"commission_percent":0}]'::jsonb,
  'costs','[]'::jsonb,'days','[]'::jsonb,'accommodations','[]'::jsonb),k);
END $$;

DO $$ DECLARE f record;r jsonb;d jsonb;BEGIN SELECT * INTO f FROM pf_fixture;
 r:=pg_temp.save(NULL,jsonb_build_object('installments',jsonb_build_array(
  jsonb_build_object('label','Reserva','percent',30,'due_rule','Na assinatura','payment_method_id',f.pix,'fee_payer','atmos'),
  jsonb_build_object('label','Saldo','percent',70,'due_rule','5 dias antes','payment_method_id',f.credit,'card_installments',1))),'local-pf-create');
 PERFORM pg_temp.check_true(NOT r ? 'error','save com forma: '||r::text);
 UPDATE pf_fixture SET pid=(r#>>'{data,id}')::uuid; f.pid:=(r#>>'{data,id}')::uuid;
 r:=public.finance_query_v1('proposal.result',jsonb_build_object('proposal_id',f.pid))->'data';
 d:=r->'dre';
 -- Total 1.000 (sem imposto); taxa 70% × 4,99% = 34,93 entra como custo da ATMOS (quem paga a definir).
 PERFORM pg_temp.check_true((d->>'payment_fees')::numeric=34.93 AND (d->>'profit_before_seller')::numeric=1000-400-34.93,'taxa na DRE: '||d::text);
 PERFORM pg_temp.check_true((d#>>'{payment_fee_detail,undefined_payer}')::int=1,'detalhe da taxa: '||d::text);
 -- Cliente paga → sai da DRE, total não muda.
 r:=pg_temp.save(f.pid,jsonb_build_object('installments',jsonb_build_array(
  jsonb_build_object('label','Saldo','percent',100,'due_rule','x','payment_method_id',f.credit,'card_installments',12,'fee_payer','client'))),'local-pf-client');
 PERFORM pg_temp.check_true(NOT r ? 'error','save cliente paga: '||r::text);
 d:=public.finance_query_v1('proposal.result',jsonb_build_object('proposal_id',f.pid))#>'{data,dre}';
 PERFORM pg_temp.check_true((d->>'payment_fees')::numeric=0 AND (d->>'total')::numeric=1000 AND (d#>>'{payment_fee_detail,client_surcharges}')::numeric=225.90,'acréscimo do cliente fora do total e da DRE: '||d::text);
 -- Validações.
 r:=pg_temp.save(f.pid,'{"installments":[{"percent":100,"fee_payer":"lina"}]}','local-pf-bad-payer');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','quem paga inválido: '||r::text);
 r:=pg_temp.save(f.pid,'{"installments":[{"percent":100,"card_installments":13}]}','local-pf-bad-n');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','13x recusado: '||r::text);
 r:=pg_temp.save(f.pid,jsonb_build_object('installments',jsonb_build_array(jsonb_build_object('percent',100,'payment_method_id',gen_random_uuid()))),'local-pf-bad-method');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','forma inexistente: '||r::text);
 -- Parcela antiga (só label/percent/due_rule) continua aceita.
 r:=pg_temp.save(f.pid,'{"installments":[{"label":"Única","percent":100,"due_rule":"x"}]}','local-pf-legacy');
 PERFORM pg_temp.check_true(NOT r ? 'error','parcela antiga: '||r::text);
 -- Editor lê as formas.
 PERFORM pg_temp.check_true((SELECT count(*)>=3 FROM public.finance_payment_methods),'admin lê formas de pagamento');
END $$;
ROLLBACK;
