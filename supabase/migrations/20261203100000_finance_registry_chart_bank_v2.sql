-- Etapa 1 (System Prompt §10, decisões #4 e #6): plano de contas com as 6 naturezas e os campos
-- da planilha "Controle Financeiro e Fechamentos"; excluir conta sem uso; conta bancária com
-- tipo "digital" e saldo de abertura com data; excluir conta bancária sem uso.
BEGIN;

-- 1. Plano de contas: campos da planilha + natureza.
ALTER TABLE public.chart_of_accounts
 ADD COLUMN nature text,
 ADD COLUMN dre_group text,
 ADD COLUMN management_category text,
 ADD COLUMN subcategory text,
 ADD COLUMN in_dre boolean NOT NULL DEFAULT true,
 ADD COLUMN notes text,
 ADD COLUMN classification_key text GENERATED ALWAYS AS (
  CASE WHEN management_category IS NULL OR subcategory IS NULL THEN NULL ELSE management_category||'|'||subcategory END) STORED;

-- Contas existentes: natureza derivada do tipo antigo (income→Receita, expense→Despesa).
UPDATE public.chart_of_accounts SET nature=CASE type WHEN 'income' THEN 'revenue' ELSE 'expense' END WHERE nature IS NULL;
ALTER TABLE public.chart_of_accounts ALTER COLUMN nature SET NOT NULL;
ALTER TABLE public.chart_of_accounts
 ADD CONSTRAINT chart_of_accounts_nature_check CHECK (nature IN ('revenue','deduction','cost','expense','financial_income','non_dre')),
 ADD CONSTRAINT chart_of_accounts_in_dre_check CHECK (in_dre = (nature<>'non_dre'));

-- type continua existindo para quem já lê (relatórios v1, telas): é derivado da natureza.
CREATE FUNCTION finance_private.nature_type(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN n IN ('revenue','financial_income') THEN 'income' WHEN n='non_dre' THEN 'neutral' ELSE 'expense' END $$;

-- 2. Contas bancárias: saldo de abertura com data.
ALTER TABLE public.bank_accounts ADD COLUMN initial_balance_date date;

-- 3. Cadastro (salvar) com os campos novos. Mantém versão otimista e o bloqueio de mudar a
--    natureza de conta já usada.
CREATE OR REPLACE FUNCTION finance_private.directory_save(p jsonb,kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id uuid:=(p->>'id')::uuid;v_version bigint;v_row jsonb;v_old_nature text;
BEGIN
 IF kind='chart' THEN
  PERFORM finance_private.fields(p,ARRAY['id','expected_version','code','name','type','nature','dre_group','management_category','subcategory','notes','parent_id','is_active']);
  -- Hierarchy edits share a lock to prevent A->B / B->A concurrent cycles.
  PERFORM pg_advisory_xact_lock(20261013,760);
  IF v_id IS NOT NULL THEN
   SELECT to_jsonb(a),finance_version,nature INTO v_row,v_version,v_old_nature FROM public.chart_of_accounts a WHERE id=v_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
   IF (p->>'expected_version')::bigint IS DISTINCT FROM v_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
   -- Cliente antigo que só manda type: traduz para natureza.
   IF p ? 'type' AND NOT p ? 'nature' AND p->>'type' IS DISTINCT FROM v_row->>'type' THEN
    p:=p||jsonb_build_object('nature',CASE p->>'type' WHEN 'income' THEN 'revenue' WHEN 'expense' THEN 'expense' ELSE p->>'type' END);END IF;
  ELSE
   v_row:=jsonb_build_object('is_active',true);
   IF NOT p ? 'nature' THEN p:=p||jsonb_build_object('nature',CASE coalesce(p->>'type','expense') WHEN 'income' THEN 'revenue' WHEN 'expense' THEN 'expense' ELSE p->>'type' END);END IF;
  END IF;
  v_row:=(v_row||p)-'type';
  IF length(btrim(coalesce(v_row->>'name',''))) NOT BETWEEN 1 AND 200 OR length(coalesce(v_row->>'code','')) NOT BETWEEN 1 AND 40
   OR coalesce(v_row->>'nature','') NOT IN ('revenue','deduction','cost','expense','financial_income','non_dre')
   OR length(coalesce(v_row->>'dre_group',''))>120 OR length(coalesce(v_row->>'management_category',''))>120
   OR length(coalesce(v_row->>'subcategory',''))>120 OR length(coalesce(v_row->>'notes',''))>1000
   OR jsonb_typeof(v_row->'is_active') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_REQUEST: chart account' USING ERRCODE='22023';END IF;
  IF EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE code=v_row->>'code' AND id IS DISTINCT FROM v_id) THEN RAISE EXCEPTION 'INVALID_REQUEST: duplicate code' USING ERRCODE='22023';END IF;
  IF v_id IS NULL THEN
   INSERT INTO public.chart_of_accounts(code,name,type,nature,in_dre,dre_group,management_category,subcategory,notes,parent_id,is_active)
   VALUES(v_row->>'code',v_row->>'name',finance_private.nature_type(v_row->>'nature'),v_row->>'nature',v_row->>'nature'<>'non_dre',
    nullif(btrim(v_row->>'dre_group'),''),nullif(btrim(v_row->>'management_category'),''),nullif(btrim(v_row->>'subcategory'),''),nullif(btrim(v_row->>'notes'),''),
    (v_row->>'parent_id')::uuid,(v_row->>'is_active')::boolean) RETURNING id INTO v_id;
  ELSE
   IF v_row->>'nature' IS DISTINCT FROM v_old_nature AND (EXISTS(SELECT 1 FROM public.financial_transactions WHERE account_id=v_id) OR EXISTS(SELECT 1 FROM public.proposal_costs WHERE account_id=v_id)) THEN
    RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: referenced account nature' USING ERRCODE='55000';END IF;
   UPDATE public.chart_of_accounts SET code=v_row->>'code',name=v_row->>'name',type=finance_private.nature_type(v_row->>'nature'),nature=v_row->>'nature',in_dre=v_row->>'nature'<>'non_dre',
    dre_group=nullif(btrim(v_row->>'dre_group'),''),management_category=nullif(btrim(v_row->>'management_category'),''),subcategory=nullif(btrim(v_row->>'subcategory'),''),notes=nullif(btrim(v_row->>'notes'),''),
    parent_id=(v_row->>'parent_id')::uuid,is_active=(v_row->>'is_active')::boolean WHERE id=v_id;
  END IF;
  RETURN (SELECT to_jsonb(a)||jsonb_build_object('version',finance_version) FROM public.chart_of_accounts a WHERE id=v_id);
 ELSIF kind='bank' THEN
  PERFORM finance_private.fields(p,ARRAY['id','expected_version','name','bank','agency','account_number','account_type','initial_balance','initial_balance_date','is_active']);
  IF v_id IS NOT NULL THEN
   SELECT to_jsonb(b),finance_version INTO v_row,v_version FROM public.bank_accounts b WHERE id=v_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
   IF (p->>'expected_version')::bigint IS DISTINCT FROM v_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
  ELSE v_row:=jsonb_build_object('bank','','agency','','account_number','','account_type','checking','initial_balance','0','is_active',true);END IF;
  v_row:=v_row||p;
  IF length(btrim(coalesce(v_row->>'name',''))) NOT BETWEEN 1 AND 200 OR length(v_row->>'bank')>100 OR length(v_row->>'agency')>40 OR length(v_row->>'account_number')>80
   OR v_row->>'account_type' NOT IN ('checking','savings','digital','cash','investment') OR jsonb_typeof(v_row->'is_active') IS DISTINCT FROM 'boolean'
   OR coalesce(v_row->>'initial_balance','0') !~ '^-?[0-9]{1,13}(\.[0-9]{1,2})?$'
   OR (v_row->>'initial_balance_date' IS NOT NULL AND v_row->>'initial_balance_date' !~ '^\d{4}-\d{2}-\d{2}$') THEN RAISE EXCEPTION 'INVALID_REQUEST: bank account' USING ERRCODE='22023';END IF;
  IF v_id IS NULL THEN
   INSERT INTO public.bank_accounts(name,bank,agency,account_number,account_type,initial_balance,initial_balance_date,is_active)
   VALUES(v_row->>'name',v_row->>'bank',v_row->>'agency',v_row->>'account_number',v_row->>'account_type',coalesce(v_row->>'initial_balance','0')::numeric,(v_row->>'initial_balance_date')::date,(v_row->>'is_active')::boolean) RETURNING id INTO v_id;
  ELSE UPDATE public.bank_accounts SET name=v_row->>'name',bank=v_row->>'bank',agency=v_row->>'agency',account_number=v_row->>'account_number',account_type=v_row->>'account_type',
   initial_balance=coalesce(v_row->>'initial_balance','0')::numeric,initial_balance_date=(v_row->>'initial_balance_date')::date,is_active=(v_row->>'is_active')::boolean WHERE id=v_id;END IF;
  RETURN (SELECT jsonb_build_object('id',id,'name',name,'bank',bank,'account_type',account_type,'initial_balance',initial_balance::text,'initial_balance_date',initial_balance_date,'is_active',is_active,'version',finance_version) FROM public.bank_accounts WHERE id=v_id);
 END IF;
 RAISE EXCEPTION 'INVALID_REQUEST: directory kind' USING ERRCODE='22023';
END $$;

-- 4. Excluir: só conta sem uso (ERP 5.2). Conta usada → inativar.
CREATE FUNCTION finance_private.directory_delete(p jsonb,kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id uuid:=(p->>'id')::uuid;v_version bigint;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['id','expected_version']);
 IF v_id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: id' USING ERRCODE='22023';END IF;
 IF kind='chart' THEN
  PERFORM pg_advisory_xact_lock(20261013,760);
  SELECT finance_version INTO v_version FROM public.chart_of_accounts WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM v_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
  IF EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE parent_id=v_id) THEN RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: account has child accounts' USING ERRCODE='55000';END IF;
  -- O gatilho account_guard recusa contas com lançamento ou custo de proposta.
  DELETE FROM public.chart_of_accounts WHERE id=v_id;
 ELSIF kind='bank' THEN
  SELECT finance_version INTO v_version FROM public.bank_accounts WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM v_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
  IF EXISTS(SELECT 1 FROM public.financial_transactions WHERE bank_account_id=v_id) OR EXISTS(SELECT 1 FROM public.finance_settlements WHERE bank_account_id=v_id)
   OR EXISTS(SELECT 1 FROM public.bank_reconciliation_lines WHERE bank_account_id=v_id) OR EXISTS(SELECT 1 FROM public.finance_bank_batches WHERE bank_account_id=v_id) THEN
   RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: deactivate referenced bank account' USING ERRCODE='55000';END IF;
  DELETE FROM public.bank_accounts WHERE id=v_id;
 ELSE RAISE EXCEPTION 'INVALID_REQUEST: directory kind' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('id',v_id,'deleted',true);
END $$;

-- 5. Listagens com os campos novos.
DO $$ DECLARE def text;BEGIN
 def:=pg_get_functiondef('finance_private.directory_list(jsonb,text)'::regprocedure);
 def:=replace(def,'SELECT id,code,name,type,parent_id,is_active,finance_version AS version FROM public.chart_of_accounts',
  'SELECT id,code,name,type,nature,in_dre,dre_group,management_category,subcategory,classification_key,notes,parent_id,is_active,finance_version AS version FROM public.chart_of_accounts');
 def:=replace(def,'SELECT id,name,bank,account_type,is_active,finance_version AS version FROM public.bank_accounts',
  'SELECT id,name,bank,account_type,initial_balance::text AS initial_balance,initial_balance_date,is_active,finance_version AS version FROM public.bank_accounts');
 EXECUTE def;
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 def:=replace(def,'WHEN ''chart.save''', E'WHEN ''chart.delete'' THEN v_result:=finance_private.directory_delete(p_payload,''chart'');\n   WHEN ''bank.account.delete'' THEN v_result:=finance_private.directory_delete(p_payload,''bank'');\n   WHEN ''chart.save''');
 EXECUTE def;
END $$;

-- 6. Plano de contas da planilha (28 contas). Só insere código que ainda não existe; código já
--    existente fica como está e deve ser revisado na ida para produção (System Prompt §9).
INSERT INTO public.chart_of_accounts(code,name,type,nature,in_dre,dre_group,management_category,subcategory,notes)
SELECT s.code,s.subcategory,finance_private.nature_type(s.nature),s.nature,s.nature<>'non_dre',s.dre_group,s.category,s.subcategory,s.notes
FROM (VALUES
 ('1.01.001','Receita bruta','Receita operacional','Venda principal','revenue','Venda de roteiros, experiências e projetos'),
 ('1.01.002','Receita bruta','Receita operacional','Pré-produção','revenue','Receita adicional de pré-produção'),
 ('1.01.003','Receita bruta','Receita operacional','Comissão','revenue','Comissões recebidas'),
 ('1.01.004','Receita bruta','Receita operacional','Extras','revenue','Extras cobrados do cliente'),
 ('2.01.001','Deduções da receita','Impostos sobre receita','DAS','deduction','DAS / Simples Nacional sobre a receita'),
 ('3.01.001','Custos diretos','Custo direto','Hospedagem','cost','Hospedagem vinculada ao projeto'),
 ('3.01.002','Custos diretos','Custo direto','Transporte e transfer','cost','Vans, transfers e transporte contratado'),
 ('3.01.003','Custos diretos','Custo direto','Guias e benefícios','cost','Guias e benefícios vinculados ao projeto'),
 ('3.01.004','Custos diretos','Custo direto','Ingressos e atrações','cost','Ingressos e taxas de visitação'),
 ('3.01.005','Custos diretos','Custo direto','Alimentação','cost','Alimentos, lanches e refeições do projeto'),
 ('3.01.006','Custos diretos','Custo direto','Experiências e entretenimento','cost','Experiências e entretenimento do projeto'),
 ('3.01.007','Custos diretos','Custo direto','Segurança e seguro aventura','cost','Seguro aventura, resgatista e segurança'),
 ('3.01.008','Custos diretos','Custo direto','Veículos, combustível e estacionamento','cost','Veículos e despesas diretamente vinculadas ao projeto'),
 ('3.01.009','Custos diretos','Custo direto','Materiais e welcome kit','cost','Materiais, brindes e itens do welcome kit'),
 ('3.01.010','Custos diretos','Custo direto','Produção e logística','cost','Produção e logística específicas do projeto'),
 ('4.01.001','Despesas operacionais','Despesas fixas','Contabilidade','expense','Mensalidade do escritório contábil'),
 ('4.01.002','Despesas operacionais','Despesas fixas','Seguros gerais','expense','Seguros gerais da ATMOS'),
 ('4.02.001','Despesas operacionais','Despesas operacionais','Viagens e representação','expense','Viagens e representação sem vínculo direto com projeto'),
 ('4.02.002','Despesas operacionais','Despesas operacionais','Extras','expense','Pequenos custos e despesas diversas da ATMOS'),
 ('4.03.001','Despesas operacionais','Pró-labore','Sócios','expense','Pró-labore dos sócios'),
 ('4.03.002','Despesas operacionais','Encargos sociais','INSS','expense','INSS relacionado ao pró-labore'),
 ('5.01.001','Resultado financeiro','Receita financeira','Rendimento bancário','financial_income','Rendimento líquido da conta bancária'),
 ('6.01.001','Não DRE','Transferência entre contas','Entre contas ATMOS','non_dre','Movimento entre contas da própria ATMOS'),
 ('6.02.001','Não DRE','Aporte','Aporte de sócios','non_dre','Entrada de capital dos sócios'),
 ('6.03.001','Não DRE','Adiantamento / reembolso a receber','Reembolso a receber','non_dre','Valor pago pela ATMOS a recuperar'),
 ('6.04.001','Não DRE','Reembolso a pagar','Reembolso a sócio ou fornecedor','non_dre','Valor devido pela ATMOS por despesa paga por terceiro'),
 ('6.05.001','Não DRE','Adiantamento','Adiantamento a fornecedor','non_dre','Adiantamento ainda sem apropriação definitiva'),
 ('6.06.001','Não DRE','Retirada de sócios','Retirada','non_dre','Retirada distinta de pró-labore')
) AS s(code,dre_group,category,subcategory,nature,notes)
WHERE NOT EXISTS(SELECT 1 FROM public.chart_of_accounts a WHERE a.code=s.code);

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA finance_private FROM PUBLIC,anon,authenticated;
COMMIT;
