-- Etapa 2.1 — cálculo e resumo (DRE) da proposta (System Prompt §5.14 item 6, decisão #8).
-- Regra nova (atmos-2026-12-v2):
--   receita bruta = itens + serviço ATMOS + hospedagem via ATMOS
--   desconto sobre a receita bruta; receita líquida = bruta − desconto
--   imposto "por dentro" sobre a receita líquida; total = líquida ÷ (1 − imposto)
--   lucro antes da comissão = líquida − custos − taxas + comissões de fornecedores
--   comissão do vendedor sobre o lucro antes da comissão (zero se negativo)
--   lucro % sobre a receita líquida
-- Propostas aprovadas ou com contrato assinado continuam na regra antiga (atmos-2026-09-v1);
-- rascunhos e em negociação passam à regra nova no próximo salvamento.
BEGIN;

ALTER TABLE public.proposals ADD COLUMN calculation_version text;
UPDATE public.proposals SET calculation_version='atmos-2026-09-v1';
ALTER TABLE public.proposals ALTER COLUMN calculation_version SET DEFAULT 'atmos-2026-12-v2',
  ALTER COLUMN calculation_version SET NOT NULL,
  ADD CONSTRAINT proposals_calculation_version_check CHECK (calculation_version IN ('atmos-2026-09-v1','atmos-2026-12-v2'));
COMMENT ON COLUMN public.proposals.calculation_version IS 'Regra de cálculo do total/resultado. v1 = regra antiga (desconto só nos itens); v2 = §5.14 item 6.';

-- Parâmetros da proposta (aba Parâmetros da planilha): imposto padrão e lucro mínimo.
CREATE TABLE public.finance_proposal_parameters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton),
  default_tax_percent numeric(5,2) CHECK (default_tax_percent >= 0 AND default_tax_percent < 100),
  min_profit_percent numeric(5,2) CHECK (min_profit_percent > -100 AND min_profit_percent < 100),
  notes text,
  finance_version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.finance_proposal_parameters IS 'Parâmetros da proposta: imposto estimado (11%, provisório, aba Parâmetros) e lucro mínimo (alerta).';
