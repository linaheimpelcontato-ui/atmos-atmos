-- Etapa 3.1 (decisão #13, §5.1/5.3): projeto e geração do financeiro na assinatura do contrato.
-- Projeto (automático na assinatura ou manual); gatilho = contrato assinado; origens na regra v2;
-- condições padrão de cliente e fornecedor como parâmetros; pendências automáticas que não bloqueiam.

-- 1. Projetos.
CREATE TABLE public.finance_projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
 kind text NOT NULL CHECK (kind IN ('proposal','manual')),
 proposal_id uuid UNIQUE REFERENCES public.proposals(id) ON DELETE RESTRICT,
 prospect_id uuid REFERENCES public.prospects(id) ON DELETE RESTRICT,
 segment text CHECK (segment IN ('b2c','b2b')),
 start_date date,
 end_date date CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
 status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
 notes text CHECK (length(notes) <= 2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid DEFAULT auth.uid(),
 finance_version bigint NOT NULL DEFAULT 1,
 CHECK (kind = 'manual' OR proposal_id IS NOT NULL)
);
COMMENT ON TABLE public.finance_projects IS 'Projeto do financeiro (§5.1/5.2): nasce na confirmação da assinatura (roteiro + cliente) ou manual. Custo fixo não tem projeto.';
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_projects FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_projects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_projects FROM anon, authenticated;

ALTER TABLE public.financial_transactions ADD COLUMN project_id uuid REFERENCES public.finance_projects(id) ON DELETE RESTRICT;
CREATE INDEX financial_transactions_project_idx ON public.financial_transactions(project_id) WHERE project_id IS NOT NULL;

-- 2. Pendências (campos da aba Pendências da planilha; a tela vem na Etapa 5).
CREATE TABLE public.finance_pendencies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 priority text NOT NULL DEFAULT 'media' CHECK (priority IN ('alta','media','programada','concluida')),
 competence_date date,
 item text NOT NULL CHECK (length(btrim(item)) BETWEEN 1 AND 500),
 amount numeric(14,2),
 kind text NOT NULL CHECK (kind IN ('fiscal','documento_fiscal','reembolso','conta_receber','conta_pagar','tributo','encargo','receita','conciliacao','cadastro')),
 next_action text CHECK (length(next_action) <= 1000),
 responsible text CHECK (responsible IN ('atmos','contador','fornecedor')),
 situation text NOT NULL DEFAULT 'pendente' CHECK (situation IN ('pendente','previsto','resolvido','resolvido_ressalva','resolvido_sem_nf')),
 project_id uuid REFERENCES public.finance_projects(id) ON DELETE RESTRICT,
 proposal_id uuid REFERENCES public.proposals(id) ON DELETE RESTRICT,
 transaction_id uuid REFERENCES public.financial_transactions(id) ON DELETE RESTRICT,
 origin_key text,
 code text,
 automatic boolean NOT NULL DEFAULT false,
 source_key text UNIQUE,
 notes text CHECK (length(notes) <= 2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid DEFAULT auth.uid(),
 resolved_at timestamptz,
 resolved_by uuid,
 finance_version bigint NOT NULL DEFAULT 1
);
COMMENT ON TABLE public.finance_pendencies IS 'Pendências (§5.6, aba Pendências): automáticas (ex.: fornecedor ou vencimento a verificar na assinatura) e manuais.';
CREATE INDEX finance_pendencies_project_idx ON public.finance_pendencies(project_id, situation);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_pendencies FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_pendencies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_pendencies FROM anon, authenticated;

-- 3. Condições padrão (parâmetros, não código).
-- Regra: {percent, base: signature|trip_start|trip_end|service_day|null, offset_days?, offset_months?, label?}.
CREATE FUNCTION finance_private.validate_conditions(c jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE r jsonb; k text; s numeric:=0;
BEGIN
 IF c IS NULL OR c='null'::jsonb THEN RETURN; END IF;
 IF jsonb_typeof(c)<>'array' OR jsonb_array_length(c) NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'INVALID_REQUEST: conditions' USING ERRCODE='22023'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(c) LOOP
  IF jsonb_typeof(r)<>'object' THEN RAISE EXCEPTION 'INVALID_REQUEST: condition' USING ERRCODE='22023'; END IF;
  FOR k IN SELECT jsonb_object_keys(r) LOOP
   IF k NOT IN ('percent','base','offset_days','offset_months','label') THEN RAISE EXCEPTION 'INVALID_REQUEST: condition field' USING ERRCODE='22023'; END IF;
  END LOOP;
  IF coalesce(r->>'percent','') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' OR (r->>'percent')::numeric<=0 OR (r->>'percent')::numeric>100
   OR (r->>'base' IS NOT NULL AND r->>'base' NOT IN ('signature','trip_start','trip_end','service_day'))
   OR coalesce(r->>'offset_days','0') !~ '^-?[0-9]{1,4}$' OR abs(coalesce(r->>'offset_days','0')::integer)>3650
   OR coalesce(r->>'offset_months','0') !~ '^-?[0-9]{1,3}$' OR abs(coalesce(r->>'offset_months','0')::integer)>120
   OR length(coalesce(r->>'label',''))>120 THEN RAISE EXCEPTION 'INVALID_REQUEST: condition values' USING ERRCODE='22023'; END IF;
  s:=s+(r->>'percent')::numeric;
 END LOOP;
 IF s<>100 THEN RAISE EXCEPTION 'INVALID_REQUEST: conditions must total 100%%' USING ERRCODE='22023'; END IF;
END $$;

ALTER TABLE public.finance_category_accounts ADD COLUMN payment_conditions jsonb;
ALTER TABLE public.finance_category_accounts ADD CONSTRAINT finance_category_conditions_shape CHECK (payment_conditions IS NULL OR jsonb_typeof(payment_conditions)='array');
-- Guia do ERP §5.3. Hospedagem, Lanche, Audiovisual, Extras etc. = caso a caso (vazio).
UPDATE public.finance_category_accounts SET payment_conditions=CASE key
 WHEN 'cachoeiras' THEN '[{"percent":100,"base":"service_day","offset_days":-1,"label":"1 dia antes do passeio"}]'::jsonb
 WHEN 'guias' THEN '[{"percent":100,"base":"trip_end","label":"Ao finalizar o roteiro"}]'::jsonb
 WHEN 'transporte' THEN '[{"percent":30,"base":"signature","label":"Na reserva"},{"percent":70,"base":"service_day","label":"No último dia do serviço"}]'::jsonb
 WHEN 'experiencias' THEN '[{"percent":50,"base":"signature","label":"Na reserva"},{"percent":50,"base":"service_day","label":"Ao finalizar"}]'::jsonb
END WHERE key IN ('cachoeiras','guias','transporte','experiencias');

ALTER TABLE public.finance_proposal_parameters
 ADD COLUMN default_client_terms jsonb,
 ADD COLUMN hotel_commission_days_after_end integer CHECK (hotel_commission_days_after_end BETWEEN 0 AND 365);
UPDATE public.finance_proposal_parameters SET
 default_client_terms='{"b2c":[{"percent":50,"base":"signature","label":"Na assinatura"},{"percent":50,"base":"trip_start","offset_days":-1,"label":"1 dia antes da viagem"}],
  "b2b":[{"percent":10,"base":"signature","label":"Na assinatura"},{"percent":40,"base":"trip_start","offset_months":-3,"label":"3 meses antes da viagem"},{"percent":50,"base":"trip_start","offset_days":-7,"label":"7 dias antes da viagem"}]}'::jsonb,
 hotel_commission_days_after_end=10
WHERE singleton;

CREATE OR REPLACE FUNCTION finance_private.proposal_parameters_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v public.finance_proposal_parameters; k text;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['expected_version','default_tax_percent','min_profit_percent','notes','default_client_terms','hotel_commission_days_after_end']);
 SELECT * INTO v FROM public.finance_proposal_parameters WHERE singleton FOR UPDATE;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM v.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
 IF (p ? 'default_tax_percent' AND p->>'default_tax_percent' IS NOT NULL AND p->>'default_tax_percent' !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$')
  OR (p ? 'min_profit_percent' AND p->>'min_profit_percent' IS NOT NULL AND p->>'min_profit_percent' !~ '^-?[0-9]{1,2}(\.[0-9]{1,2})?$')
  OR (p ? 'hotel_commission_days_after_end' AND p->>'hotel_commission_days_after_end' IS NOT NULL AND p->>'hotel_commission_days_after_end' !~ '^[0-9]{1,3}$')
  OR length(coalesce(p->>'notes',''))>1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: proposal parameters' USING ERRCODE='22023';END IF;
 IF p ? 'default_client_terms' AND p->>'default_client_terms' IS NOT NULL THEN
  IF jsonb_typeof(p->'default_client_terms')<>'object' THEN RAISE EXCEPTION 'INVALID_REQUEST: client terms' USING ERRCODE='22023';END IF;
  FOR k IN SELECT jsonb_object_keys(p->'default_client_terms') LOOP
   IF k NOT IN ('b2c','b2b') THEN RAISE EXCEPTION 'INVALID_REQUEST: client terms segment' USING ERRCODE='22023';END IF;
   PERFORM finance_private.validate_conditions(p->'default_client_terms'->k);
  END LOOP;
 END IF;
 UPDATE public.finance_proposal_parameters SET
  default_tax_percent=CASE WHEN p ? 'default_tax_percent' THEN (p->>'default_tax_percent')::numeric ELSE default_tax_percent END,
  min_profit_percent=CASE WHEN p ? 'min_profit_percent' THEN (p->>'min_profit_percent')::numeric ELSE min_profit_percent END,
  default_client_terms=CASE WHEN p ? 'default_client_terms' THEN nullif(p->'default_client_terms','null'::jsonb) ELSE default_client_terms END,
  hotel_commission_days_after_end=CASE WHEN p ? 'hotel_commission_days_after_end' THEN (p->>'hotel_commission_days_after_end')::integer ELSE hotel_commission_days_after_end END,
  notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END,
  finance_version=finance_version+1,updated_at=now()
 WHERE singleton RETURNING * INTO v;
 RETURN finance_private.proposal_parameters_json(v);
END $$;

CREATE OR REPLACE FUNCTION finance_private.proposal_parameters_json(v public.finance_proposal_parameters) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',v.id,'default_tax_percent',v.default_tax_percent::text,'min_profit_percent',v.min_profit_percent::text,
  'default_client_terms',v.default_client_terms,'hotel_commission_days_after_end',v.hotel_commission_days_after_end,
  'notes',v.notes,'version',v.finance_version,'updated_at',v.updated_at);
