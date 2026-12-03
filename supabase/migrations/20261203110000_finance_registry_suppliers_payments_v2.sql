-- Etapa 1, parte 2 (System Prompt §10, decisão #7): fornecedores com dados fiscais e dados
-- bancários restritos, alerta de conta de terceiro, endereço fiscal do cliente, formas de
-- pagamento com taxas e conta padrão por categoria do catálogo.
BEGIN;

-- 1. Fornecedores: campos fiscais da aba "Fornecedores" da planilha base.
ALTER TABLE public.suppliers
 ADD COLUMN person_type text CHECK (person_type IN ('PF','PJ')),
 ADD COLUMN legal_name text,
 ADD COLUMN cpf text,
 ADD COLUMN city text,
 ADD COLUMN fiscal_address text,
 ADD COLUMN issues_invoice boolean,          -- NULL = a verificar
 ADD COLUMN document_required boolean,       -- documento exigido antes do pagamento; NULL = a verificar
 ADD COLUMN bank_third_party boolean;        -- mantido pelo sistema; NULL = sem dados para comparar

-- 2. Dados bancários em tabela própria, lida e gravada só por administrador completo (sócios).
CREATE TABLE public.supplier_bank_accounts (
 supplier_id uuid PRIMARY KEY REFERENCES public.suppliers(id) ON DELETE CASCADE,
 holder_name text, holder_document text,
 bank_name text, bank_agency text, bank_account text, account_kind text,
 pix_key_type text, pix_key text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (length(coalesce(holder_name,''))<=200 AND length(coalesce(holder_document,''))<=40 AND length(coalesce(bank_name,''))<=120
  AND length(coalesce(bank_agency,''))<=40 AND length(coalesce(bank_account,''))<=80 AND length(coalesce(account_kind,''))<=60
  AND length(coalesce(pix_key_type,''))<=40 AND length(coalesce(pix_key,''))<=200)
);
ALTER TABLE public.supplier_bank_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_bank_accounts FROM anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.supplier_bank_accounts TO authenticated;
CREATE POLICY "Full admins manage supplier bank data" ON public.supplier_bank_accounts FOR ALL TO authenticated
 USING (public.is_full_admin(auth.uid())) WITH CHECK (public.is_full_admin(auth.uid()));

CREATE FUNCTION finance_private.doc_digits(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT nullif(regexp_replace(coalesce(t,''),'[^0-9]','','g'),'') $$;

-- Conta de terceiro: o CPF/CNPJ do titular não é o CPF nem o CNPJ do fornecedor.
-- Sem documento do titular ou do fornecedor não há como comparar → NULL ("a verificar").
CREATE FUNCTION finance_private.supplier_third_party(p_cpf text,p_cnpj text,p_holder text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN finance_private.doc_digits(p_holder) IS NULL
  OR coalesce(finance_private.doc_digits(p_cpf),finance_private.doc_digits(p_cnpj)) IS NULL THEN NULL
  ELSE finance_private.doc_digits(p_holder) IS DISTINCT FROM finance_private.doc_digits(p_cpf)
   AND finance_private.doc_digits(p_holder) IS DISTINCT FROM finance_private.doc_digits(p_cnpj) END $$;

CREATE FUNCTION finance_private.supplier_bank_flag() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE sid uuid:=CASE WHEN TG_OP='DELETE' THEN OLD.supplier_id ELSE NEW.supplier_id END;
BEGIN
 IF TG_OP<>'DELETE' THEN NEW.updated_at:=now();END IF;
 UPDATE public.suppliers s SET bank_third_party=CASE WHEN TG_OP='DELETE' THEN NULL ELSE finance_private.supplier_third_party(s.cpf,s.cnpj,NEW.holder_document) END WHERE s.id=sid;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER supplier_bank_flag BEFORE INSERT OR UPDATE OR DELETE ON public.supplier_bank_accounts FOR EACH ROW EXECUTE FUNCTION finance_private.supplier_bank_flag();

CREATE FUNCTION finance_private.supplier_doc_flag() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 NEW.bank_third_party:=finance_private.supplier_third_party(NEW.cpf,NEW.cnpj,(SELECT holder_document FROM public.supplier_bank_accounts WHERE supplier_id=NEW.id));
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_doc_flag BEFORE UPDATE OF cpf,cnpj ON public.suppliers FOR EACH ROW EXECUTE FUNCTION finance_private.supplier_doc_flag();

-- Quem ainda grava banco/Pix nas colunas antigas de suppliers (padrão '') (tela de fornecedores antiga,
-- comando supplier.link da v1) continua funcionando: o dado vai para a tabela restrita e a
-- coluna antiga é limpa.
CREATE FUNCTION finance_private.supplier_bank_move() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 INSERT INTO public.supplier_bank_accounts(supplier_id,bank_name,bank_agency,bank_account,pix_key)
 VALUES(NEW.id,nullif(btrim(NEW.bank_name),''),nullif(btrim(NEW.bank_agency),''),nullif(btrim(NEW.bank_account),''),nullif(btrim(NEW.pix_key),''))
 ON CONFLICT(supplier_id) DO UPDATE SET
  bank_name=coalesce(EXCLUDED.bank_name,supplier_bank_accounts.bank_name),bank_agency=coalesce(EXCLUDED.bank_agency,supplier_bank_accounts.bank_agency),
  bank_account=coalesce(EXCLUDED.bank_account,supplier_bank_accounts.bank_account),pix_key=coalesce(EXCLUDED.pix_key,supplier_bank_accounts.pix_key);
 UPDATE public.suppliers SET pix_key='',bank_name='',bank_agency='',bank_account='' WHERE id=NEW.id;
 RETURN NULL;
END $$;
CREATE TRIGGER supplier_bank_move AFTER INSERT OR UPDATE OF pix_key,bank_name,bank_agency,bank_account ON public.suppliers FOR EACH ROW
 WHEN (nullif(btrim(NEW.pix_key),'') IS NOT NULL OR nullif(btrim(NEW.bank_name),'') IS NOT NULL OR nullif(btrim(NEW.bank_agency),'') IS NOT NULL OR nullif(btrim(NEW.bank_account),'') IS NOT NULL)
 EXECUTE FUNCTION finance_private.supplier_bank_move();

-- Dados bancários já existentes saem de suppliers (dispara supplier_bank_move).
UPDATE public.suppliers SET pix_key=pix_key WHERE nullif(btrim(pix_key),'') IS NOT NULL OR nullif(btrim(bank_name),'') IS NOT NULL OR nullif(btrim(bank_agency),'') IS NOT NULL OR nullif(btrim(bank_account),'') IS NOT NULL;

-- 3. Clientes (prospects): endereço fiscal. Tipo B2B/B2C já é prospects.segment.
ALTER TABLE public.prospects ADD COLUMN fiscal_address text CHECK (length(fiscal_address)<=500);

-- 4. Formas de pagamento (5.14 item 7.2). Taxas em % (4,99 = 4,99%). NULL = a verificar.
CREATE TABLE public.finance_payment_methods (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 120),
 fee_percent numeric(7,4) CHECK (fee_percent BETWEEN 0 AND 100),
 fee_fixed numeric(12,2) CHECK (fee_fixed >= 0),
 installment_fees jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(installment_fees)='object'),
 settlement_days integer CHECK (settlement_days BETWEEN 0 AND 365),
 fee_payer text CHECK (fee_payer IN ('atmos','client')),   -- NULL = a definir
 bank_account_id uuid REFERENCES public.bank_accounts(id),
 notes text CHECK (length(notes)<=1000),
 is_active boolean NOT NULL DEFAULT true,
 finance_version bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_payment_methods FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_payment_methods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_payment_methods FROM anon,authenticated;

INSERT INTO public.finance_payment_methods(name,fee_percent,installment_fees,notes) VALUES
 ('Pix – conta Nubank PJ',0,'{}','Sem taxa para receber Pix na conta PJ (confirmar no app).'),
 ('Pix – maquininha PagBank',0.99,'{}','Plano base 0,99% (há promoção a 0%). A verificar no contrato.'),
 ('Débito – maquininha PagBank',2.39,'{}','Plano base, Visa/Mastercard. Varia por faturamento e prazo. A verificar.'),
 ('Crédito – maquininha PagBank',4.99,'{"12":22.59}','À vista 4,99%; 12x 22,59% com antecipação. Parcelas intermediárias têm taxas próprias. A verificar.');

-- 5. Conta padrão por categoria do catálogo (5.2). Sem conta = "A verificar".
CREATE TABLE public.finance_category_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 key text NOT NULL UNIQUE,
 label text NOT NULL,
 account_id uuid REFERENCES public.chart_of_accounts(id),
 sort integer NOT NULL DEFAULT 0,
 notes text CHECK (length(notes)<=1000),
 finance_version bigint NOT NULL DEFAULT 1
);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_category_accounts FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_category_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_category_accounts FROM anon,authenticated;

INSERT INTO public.finance_category_accounts(key,label,sort,account_id,notes)
SELECT c.key,c.label,c.sort,(SELECT id FROM public.chart_of_accounts WHERE code=c.code),c.notes FROM (VALUES
 ('venda_principal','Venda principal',10,'1.01.001',NULL),
 ('extras','Extras',20,'1.01.004',NULL),
 ('comissao_recebida','Comissão recebida',30,'1.01.003',NULL),
 ('hospedagem','Hospedagem',40,'3.01.001',NULL),
 ('transporte','Transporte',50,'3.01.002',NULL),
 ('cachoeiras','Cachoeiras / ingressos',60,'3.01.004',NULL),
 ('lanche','Lanche',70,'3.01.005',NULL),
 ('welcome_kit','Welcome kit',80,'3.01.009',NULL),
 ('guias','Guias',90,NULL,'A confirmar com a contabilidade.'),
 ('experiencias','Experiências',100,NULL,'A confirmar com a contabilidade.'),
 ('audiovisual','Audiovisual',110,NULL,'A confirmar com a contabilidade.'),
 ('servicos_extras','Serviços Extras',120,NULL,'A confirmar com a contabilidade.')
) c(key,label,sort,code,notes);

-- Tipo de produto do catálogo (e subtipo de serviço) → categoria. Só os casos diretos;
-- o resto fica sem categoria até alguém escolher na tela.
CREATE TABLE public.finance_product_category_map (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 product_type text NOT NULL,
 product_category text NOT NULL DEFAULT '',
 category_key text NOT NULL REFERENCES public.finance_category_accounts(key),
 UNIQUE (product_type,product_category)
);
ALTER TABLE public.finance_product_category_map ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_product_category_map FROM anon,authenticated;
INSERT INTO public.finance_product_category_map(product_type,product_category,category_key) VALUES
 ('waterfall','','cachoeiras'),('experience','','experiencias'),('accommodation','','hospedagem'),
 ('service','lanche','lanche'),('service','transfer','transporte'),('service','drone','audiovisual');

-- 6. Comandos e consultas.
CREATE FUNCTION finance_private.registry_save(p jsonb,kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id uuid:=(p->>'id')::uuid;v_version bigint;v_row jsonb;k text;v jsonb;
BEGIN
 IF kind='payment_method' THEN
  PERFORM finance_private.fields(p,ARRAY['id','expected_version','name','fee_percent','fee_fixed','installment_fees','settlement_days','fee_payer','bank_account_id','notes','is_active']);
  IF v_id IS NOT NULL THEN
   SELECT to_jsonb(m),finance_version INTO v_row,v_version FROM public.finance_payment_methods m WHERE id=v_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
   IF (p->>'expected_version')::bigint IS DISTINCT FROM v_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
  ELSE v_row:=jsonb_build_object('installment_fees','{}'::jsonb,'is_active',true);END IF;
  v_row:=v_row||(p-'id'-'expected_version');
  IF length(btrim(coalesce(v_row->>'name',''))) NOT BETWEEN 1 AND 120
   OR coalesce(v_row->>'fee_percent','0') !~ '^[0-9]{1,3}(\.[0-9]{1,4})?$' OR coalesce(v_row->>'fee_fixed','0') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
   OR coalesce(v_row->>'settlement_days','0') !~ '^[0-9]{1,3}$' OR (v_row->>'fee_payer' IS NOT NULL AND v_row->>'fee_payer' NOT IN ('atmos','client'))
   OR jsonb_typeof(v_row->'installment_fees') IS DISTINCT FROM 'object' OR jsonb_typeof(v_row->'is_active') IS DISTINCT FROM 'boolean'
   OR length(coalesce(v_row->>'notes',''))>1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: payment method' USING ERRCODE='22023';END IF;
  FOR k,v IN SELECT * FROM jsonb_each(v_row->'installment_fees') LOOP
   IF k !~ '^([2-9]|1[0-2])$' OR jsonb_typeof(v) NOT IN ('string','number') OR v#>>'{}' !~ '^[0-9]{1,3}(\.[0-9]{1,4})?$' OR (v#>>'{}')::numeric>100 THEN
    RAISE EXCEPTION 'INVALID_REQUEST: installment fees' USING ERRCODE='22023';END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM public.finance_payment_methods WHERE lower(btrim(name))=lower(btrim(v_row->>'name')) AND id IS DISTINCT FROM v_id) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: duplicate name' USING ERRCODE='22023';END IF;
  IF v_id IS NULL THEN
   INSERT INTO public.finance_payment_methods(name,fee_percent,fee_fixed,installment_fees,settlement_days,fee_payer,bank_account_id,notes,is_active)
   VALUES(btrim(v_row->>'name'),(v_row->>'fee_percent')::numeric,(v_row->>'fee_fixed')::numeric,
    (SELECT coalesce(jsonb_object_agg(e.key,(e.value#>>'{}')::numeric),'{}') FROM jsonb_each(v_row->'installment_fees') e),
    (v_row->>'settlement_days')::integer,v_row->>'fee_payer',(v_row->>'bank_account_id')::uuid,nullif(btrim(v_row->>'notes'),''),(v_row->>'is_active')::boolean) RETURNING id INTO v_id;
  ELSE
   UPDATE public.finance_payment_methods SET name=btrim(v_row->>'name'),fee_percent=(v_row->>'fee_percent')::numeric,fee_fixed=(v_row->>'fee_fixed')::numeric,
    installment_fees=(SELECT coalesce(jsonb_object_agg(e.key,(e.value#>>'{}')::numeric),'{}') FROM jsonb_each(v_row->'installment_fees') e),
    settlement_days=(v_row->>'settlement_days')::integer,fee_payer=v_row->>'fee_payer',bank_account_id=(v_row->>'bank_account_id')::uuid,
    notes=nullif(btrim(v_row->>'notes'),''),is_active=(v_row->>'is_active')::boolean WHERE id=v_id;
  END IF;
  RETURN (SELECT finance_private.payment_method_json(m) FROM public.finance_payment_methods m WHERE id=v_id);
 ELSIF kind='category_account' THEN
  PERFORM finance_private.fields(p,ARRAY['id','expected_version','account_id','notes']);
  SELECT finance_version INTO v_version FROM public.finance_category_accounts WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM v_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
  IF p->>'account_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE id=(p->>'account_id')::uuid AND is_active) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: account' USING ERRCODE='22023';END IF;
  IF length(coalesce(p->>'notes',''))>1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: notes' USING ERRCODE='22023';END IF;
  UPDATE public.finance_category_accounts SET account_id=(p->>'account_id')::uuid,
   notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END WHERE id=v_id;
  RETURN (SELECT jsonb_build_object('id',id,'key',key,'label',label,'account_id',account_id,'notes',notes,'version',finance_version) FROM public.finance_category_accounts WHERE id=v_id);
 ELSIF kind='category_map' THEN
  PERFORM finance_private.fields(p,ARRAY['product_type','product_category','category_key']);
  IF coalesce(p->>'product_type','') !~ '^[a-z_-]{1,40}$' OR coalesce(p->>'product_category','') !~ '^[a-z_-]{0,40}$' THEN
   RAISE EXCEPTION 'INVALID_REQUEST: product type' USING ERRCODE='22023';END IF;
  IF p->>'category_key' IS NULL THEN
   DELETE FROM public.finance_product_category_map WHERE product_type=p->>'product_type' AND product_category=coalesce(p->>'product_category','') RETURNING id INTO v_id;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM public.finance_category_accounts WHERE key=p->>'category_key') THEN RAISE EXCEPTION 'INVALID_REQUEST: category' USING ERRCODE='22023';END IF;
   INSERT INTO public.finance_product_category_map(product_type,product_category,category_key) VALUES(p->>'product_type',coalesce(p->>'product_category',''),p->>'category_key')
   ON CONFLICT(product_type,product_category) DO UPDATE SET category_key=EXCLUDED.category_key RETURNING id INTO v_id;
  END IF;
  RETURN jsonb_build_object('id',v_id,'product_type',p->>'product_type','product_category',coalesce(p->>'product_category',''),'category_key',p->>'category_key');
 END IF;
 RAISE EXCEPTION 'INVALID_REQUEST: registry kind' USING ERRCODE='22023';
END $$;

CREATE FUNCTION finance_private.payment_method_json(m public.finance_payment_methods) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('id',m.id,'name',m.name,'fee_percent',m.fee_percent::text,'fee_fixed',m.fee_fixed::text,
  'installment_fees',(SELECT coalesce(jsonb_object_agg(e.key,e.value#>>'{}'),'{}') FROM jsonb_each(m.installment_fees) e),
  'settlement_days',m.settlement_days,'fee_payer',m.fee_payer,'bank_account_id',m.bank_account_id,'notes',m.notes,'is_active',m.is_active,'version',m.finance_version) $$;

CREATE FUNCTION finance_private.payment_method_delete(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id uuid:=(p->>'id')::uuid;v_version bigint;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['id','expected_version']);
 SELECT finance_version INTO v_version FROM public.finance_payment_methods WHERE id=v_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002';END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM v_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
 -- Nada referencia a forma ainda (baixas guardam texto); quando passarem a referenciar,
 -- a FK recusa e a forma usada deve ser inativada.
 DELETE FROM public.finance_payment_methods WHERE id=v_id;
 RETURN jsonb_build_object('id',v_id,'deleted',true);
END $$;

CREATE FUNCTION finance_private.registry_list(p jsonb,kind text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM finance_private.fields(p,ARRAY['limit','cursor']);
 IF kind='payment_method' THEN
  RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(finance_private.payment_method_json(m) ORDER BY m.is_active DESC,m.name),'[]') FROM public.finance_payment_methods m),'next_cursor',NULL);
 END IF;
 RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'key',c.key,'label',c.label,'account_id',c.account_id,
   'account_code',a.code,'account_name',a.name,'notes',c.notes,'version',c.finance_version,
   'products',(SELECT coalesce(jsonb_agg(jsonb_build_object('product_type',m.product_type,'product_category',m.product_category) ORDER BY m.product_type,m.product_category),'[]')
     FROM public.finance_product_category_map m WHERE m.category_key=c.key)) ORDER BY c.sort),'[]')
  FROM public.finance_category_accounts c LEFT JOIN public.chart_of_accounts a ON a.id=c.account_id),'next_cursor',NULL);
END $$;

-- Conta do plano usada como padrão de categoria não pode ser excluída.
DO $$ DECLARE def text;BEGIN
 def:=pg_get_functiondef('finance_private.directory_delete(jsonb,text)'::regprocedure);
 def:=replace(def,'IF EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE parent_id=v_id) THEN',
  'IF EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE parent_id=v_id) OR EXISTS(SELECT 1 FROM public.finance_category_accounts WHERE account_id=v_id) THEN');
 EXECUTE def;
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 def:=replace(def,'WHEN ''chart.save''', E'WHEN ''payment_method.save'' THEN v_result:=finance_private.registry_save(p_payload,''payment_method'');\n   WHEN ''payment_method.delete'' THEN v_result:=finance_private.payment_method_delete(p_payload);\n   WHEN ''category_account.save'' THEN v_result:=finance_private.registry_save(p_payload,''category_account'');\n   WHEN ''category_map.save'' THEN v_result:=finance_private.registry_save(p_payload,''category_map'');\n   WHEN ''chart.save''');
 EXECUTE def;
 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 def:=replace(def,'WHEN ''chart.accounts''', E'WHEN ''payment.methods'' THEN v_result:=finance_private.registry_list(p_payload,''payment_method'');\n  WHEN ''category.accounts'' THEN v_result:=finance_private.registry_list(p_payload,''category'');\n  WHEN ''chart.accounts''');
 EXECUTE def;
END $$;

COMMIT;