INSERT INTO public.finance_proposal_parameters(default_tax_percent,min_profit_percent,notes)
VALUES (11,20,'Imposto 11% da aba Parâmetros (provisório, validar com a contabilidade). Lucro mínimo 20% = alerta que já existia no editor.');
ALTER TABLE public.finance_proposal_parameters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_proposal_parameters FROM anon, authenticated;
GRANT SELECT ON public.finance_proposal_parameters TO authenticated;
CREATE POLICY admins_read ON public.finance_proposal_parameters FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Preço: v1 sem mudança; v2 com desconto sobre a receita bruta.
CREATE OR REPLACE FUNCTION public.proposal_pricing_from_bundle(p jsonb, items jsonb, accommodations jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  people numeric := coalesce((p->>'num_people')::numeric,1);
  days numeric := coalesce((p->>'num_days')::numeric,1);
  courtesies numeric := coalesce((p#>>'{atmos_service,num_courtesies}')::numeric,0);
  service_price numeric := coalesce((p#>>'{atmos_service,price_per_person_day}')::numeric,0);
  dp numeric := coalesce((p->>'discount_percent')::numeric,0);
  df numeric := coalesce((p->>'discount_fixed')::numeric,0);
  tax numeric := coalesce((p->>'tax_percent')::numeric,0);
  calc text := coalesce(p->>'calculation_version','atmos-2026-12-v2');
  subtotal numeric := 0;
  lodging numeric := 0;
  service numeric;
  gross numeric;
  discount numeric;
  base numeric;
  total numeric;
  r jsonb;
  a jsonb;
  u jsonb;
  room_units jsonb;
  price numeric;
  qty numeric;
  nights numeric;
  capacity numeric;
BEGIN
  IF calc NOT IN ('atmos-2026-09-v1','atmos-2026-12-v2') THEN
    RAISE EXCEPTION 'Versão de cálculo desconhecida' USING ERRCODE='22023';
  END IF;
  IF NOT (people > 0 AND people < 'Infinity'::numeric AND people=trunc(people)
    AND days > 0 AND days < 'Infinity'::numeric AND days=trunc(days)
    AND courtesies >= 0 AND courtesies < people AND courtesies=trunc(courtesies)) THEN
    RAISE EXCEPTION 'Informe um grupo e dias válidos com pelo menos um pagante' USING ERRCODE='22023';
  END IF;
  IF NOT (dp BETWEEN 0 AND 100 AND df >= 0 AND df < 'Infinity'::numeric
    AND tax >= 0 AND tax < 100 AND service_price >= 0 AND service_price < 'Infinity'::numeric
    AND dp=round(dp,2) AND df=round(df,2) AND tax=round(tax,2)) THEN
    RAISE EXCEPTION 'Preços, descontos ou imposto inválidos' USING ERRCODE='22023';
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(items) LOOP
    price := (r->>'value')::numeric;
    qty := coalesce((r->>'quantity')::numeric,1);
    IF price IS NULL OR NOT (price>=0 AND price<'Infinity'::numeric AND qty>=0 AND qty<'Infinity'::numeric AND qty=trunc(qty)) THEN
      RAISE EXCEPTION 'Valor ou quantidade inválidos em item do roteiro' USING ERRCODE='22023';
    END IF;
    subtotal := subtotal + round(price*qty,2);
  END LOOP;
  FOR a IN SELECT value FROM jsonb_array_elements(accommodations) LOOP
    IF coalesce((a->>'is_selected')::boolean,false) AND a->>'payment_type'='atmos' THEN
      nights := coalesce((a->>'num_nights')::numeric,0);
      IF NOT (nights>=0 AND nights<'Infinity'::numeric AND nights=trunc(nights)) THEN
        RAISE EXCEPTION 'Número de noites inválido' USING ERRCODE='22023';
      END IF;
      room_units := a->'rooms';
      IF jsonb_typeof(room_units)='array' THEN
        IF jsonb_array_length(room_units)>0 AND room_units#>'{0,rooms}' IS NULL THEN
          room_units := jsonb_build_array(jsonb_build_object('rooms',room_units));
        END IF;
      ELSIF jsonb_typeof(room_units)='object' AND jsonb_typeof(room_units->'modalities')='array' THEN
        room_units := jsonb_build_array(jsonb_build_object('rooms',room_units->'modalities'));
      ELSE
        RAISE EXCEPTION 'Modalidades de hospedagem inválidas' USING ERRCODE='22023';
      END IF;
      FOR u IN SELECT value FROM jsonb_array_elements(room_units) LOOP
        FOR r IN SELECT value FROM jsonb_array_elements(u->'rooms') LOOP
          IF coalesce((r->>'available')::boolean,true) THEN
            price := coalesce((r->>'price')::numeric,0);
            qty := coalesce((r->>'units')::numeric,0);
            capacity := coalesce((r->>'capacity')::numeric,1);
            IF NOT (price>=0 AND price<'Infinity'::numeric AND qty>=0 AND qty<'Infinity'::numeric
              AND qty=trunc(qty) AND capacity>0 AND capacity<'Infinity'::numeric AND capacity=trunc(capacity)) THEN
              RAISE EXCEPTION 'Preço ou ocupação de hospedagem inválidos' USING ERRCODE='22023';
            END IF;
            lodging := lodging + round(price*qty*nights*CASE WHEN r->>'pricing_type'='per_person' THEN capacity ELSE 1 END,2);
          END IF;
        END LOOP;
      END LOOP;
    END IF;
  END LOOP;
  service := round(service_price*people*days,2);
  IF calc='atmos-2026-09-v1' THEN
    discount := round(subtotal*dp/100+df,2);
    IF discount>subtotal THEN
      RAISE EXCEPTION 'O desconto não pode exceder o subtotal dos itens do roteiro' USING ERRCODE='22023';
    END IF;
    base := round(subtotal-discount+service+lodging,2);
  ELSE
    gross := round(subtotal+service+lodging,2);
    discount := round(gross*dp/100+df,2);
    IF discount>gross THEN
      RAISE EXCEPTION 'O desconto não pode exceder a receita bruta da proposta' USING ERRCODE='22023';
    END IF;
    base := gross-discount;
  END IF;
  total := round(base/(1-tax/100),2);
  IF total>99999999.99 THEN RAISE EXCEPTION 'O total excede o limite monetário da proposta' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('subtotal',subtotal,'total',total,'discount_percent',dp,'discount_fixed',df,'tax_percent',tax,'calculation_version',calc);
END $$;
REVOKE ALL ON FUNCTION public.proposal_pricing_from_bundle(jsonb,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.proposal_pricing_from_bundle(jsonb,jsonb,jsonb) TO authenticated;

-- Resultado: a função antiga vira o ramo v1; v2 segue a ordem do doc da Lina.
ALTER FUNCTION finance_private.proposal_result(uuid) RENAME TO proposal_result_v1;

CREATE FUNCTION finance_private.proposal_result(pid uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_p public.proposals;v_item record;v_acc record;v_amt jsonb;v_line numeric;
 v_items_rev numeric:=0;v_items_cost numeric:=0;v_items_comm numeric:=0;v_acc_rev numeric:=0;v_acc_cost numeric:=0;v_acc_comm numeric:=0;
 v_direct_rev numeric:=0;v_direct_comm numeric:=0;v_internal numeric;v_operational numeric;v_service numeric;v_gross numeric;v_discount numeric;v_net numeric;
 v_costs numeric;v_fees numeric:=0;v_comm numeric;v_before numeric;v_seller_pct numeric;v_seller numeric;v_profit numeric;v_tax numeric;v_paying integer;
 v_missing integer:=0;v_origins jsonb;v_extras numeric;v_title_result numeric;v_cash numeric;v_open numeric;
BEGIN
 SELECT * INTO v_p FROM public.proposals WHERE id=pid;
 IF v_p.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF v_p.calculation_version='atmos-2026-09-v1' THEN RETURN finance_private.proposal_result_v1(pid); END IF;
 FOR v_item IN SELECT * FROM public.proposal_day_items WHERE proposal_id=pid LOOP
  v_items_rev:=v_items_rev+round(v_item.value*coalesce(v_item.quantity,1),2);
  v_line:=round(coalesce(v_item.cost_price,0)*coalesce(v_item.quantity,1),2);
  v_items_cost:=v_items_cost+v_line;
  IF v_item.commission_percent BETWEEN 0 AND 100 THEN v_items_comm:=v_items_comm+round(v_line*v_item.commission_percent/100,2);
  ELSE v_missing:=v_missing+1;END IF;
 END LOOP;
 FOR v_acc IN SELECT * FROM public.proposal_accommodations WHERE proposal_id=pid AND is_selected LOOP
  v_amt:=finance_private.accommodation_amounts(v_acc.rooms,v_acc.num_nights);
  IF v_acc.payment_type='atmos' THEN
   v_acc_rev:=v_acc_rev+(v_amt->>'revenue')::numeric;v_acc_cost:=v_acc_cost+(v_amt->>'cost')::numeric;v_acc_comm:=v_acc_comm+(v_amt->>'commission')::numeric;
  ELSE v_direct_rev:=v_direct_rev+(v_amt->>'revenue')::numeric;v_direct_comm:=v_direct_comm+(v_amt->>'commission')::numeric;END IF;
  v_missing:=v_missing+(v_amt->>'missing_commissions')::integer;
 END LOOP;
 v_service:=round(coalesce((v_p.atmos_service->>'price_per_person_day')::numeric,0)*coalesce(v_p.num_people,1)*coalesce(v_p.num_days,1),2);
 v_internal:=coalesce((SELECT sum((x->>'amount')::numeric) FROM jsonb_array_elements(coalesce(v_p.atmos_service->'internal_costs','[]')) x),0);
 v_operational:=coalesce((SELECT sum(amount) FROM public.proposal_costs WHERE proposal_id=pid),0);
 v_gross:=v_items_rev+v_service+v_acc_rev;
 v_discount:=round(v_gross*v_p.discount_percent/100+v_p.discount_fixed,2);
 v_net:=v_gross-v_discount;
 v_costs:=v_items_cost+v_acc_cost+v_internal+v_operational;
 v_comm:=v_items_comm+v_acc_comm+v_direct_comm;
 v_before:=v_net-v_costs-v_fees+v_comm;
 v_seller_pct:=coalesce((v_p.atmos_service->>'seller_commission_percent')::numeric,0);
 v_seller:=CASE WHEN v_before>0 THEN round(v_before*v_seller_pct/100,2) ELSE 0 END;
 v_profit:=v_before-v_seller;
 v_tax:=v_p.total-v_net;
 v_paying:=coalesce(v_p.num_people,1)-coalesce((v_p.atmos_service->>'num_courtesies')::integer,0);
 v_origins:=finance_private.origins(pid);
 SELECT coalesce(sum(CASE WHEN type IN ('receivable','commission_in') THEN amount ELSE -amount END) FILTER(WHERE origin_type IN ('manual','legacy_reviewed_extra')),0),coalesce(sum(CASE WHEN type IN ('receivable','commission_in') THEN amount ELSE -amount END),0),coalesce(sum(amount-finance_private.paid_amount(id)) FILTER(WHERE finance_managed),0) INTO v_extras,v_title_result,v_open FROM public.financial_transactions WHERE proposal_id=pid AND status NOT IN ('cancelled','canceled');
 SELECT coalesce(sum((CASE WHEN t.type IN ('receivable','commission_in') THEN 1 ELSE -1 END)*(CASE WHEN s.kind='correction' THEN -s.amount ELSE s.amount END)),0) INTO v_cash FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id WHERE t.proposal_id=pid;
 RETURN jsonb_build_object('proposal_id',pid,'version',v_p.finance_version,'calculation_version','atmos-2026-12-v2',
  'planned_revenue',v_p.total::text,'planned_profit',v_profit::text,'manual_extras_result',v_extras::text,'forecast_profit_with_extras',(v_profit+v_extras)::text,'title_result_lifetime',v_title_result::text,'cash_result_lifetime',v_cash::text,'open_amount_lifetime',v_open::text,
  'planned_margin_percent',CASE WHEN v_net>0 THEN round(v_profit/v_net*100,2) ELSE 0 END,
  'dre',jsonb_build_object('gross_revenue',v_gross::text,'items_revenue',v_items_rev::text,'service_revenue',v_service::text,'lodging_revenue',v_acc_rev::text,
   'discount',v_discount::text,'net_revenue',v_net::text,'costs',v_costs::text,'items_cost',v_items_cost::text,'lodging_cost',v_acc_cost::text,
   'internal_costs',v_internal::text,'operational_costs',v_operational::text,'payment_fees',v_fees::text,'supplier_commissions',v_comm::text,
   'profit_before_seller',v_before::text,'seller_commission_percent',v_seller_pct::text,'seller_commission',v_seller::text,'profit',v_profit::text,
   'tax_percent',v_p.tax_percent::text,'tax',v_tax::text,'total',v_p.total::text,'paying',v_paying,
   'per_paying',CASE WHEN v_paying>0 THEN round(v_p.total/v_paying,2)::text END,'direct_lodging_informative',v_direct_rev::text),
  'result_incomplete',v_missing>0 OR jsonb_array_length(v_origins->'pending_items')>0,'missing_commissions',v_missing,'financial_origins',v_origins);
END $$;
REVOKE ALL ON FUNCTION finance_private.proposal_result(uuid), finance_private.proposal_result_v1(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION finance_private.proposal_parameters_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v public.finance_proposal_parameters;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['expected_version','default_tax_percent','min_profit_percent','notes']);
 SELECT * INTO v FROM public.finance_proposal_parameters WHERE singleton FOR UPDATE;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM v.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001';END IF;
 IF (p ? 'default_tax_percent' AND p->>'default_tax_percent' IS NOT NULL AND p->>'default_tax_percent' !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$')
  OR (p ? 'min_profit_percent' AND p->>'min_profit_percent' IS NOT NULL AND p->>'min_profit_percent' !~ '^-?[0-9]{1,2}(\.[0-9]{1,2})?$')
  OR length(coalesce(p->>'notes',''))>1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: proposal parameters' USING ERRCODE='22023';END IF;
 UPDATE public.finance_proposal_parameters SET
  default_tax_percent=CASE WHEN p ? 'default_tax_percent' THEN (p->>'default_tax_percent')::numeric ELSE default_tax_percent END,
  min_profit_percent=CASE WHEN p ? 'min_profit_percent' THEN (p->>'min_profit_percent')::numeric ELSE min_profit_percent END,
  notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END,
  finance_version=finance_version+1,updated_at=now()
 WHERE singleton RETURNING * INTO v;
 RETURN finance_private.proposal_parameters_json(v);
END $$;

CREATE FUNCTION finance_private.proposal_parameters_json(v public.finance_proposal_parameters) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',v.id,'default_tax_percent',v.default_tax_percent::text,'min_profit_percent',v.min_profit_percent::text,
  'notes',v.notes,'version',v.finance_version,'updated_at',v.updated_at);
$$;
REVOKE ALL ON FUNCTION finance_private.proposal_parameters_save(jsonb), finance_private.proposal_parameters_json(public.finance_proposal_parameters) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE def text; v_fn text;
BEGIN
 -- Gravação: aprovada/contrato assinado mantém a versão gravada; o resto passa a v2.
 FOREACH v_fn IN ARRAY ARRAY['public.save_proposal_bundle(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)','finance_private.apply_bundle_v1(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'] LOOP
  def:=pg_get_functiondef(v_fn::regprocedure);
  IF position('p_proposal := p_proposal || public.proposal_pricing_from_bundle(' IN def)=0
   OR (length(def)-length(replace(def,'atmos_service, slug, payment_terms','')))/length('atmos_service, slug, payment_terms')<>4 THEN
   RAISE EXCEPTION 'Âncora de patch não encontrada em %', v_fn;
  END IF;
  def:=replace(def,'p_proposal := p_proposal || public.proposal_pricing_from_bundle(',
   E'p_proposal := p_proposal || jsonb_build_object(''calculation_version'', CASE WHEN v_current.id IS NOT NULL AND (v_current.status IN (''approved'',''accepted'') OR v_current.contract_status=''signed'') THEN v_current.calculation_version ELSE ''atmos-2026-12-v2'' END);\n  p_proposal := p_proposal || public.proposal_pricing_from_bundle(');
  def:=replace(def,'atmos_service, slug, payment_terms','atmos_service, slug, payment_terms, calculation_version');
  EXECUTE def;
 END LOOP;
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 def:=replace(def,'WHEN ''chart.save''', E'WHEN ''proposal_parameters.save'' THEN v_result:=finance_private.proposal_parameters_save(p_payload);\n   WHEN ''chart.save''');
 EXECUTE def;
 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 def:=replace(def,'WHEN ''chart.accounts''', E'WHEN ''proposal.parameters'' THEN v_result:=(SELECT finance_private.proposal_parameters_json(x) FROM public.finance_proposal_parameters x WHERE singleton);\n  WHEN ''chart.accounts''');
 EXECUTE def;
END $$;

COMMIT;
