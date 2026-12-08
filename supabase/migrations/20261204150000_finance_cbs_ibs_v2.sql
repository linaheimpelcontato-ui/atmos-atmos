-- Etapa 8.3 (decisão #18 item 3, §5.7): reforma tributária.
-- Regime da ATMOS por período (Simples por dentro / por fora, com data de início), usado pela competência da nota;
-- regime do fornecedor (Simples, MEI, regular) no cadastro e na nota; crédito CBS/IBS aproveitável por nota só no
-- regime por fora, pela regra do regime do fornecedor (parâmetro, "a verificar" até a contabilidade definir);
-- código de classificação tributária nas notas emitidas; alíquotas CBS/IBS como parâmetro; relatório mensal.
-- Nada é preenchido por suposição: sem regime, sem regra ou sem CBS/IBS na nota, o crédito fica "a verificar".
BEGIN;

-- 1. Regime da ATMOS por período.
CREATE TABLE public.finance_tax_regimes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 start_date date NOT NULL UNIQUE CHECK (start_date = date_trunc('month',start_date)::date),
 regime text NOT NULL CHECK (regime IN ('simples_dentro','simples_fora')),
 notes text CHECK (length(notes) <= 1000),
 created_by uuid DEFAULT auth.uid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 finance_version bigint NOT NULL DEFAULT 1
);
COMMENT ON TABLE public.finance_tax_regimes IS 'Regime da ATMOS a partir do mês de início (§5.7): Simples recolhendo CBS/IBS por dentro (no DAS) ou por fora. Vale até o próximo início.';
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_tax_regimes FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_tax_regimes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_tax_regimes FROM PUBLIC, anon, authenticated;

-- 2. Regime do fornecedor (cadastro e nota) e código de classificação tributária (notas emitidas).
ALTER TABLE public.suppliers ADD COLUMN tax_regime text CHECK (tax_regime IN ('simples','mei','regular'));
COMMENT ON COLUMN public.suppliers.tax_regime IS 'Regime tributário do fornecedor (§5.7). Vazio = a verificar.';
ALTER TABLE public.finance_documents
 ADD COLUMN supplier_regime text CHECK (supplier_regime IN ('simples','mei','regular')),
 ADD COLUMN tax_classification_code text CHECK (length(tax_classification_code) BETWEEN 1 AND 20);
COMMENT ON COLUMN public.finance_documents.supplier_regime IS 'Regime do emitente na data da nota. Vazio = usa o do cadastro do fornecedor.';
COMMENT ON COLUMN public.finance_documents.tax_classification_code IS 'Código de classificação tributária (cClassTrib) das notas emitidas pela ATMOS.';