$$;

-- Conta por categoria aceita as condições de pagamento.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('finance_private.registry_save(jsonb,text)'::regprocedure);
 IF position('PERFORM finance_private.fields(p,ARRAY[''id'',''expected_version'',''account_id'',''notes'']);' IN def)=0
  OR position('notes=CASE WHEN p ? ''notes'' THEN nullif(btrim(p->>''notes''),'''') ELSE notes END WHERE id=v_id;' IN def)=0
  OR position('RETURN (SELECT jsonb_build_object(''id'',id,''key'',key,''label'',label,''account_id'',account_id,''notes'',notes,''version'',finance_version) FROM public.finance_category_accounts WHERE id=v_id);' IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em registry_save';
 END IF;
 def:=replace(def,'PERFORM finance_private.fields(p,ARRAY[''id'',''expected_version'',''account_id'',''notes'']);',
  'PERFORM finance_private.fields(p,ARRAY[''id'',''expected_version'',''account_id'',''notes'',''payment_conditions'']);'||chr(10)||
  '  IF p ? ''payment_conditions'' THEN PERFORM finance_private.validate_conditions(p->''payment_conditions'');END IF;');
 def:=replace(def,'notes=CASE WHEN p ? ''notes'' THEN nullif(btrim(p->>''notes''),'''') ELSE notes END WHERE id=v_id;',
  'notes=CASE WHEN p ? ''notes'' THEN nullif(btrim(p->>''notes''),'''') ELSE notes END,'||chr(10)||
  '   payment_conditions=CASE WHEN p ? ''payment_conditions'' THEN nullif(p->''payment_conditions'',''null''::jsonb) ELSE payment_conditions END WHERE id=v_id;');
 def:=replace(def,'RETURN (SELECT jsonb_build_object(''id'',id,''key'',key,''label'',label,''account_id'',account_id,''notes'',notes,''version'',finance_version) FROM public.finance_category_accounts WHERE id=v_id);',
  'RETURN (SELECT jsonb_build_object(''id'',id,''key'',key,''label'',label,''account_id'',account_id,''notes'',notes,''payment_conditions'',payment_conditions,''version'',finance_version) FROM public.finance_category_accounts WHERE id=v_id);');
 EXECUTE def;

 def:=pg_get_functiondef('finance_private.registry_list(jsonb,text)'::regprocedure);
 IF position('''notes'',c.notes,''version'',c.finance_version,' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em registry_list'; END IF;
 def:=replace(def,'''notes'',c.notes,''version'',c.finance_version,','''notes'',c.notes,''payment_conditions'',c.payment_conditions,''version'',c.finance_version,');
 EXECUTE def;
END $$;

-- 4. Data da assinatura ("na reserva" = data da assinatura, §5.3).
ALTER TABLE public.proposals ADD COLUMN contract_signed_on date;
CREATE FUNCTION finance_private.contract_signed_on() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.contract_status='signed' AND NEW.contract_signed_on IS NULL
  AND (TG_OP='INSERT' OR OLD.contract_status IS DISTINCT FROM 'signed') THEN
  NEW.contract_signed_on:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 ELSIF NEW.contract_status IS DISTINCT FROM 'signed' THEN
  NEW.contract_signed_on:=NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER proposals_contract_signed_on BEFORE INSERT OR UPDATE OF contract_status ON public.proposals
 FOR EACH ROW EXECUTE FUNCTION finance_private.contract_signed_on();

-- 5. Origens na regra v2. A v1 continua para propostas travadas na v1.
ALTER FUNCTION finance_private.origins(uuid) RENAME TO origins_v1;

-- proposal_result chama origins; origins_v2 lê a DRE do proposal_result sem recursão.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('finance_private.proposal_result(uuid)'::regprocedure);
 IF (length(def)-length(replace(def,'v_origins:=finance_private.origins(pid);','')))/length('v_origins:=finance_private.origins(pid);')<>1 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em proposal_result';
 END IF;
 def:=replace(def,'v_origins:=finance_private.origins(pid);',
  'v_origins:=CASE WHEN current_setting(''atmos.origins_core'',true)=''on'' THEN jsonb_build_object(''origins'',''[]''::jsonb,''pending_items'',''[]''::jsonb) ELSE finance_private.origins(pid) END;');
 EXECUTE def;
END $$;

CREATE FUNCTION finance_private.category_for_item(i public.proposal_day_items) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT CASE WHEN i.category='Guia ATMOS' THEN 'guias' ELSE
  (SELECT m.category_key FROM public.products pr JOIN public.finance_product_category_map m
    ON m.product_type=pr.type AND m.product_category=CASE WHEN pr.type='service' THEN coalesce(pr.category,'') ELSE '' END
   WHERE pr.id=i.catalog_item_id) END;
$$;

CREATE FUNCTION finance_private.origins_v2(pid uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE p public.proposals; i public.proposal_day_items; a record; c record; amounts jsonb; expected jsonb; res jsonb;
 origins jsonb:='[]'; pending jsonb:='[]'; n numeric; pct numeric; v_cat text; v_acc uuid; v_name text; v_service date; v_seller numeric;
 v_comm_acc uuid:=(SELECT account_id FROM public.finance_category_accounts WHERE key='comissao_recebida');
 v_lodging_acc uuid:=(SELECT account_id FROM public.finance_category_accounts WHERE key='hospedagem');
BEGIN
 SELECT * INTO STRICT p FROM public.proposals WHERE id=pid;
 expected:=public.proposal_pricing_from_bundle(to_jsonb(p),
  coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM public.proposal_day_items x WHERE proposal_id=pid),'[]'),
  coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM public.proposal_accommodations x WHERE proposal_id=pid),'[]'));
 IF (expected->>'total')::numeric IS DISTINCT FROM p.total THEN
  pending:=pending||jsonb_build_array(jsonb_build_object('code','TOTAL_REVIEW_REQUIRED','origin','customer_principal'));
 END IF;
 PERFORM set_config('atmos.origins_core','on',true);
 res:=finance_private.proposal_result(pid);
 PERFORM set_config('atmos.origins_core','',true);
 IF p.total>0 THEN
  origins:=origins||jsonb_build_array(jsonb_build_object('key','customer_principal','type','receivable','origin_type','customer_principal','origin_id',pid,
   'amount',p.total::text,'prospect_id',p.prospect_id,'supplier_id',null,'seller_id',null,'category_key','venda_principal',
   'account_id',(SELECT account_id FROM public.finance_category_accounts WHERE key='venda_principal'),
   'counterparty_name',(SELECT name FROM public.prospects WHERE id=p.prospect_id),'description','Proposta '||coalesce(p.code,p.title)));
  IF p.prospect_id IS NULL THEN pending:=pending||jsonb_build_array(jsonb_build_object('code','PAYER_REQUIRED','origin','customer_principal')); END IF;
 END IF;
 -- Itens do dia e itens gerais (dia 0); custo de linhas antigas de Hospedagens no dia também entra (a DRE v2 conta).
 FOR i IN SELECT * FROM public.proposal_day_items WHERE proposal_id=pid ORDER BY id LOOP
  n:=round(coalesce(i.cost_price,0)*coalesce(i.quantity,1),2);
  IF NOT(n>=0 AND n<100000000) THEN RAISE EXCEPTION 'INVALID_REQUEST: item cost' USING ERRCODE='22023'; END IF;
  v_cat:=finance_private.category_for_item(i);
  v_service:=CASE WHEN p.start_date IS NULL THEN NULL WHEN coalesce(i.day_number,0)>0 THEN p.start_date+(i.day_number-1) ELSE p.start_date END;
  v_name:=coalesce((SELECT name FROM public.suppliers WHERE id=i.supplier_id),
   CASE WHEN i.category='Guia ATMOS' THEN (SELECT name FROM public.guides WHERE id=i.catalog_item_id) END);
  IF n>0 THEN
   v_acc:=coalesce(i.account_id,(SELECT account_id FROM public.finance_category_accounts WHERE key=v_cat));
   origins:=origins||jsonb_build_array(jsonb_build_object('key','service_cost:'||i.id,'type','payable','origin_type','service_cost','origin_id',i.id,'account_id',v_acc,
    'amount',n::text,'supplier_id',i.supplier_id,'prospect_id',null,'seller_id',null,'category_key',v_cat,'service_date',v_service,'day_number',i.day_number,
    'counterparty_name',v_name,'description',coalesce(i.item_name,'Serviço')||CASE WHEN coalesce(i.day_number,0)>0 THEN ' · Dia '||i.day_number ELSE ' · Itens gerais' END));
   IF i.supplier_id IS NULL THEN pending:=pending||jsonb_build_array(jsonb_build_object('code','SUPPLIER_REQUIRED','origin','service_cost:'||i.id)); END IF;
  END IF;
  pct:=i.commission_percent;
  IF pct IS NULL OR pct NOT BETWEEN 0 AND 100 THEN
   pending:=pending||jsonb_build_array(jsonb_build_object('code','COMMISSION_REVIEW_REQUIRED','origin','service_commission:'||i.id));
  ELSIF round(n*pct/100,2)>0 THEN
   origins:=origins||jsonb_build_array(jsonb_build_object('key','service_commission:'||i.id,'type','commission_in','origin_type','service_commission','origin_id',i.id,
    'amount',round(n*pct/100,2)::text,'supplier_id',i.supplier_id,'prospect_id',null,'seller_id',null,'category_key','comissao_recebida','account_id',v_comm_acc,
    'service_date',v_service,'counterparty_name',v_name,'description','Comissão '||coalesce(i.item_name,'Serviço')));
   IF i.supplier_id IS NULL THEN pending:=pending||jsonb_build_array(jsonb_build_object('code','SUPPLIER_REQUIRED','origin','service_commission:'||i.id)); END IF;
  END IF;
 END LOOP;
 FOR c IN SELECT * FROM public.proposal_costs WHERE proposal_id=pid ORDER BY id LOOP
  IF c.amount>0 THEN
   origins:=origins||jsonb_build_array(jsonb_build_object('key','operating_cost:'||c.id,'type','payable','origin_type','operating_cost','origin_id',c.id,
    'amount',c.amount::text,'supplier_id',c.supplier_id,'prospect_id',null,'seller_id',null,'account_id',c.account_id,
    'counterparty_name',(SELECT name FROM public.suppliers WHERE id=c.supplier_id),'description',c.description));
   IF c.supplier_id IS NULL THEN pending:=pending||jsonb_build_array(jsonb_build_object('code','SUPPLIER_REQUIRED','origin','operating_cost:'||c.id)); END IF;
  END IF;
 END LOOP;
 FOR a IN SELECT x.*, pr.name AS product_name FROM public.proposal_accommodations x LEFT JOIN public.products pr ON pr.id=x.product_id
   WHERE x.proposal_id=pid AND x.is_selected ORDER BY x.id LOOP
  amounts:=finance_private.accommodation_amounts(a.rooms,a.num_nights);
  IF (amounts->>'missing_commissions')::integer>0 THEN
   pending:=pending||jsonb_build_array(jsonb_build_object('code','COMMISSION_REVIEW_REQUIRED','origin','accommodation:'||a.id));
  END IF;
  IF a.payment_type NOT IN ('atmos','hospedagem') THEN RAISE EXCEPTION 'INVALID_REQUEST: payment path' USING ERRCODE='22023'; END IF;
  v_name:=coalesce((SELECT name FROM public.suppliers WHERE id=a.supplier_id),a.product_name);
  IF a.payment_type='atmos' AND (amounts->>'cost')::numeric>0 THEN
   origins:=origins||jsonb_build_array(jsonb_build_object('key','accommodation_cost:'||a.id,'type','payable','origin_type','accommodation_cost','origin_id',a.id,
    'amount',amounts->>'cost','supplier_id',a.supplier_id,'prospect_id',null,'seller_id',null,'category_key','hospedagem','account_id',v_lodging_acc,
    'payment_type',a.payment_type,'counterparty_name',v_name,'description','Hospedagem '||coalesce(a.product_name,a.id::text)));
  END IF;
  IF (amounts->>'commission')::numeric>0 THEN
   origins:=origins||jsonb_build_array(jsonb_build_object('key','accommodation:'||a.id,'type','commission_in','origin_type','accommodation_commission','origin_id',a.id,
    'amount',amounts->>'commission','supplier_id',a.supplier_id,'prospect_id',null,'seller_id',null,'category_key','comissao_recebida','account_id',v_comm_acc,
    'payment_type',a.payment_type,'counterparty_name',v_name,'description','Comissão hospedagem '||coalesce(a.product_name,a.id::text)));
  END IF;
  IF a.supplier_id IS NULL AND ((amounts->>'commission')::numeric>0 OR a.payment_type='atmos' AND (amounts->>'cost')::numeric>0) THEN
   pending:=pending||jsonb_build_array(jsonb_build_object('code','SUPPLIER_REQUIRED','origin','accommodation:'||a.id));
  END IF;
 END LOOP;
 -- Comissão do vendedor: valor da DRE (sobre o lucro antes da comissão), estimativa até o fechamento (decisão #13).
 v_seller:=coalesce((res#>>'{dre,seller_commission}')::numeric,0);
 IF v_seller>0 THEN
  origins:=origins||jsonb_build_array(jsonb_build_object('key','seller_commission','type','commission_out','origin_type','seller_commission','origin_id',pid,
   'amount',v_seller::text,'seller_id',p.seller_id,'supplier_id',null,'prospect_id',null,'estimate',true,
   'counterparty_name',(SELECT name FROM public.sellers WHERE id=p.seller_id),'description','Comissão vendedor (estimativa, acerto no fechamento)'));
  IF p.seller_id IS NULL THEN pending:=pending||jsonb_build_array(jsonb_build_object('code','SELLER_REQUIRED','origin','seller_commission')); END IF;
 END IF;
 FOR c IN SELECT value AS data FROM jsonb_array_elements(coalesce(p.atmos_service->'internal_costs','[]')) LOOP
  IF coalesce((c.data->>'amount')::numeric,0)>0 THEN
   IF c.data->>'id' IS NULL OR c.data->>'supplier_id' IS NULL THEN
    pending:=pending||jsonb_build_array(jsonb_build_object('code','INTERNAL_COST_REQUIRES_OBLIGATION_MAPPING','description',c.data->>'description','amount',c.data->>'amount'));
   ELSE
    origins:=origins||jsonb_build_array(jsonb_build_object('key','internal_cost:'||(c.data->>'id'),'type','payable','origin_type','internal_cost','origin_id',c.data->>'id','amount',c.data->>'amount','supplier_id',c.data->>'supplier_id','account_id',c.data->>'account_id','description',c.data->>'description'));
   END IF;
  END IF;
 END LOOP;
 RETURN jsonb_build_object('origins',origins,'pending_items',pending,'calculation_version',p.calculation_version);
END $$;

CREATE FUNCTION finance_private.origins(pid uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF (SELECT calculation_version FROM public.proposals WHERE id=pid)='atmos-2026-09-v1' THEN RETURN finance_private.origins_v1(pid); END IF;
 RETURN finance_private.origins_v2(pid);
END $$;

-- 6. Rascunho: origens + condições sugeridas (editáveis no resumo antes do preview).
CREATE FUNCTION finance_private.client_due_rule(r text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE
  WHEN r='on_booking' THEN '{"base":"signature"}'::jsonb
  WHEN r ~ '^[0-9]{1,3}_days_before$' THEN jsonb_build_object('base','trip_start','offset_days',-split_part(r,'_',1)::integer)
  WHEN r ~ '^[0-9]{1,2}_months_before$' THEN jsonb_build_object('base','trip_start','offset_months',-split_part(r,'_',1)::integer)
  WHEN r ~ '^[0-9]{1,3}_days_after$' THEN jsonb_build_object('base','trip_end','offset_days',split_part(r,'_',1)::integer)
  ELSE '{"base":null}'::jsonb END;
$$;

CREATE FUNCTION finance_private.rule_due(r jsonb, signed date, trip_start date, trip_end date, service date) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT ((CASE r->>'base' WHEN 'signature' THEN signed WHEN 'trip_start' THEN trip_start WHEN 'trip_end' THEN trip_end
   WHEN 'service_day' THEN coalesce(service,trip_start) END)
  + make_interval(months=>coalesce((r->>'offset_months')::integer,0)))::date + coalesce((r->>'offset_days')::integer,0);
$$;

CREATE FUNCTION finance_private.client_rules(p public.proposals) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE terms jsonb:=CASE jsonb_typeof(p.payment_terms) WHEN 'array' THEN p.payment_terms ELSE p.payment_terms->'installments' END;
BEGIN
 IF jsonb_typeof(terms)='array' AND jsonb_array_length(terms)>0 THEN
  RETURN (SELECT jsonb_agg(finance_private.client_due_rule(t->>'due_rule')||jsonb_build_object('percent',t->>'percent','label',coalesce(nullif(t->>'label',''),'Parcela '||o)) ORDER BY o)
   FROM jsonb_array_elements(terms) WITH ORDINALITY x(t,o) WHERE coalesce((t->>'percent')::numeric,0)>0);
 END IF;
 RETURN (SELECT default_client_terms->coalesce(p.segment,'b2c') FROM public.finance_proposal_parameters WHERE singleton);
END $$;

CREATE FUNCTION finance_private.financial_draft(pid uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE p public.proposals; params public.finance_proposal_parameters; derived jsonb; o jsonb; rules jsonb; r jsonb; conds jsonb:='[]'; insts jsonb;
 v_start date; v_end date; total numeric; sumpct numeric; acc numeric; amt numeric; k integer; nrules integer; idx integer; v_project jsonb;
BEGIN
 SELECT * INTO p FROM public.proposals WHERE id=pid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 SELECT * INTO params FROM public.finance_proposal_parameters WHERE singleton;
 v_start:=p.start_date;
 v_end:=coalesce(p.end_date,p.start_date+greatest(coalesce(p.num_days,1)-1,0));
 derived:=finance_private.origins(pid);
 FOR o IN SELECT value FROM jsonb_array_elements(derived->'origins') LOOP
  rules:=CASE o->>'origin_type'
   WHEN 'customer_principal' THEN finance_private.client_rules(p)
   WHEN 'service_cost' THEN (SELECT payment_conditions FROM public.finance_category_accounts WHERE key=o->>'category_key')
   WHEN 'accommodation_cost' THEN (SELECT payment_conditions FROM public.finance_category_accounts WHERE key='hospedagem')
   WHEN 'accommodation_commission' THEN CASE WHEN params.hotel_commission_days_after_end IS NOT NULL THEN
     jsonb_build_array(jsonb_build_object('percent',100,'base','trip_end','offset_days',params.hotel_commission_days_after_end,
      'label','Até '||params.hotel_commission_days_after_end||' dias após o fim do roteiro')) END
   WHEN 'seller_commission' THEN '[{"percent":100,"base":"trip_end","label":"Fim da viagem (estimativa; acerto no fechamento)"}]'::jsonb
  END;
  IF rules IS NULL OR jsonb_typeof(rules)<>'array' OR jsonb_array_length(rules)=0 THEN
   rules:='[{"percent":100,"base":null,"label":"A definir (caso a caso)"}]'::jsonb;
  END IF;
  total:=(o->>'amount')::numeric; nrules:=jsonb_array_length(rules);
  sumpct:=(SELECT sum((x->>'percent')::numeric) FROM jsonb_array_elements(rules) x);
  acc:=0; k:=0; idx:=0; insts:='[]';
  FOR r IN SELECT value FROM jsonb_array_elements(rules) LOOP
   idx:=idx+1;
   amt:=CASE WHEN idx=nrules AND sumpct=100 THEN total-acc ELSE round(total*(r->>'percent')::numeric/100,2) END;
   acc:=acc+amt;
   IF amt>0 THEN
    k:=k+1;
    insts:=insts||jsonb_build_array(jsonb_build_object('number',k,'amount',amt::text,
     'due_date',finance_private.rule_due(r,p.contract_signed_on,v_start,v_end,(o->>'service_date')::date),
     'percent',r->>'percent','label',r->>'label','base',r->>'base'));
   END IF;
  END LOOP;
  conds:=conds||jsonb_build_array(jsonb_build_object('origin',o->>'key','installments',insts));
 END LOOP;
 SELECT jsonb_build_object('id',id,'name',name,'status',status) INTO v_project FROM public.finance_projects WHERE proposal_id=pid;
 RETURN jsonb_build_object('proposal_id',pid,'proposal_version',p.finance_version,'calculation_version',p.calculation_version,
  'segment',p.segment,'contract_status',p.contract_status,'contract_signed_on',p.contract_signed_on,'trip_start',v_start,'trip_end',v_end,
  'project',coalesce(v_project,jsonb_build_object('id',NULL,'name',finance_private.project_name(p),'status',NULL)),
  'origins',derived->'origins','conditions',conds,'pending_items',derived->'pending_items',
  'confirmed',EXISTS(SELECT 1 FROM public.finance_plans WHERE proposal_id=pid AND state='confirmed'));
END $$;

CREATE FUNCTION finance_private.project_name(p public.proposals) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT left(coalesce(nullif(btrim(p.title),''),'Proposta '||coalesce(p.code,''))
  ||coalesce(' · '||(SELECT nullif(btrim(name),'') FROM public.prospects WHERE id=p.prospect_id),''),200);
$$;

-- 7. Preview e confirmação: gatilho = contrato assinado; só pendências de dados inconsistentes bloqueiam.
CREATE FUNCTION finance_private.has_blocking(pending jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(pending,'[]')) x
  WHERE x->>'code' IN ('TOTAL_REVIEW_REQUIRED','INSTALLMENT_TOTAL_MISMATCH','CONDITIONS_REQUIRED','DECISION_REQUIRED'));
$$;

CREATE FUNCTION finance_private.ensure_project(pid uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE p public.proposals; v_id uuid;
BEGIN
 SELECT id INTO v_id FROM public.finance_projects WHERE proposal_id=pid;
 IF v_id IS NOT NULL THEN RETURN v_id; END IF;
 SELECT * INTO STRICT p FROM public.proposals WHERE id=pid;
 INSERT INTO public.finance_projects(name,kind,proposal_id,prospect_id,segment,start_date,end_date)
 VALUES(finance_private.project_name(p),'proposal',pid,p.prospect_id,CASE WHEN p.segment IN ('b2c','b2b') THEN p.segment END,
  p.start_date,CASE WHEN p.end_date>=p.start_date OR p.start_date IS NULL THEN p.end_date END)
 RETURNING id INTO v_id;
 RETURN v_id;
END $$;

CREATE FUNCTION finance_private.plan_pendencies(v_plan uuid, v_project uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE plan public.finance_plans; x jsonb; o jsonb; derived jsonb; v_desc text; v_kind text; v_item text; v_next text; v_amount numeric; v_tx uuid; n integer:=0;
BEGIN
 SELECT * INTO STRICT plan FROM public.finance_plans WHERE id=v_plan;
 derived:=finance_private.origins(plan.proposal_id);
 FOR x IN SELECT value FROM jsonb_array_elements(plan.pending_items) LOOP
  CONTINUE WHEN finance_private.has_blocking(jsonb_build_array(x));
  SELECT value INTO o FROM jsonb_array_elements(derived->'origins') WHERE value->>'key'=x->>'origin';
  v_desc:=coalesce(x->>'description',o->>'description',x->>'origin');
  v_amount:=coalesce((x->>'amount')::numeric,(o->>'amount')::numeric);
  v_tx:=(SELECT id FROM public.financial_transactions WHERE proposal_id=plan.proposal_id AND source_key LIKE 'finance_v1:'||(x->>'origin')||':%' ORDER BY installment_number LIMIT 1);
  CASE x->>'code'
   WHEN 'SUPPLIER_REQUIRED' THEN v_kind:='cadastro'; v_item:='Fornecedor a verificar: '||v_desc; v_next:='Vincular o fornecedor ao item e à conta gerada.';
   WHEN 'PAYER_REQUIRED' THEN v_kind:='cadastro'; v_item:='Cliente a verificar: '||v_desc; v_next:='Vincular o cliente à proposta e à conta a receber.';
   WHEN 'SELLER_REQUIRED' THEN v_kind:='cadastro'; v_item:='Vendedor a verificar: '||v_desc; v_next:='Vincular o vendedor à proposta.';
   WHEN 'DUE_DATE_REQUIRED' THEN
    v_kind:=CASE WHEN o->>'type' IN ('receivable','commission_in') THEN 'conta_receber' ELSE 'conta_pagar' END;
    v_item:='Vencimento a definir: '||v_desc||' (parcela '||coalesce(x->>'installment','1')||')'; v_next:='Definir o vencimento e gerar a conta pelo resumo do projeto.';
    v_tx:=NULL;
   WHEN 'COMMISSION_REVIEW_REQUIRED' THEN v_kind:='conta_receber'; v_item:='Comissão a conferir: '||v_desc; v_next:='Conferir o % de comissão do item.';
   WHEN 'INTERNAL_COST_REQUIRES_OBLIGATION_MAPPING' THEN v_kind:='conta_pagar'; v_item:='Custo interno sem beneficiário: '||v_desc; v_next:='Indicar quem recebe o custo interno.';
   ELSE v_kind:='cadastro'; v_item:=coalesce(x->>'code','Pendência')||': '||v_desc; v_next:=NULL;
  END CASE;
  INSERT INTO public.finance_pendencies(priority,item,amount,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,origin_key,code,automatic,source_key)
  VALUES('media',left(v_item,500),v_amount,v_kind,v_next,'atmos','pendente',v_project,plan.proposal_id,v_tx,x->>'origin',x->>'code',true,
   'plan:'||plan.proposal_id||':'||(x->>'code')||':'||coalesce(x->>'origin',md5(v_desc))||':'||coalesce(x->>'installment',''))
  ON CONFLICT (source_key) DO NOTHING;
  IF FOUND THEN n:=n+1; END IF;
 END LOOP;
 RETURN n;
END $$;

DO $$
DECLARE def text;
 a_due text:='IF inst->>''due_date'' IS NULL THEN pending:=pending||jsonb_build_array(jsonb_build_object(''code'',''DUE_DATE_REQUIRED'',''origin'',origin->>''key'',''installment'',inst->''number''));';
 a_line text:='lines:=lines||jsonb_build_array(origin||jsonb_build_object(''installment_number'',inst->''number'',''installment_total'',n,'||chr(10)||
  '    ''amount'',expected::text,''due_date'',inst->>''due_date'',''competence_date'',cond->>''competence_date'',''account_id'',cond->>''account_id''));';
 a_fields text:='PERFORM finance_private.fields(inst,ARRAY[''number'',''amount'',''due_date'']);';
 a_ready text:='''ready'',pending=''[]''::jsonb';
BEGIN
 def:=pg_get_functiondef('finance_private.preview(jsonb)'::regprocedure);
 IF position(a_due IN def)=0 OR position(a_line IN def)=0 OR position(a_fields IN def)=0 OR position(a_ready IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em preview';
 END IF;
 -- Parcela sem vencimento não vira conta (vencimento é obrigatório); fica como pendência com valor e descrição.
 def:=replace(def,a_due,'IF inst->>''due_date'' IS NULL THEN pending:=pending||jsonb_build_array(jsonb_build_object(''code'',''DUE_DATE_REQUIRED'',''origin'',origin->>''key'',''installment'',inst->''number'',''amount'',inst->>''amount'',''description'',origin->>''description''));');
 -- Conta da condição só substitui a da origem quando informada.
 def:=replace(def,a_line,'IF inst->>''due_date'' IS NOT NULL THEN lines:=lines||jsonb_build_array(origin||jsonb_build_object(''installment_number'',inst->''number'',''installment_total'',n,'||chr(10)||
  '    ''amount'',expected::text,''due_date'',inst->>''due_date'',''competence_date'',cond->>''competence_date'',''account_id'',coalesce(cond->>''account_id'',origin->>''account_id''))); END IF;');
 -- O rascunho manda percent/label/base junto; são só informativos.
 def:=replace(def,a_fields,'PERFORM finance_private.fields(inst,ARRAY[''number'',''amount'',''due_date'',''percent'',''label'',''base'']);');
 def:=replace(def,a_ready,'''ready'',NOT finance_private.has_blocking(pending)');
 EXECUTE def;
END $$;

DO $$
DECLARE def text;
 a_decl text:='DECLARE plan public.finance_plans; prop public.proposals;';
 a_gate text:='IF prop.status NOT IN (''approved'',''accepted'') THEN RAISE EXCEPTION ''INVALID_TRANSITION: approval required'' USING ERRCODE=''55000''; END IF;';
 a_pending text:='IF plan.pending_items<>''[]''::jsonb THEN RAISE EXCEPTION ''FINANCIAL_DATA_REQUIRED'' USING ERRCODE=''22023''; END IF;';
 a_loop text:=' FOR line IN SELECT value FROM jsonb_array_elements(plan.lines) LOOP';
 a_cols text:='account_id,source_key,installment_number,installment_total,finance_managed,origin_type,origin_id,source_snapshot,finance_scope)';
 a_vals text:='true,line->>''origin_type'',line->>''origin_id'',line,''operation'')';
 a_done text:='UPDATE public.finance_plans SET state=''confirmed'',confirmed_at=coalesce(confirmed_at,now()) WHERE finance_plans.id=plan.id;';
BEGIN
 def:=pg_get_functiondef('finance_private.confirm_plan(jsonb)'::regprocedure);
 IF position(a_decl IN def)=0 OR position(a_gate IN def)=0 OR position(a_pending IN def)=0 OR position(a_cols IN def)=0
  OR position(a_vals IN def)=0 OR position(a_done IN def)=0
  OR (length(def)-length(replace(def,a_loop,'')))/length(a_loop)<>1 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em confirm_plan';
 END IF;
 def:=replace(def,a_decl,'DECLARE plan public.finance_plans; prop public.proposals; v_project uuid;');
 -- Gatilho = contrato assinado (§5.1, decisão #13), não mais a aprovação.
 def:=replace(def,a_gate,'IF prop.contract_status IS DISTINCT FROM ''signed'' THEN RAISE EXCEPTION ''INVALID_TRANSITION: signed contract required'' USING ERRCODE=''55000''; END IF;');
 -- Pendência de cadastro/vencimento não bloqueia (vira pendência); dado inconsistente bloqueia.
 def:=replace(def,a_pending,'IF finance_private.has_blocking(plan.pending_items) THEN RAISE EXCEPTION ''FINANCIAL_DATA_REQUIRED'' USING ERRCODE=''22023''; END IF;');
 def:=replace(def,a_loop,' v_project:=finance_private.ensure_project(prop.id);'||chr(10)||a_loop);
 def:=replace(def,a_cols,'account_id,source_key,installment_number,installment_total,finance_managed,origin_type,origin_id,source_snapshot,finance_scope,project_id,counterparty_label)');
 def:=replace(def,a_vals,'true,line->>''origin_type'',line->>''origin_id'',line,''operation'',v_project,'||
  'CASE WHEN coalesce(line->>''supplier_id'',line->>''prospect_id'',line->>''seller_id'') IS NULL THEN left(coalesce(nullif(line->>''counterparty_name'',''''),''A verificar''),200) END)');
 def:=replace(def,a_done,'UPDATE public.financial_transactions SET project_id=v_project WHERE proposal_id=prop.id AND finance_managed AND project_id IS NULL;'||chr(10)||
  ' PERFORM finance_private.plan_pendencies(plan.id,v_project);'||chr(10)||' '||a_done);
 EXECUTE def;
END $$;

-- 8. Projetos (manual) e lançamento manual no projeto.
CREATE FUNCTION finance_private.project_json(x public.finance_projects) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',x.id,'name',x.name,'kind',x.kind,'proposal_id',x.proposal_id,'prospect_id',x.prospect_id,
  'prospect_name',(SELECT name FROM public.prospects WHERE id=x.prospect_id),'segment',x.segment,'start_date',x.start_date,'end_date',x.end_date,
  'status',x.status,'notes',x.notes,'created_at',x.created_at,'version',x.finance_version,
  'receivable',(SELECT coalesce(sum(amount),0)::text FROM public.financial_transactions WHERE project_id=x.id AND type IN ('receivable','commission_in') AND status NOT IN ('cancelled','canceled')),
  'payable',(SELECT coalesce(sum(amount),0)::text FROM public.financial_transactions WHERE project_id=x.id AND type IN ('payable','commission_out') AND status NOT IN ('cancelled','canceled')),
  'open_pendencies',(SELECT count(*) FROM public.finance_pendencies WHERE project_id=x.id AND situation IN ('pendente','previsto')));
$$;

CREATE FUNCTION finance_private.project_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id uuid:=(p->>'id')::uuid; x public.finance_projects; v_row jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['id','expected_version','name','notes','prospect_id','segment','start_date','end_date','status']);
 IF v_id IS NOT NULL THEN
  SELECT * INTO x FROM public.finance_projects WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM x.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  -- Projeto da proposta: dados vêm da proposta; só nome e observações mudam aqui.
  IF x.kind='proposal' AND (p ?| ARRAY['prospect_id','segment','start_date','end_date','status']) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: proposal project fields' USING ERRCODE='22023'; END IF;
  -- Fechamento do projeto (checklist e margem travada) é a Etapa 7.
  IF p->>'status'='closed' THEN RAISE EXCEPTION 'INVALID_TRANSITION: project closing is not available yet' USING ERRCODE='55000'; END IF;
  v_row:=to_jsonb(x)||(p-'id'-'expected_version');
 ELSE
  IF p ? 'status' AND p->>'status'<>'open' THEN RAISE EXCEPTION 'INVALID_REQUEST: status' USING ERRCODE='22023'; END IF;
  v_row:=jsonb_build_object('status','open')||(p-'id'-'expected_version');
 END IF;
 IF length(btrim(coalesce(v_row->>'name',''))) NOT BETWEEN 1 AND 200 OR length(coalesce(v_row->>'notes',''))>2000
  OR (v_row->>'segment' IS NOT NULL AND v_row->>'segment' NOT IN ('b2c','b2b'))
  OR v_row->>'status' NOT IN ('open','cancelled') AND NOT (x.id IS NOT NULL AND v_row->>'status'=x.status) THEN
  RAISE EXCEPTION 'INVALID_REQUEST: project' USING ERRCODE='22023'; END IF;
 IF v_row->>'start_date' IS NOT NULL THEN PERFORM finance_private.iso_date(v_row->>'start_date'); END IF;
 IF v_row->>'end_date' IS NOT NULL THEN PERFORM finance_private.iso_date(v_row->>'end_date'); END IF;
 IF v_id IS NULL THEN
  INSERT INTO public.finance_projects(name,kind,prospect_id,segment,start_date,end_date,notes)
  VALUES(btrim(v_row->>'name'),'manual',(v_row->>'prospect_id')::uuid,v_row->>'segment',(v_row->>'start_date')::date,(v_row->>'end_date')::date,nullif(btrim(v_row->>'notes'),''))
  RETURNING * INTO x;
 ELSE
  UPDATE public.finance_projects SET name=btrim(v_row->>'name'),notes=nullif(btrim(v_row->>'notes'),''),prospect_id=(v_row->>'prospect_id')::uuid,
   segment=v_row->>'segment',start_date=(v_row->>'start_date')::date,end_date=(v_row->>'end_date')::date,status=v_row->>'status'
  WHERE id=v_id RETURNING * INTO x;
 END IF;
 RETURN finance_private.project_json(x);
END $$;

-- Lançamento novo no projeto (§5.1: mudança depois de assinada entra no mesmo projeto).
CREATE FUNCTION finance_private.manual_title_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_projects; r jsonb; q jsonb:=p-'project_id';
BEGIN
 IF p->>'project_id' IS NULL THEN RETURN finance_private.manual_title(q); END IF;
 SELECT * INTO x FROM public.finance_projects WHERE id=(p->>'project_id')::uuid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF x.status<>'open' THEN RAISE EXCEPTION 'INVALID_TRANSITION: project is not open' USING ERRCODE='55000'; END IF;
 IF p->>'proposal_id' IS NOT NULL AND (p->>'proposal_id')::uuid IS DISTINCT FROM x.proposal_id THEN
  RAISE EXCEPTION 'INVALID_REQUEST: proposal does not match project' USING ERRCODE='22023'; END IF;
 IF x.proposal_id IS NOT NULL THEN q:=(q||jsonb_build_object('proposal_id',x.proposal_id))-'scope';
 ELSE q:=q||'{"scope":"unclassified"}'::jsonb; END IF;
 r:=finance_private.manual_title(q);
 UPDATE public.financial_transactions SET project_id=x.id,finance_scope='operation' WHERE id=(r->>'id')::uuid;
 RETURN r||jsonb_build_object('project_id',x.id,'version',(SELECT finance_version FROM public.financial_transactions WHERE id=(r->>'id')::uuid));
END $$;

-- 9. Leituras.
CREATE FUNCTION finance_private.project_read(p jsonb, kind text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_projects;
BEGIN
 IF kind='list' THEN
  PERFORM finance_private.fields(p,ARRAY['status','limit','cursor']);
  RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(finance_private.project_json(f) ORDER BY f.start_date DESC NULLS LAST,f.created_at DESC),'[]')
   FROM public.finance_projects f WHERE p->>'status' IS NULL OR f.status=p->>'status'),'next_cursor',NULL);
 ELSIF kind='detail' THEN
  PERFORM finance_private.fields(p,ARRAY['project_id']);
  SELECT * INTO x FROM public.finance_projects WHERE id=(p->>'project_id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  RETURN finance_private.project_json(x)||jsonb_build_object(
   'titles',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'type',t.type,'description',t.description,'amount',t.amount::text,'due_date',t.due_date,
     'competence_date',t.competence_date,'status',t.status,'origin_type',t.origin_type,'installment_number',t.installment_number,'installment_total',t.installment_total,
     'supplier_id',t.supplier_id,'prospect_id',t.prospect_id,'seller_id',t.seller_id,'account_id',t.account_id,
     'counterparty',coalesce((SELECT name FROM public.suppliers WHERE id=t.supplier_id),(SELECT name FROM public.prospects WHERE id=t.prospect_id),
       (SELECT name FROM public.sellers WHERE id=t.seller_id),t.counterparty_label),
     'estimate',coalesce((t.source_snapshot->>'estimate')::boolean,false),'version',t.finance_version) ORDER BY t.due_date,t.type,t.description),'[]')
    FROM public.financial_transactions t WHERE t.project_id=x.id),
   'pendencies',(SELECT coalesce(jsonb_agg(finance_private.pendency_json(d) ORDER BY d.created_at),'[]') FROM public.finance_pendencies d WHERE d.project_id=x.id));
 ELSIF kind='signed' THEN
  PERFORM finance_private.fields(p,ARRAY['limit','cursor']);
  RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('proposal_id',pr.id,'code',pr.code,'title',pr.title,'segment',pr.segment,
    'prospect_name',(SELECT name FROM public.prospects WHERE id=pr.prospect_id),'total',pr.total::text,'start_date',pr.start_date,'end_date',pr.end_date,
    'contract_signed_on',pr.contract_signed_on,'calculation_version',pr.calculation_version,
    'legacy_titles',(SELECT count(*) FROM public.financial_transactions t WHERE t.proposal_id=pr.id AND NOT t.finance_managed)) ORDER BY pr.contract_signed_on NULLS LAST,pr.start_date),'[]')
   FROM public.proposals pr WHERE pr.contract_status='signed'
    AND NOT EXISTS(SELECT 1 FROM public.finance_plans fp WHERE fp.proposal_id=pr.id AND fp.state='confirmed')),'next_cursor',NULL);
 ELSIF kind='pendencies' THEN
  PERFORM finance_private.fields(p,ARRAY['project_id','situation','limit','cursor']);
  RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(finance_private.pendency_json(d) ORDER BY d.created_at DESC),'[]') FROM public.finance_pendencies d
   WHERE (p->>'project_id' IS NULL OR d.project_id=(p->>'project_id')::uuid) AND (p->>'situation' IS NULL OR d.situation=p->>'situation')),'next_cursor',NULL);
 END IF;
 RAISE EXCEPTION 'INVALID_REQUEST: project read' USING ERRCODE='22023';
END $$;

CREATE FUNCTION finance_private.pendency_json(d public.finance_pendencies) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',d.id,'priority',d.priority,'competence_date',d.competence_date,'item',d.item,'amount',d.amount::text,'kind',d.kind,
  'next_action',d.next_action,'responsible',d.responsible,'situation',d.situation,'project_id',d.project_id,'proposal_id',d.proposal_id,
  'transaction_id',d.transaction_id,'origin_key',d.origin_key,'code',d.code,'automatic',d.automatic,'notes',d.notes,'created_at',d.created_at,'version',d.finance_version);
$$;

-- 10. Dispatchers.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''transaction.create'' THEN v_result:=finance_private.manual_title(p_payload);' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_command_v1'; END IF;
 def:=replace(def,'WHEN ''transaction.create'' THEN v_result:=finance_private.manual_title(p_payload);',
  E'WHEN ''transaction.create'' THEN v_result:=finance_private.manual_title_v2(p_payload);\n   WHEN ''project.save'' THEN v_result:=finance_private.project_save(p_payload);');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''chart.accounts''' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_query_v1'; END IF;
 def:=replace(def,'WHEN ''chart.accounts''',
  E'WHEN ''proposal.financial_draft'' THEN PERFORM finance_private.fields(p_payload,ARRAY[''proposal_id'']);v_result:=finance_private.financial_draft((p_payload->>''proposal_id'')::uuid);\n'||
  E'  WHEN ''projects'' THEN v_result:=finance_private.project_read(p_payload,''list'');\n'||
  E'  WHEN ''project.detail'' THEN v_result:=finance_private.project_read(p_payload,''detail'');\n'||
  E'  WHEN ''signed.contracts'' THEN v_result:=finance_private.project_read(p_payload,''signed'');\n'||
  E'  WHEN ''pendencies'' THEN v_result:=finance_private.project_read(p_payload,''pendencies'');\n'||
  E'  WHEN ''chart.accounts''');
 EXECUTE def;
END $$;

-- 11. Confirmação manual ligada (D01 respondida pelo guia do ERP). Não sobrescreve uma política já ligada.
UPDATE finance_private.settings SET manual_plan_confirmation=true,
 decision_reference=coalesce(nullif(decision_reference,'')||' | ','')||'Guia ERP 25/11/2026 §5.1 (geração na assinatura do contrato, com resumo para confirmar); decisão #13 de 03/12/2026',
 updated_at=now()
WHERE singleton AND NOT manual_plan_confirmation;

REVOKE ALL ON FUNCTION finance_private.validate_conditions(jsonb), finance_private.contract_signed_on(), finance_private.category_for_item(public.proposal_day_items),
 finance_private.origins_v2(uuid), finance_private.origins(uuid), finance_private.client_due_rule(text), finance_private.rule_due(jsonb,date,date,date,date),
 finance_private.client_rules(public.proposals), finance_private.financial_draft(uuid), finance_private.project_name(public.proposals), finance_private.has_blocking(jsonb),
 finance_private.ensure_project(uuid), finance_private.plan_pendencies(uuid,uuid), finance_private.project_json(public.finance_projects),
 finance_private.project_save(jsonb), finance_private.manual_title_v2(jsonb), finance_private.project_read(jsonb,text), finance_private.pendency_json(public.finance_pendencies)
 FROM PUBLIC, anon, authenticated;
