-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 8.3 (decisão #18 item 3, §5.7): regime da ATMOS por período, regime do fornecedor, crédito CBS/IBS por nota
-- (só no regime por fora, pela regra do regime do fornecedor), código de classificação nas emitidas e relatório mensal.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.err(r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF r#>>'{error,code}' IS DISTINCT FROM code THEN RAISE EXCEPTION 'ASSERT: % esperava % → %',label,code,r; END IF; END $$;
CREATE FUNCTION pg_temp.q(a text,p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb; BEGIN r:=public.finance_query_v1(a,p); IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: query % → %',a,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.cerr(a text,p jsonb,k text,label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN r:=public.finance_command_v1(a,p,k);
 IF r#>>'{error,code}'='MODULE_FORBIDDEN' THEN RETURN; END IF;
 RAISE EXCEPTION 'ASSERT: % esperava recusa → %',label,r;
EXCEPTION WHEN insufficient_privilege THEN RETURN;
END $$;
CREATE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.sub',u::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true); $$;
CREATE FUNCTION pg_temp.credit(i uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
 SELECT finance_private.doc_credit(d) FROM public.finance_documents d WHERE d.id=i $$;
CREATE FUNCTION pg_temp.exec(sql text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN EXECUTE sql; END $$;
CREATE FUNCTION pg_temp.regime(d date) RETURNS public.finance_tax_regimes LANGUAGE sql SECURITY DEFINER AS $$ SELECT * FROM public.finance_tax_regimes WHERE start_date=d $$;
CREATE FUNCTION pg_temp.rver(k text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.finance_cbs_ibs_credit_rules WHERE supplier_regime=k $$;

CREATE TEMP TABLE tx_fixture (admin_id uuid, acc_id uuid, supplier_id uuid, tx uuid, doc_in uuid, doc_in2 uuid, doc_out uuid, doc_old uuid);
INSERT INTO tx_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT u,u::text||'@example.invalid' FROM tx_fixture,unnest(ARRAY[admin_id,acc_id]) u;
INSERT INTO public.user_roles(user_id,role) SELECT u,'admin'::app_role FROM tx_fixture,unnest(ARRAY[admin_id,acc_id]) u;
INSERT INTO public.admin_permissions(user_id,allowed_modules,finance_role) SELECT acc_id,ARRAY['financeiro'],'contabilidade' FROM tx_fixture;
INSERT INTO public.suppliers(id,name,cnpj) SELECT supplier_id,'LOCAL Transportes','11.222.333/0001-81' FROM tx_fixture;
-- Conta do fornecedor (para o regime pela ligação) e notas montadas direto (o envio do arquivo é coberto em finance_v2_documents).
INSERT INTO public.financial_transactions(id,type,description,amount,due_date,status,supplier_id,finance_managed)
 SELECT tx,'payable','LOCAL Transfer',1000,'2027-02-10','pending',supplier_id,true FROM tx_fixture;
INSERT INTO public.finance_documents(id,kind,direction,number,issue_date,issuer_name,amount,tax_base,cbs,ibs,storage_path,file_name)
 SELECT doc_in,'nfse','recebido','10','2027-02-05','LOCAL Transportes',1000,1000,9.00,1.00,'local/in.pdf','in.pdf' FROM tx_fixture;
INSERT INTO public.finance_documents(id,kind,direction,number,issue_date,issuer_name,issuer_document,amount,cbs,ibs,storage_path,file_name)
 SELECT doc_in2,'nfe','recebido','11','2027-02-20','LOCAL Mercado','11222333000181',200,1.80,0.20,'local/in2.pdf','in2.pdf' FROM tx_fixture;
INSERT INTO public.finance_documents(id,kind,direction,number,issue_date,issuer_name,amount,cbs,ibs,storage_path,file_name)
 SELECT doc_out,'nfse','emitido','5','2027-02-25','ATMOS',5000,45.00,5.00,'local/out.pdf','out.pdf' FROM tx_fixture;
INSERT INTO public.finance_documents(id,kind,direction,number,issue_date,issuer_name,amount,cbs,ibs,storage_path,file_name)
 SELECT doc_old,'nfse','recebido','9','2026-10-05','LOCAL Antigo',300,2.70,0.30,'local/old.pdf','old.pdf' FROM tx_fixture;
INSERT INTO public.finance_document_links(document_id,transaction_id) SELECT doc_in,tx FROM tx_fixture;
GRANT SELECT ON tx_fixture TO authenticated;
SELECT pg_temp.as_user((SELECT admin_id FROM tx_fixture));
SET LOCAL ROLE authenticated;

-- 1. Sem regime cadastrado: crédito a verificar.
DO $$ DECLARE f record; c jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 c:=pg_temp.credit(f.doc_in);
 PERFORM pg_temp.check_true(c->>'status'='a_verificar' AND c->>'reason' LIKE 'Regime da ATMOS%','sem regime: '||c::text);
 PERFORM pg_temp.check_true(pg_temp.credit(f.doc_out) IS NULL,'nota emitida não tem crédito');
END $$;

-- 2. Regimes: Simples por dentro desde 01/2026, por fora desde 01/2027. Validações.
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 PERFORM pg_temp.err(public.finance_command_v1('tax_regime.save',jsonb_build_object('start_date','2026-01-15','regime','simples_dentro'),'local-tx-1'),'INVALID_REQUEST','início fora do dia 1');
 PERFORM pg_temp.err(public.finance_command_v1('tax_regime.save',jsonb_build_object('start_date','2026-01-01','regime','lucro'),'local-tx-2'),'INVALID_REQUEST','regime inválido');
 PERFORM pg_temp.ok(public.finance_command_v1('tax_regime.save',jsonb_build_object('start_date','2026-01-01','regime','simples_dentro','notes','LOCAL'),'local-tx-3'),'por dentro');
 PERFORM pg_temp.err(public.finance_command_v1('tax_regime.save',jsonb_build_object('start_date','2026-01-01','regime','simples_fora'),'local-tx-4'),'INVALID_REQUEST','início repetido');
 PERFORM pg_temp.ok(public.finance_command_v1('tax_regime.save',jsonb_build_object('start_date','2027-01-01','regime','simples_fora'),'local-tx-5'),'por fora');
 d:=pg_temp.q('tax.config','{}');
 PERFORM pg_temp.check_true(jsonb_array_length(d->'regimes')=2 AND jsonb_array_length(d->'rules')=3 AND d->>'cbs_rate' IS NULL,'config: '||d::text);
 PERFORM pg_temp.check_true(pg_temp.credit(f.doc_old)->>'status'='nao_aproveitavel','nota de 2026: Simples por dentro não aproveita');
END $$;

-- 3. Por fora: regime do fornecedor e regra de crédito.
DO $$ DECLARE f record; c jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 c:=pg_temp.credit(f.doc_in);
 PERFORM pg_temp.check_true(c->>'status'='a_verificar' AND c->>'reason' LIKE 'Regime do fornecedor%','fornecedor sem regime: '||c::text);
 PERFORM pg_temp.exec(format('UPDATE public.suppliers SET tax_regime=%L WHERE id=%L','regular',f.supplier_id));
 c:=pg_temp.credit(f.doc_in);
 PERFORM pg_temp.check_true(c->>'status'='a_verificar' AND c->>'supplier_regime'='regular' AND c->>'reason' LIKE 'Regra de crédito%','regra a verificar: '||c::text);
 PERFORM pg_temp.err(public.finance_command_v1('cbs_ibs_rule.save',jsonb_build_object('supplier_regime','regular','expected_version',pg_temp.rver('regular'),'credit_percent','101'),'local-tx-6'),'INVALID_REQUEST','% acima de 100');
 PERFORM pg_temp.ok(public.finance_command_v1('cbs_ibs_rule.save',jsonb_build_object('supplier_regime','regular','expected_version',pg_temp.rver('regular'),'credit_percent','100'),'local-tx-7'),'regra regular');
 c:=pg_temp.credit(f.doc_in);
 PERFORM pg_temp.check_true(c->>'status'='aproveitavel' AND c->>'amount'='10.00','crédito 9 + 1: '||c::text);
 -- Segunda nota: fornecedor achado pelo CNPJ; regime da nota (MEI) prevalece sobre o cadastro.
 PERFORM pg_temp.check_true(pg_temp.credit(f.doc_in2)->>'amount'='2.00','regime pelo CNPJ do emitente');
 PERFORM pg_temp.ok(public.finance_command_v1('cbs_ibs_rule.save',jsonb_build_object('supplier_regime','mei','expected_version',pg_temp.rver('mei'),'credit_percent','0'),'local-tx-8'),'regra MEI');
 PERFORM pg_temp.exec(format('UPDATE public.finance_documents SET supplier_regime=%L WHERE id=%L','mei',f.doc_in2));
 c:=pg_temp.credit(f.doc_in2);
 PERFORM pg_temp.check_true(c->>'status'='nao_aproveitavel' AND c->>'amount'='0.00','MEI sem crédito: '||c::text);
END $$;

-- 4. Documento grava regime e código de classificação; leitura devolve o crédito.
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 PERFORM pg_temp.err(public.finance_command_v1('document.save',jsonb_build_object('document_id',f.doc_out,'expected_version',1,'supplier_regime','lucro'),'local-tx-9'),'INVALID_REQUEST','regime do emitente inválido');
 d:=pg_temp.ok(public.finance_command_v1('document.save',jsonb_build_object('document_id',f.doc_out,'expected_version',1,'tax_classification_code','000001'),'local-tx-10'),'código');
 PERFORM pg_temp.check_true(d->>'tax_classification_code'='000001','código gravado: '||left(d::text,300));
 d:=pg_temp.ok(public.finance_command_v1('document.save',jsonb_build_object('document_id',f.doc_in,'expected_version',1,'notes','LOCAL'),'local-tx-15'),'nota recebida');
 PERFORM pg_temp.check_true(d#>>'{cbs_ibs_credit,amount}'='10.00' AND d->>'effective_supplier_regime'='regular','leitura com crédito: '||left(d::text,400));
END $$;

-- 5. Relatório do mês e alíquotas.
DO $$ DECLARE f record; r jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 r:=pg_temp.q('report.cbs_ibs',jsonb_build_object('month','2027-02-01'));
 PERFORM pg_temp.check_true(r->>'atmos_regime'='simples_fora' AND jsonb_array_length(r->'received')=2 AND jsonb_array_length(r->'emitted')=1,'linhas: '||r::text);
 PERFORM pg_temp.check_true(r#>>'{totals,credit}'='10.00' AND r#>>'{totals,received_cbs}'='10.80' AND r#>>'{totals,emitted_cbs}'='45.00'
  AND (r#>>'{totals,emitted_without_code}')::int=0 AND (r#>>'{totals,to_verify}')::int=0,'totais: '||(r->'totals')::text);
 BEGIN
  PERFORM public.finance_query_v1('report.cbs_ibs',jsonb_build_object('month','2027-02-10'));
  RAISE EXCEPTION 'ASSERT: mês fora do dia 1 deveria ser recusado';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 r:=pg_temp.ok(public.finance_command_v1('cbs_ibs_rates.save',jsonb_build_object('expected_version',(pg_temp.q('tax.config','{}')#>>'{settings,version}')::bigint,'cbs_rate','8.80','ibs_rate',NULL),'local-tx-11'),'alíquotas');
 PERFORM pg_temp.check_true(r->>'cbs_rate'='8.80' AND r->>'ibs_rate' IS NULL,'alíquotas: '||r::text);
END $$;

-- 6. Contabilidade só lê e exporta: vê o relatório, não muda regime nem regra.
SELECT pg_temp.as_user((SELECT acc_id FROM tx_fixture));
DO $$ DECLARE f record; BEGIN SELECT * INTO f FROM tx_fixture;
 PERFORM pg_temp.q('report.cbs_ibs',jsonb_build_object('month','2027-02-01'));
 PERFORM pg_temp.cerr('tax_regime.save',jsonb_build_object('start_date','2028-01-01','regime','simples_dentro'),'local-tx-12','contabilidade não muda regime');
 PERFORM pg_temp.cerr('cbs_ibs_rule.save',jsonb_build_object('supplier_regime','simples','expected_version',1,'credit_percent','50'),'local-tx-13','contabilidade não muda regra');
END $$;

-- 7. Excluir regime.
SELECT pg_temp.as_user((SELECT admin_id FROM tx_fixture));
DO $$ DECLARE r public.finance_tax_regimes; BEGIN
 r:=pg_temp.regime('2027-01-01');
 PERFORM pg_temp.ok(public.finance_command_v1('tax_regime.delete',jsonb_build_object('id',r.id,'expected_version',r.finance_version),'local-tx-14'),'excluir');
 PERFORM pg_temp.check_true(pg_temp.q('report.cbs_ibs',jsonb_build_object('month','2027-02-01'))->>'atmos_regime'='simples_dentro','volta a valer o anterior');
END $$;
ROLLBACK;