-- 3. Regra de crédito por regime do fornecedor: % do CBS/IBS destacado que vira crédito. Vazio = a verificar.
CREATE TABLE public.finance_cbs_ibs_credit_rules (
 supplier_regime text PRIMARY KEY CHECK (supplier_regime IN ('simples','mei','regular')),
 credit_percent numeric(5,2) CHECK (credit_percent BETWEEN 0 AND 100),
 notes text CHECK (length(notes) <= 1000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 finance_version bigint NOT NULL DEFAULT 1
);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_cbs_ibs_credit_rules FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_cbs_ibs_credit_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_cbs_ibs_credit_rules FROM PUBLIC, anon, authenticated;
INSERT INTO public.finance_cbs_ibs_credit_rules(supplier_regime,notes) VALUES
 ('simples','A verificar com a contabilidade.'),('mei','A verificar com a contabilidade.'),('regular','A verificar com a contabilidade.');

-- 4. Alíquotas CBS/IBS de referência (parâmetro; vazio = a verificar).
ALTER TABLE public.finance_tax_settings
 ADD COLUMN cbs_rate numeric(5,2) CHECK (cbs_rate BETWEEN 0 AND 100),
 ADD COLUMN ibs_rate numeric(5,2) CHECK (ibs_rate BETWEEN 0 AND 100);

-- 5. Cálculo.
CREATE FUNCTION finance_private.regime_at(p_date date) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT regime FROM public.finance_tax_regimes WHERE start_date<=p_date ORDER BY start_date DESC LIMIT 1;
$$;

-- Regime do emitente: o da nota; senão o do fornecedor das contas ligadas; senão o do fornecedor com o mesmo CPF/CNPJ.
CREATE FUNCTION finance_private.doc_supplier_regime(d public.finance_documents) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(d.supplier_regime,
  (SELECT s.tax_regime FROM public.finance_document_links l JOIN public.financial_transactions t ON t.id=l.transaction_id
    JOIN public.suppliers s ON s.id=t.supplier_id WHERE l.document_id=d.id AND s.tax_regime IS NOT NULL ORDER BY t.due_date,t.id LIMIT 1),
  (SELECT s.tax_regime FROM public.suppliers s WHERE d.issuer_document IS NOT NULL AND s.tax_regime IS NOT NULL
    AND d.issuer_document IN (finance_private.digits(s.cnpj),finance_private.digits(s.cpf)) ORDER BY s.name LIMIT 1));
$$;

CREATE FUNCTION finance_private.doc_credit(d public.finance_documents) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_regime text; v_sup text; v_pct numeric; v_tax numeric;
BEGIN
 IF d.direction<>'recebido' OR d.kind NOT IN ('nfse','nfe','nfce') THEN RETURN NULL; END IF;
 IF d.issue_date IS NULL THEN RETURN jsonb_build_object('status','a_verificar','reason','Nota sem data de emissão.','amount',NULL); END IF;
 v_regime:=finance_private.regime_at(d.issue_date);
 IF v_regime IS NULL THEN RETURN jsonb_build_object('status','a_verificar','reason','Regime da ATMOS não cadastrado para '||to_char(d.issue_date,'MM/YYYY')||'.','amount',NULL); END IF;
 IF v_regime='simples_dentro' THEN RETURN jsonb_build_object('status','nao_aproveitavel','reason','Simples por dentro: sem crédito de CBS/IBS.','amount','0.00','atmos_regime',v_regime); END IF;
 v_sup:=finance_private.doc_supplier_regime(d);
 IF v_sup IS NULL THEN RETURN jsonb_build_object('status','a_verificar','reason','Regime do fornecedor a verificar.','amount',NULL,'atmos_regime',v_regime); END IF;
 SELECT credit_percent INTO v_pct FROM public.finance_cbs_ibs_credit_rules WHERE supplier_regime=v_sup;
 IF v_pct IS NULL THEN RETURN jsonb_build_object('status','a_verificar','reason','Regra de crédito para fornecedor '||v_sup||' a verificar.','amount',NULL,'atmos_regime',v_regime,'supplier_regime',v_sup); END IF;
 IF d.cbs IS NULL AND d.ibs IS NULL THEN RETURN jsonb_build_object('status','a_verificar','reason','CBS e IBS não informados na nota.','amount',NULL,'atmos_regime',v_regime,'supplier_regime',v_sup); END IF;
 v_tax:=coalesce(d.cbs,0)+coalesce(d.ibs,0);
 RETURN jsonb_build_object('status',CASE WHEN v_pct>0 AND v_tax>0 THEN 'aproveitavel' ELSE 'nao_aproveitavel' END,
  'reason',CASE WHEN v_pct=0 THEN 'Fornecedor '||v_sup||' não gera crédito (regra).' WHEN v_tax=0 THEN 'Nota sem CBS/IBS destacado.' END,
  'amount',round(v_tax*v_pct/100,2)::text,'atmos_regime',v_regime,'supplier_regime',v_sup,'percent',v_pct::text);
END $$;
REVOKE ALL ON FUNCTION finance_private.regime_at(date),finance_private.doc_supplier_regime(public.finance_documents),finance_private.doc_credit(public.finance_documents) FROM PUBLIC,anon,authenticated;

-- 6. Leitura e gravação dos parâmetros.
CREATE FUNCTION finance_private.tax_config() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object(
  'regimes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'start_date',start_date,'regime',regime,'notes',notes,'version',finance_version) ORDER BY start_date),'[]') FROM public.finance_tax_regimes),
  'current_regime',finance_private.regime_at((now() AT TIME ZONE 'America/Sao_Paulo')::date),
  'rules',(SELECT coalesce(jsonb_agg(jsonb_build_object('supplier_regime',supplier_regime,'credit_percent',credit_percent::text,'notes',notes,'version',finance_version)
    ORDER BY array_position(ARRAY['simples','mei','regular'],supplier_regime)),'[]') FROM public.finance_cbs_ibs_credit_rules),
  'cbs_rate',(SELECT cbs_rate::text FROM public.finance_tax_settings WHERE singleton),
  'ibs_rate',(SELECT ibs_rate::text FROM public.finance_tax_settings WHERE singleton),
  'settings',finance_private.tax_read('settings'));
$$;

CREATE FUNCTION finance_private.cbs_ibs_save(p jsonb, kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r public.finance_tax_regimes; ru public.finance_cbs_ibs_credit_rules; v public.finance_tax_settings; m date;
BEGIN
 IF kind='regime' THEN
  PERFORM finance_private.fields(p,ARRAY['id','expected_version','start_date','regime','notes']);
  IF p ? 'regime' AND p->>'regime' NOT IN ('simples_dentro','simples_fora') THEN RAISE EXCEPTION 'INVALID_REQUEST: regime' USING ERRCODE='22023'; END IF;
  IF p ? 'start_date' THEN
   m:=finance_private.iso_date(p->>'start_date');
   IF m<>date_trunc('month',m)::date THEN RAISE EXCEPTION 'INVALID_REQUEST: first day of month' USING ERRCODE='22023'; END IF;
  END IF;
  IF p->>'id' IS NULL THEN
   IF m IS NULL OR p->>'regime' IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: start_date and regime required' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.finance_tax_regimes WHERE start_date=m) THEN RAISE EXCEPTION 'INVALID_REQUEST: start already registered' USING ERRCODE='22023'; END IF;
   INSERT INTO public.finance_tax_regimes(start_date,regime,notes) VALUES(m,p->>'regime',nullif(btrim(p->>'notes'),'')) RETURNING * INTO r;
  ELSE
   SELECT * INTO r FROM public.finance_tax_regimes WHERE id=(p->>'id')::uuid FOR UPDATE;
   IF r.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
   IF (p->>'expected_version')::bigint IS DISTINCT FROM r.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
   IF m IS NOT NULL AND EXISTS(SELECT 1 FROM public.finance_tax_regimes WHERE start_date=m AND id<>r.id) THEN RAISE EXCEPTION 'INVALID_REQUEST: start already registered' USING ERRCODE='22023'; END IF;
   UPDATE public.finance_tax_regimes SET start_date=coalesce(m,start_date),regime=coalesce(p->>'regime',regime),
    notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END WHERE id=r.id RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('id',r.id,'start_date',r.start_date,'regime',r.regime,'version',r.finance_version);
 ELSIF kind='regime_delete' THEN
  PERFORM finance_private.fields(p,ARRAY['id','expected_version']);
  SELECT * INTO r FROM public.finance_tax_regimes WHERE id=(p->>'id')::uuid FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM r.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  DELETE FROM public.finance_tax_regimes WHERE id=r.id;
  RETURN jsonb_build_object('id',r.id,'deleted',true);
 ELSIF kind='rule' THEN
  PERFORM finance_private.fields(p,ARRAY['supplier_regime','expected_version','credit_percent','notes']);
  SELECT * INTO ru FROM public.finance_cbs_ibs_credit_rules WHERE supplier_regime=p->>'supplier_regime' FOR UPDATE;
  IF ru.supplier_regime IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM ru.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF p->>'credit_percent' IS NOT NULL AND (p->>'credit_percent' !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' OR (p->>'credit_percent')::numeric>100) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: credit_percent' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_cbs_ibs_credit_rules SET credit_percent=CASE WHEN p ? 'credit_percent' THEN (p->>'credit_percent')::numeric ELSE credit_percent END,
   notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END,updated_at=now() WHERE supplier_regime=ru.supplier_regime RETURNING * INTO ru;
  RETURN jsonb_build_object('supplier_regime',ru.supplier_regime,'credit_percent',ru.credit_percent::text,'version',ru.finance_version);
 ELSE
  PERFORM finance_private.fields(p,ARRAY['expected_version','cbs_rate','ibs_rate']);
  SELECT * INTO v FROM public.finance_tax_settings WHERE singleton FOR UPDATE;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM v.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF (p->>'cbs_rate' IS NOT NULL AND p->>'cbs_rate' !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$') OR (p->>'ibs_rate' IS NOT NULL AND p->>'ibs_rate' !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$') THEN
   RAISE EXCEPTION 'INVALID_REQUEST: rate' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_tax_settings SET cbs_rate=CASE WHEN p ? 'cbs_rate' THEN (p->>'cbs_rate')::numeric ELSE cbs_rate END,
   ibs_rate=CASE WHEN p ? 'ibs_rate' THEN (p->>'ibs_rate')::numeric ELSE ibs_rate END,updated_at=now() WHERE singleton;
  RETURN finance_private.tax_config();
 END IF;
END $$;
REVOKE ALL ON FUNCTION finance_private.tax_config(),finance_private.cbs_ibs_save(jsonb,text) FROM PUBLIC,anon,authenticated;

-- 7. Relatório mensal "Crédito CBS/IBS": notas recebidas (crédito) e emitidas (débito destacado) pela data de emissão.
CREATE FUNCTION finance_private.cbs_ibs_report(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date; v_end date; v_rows jsonb; v_emitted jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['month']);
 m:=finance_private.iso_date(p->>'month');
 IF m<>date_trunc('month',m)::date THEN RAISE EXCEPTION 'INVALID_REQUEST: first day of month' USING ERRCODE='22023'; END IF;
 v_end:=(m+interval '1 month')::date;
 SELECT coalesce(jsonb_agg(x ORDER BY x->>'issue_date',x->>'issuer_name'),'[]') INTO v_rows FROM (
  SELECT jsonb_build_object('document_id',d.id,'kind',d.kind,'number',d.number,'issue_date',d.issue_date,'issuer_name',d.issuer_name,'issuer_document',d.issuer_document,
   'amount',d.amount::text,'tax_base',d.tax_base::text,'cbs',d.cbs::text,'ibs',d.ibs::text,'supplier_regime',finance_private.doc_supplier_regime(d),
   'project_name',(SELECT name FROM public.finance_projects WHERE id=d.project_id),'credit',finance_private.doc_credit(d)) x
  FROM public.finance_documents d WHERE d.direction='recebido' AND d.kind IN ('nfse','nfe','nfce') AND d.issue_date>=m AND d.issue_date<v_end) s;
 SELECT coalesce(jsonb_agg(jsonb_build_object('document_id',d.id,'kind',d.kind,'number',d.number,'issue_date',d.issue_date,'issuer_name',d.issuer_name,
   'amount',d.amount::text,'tax_base',d.tax_base::text,'cbs',d.cbs::text,'ibs',d.ibs::text,'tax_classification_code',d.tax_classification_code,
   'project_name',(SELECT name FROM public.finance_projects WHERE id=d.project_id)) ORDER BY d.issue_date,d.number),'[]') INTO v_emitted
  FROM public.finance_documents d WHERE d.direction='emitido' AND d.kind IN ('nfse','nfe','nfce') AND d.issue_date>=m AND d.issue_date<v_end;
 RETURN jsonb_build_object('month',m,'atmos_regime',finance_private.regime_at(m),
  'cbs_rate',(SELECT cbs_rate::text FROM public.finance_tax_settings WHERE singleton),'ibs_rate',(SELECT ibs_rate::text FROM public.finance_tax_settings WHERE singleton),
  'received',v_rows,'emitted',v_emitted,
  'totals',jsonb_build_object(
   'received_cbs',(SELECT coalesce(sum((r->>'cbs')::numeric),0)::text FROM jsonb_array_elements(v_rows) r),
   'received_ibs',(SELECT coalesce(sum((r->>'ibs')::numeric),0)::text FROM jsonb_array_elements(v_rows) r),
   'credit',(SELECT coalesce(sum((r#>>'{credit,amount}')::numeric),0)::text FROM jsonb_array_elements(v_rows) r WHERE r#>>'{credit,status}'='aproveitavel'),
   'to_verify',(SELECT count(*) FROM jsonb_array_elements(v_rows) r WHERE r#>>'{credit,status}'='a_verificar'),
   'emitted_cbs',(SELECT coalesce(sum((r->>'cbs')::numeric),0)::text FROM jsonb_array_elements(v_emitted) r),
   'emitted_ibs',(SELECT coalesce(sum((r->>'ibs')::numeric),0)::text FROM jsonb_array_elements(v_emitted) r),
   'emitted_without_code',(SELECT count(*) FROM jsonb_array_elements(v_emitted) r WHERE r->>'tax_classification_code' IS NULL)));
END $$;
REVOKE ALL ON FUNCTION finance_private.cbs_ibs_report(jsonb) FROM PUBLIC,anon,authenticated;

-- 8. Documento: grava regime do emitente e código de classificação; a leitura devolve também o crédito.
DO $$
DECLARE def text; a text;
BEGIN
 def:=pg_get_functiondef('finance_private.document_save(jsonb)'::regprocedure);
 a:='''issuer_document'',''amount'',''tax_base'',''cbs'',''ibs'',''project_id'',''notes'',''links'']);';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.3: save anchor 1'; END IF;
 def:=replace(def,a,'''issuer_document'',''amount'',''tax_base'',''cbs'',''ibs'',''project_id'',''notes'',''links'',''supplier_regime'',''tax_classification_code'']);
 IF p->>''supplier_regime'' IS NOT NULL AND p->>''supplier_regime'' NOT IN (''simples'',''mei'',''regular'') THEN RAISE EXCEPTION ''INVALID_REQUEST: supplier_regime'' USING ERRCODE=''22023''; END IF;
 IF p->>''tax_classification_code'' IS NOT NULL AND length(btrim(p->>''tax_classification_code''))>20 THEN RAISE EXCEPTION ''INVALID_REQUEST: tax_classification_code'' USING ERRCODE=''22023''; END IF;');
 a:='  notes=CASE WHEN p ? ''notes'' THEN nullif(btrim(p->>''notes''),'''') ELSE notes END
 WHERE id=d.id;';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.3: save anchor 2'; END IF;
 def:=replace(def,a,'  notes=CASE WHEN p ? ''notes'' THEN nullif(btrim(p->>''notes''),'''') ELSE notes END,
  supplier_regime=CASE WHEN p ? ''supplier_regime'' THEN p->>''supplier_regime'' ELSE supplier_regime END,
  tax_classification_code=CASE WHEN p ? ''tax_classification_code'' THEN nullif(btrim(p->>''tax_classification_code''),'''') ELSE tax_classification_code END
 WHERE id=d.id;');
 EXECUTE def;

 def:=pg_get_functiondef('finance_private.document_json(public.finance_documents)'::regprocedure);
 a:='''amount_difference'',finance_private.doc_mismatch(d)::text,';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.3: json anchor'; END IF;
 def:=replace(def,a,a||'''supplier_regime'',d.supplier_regime,''effective_supplier_regime'',finance_private.doc_supplier_regime(d),
  ''tax_classification_code'',d.tax_classification_code,''cbs_ibs_credit'',finance_private.doc_credit(d),');
 EXECUTE def;
END $$;

-- 9. Dispatchers.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''tax_settings.save'' THEN' IN def)=0 THEN RAISE EXCEPTION '8.3: command anchor'; END IF;
 def:=replace(def,'WHEN ''tax_settings.save'' THEN','WHEN ''tax_regime.save'' THEN v_result:=finance_private.cbs_ibs_save(p_payload,''regime'');
   WHEN ''tax_regime.delete'' THEN v_result:=finance_private.cbs_ibs_save(p_payload,''regime_delete'');
   WHEN ''cbs_ibs_rule.save'' THEN v_result:=finance_private.cbs_ibs_save(p_payload,''rule'');
   WHEN ''cbs_ibs_rates.save'' THEN v_result:=finance_private.cbs_ibs_save(p_payload,''rates'');
   WHEN ''tax_settings.save'' THEN');
 EXECUTE def;
 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''tax.settings'' THEN' IN def)=0 THEN RAISE EXCEPTION '8.3: query anchor'; END IF;
 def:=replace(def,'WHEN ''tax.settings'' THEN','WHEN ''tax.config'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);v_result:=finance_private.tax_config();
  WHEN ''report.cbs_ibs'' THEN v_result:=finance_private.cbs_ibs_report(p_payload);
  WHEN ''tax.settings'' THEN');
 EXECUTE def;
END $$;

COMMIT;
