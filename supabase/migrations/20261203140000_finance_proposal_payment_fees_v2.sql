-- Etapa 2.3 (decisão #11): forma de pagamento e taxa por parcela (§5.14 itens 7.1 e 7.2).
-- payment_terms.installments[] ganha payment_method_id, card_installments (1–12) e fee_payer ('atmos' | 'client' | null = a definir).
-- Taxa = valor da parcela × % (1x = taxa base; Nx = taxa daquela linha) + taxa fixa. Taxa em branco → "a verificar" (conta 0).
-- ATMOS ou "a definir" → custo "Taxas de pagamento" na DRE. Cliente → acréscimo na parcela, fora do total e da DRE.
BEGIN;

-- Editor da proposta lê as formas de pagamento (só leitura; gravação segue pela finance-api).
CREATE POLICY proposal_editor_read ON public.finance_payment_methods FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'::app_role));
GRANT SELECT ON public.finance_payment_methods TO authenticated;

CREATE OR REPLACE FUNCTION finance_private.validate_payment_terms(p_terms jsonb) RETURNS void
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public' AS $$
DECLARE r jsonb;
BEGIN
 IF p_terms IS NULL OR jsonb_typeof(p_terms)='null' THEN RETURN; END IF;
 IF jsonb_typeof(p_terms)<>'object' OR (p_terms ? 'installments' AND jsonb_typeof(p_terms->'installments')<>'array')
  OR jsonb_array_length(coalesce(p_terms->'installments','[]'))>24 THEN
  RAISE EXCEPTION 'INVALID_REQUEST: payment_terms' USING ERRCODE='22023';
 END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(coalesce(p_terms->'installments','[]')) LOOP
  IF jsonb_typeof(r)<>'object'
   OR jsonb_typeof(r->'percent') IS DISTINCT FROM 'number' OR (r->>'percent')::numeric NOT BETWEEN 0 AND 100
   OR (r ? 'payment_method_id' AND jsonb_typeof(r->'payment_method_id')<>'null'
       AND (r->>'payment_method_id' !~ '^[0-9a-fA-F-]{36}$' OR NOT EXISTS(SELECT 1 FROM public.finance_payment_methods m WHERE m.id=(r->>'payment_method_id')::uuid)))
   OR (r ? 'card_installments' AND jsonb_typeof(r->'card_installments')<>'null' AND (r->>'card_installments') !~ '^([1-9]|1[0-2])$')
   OR (r ? 'fee_payer' AND jsonb_typeof(r->'fee_payer')<>'null' AND r->>'fee_payer' NOT IN ('atmos','client')) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: payment_terms installment' USING ERRCODE='22023';
  END IF;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION finance_private.proposal_payment_fees(p_total numeric, p_terms jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public' AS $$
DECLARE r record; m public.finance_payment_methods; amount numeric; k int; rate numeric; fee numeric; payer text; status text;
 lines jsonb:='[]'; atmos_fees numeric:=0; client_surcharges numeric:=0; missing int:=0; undefined_payer int:=0;
BEGIN
 FOR r IN SELECT value v, ordinality n FROM jsonb_array_elements(coalesce(p_terms->'installments','[]')) WITH ORDINALITY LOOP
  amount:=round(coalesce(p_total,0)*coalesce((r.v->>'percent')::numeric,0)/100,2);
  m:=NULL; fee:=NULL; rate:=NULL;
  payer:=nullif(r.v->>'fee_payer','');
  k:=coalesce(nullif(r.v->>'card_installments','')::int,1);
  IF nullif(r.v->>'payment_method_id','') IS NOT NULL THEN
   SELECT * INTO m FROM public.finance_payment_methods WHERE id=(r.v->>'payment_method_id')::uuid;
  END IF;
  IF m.id IS NULL THEN
   status:='no_method';
  ELSE
   rate:=CASE WHEN k=1 THEN m.fee_percent ELSE nullif(m.installment_fees->>k::text,'')::numeric END;
   IF rate IS NULL THEN status:='rate_missing'; fee:=0; missing:=missing+1;
   ELSE status:='ok'; fee:=round(amount*rate/100+coalesce(m.fee_fixed,0),2); END IF;
   IF payer='client' THEN client_surcharges:=client_surcharges+fee;
   ELSE atmos_fees:=atmos_fees+fee; IF payer IS NULL THEN undefined_payer:=undefined_payer+1; END IF; END IF;
  END IF;
  lines:=lines||jsonb_build_array(jsonb_build_object('index',r.n,'amount',amount::text,'payment_method_id',m.id,'card_installments',k,
   'rate_percent',rate::text,'fee',fee::text,'fee_payer',payer,'status',status,
   'amount_due',(amount+CASE WHEN payer='client' THEN coalesce(fee,0) ELSE 0 END)::text));
 END LOOP;
 RETURN jsonb_build_object('atmos_fees',atmos_fees::text,'client_surcharges',client_surcharges::text,
  'missing_rates',missing,'undefined_payer',undefined_payer,'lines',lines);
END $$;
REVOKE ALL ON FUNCTION finance_private.validate_payment_terms(jsonb), finance_private.proposal_payment_fees(numeric,jsonb) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE def text;
 a_decl constant text:='v_fees numeric:=0;';
 a_comm constant text:='v_comm:=v_items_comm+v_acc_comm+v_direct_comm;';
 a_out constant text:='''payment_fees'',v_fees::text,';
 a_white constant text:='''payment_terms'',''show_price_breakdown'']);';
BEGIN
 def:=pg_get_functiondef('finance_private.proposal_result(uuid)'::regprocedure);
 IF position(a_decl IN def)=0 OR position(a_comm IN def)=0 OR position(a_out IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em proposal_result'; END IF;
 def:=replace(def,a_decl,'v_fees numeric:=0;v_fee_info jsonb;');
 def:=replace(def,a_comm,a_comm||E'\n v_fee_info:=finance_private.proposal_payment_fees(v_p.total,v_p.payment_terms);\n v_fees:=(v_fee_info->>''atmos_fees'')::numeric;');
 def:=replace(def,a_out,a_out||'''payment_fee_detail'',v_fee_info,');
 EXECUTE def;

 def:=pg_get_functiondef('finance_private.save_proposal(jsonb)'::regprocedure);
 IF position(a_white IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em save_proposal'; END IF;
 def:=replace(def,a_white,a_white||E'\n PERFORM finance_private.validate_payment_terms(v_proposal->''payment_terms'');');
 EXECUTE def;
END $$;

COMMIT;
