-- Etapa 4.1 (decisão #14, §5.4/5.5): contas a pagar e receber no servidor.
-- Baixa pelo valor real (quitar com diferença registrada ou parcial), baixa em lote, "pago pela sócia"
-- com reembolso, taxa da forma de pagamento como despesa automática no recebimento, previsão do DAS,
-- competência padrão, conferência de valores (Previsto → A vencer), listas e painel da tela única.

-- 1. Políticas do v1 respondidas pelos documentos (D05 parcial; ajustes de valor/data antes da baixa).
UPDATE finance_private.settings SET settlement_partials=true, unpaid_adjustments=true,
 decision_reference=coalesce(nullif(decision_reference,'')||' | ','')||'Guia ERP 25/11/2026 §5.5 (baixa parcial; confirmar valores e datas no dia a dia); decisão #14 de 03/12/2026',
 updated_at=now()
WHERE singleton AND NOT (settlement_partials AND unpaid_adjustments);

-- 2. Conta: fechamento com diferença e conferência de valores.
ALTER TABLE public.financial_transactions
 ADD COLUMN closed_at timestamptz,
 ADD COLUMN closed_by uuid,
 ADD COLUMN closure_reason text CHECK (length(closure_reason) <= 1000),
 ADD COLUMN values_confirmed_at timestamptz,
 ADD COLUMN values_confirmed_by uuid;
COMMENT ON COLUMN public.financial_transactions.closed_at IS 'Quitada com diferença (decisão #14): o realizado (soma das baixas) difere do previsto (amount) e a conta fecha.';
COMMENT ON COLUMN public.financial_transactions.values_confirmed_at IS 'Valor e vencimento conferidos (Previsto → A vencer, §5.1 passo 4).';

-- 3. Sócios (para "pago pela sócia", §5.13).
CREATE TABLE public.finance_partners (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 120),
 is_active boolean NOT NULL DEFAULT true,
 notes text CHECK (length(notes) <= 1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 finance_version bigint NOT NULL DEFAULT 1
);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_partners FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_partners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_partners FROM PUBLIC, anon, authenticated;
-- Sócios citados no System Prompt §1 (Lina e João).
INSERT INTO public.finance_partners(name) VALUES ('Lina'),('João') ON CONFLICT DO NOTHING;

-- 4. Baixa: sem conta bancária quando paga pela sócia; forma do cadastro; contas geradas.
ALTER TABLE public.finance_settlements ALTER COLUMN bank_account_id DROP NOT NULL;
ALTER TABLE public.finance_settlements
 ADD COLUMN partner_id uuid REFERENCES public.finance_partners(id) ON DELETE RESTRICT,
 ADD COLUMN payment_method_id uuid REFERENCES public.finance_payment_methods(id) ON DELETE RESTRICT,
 ADD COLUMN card_installments integer CHECK (card_installments BETWEEN 1 AND 12),
 ADD COLUMN fee_transaction_id uuid REFERENCES public.financial_transactions(id) ON DELETE RESTRICT,
 ADD COLUMN refund_transaction_id uuid REFERENCES public.financial_transactions(id) ON DELETE RESTRICT;
ALTER TABLE public.finance_settlements ADD CONSTRAINT finance_settlement_payer CHECK (
 kind='correction' OR (bank_account_id IS NOT NULL) <> (partner_id IS NOT NULL));

-- 5. Categoria "Taxas de pagamento" (§5.14 7.1; conta a verificar com a contabilidade).
INSERT INTO public.finance_category_accounts(key,label,account_id,sort,notes)
SELECT 'taxas_pagamento','Taxas de pagamento',NULL,coalesce((SELECT max(sort) FROM public.finance_category_accounts),0)+1,
 'Taxa da forma de pagamento lançada como despesa no recebimento. Conta a confirmar com a contabilidade.'
WHERE NOT EXISTS (SELECT 1 FROM public.finance_category_accounts WHERE key='taxas_pagamento');

-- 6. Parâmetros do DAS (§5.3 Impostos, §5.10): alíquota padrão, por competência (opcional), vencimento.
CREATE TABLE public.finance_tax_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 das_rate numeric(5,2) CHECK (das_rate >= 0 AND das_rate < 100),
 das_due_day integer CHECK (das_due_day BETWEEN 1 AND 31),
 das_account_id uuid REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
 das_counterparty text CHECK (length(das_counterparty) <= 200),
 notes text CHECK (length(notes) <= 1000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 finance_version bigint NOT NULL DEFAULT 1
);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_tax_settings FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_tax_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_tax_settings FROM PUBLIC, anon, authenticated;
INSERT INTO public.finance_tax_settings(das_rate,das_due_day,das_account_id,das_counterparty,notes)
VALUES (6.00,20,(SELECT id FROM public.chart_of_accounts WHERE code='2.01.001'),'Receita Federal (DAS)',
 'Alíquota de referência set/2026 (aba Parâmetros). A confirmar com a contabilidade, inclusive por competência.')
ON CONFLICT DO NOTHING;

CREATE TABLE public.finance_das_rates (
 competence_month date PRIMARY KEY CHECK (competence_month = date_trunc('month',competence_month)::date),
 rate numeric(5,2) NOT NULL CHECK (rate >= 0 AND rate < 100),
 notes text CHECK (length(notes) <= 1000),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.finance_das_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_das_rates FROM PUBLIC, anon, authenticated;

-- 7. Competência padrão: conta gerida nasce no mês do vencimento (decisão #14); sempre editável.
CREATE FUNCTION finance_private.default_competence() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.finance_managed AND NEW.competence_date IS NULL AND NEW.due_date IS NOT NULL THEN
  NEW.competence_date:=date_trunc('month',NEW.due_date)::date;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_default_competence BEFORE INSERT ON public.financial_transactions FOR EACH ROW EXECUTE FUNCTION finance_private.default_competence();
-- Contas geridas que já existem sem competência (só as do financeiro novo; legado fica como está).
UPDATE public.financial_transactions SET competence_date=date_trunc('month',due_date)::date
WHERE finance_managed AND competence_date IS NULL;

-- Reconfirmar o plano da assinatura: competência preenchida pelo padrão (ou editada depois) não conta como mudança
-- quando o plano não define competência (decisão #14: competência sempre editável).
DO $$
DECLARE def text;
 a1 text:='(l->>''competence_date'')::date,(l->>''installment_number'')::integer';
 a2 text:='OR tx.competence_date IS DISTINCT FROM (line->>''competence_date'')::date';
BEGIN
 def:=pg_get_functiondef('finance_private.confirm_plan(jsonb)'::regprocedure);
 IF position(a1 IN def)=0 OR position(a2 IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em confirm_plan'; END IF;
 def:=replace(def,a1,'coalesce((l->>''competence_date'')::date,t.competence_date),(l->>''installment_number'')::integer');
 def:=replace(def,a2,'OR (line->>''competence_date'' IS NOT NULL AND tx.competence_date IS DISTINCT FROM (line->>''competence_date'')::date)');
 EXECUTE def;
END $$;

-- 8. Status: conta quitada com diferença fica paga mesmo com realizado ≠ previsto.
DO $$
DECLARE def text;
 a_inv text:='IF paid<0 OR paid>t.amount THEN';
 a_st text:='status=CASE WHEN paid=amount THEN ''paid''';
 a_pd text:='paid_date=CASE WHEN paid=amount THEN (SELECT max';
BEGIN
 def:=pg_get_functiondef('finance_private.refresh_title(uuid)'::regprocedure);
 IF position(a_inv IN def)=0 OR position(a_st IN def)=0 OR position(a_pd IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em refresh_title'; END IF;
 def:=replace(def,a_inv,'IF paid<0 OR (paid>t.amount AND t.closed_at IS NULL) THEN');
 def:=replace(def,a_st,'status=CASE WHEN paid=amount OR (closed_at IS NOT NULL AND paid>0) THEN ''paid''');
 def:=replace(def,a_pd,'paid_date=CASE WHEN paid=amount OR (closed_at IS NOT NULL AND paid>0) THEN (SELECT max');
 EXECUTE def;
END $$;

-- Valor que entra na DRE por competência/vencimento: realizado quando a conta fechou com diferença.
CREATE FUNCTION finance_private.title_value(t public.financial_transactions) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT CASE WHEN t.closed_at IS NOT NULL THEN finance_private.paid_amount(t.id) ELSE t.amount END;
$$;
DO $$
DECLARE def text; a text:='SELECT t.id,NULL::uuid,t.type,t.description,t.amount,';
BEGIN
 def:=pg_get_functiondef('finance_private.report(jsonb)'::regprocedure);
 IF position(a IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em report'; END IF;
 def:=replace(def,a,'SELECT t.id,NULL::uuid,t.type,t.description,finance_private.title_value(t),');
 EXECUTE def;
END $$;

-- Estado mostrado na tela (§5.5): Previsto, A vencer, Vencido, Parcial, Pago/Recebido, Cancelado.
CREATE FUNCTION finance_private.display_status(t public.financial_transactions) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT CASE
  WHEN t.status IN ('cancelled','canceled') THEN 'cancelado'
  WHEN t.status='paid' THEN 'pago'
  WHEN t.status='partial' AND t.due_date<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'vencido'
  WHEN t.status='partial' THEN 'parcial'
  WHEN t.due_date<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'vencido'
  WHEN t.values_confirmed_at IS NOT NULL OR NOT t.finance_managed THEN 'a_vencer'
  ELSE 'previsto' END;
$$;

-- 9. Conta automática criada pelo próprio financeiro (taxa, reembolso, DAS).
CREATE FUNCTION finance_private.auto_title(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id uuid;
BEGIN
 INSERT INTO public.financial_transactions(type,description,amount,due_date,competence_date,proposal_id,project_id,account_id,counterparty_label,
  finance_managed,origin_type,origin_id,source_key,source_snapshot,status,finance_scope,values_confirmed_at)
 VALUES(p->>'type',left(p->>'description',2000),(p->>'amount')::numeric,(p->>'due_date')::date,(p->>'competence_date')::date,(p->>'proposal_id')::uuid,
  (p->>'project_id')::uuid,(p->>'account_id')::uuid,left(p->>'counterparty_label',200),true,p->>'origin_type',p->>'origin_id',p->>'source_key',p->'snapshot','pending',
  CASE WHEN p->>'proposal_id' IS NOT NULL THEN 'operation' ELSE 'corporate' END,CASE WHEN coalesce((p->>'confirmed')::boolean,true) THEN now() END)
 RETURNING id INTO v_id;
 RETURN v_id;
END $$;

-- Baixa interna de uma conta automática (taxa paga na hora do recebimento).
CREATE FUNCTION finance_private.auto_settle(tid uuid, v_amount numeric, v_date date, v_bank uuid, v_method text, v_method_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE eid uuid;
BEGIN
 INSERT INTO public.finance_settlements(transaction_id,amount,kind,bank_account_id,effective_date,payment_method,payment_method_id,created_by)
 VALUES(tid,v_amount,'payment',v_bank,v_date,v_method,v_method_id,auth.uid()) RETURNING id INTO eid;
 PERFORM finance_private.refresh_title(tid);
 RETURN eid;
END $$;

-- 10. Previsão do DAS: recebimentos do mês × alíquota (Parâmetros), vence no dia configurado do mês seguinte.
CREATE FUNCTION finance_private.refresh_das(p_month date) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date:=date_trunc('month',p_month)::date; cfg public.finance_tax_settings; v_rate numeric; v_base numeric; v_value numeric; v_due date;
 v_key text:='finance_das:'||to_char(date_trunc('month',p_month),'YYYY-MM'); x public.financial_transactions; v_id uuid; v_last date;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(v_key));
 SELECT * INTO cfg FROM public.finance_tax_settings WHERE singleton;
 v_rate:=coalesce((SELECT rate FROM public.finance_das_rates WHERE competence_month=m),cfg.das_rate);
 IF v_rate IS NULL THEN RETURN NULL; END IF;
 SELECT coalesce(sum(CASE WHEN s.kind='payment' THEN s.amount ELSE -s.amount END),0) INTO v_base
 FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id
 LEFT JOIN public.chart_of_accounts a ON a.id=t.account_id
 WHERE t.type IN ('receivable','commission_in') AND s.effective_date>=m AND s.effective_date<(m+interval '1 month')::date
  AND (a.id IS NULL OR a.nature='revenue');
 v_value:=round(v_base*v_rate/100,2);
 v_last:=((m+interval '2 month')::date-1);
 v_due:=least((m+interval '1 month')::date+coalesce(cfg.das_due_day,20)-1,v_last);
 SELECT * INTO x FROM public.financial_transactions WHERE source_key=v_key FOR UPDATE;
 IF x.id IS NOT NULL THEN
  -- Valor real da guia já informado, ou DAS já pago: a previsão não mexe mais.
  IF coalesce((x.source_snapshot->>'estimate')::boolean,true)=false OR EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=x.id) THEN RETURN x.id; END IF;
  IF v_value>0 THEN
   UPDATE public.financial_transactions SET amount=v_value,due_date=v_due,status='pending',cancelled_at=NULL,
    source_snapshot=jsonb_build_object('estimate',true,'base',v_base::text,'rate',v_rate::text) WHERE id=x.id;
  ELSIF x.status NOT IN ('cancelled','canceled') THEN
   UPDATE public.financial_transactions SET status='cancelled',cancelled_at=now() WHERE id=x.id;
  END IF;
  RETURN x.id;
 END IF;
 IF v_value<=0 THEN RETURN NULL; END IF;
 v_id:=finance_private.auto_title(jsonb_build_object('type','payable','description','DAS '||to_char(m,'MM/YYYY')||' (previsão)','amount',v_value::text,
  'due_date',v_due,'competence_date',m,'account_id',cfg.das_account_id,'counterparty_label',coalesce(cfg.das_counterparty,'DAS'),
  'origin_type','das','origin_id',to_char(m,'YYYY-MM'),'source_key',v_key,'confirmed',false,
  'snapshot',jsonb_build_object('estimate',true,'base',v_base::text,'rate',v_rate::text)));
 RETURN v_id;
END $$;

CREATE UNIQUE INDEX financial_transactions_das_key_idx ON public.financial_transactions(source_key) WHERE origin_type='das';

-- Valor real da guia substitui a previsão (§5.3).
CREATE FUNCTION finance_private.das_confirm(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t public.financial_transactions;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['transaction_id','expected_version','amount','due_date']);
 SELECT * INTO t FROM public.financial_transactions WHERE id=(p->>'transaction_id')::uuid FOR UPDATE;
 IF t.id IS NULL OR t.origin_type IS DISTINCT FROM 'das' THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM t.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF t.status NOT IN ('pending','cancelled','canceled') OR EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=t.id) THEN
  RAISE EXCEPTION 'INVALID_TRANSITION: DAS already settled' USING ERRCODE='55000'; END IF;
 IF p->>'due_date' IS NOT NULL THEN PERFORM finance_private.iso_date(p->>'due_date'); END IF;
 UPDATE public.financial_transactions SET amount=finance_private.money(p->>'amount'),due_date=coalesce((p->>'due_date')::date,due_date),
  status='pending',cancelled_at=NULL,description=replace(description,' (previsão)',''),values_confirmed_at=now(),values_confirmed_by=auth.uid(),
  source_snapshot=coalesce(source_snapshot,'{}')||jsonb_build_object('estimate',false,'forecast',t.amount::text)
 WHERE id=t.id;
 RETURN (SELECT jsonb_build_object('id',x.id,'transaction_id',x.id,'amount',x.amount::text,'due_date',x.due_date,'status',x.status,'version',x.finance_version)
  FROM public.financial_transactions x WHERE id=t.id);
END $$;

-- 11. Baixa v2.
CREATE FUNCTION finance_private.method_fee(m public.finance_payment_methods, v_amount numeric, n integer) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT CASE WHEN pct IS NULL THEN NULL ELSE round(v_amount*pct/100+coalesce(m.fee_fixed,0),2) END
 FROM (SELECT CASE WHEN coalesce(n,1)<=1 THEN m.fee_percent ELSE (m.installment_fees->>n::text)::numeric END AS pct) x;
$$;

CREATE FUNCTION finance_private.settle_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t public.financial_transactions; m public.finance_payment_methods; partner public.finance_partners; eid uuid;
 v_amount numeric; v_paid numeric; v_balance numeric; v_close boolean:=coalesce((p->>'close')::boolean,false); v_date date; v_bank uuid; v_method text;
 v_inst integer:=(p->>'card_installments')::integer; v_fee numeric; v_fee_status text:='none'; v_fee_tx uuid; v_refund_tx uuid; v_incoming boolean; v_month date;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['transaction_id','expected_version','amount','effective_date','bank_account_id','payment_method','payment_method_id',
  'card_installments','fee_amount','partner_id','close','difference_reason','reference']);
 IF p ? 'close' AND jsonb_typeof(p->'close')<>'boolean' THEN RAISE EXCEPTION 'INVALID_REQUEST: close boolean' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.proposals WHERE id=(SELECT proposal_id FROM public.financial_transactions WHERE id=(p->>'transaction_id')::uuid) FOR UPDATE;
 SELECT * INTO t FROM public.financial_transactions WHERE id=(p->>'transaction_id')::uuid FOR UPDATE;
 IF t.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF NOT t.finance_managed THEN RAISE EXCEPTION 'LEGACY_REVIEW_REQUIRED' USING ERRCODE='55000'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM t.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF t.status IN ('cancelled','canceled') OR t.closed_at IS NOT NULL OR t.status='paid' THEN RAISE EXCEPTION 'INVALID_TRANSITION: title not open' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM public.finance_bank_matches WHERE transaction_id=t.id AND settlement_id IS NULL AND undone_at IS NULL) THEN
  RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: undo title-only reconciliation before settling' USING ERRCODE='55000'; END IF;
 v_incoming:=t.type IN ('receivable','commission_in');
 v_amount:=finance_private.money(p->>'amount'); v_paid:=finance_private.paid_amount(t.id); v_balance:=t.amount-v_paid;
 v_date:=finance_private.iso_date(p->>'effective_date');
 -- Diferença previsto × realizado: só fechando, com motivo (decisão #14).
 IF v_amount>v_balance AND NOT v_close THEN RAISE EXCEPTION 'INVALID_REQUEST: amount exceeds remaining balance; close with difference' USING ERRCODE='22023'; END IF;
 IF v_close AND v_amount<>v_balance AND (length(btrim(coalesce(p->>'difference_reason','')))=0 OR length(p->>'difference_reason')>1000) THEN
  RAISE EXCEPTION 'INVALID_REQUEST: difference reason required' USING ERRCODE='22023'; END IF;
 IF v_amount<v_balance AND NOT v_close AND NOT(SELECT settlement_partials FROM finance_private.settings WHERE singleton) THEN
  RAISE EXCEPTION 'DECISION_REQUIRED: partial settlement policy' USING ERRCODE='55000'; END IF;
 -- Quem paga: conta bancária ou sócia (só em saída).
 IF (p->>'bank_account_id' IS NULL)=(p->>'partner_id' IS NULL) THEN RAISE EXCEPTION 'INVALID_REQUEST: bank account or partner required' USING ERRCODE='22023'; END IF;
 IF p->>'partner_id' IS NOT NULL THEN
  IF v_incoming THEN RAISE EXCEPTION 'INVALID_REQUEST: partner pays only outgoing titles' USING ERRCODE='22023'; END IF;
  SELECT * INTO partner FROM public.finance_partners WHERE id=(p->>'partner_id')::uuid AND is_active;
  IF partner.id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: active partner required' USING ERRCODE='22023'; END IF;
 ELSE
  v_bank:=(p->>'bank_account_id')::uuid;
  IF NOT EXISTS(SELECT 1 FROM public.bank_accounts WHERE id=v_bank AND is_active) THEN RAISE EXCEPTION 'INVALID_REQUEST: active bank account required' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'payment_method_id' IS NOT NULL THEN
  SELECT * INTO m FROM public.finance_payment_methods WHERE id=(p->>'payment_method_id')::uuid AND is_active;
  IF m.id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: active payment method required' USING ERRCODE='22023'; END IF;
 END IF;
 IF v_inst IS NOT NULL AND (v_inst NOT BETWEEN 1 AND 12 OR m.id IS NULL) THEN RAISE EXCEPTION 'INVALID_REQUEST: card installments' USING ERRCODE='22023'; END IF;
 v_method:=coalesce(nullif(btrim(p->>'payment_method'),''),m.name,CASE WHEN partner.id IS NOT NULL THEN 'Pago pela sócia' END);
 IF v_method IS NULL OR length(v_method)>100 THEN RAISE EXCEPTION 'INVALID_REQUEST: payment method' USING ERRCODE='22023'; END IF;
 IF p ? 'fee_amount' AND (NOT v_incoming OR v_bank IS NULL) THEN RAISE EXCEPTION 'INVALID_REQUEST: fee only on receipts' USING ERRCODE='22023'; END IF;

 INSERT INTO public.finance_settlements(transaction_id,amount,kind,bank_account_id,effective_date,payment_method,reference,created_by,partner_id,payment_method_id,card_installments)
 VALUES(t.id,v_amount,'payment',v_bank,v_date,v_method,p->>'reference',auth.uid(),partner.id,m.id,v_inst) RETURNING id INTO eid;
 IF v_close AND v_amount<>v_balance THEN
  UPDATE public.financial_transactions SET closed_at=now(),closed_by=auth.uid(),closure_reason=btrim(p->>'difference_reason') WHERE id=t.id;
 END IF;
 PERFORM finance_private.refresh_title(t.id);
 v_month:=date_trunc('month',v_date)::date;

 -- Taxa da forma: despesa automática no recebimento (§5.2), paga na mesma data e conta.
 IF v_incoming AND v_bank IS NOT NULL THEN
  IF p ? 'fee_amount' THEN v_fee:=finance_private.money(p->>'fee_amount',true);
  ELSIF m.id IS NOT NULL THEN v_fee:=finance_private.method_fee(m,v_amount,v_inst); IF v_fee IS NULL THEN v_fee_status:='a_verificar'; END IF;
  END IF;
  IF v_fee>0 THEN
   v_fee_tx:=finance_private.auto_title(jsonb_build_object('type','payable','description','Taxa '||coalesce(m.name,v_method)||' · '||t.description,'amount',v_fee::text,
    'due_date',v_date,'competence_date',v_month,'proposal_id',t.proposal_id,'project_id',t.project_id,
    'account_id',(SELECT account_id FROM public.finance_category_accounts WHERE key='taxas_pagamento'),'counterparty_label',coalesce(m.name,v_method),
    'origin_type','payment_fee','origin_id',eid::text,'source_key','finance_fee:'||eid,
    'snapshot',jsonb_build_object('receipt_transaction_id',t.id,'receipt_amount',v_amount::text,'card_installments',v_inst,'informed',p ? 'fee_amount')));
   PERFORM finance_private.auto_settle(v_fee_tx,v_fee,v_date,v_bank,v_method,m.id);
   v_fee_status:='lancada';
  END IF;
  IF v_fee_status='a_verificar' THEN
   INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,code,automatic,source_key)
   VALUES('media',v_month,left('Taxa a verificar: '||coalesce(m.name,v_method)||' · '||t.description,500),NULL,'conta_pagar',
    'Preencher a taxa da forma de pagamento para este nº de parcelas e lançar a taxa.','atmos','pendente',t.project_id,t.proposal_id,t.id,'FEE_REQUIRED',true,'fee:'||eid)
   ON CONFLICT (source_key) DO NOTHING;
  END IF;
  UPDATE public.finance_settlements SET fee_transaction_id=v_fee_tx WHERE id=eid;
  PERFORM finance_private.refresh_das(v_month);
 END IF;

 -- Pago pela sócia: custo sem saída bancária gera reembolso a pagar (conta Não DRE 6.04).
 IF partner.id IS NOT NULL THEN
  v_refund_tx:=finance_private.auto_title(jsonb_build_object('type','payable','description','Reembolso a '||partner.name||' · '||t.description,'amount',v_amount::text,
   'due_date',v_date,'competence_date',v_month,'proposal_id',t.proposal_id,'project_id',t.project_id,
   'account_id',(SELECT id FROM public.chart_of_accounts WHERE code='6.04.001'),'counterparty_label',partner.name,
   'origin_type','partner_refund','origin_id',eid::text,'source_key','finance_partner_refund:'||eid,
   'snapshot',jsonb_build_object('paid_transaction_id',t.id,'partner_id',partner.id),'confirmed',false));
  UPDATE public.finance_settlements SET refund_transaction_id=v_refund_tx WHERE id=eid;
 END IF;

 RETURN (SELECT jsonb_build_object('settlement_id',eid,'transaction_id',ft.id,'version',ft.finance_version,'amount',ft.amount::text,
  'paid_amount',finance_private.paid_amount(ft.id)::text,'balance',greatest(ft.amount-finance_private.paid_amount(ft.id),0)::text,
  'difference',CASE WHEN ft.closed_at IS NOT NULL THEN (finance_private.paid_amount(ft.id)-ft.amount)::text END,
  'status',ft.status,'display_status',finance_private.display_status(ft),'fee_status',v_fee_status,'fee_amount',v_fee::text,'fee_transaction_id',v_fee_tx,
  'refund_transaction_id',v_refund_tx)
  FROM public.financial_transactions ft WHERE ft.id=t.id);
END $$;

-- Correção de baixa (v1) + efeitos da v2: reabre a conta fechada se o realizado zerar; desfaz a taxa e o reembolso
-- gerados pela baixa quando ela é estornada por inteiro (parcial → pendência para rever); DAS do mês recalculado.
CREATE FUNCTION finance_private.settle_correct_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r jsonb; o public.finance_settlements; tt public.financial_transactions; net numeric; fs public.finance_settlements; rf public.financial_transactions;
BEGIN
 SELECT * INTO o FROM public.finance_settlements WHERE id=(p->>'settlement_id')::uuid AND kind='payment';
 IF o.refund_transaction_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=o.refund_transaction_id) THEN
  RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: partner refund already settled; correct it first' USING ERRCODE='55000'; END IF;
 r:=finance_private.settle(p,true);
 SELECT * INTO tt FROM public.financial_transactions WHERE id=o.transaction_id;
 IF tt.closed_at IS NOT NULL AND finance_private.paid_amount(tt.id)=0 THEN
  UPDATE public.financial_transactions SET closed_at=NULL,closed_by=NULL,closure_reason=NULL WHERE id=tt.id;
  PERFORM finance_private.refresh_title(tt.id);
 END IF;
 net:=o.amount-coalesce((SELECT sum(amount) FROM public.finance_settlements WHERE reverses_id=o.id),0);
 IF o.fee_transaction_id IS NOT NULL THEN
  IF net=0 THEN
   FOR fs IN SELECT * FROM public.finance_settlements WHERE transaction_id=o.fee_transaction_id AND kind='payment'
     AND amount>coalesce((SELECT sum(c.amount) FROM public.finance_settlements c WHERE c.reverses_id=finance_settlements.id),0) LOOP
    INSERT INTO public.finance_settlements(transaction_id,amount,kind,reverses_id,bank_account_id,effective_date,payment_method,reason,created_by)
    VALUES(fs.transaction_id,fs.amount-coalesce((SELECT sum(c.amount) FROM public.finance_settlements c WHERE c.reverses_id=fs.id),0),'correction',fs.id,
     fs.bank_account_id,fs.effective_date,fs.payment_method,'Recebimento estornado: '||left(p->>'reason',900),auth.uid());
   END LOOP;
   PERFORM finance_private.refresh_title(o.fee_transaction_id);
   UPDATE public.financial_transactions SET status='cancelled',cancelled_at=now() WHERE id=o.fee_transaction_id;
  ELSE
   INSERT INTO public.finance_pendencies(priority,competence_date,item,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,code,automatic,source_key)
   VALUES('media',date_trunc('month',o.effective_date)::date,left('Rever taxa: recebimento corrigido · '||tt.description,500),'conta_pagar',
    'O recebimento foi corrigido em parte; ajustar a taxa lançada.','atmos','pendente',tt.project_id,tt.proposal_id,o.fee_transaction_id,'FEE_REVIEW',true,
    'fee_review:'||(r#>>'{settlement_id}'))
   ON CONFLICT (source_key) DO NOTHING;
  END IF;
 END IF;
 IF o.refund_transaction_id IS NOT NULL THEN
  SELECT * INTO rf FROM public.financial_transactions WHERE id=o.refund_transaction_id;
  IF net=0 THEN UPDATE public.financial_transactions SET status='cancelled',cancelled_at=now() WHERE id=rf.id;
  ELSE UPDATE public.financial_transactions SET amount=net WHERE id=rf.id; END IF;
 END IF;
 IF tt.type IN ('receivable','commission_in') THEN PERFORM finance_private.refresh_das(o.effective_date); END IF;
 RETURN r||(SELECT jsonb_build_object('version',x.finance_version,'status',x.status) FROM public.financial_transactions x WHERE id=tt.id);
END $$;

-- 12. Baixa em lote: mesma data, conta/sócia e forma; cada item pelo saldo (ou valor informado). Tudo ou nada.
CREATE FUNCTION finance_private.settle_batch(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE it jsonb; t public.financial_transactions; res jsonb:='[]'; base jsonb; n integer;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['items','effective_date','bank_account_id','partner_id','payment_method','payment_method_id','card_installments','reference']);
 IF jsonb_typeof(p->'items')<>'array' THEN RAISE EXCEPTION 'INVALID_REQUEST: items' USING ERRCODE='22023'; END IF;
 n:=jsonb_array_length(p->'items');
 IF n NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST: 1 to 200 items' USING ERRCODE='22023'; END IF;
 IF (SELECT count(DISTINCT x->>'transaction_id') FROM jsonb_array_elements(p->'items') x)<>n THEN RAISE EXCEPTION 'INVALID_REQUEST: duplicate item' USING ERRCODE='22023'; END IF;
 base:=p-'items';
 FOR it IN SELECT value FROM jsonb_array_elements(p->'items') LOOP
  PERFORM finance_private.fields(it,ARRAY['transaction_id','expected_version','amount']);
  SELECT * INTO t FROM public.financial_transactions WHERE id=(it->>'transaction_id')::uuid;
  IF t.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  res:=res||jsonb_build_array(finance_private.settle_v2(base||jsonb_build_object('transaction_id',t.id,'expected_version',it->'expected_version',
   'amount',coalesce(it->>'amount',(t.amount-finance_private.paid_amount(t.id))::text))));
 END LOOP;
 RETURN jsonb_build_object('items',res,'count',n);
END $$;

-- Edição em lote dos campos permitidos (competência, conta, observação) e conferência de valores.
CREATE FUNCTION finance_private.title_batch(p jsonb, kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE it jsonb; t public.financial_transactions; res jsonb:='[]'; fields jsonb; n integer;
BEGIN
 IF kind='patch' THEN PERFORM finance_private.fields(p,ARRAY['items','competence_date','account_id','notes']);
 ELSE PERFORM finance_private.fields(p,ARRAY['items']); END IF;
 IF jsonb_typeof(p->'items')<>'array' THEN RAISE EXCEPTION 'INVALID_REQUEST: items' USING ERRCODE='22023'; END IF;
 n:=jsonb_array_length(p->'items');
 IF n NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST: 1 to 200 items' USING ERRCODE='22023'; END IF;
 fields:=p-'items';
 IF kind='patch' AND fields='{}'::jsonb THEN RAISE EXCEPTION 'INVALID_REQUEST: nothing to change' USING ERRCODE='22023'; END IF;
 FOR it IN SELECT value FROM jsonb_array_elements(p->'items') LOOP
  PERFORM finance_private.fields(it,ARRAY['transaction_id','expected_version']);
  IF kind='patch' THEN
   res:=res||jsonb_build_array(finance_private.edit_title(fields||it,false)->'id');
  ELSE
   SELECT * INTO t FROM public.financial_transactions WHERE id=(it->>'transaction_id')::uuid FOR UPDATE;
   IF t.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
   IF NOT t.finance_managed THEN RAISE EXCEPTION 'LEGACY_REVIEW_REQUIRED' USING ERRCODE='55000'; END IF;
   IF (it->>'expected_version')::bigint IS DISTINCT FROM t.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
   IF t.status IN ('cancelled','canceled') THEN RAISE EXCEPTION 'INVALID_TRANSITION: cancelled title' USING ERRCODE='55000'; END IF;
   UPDATE public.financial_transactions SET values_confirmed_at=now(),values_confirmed_by=auth.uid() WHERE id=t.id;
   res:=res||jsonb_build_array(to_jsonb(t.id));
  END IF;
 END LOOP;
 RETURN jsonb_build_object('ids',res,'count',n);
END $$;

-- 13. Leituras da tela única: lista filtrada e painel.
CREATE FUNCTION finance_private.payables_row(t public.financial_transactions) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',t.id,'type',t.type,'description',t.description,'amount',t.amount::text,
  'paid_amount',CASE WHEN t.finance_managed THEN finance_private.paid_amount(t.id)::text END,
  'balance',CASE WHEN t.finance_managed AND t.closed_at IS NULL AND t.status NOT IN ('cancelled','canceled') THEN greatest(t.amount-finance_private.paid_amount(t.id),0)::text
   WHEN t.finance_managed THEN '0' END,
  'difference',CASE WHEN t.closed_at IS NOT NULL THEN (finance_private.paid_amount(t.id)-t.amount)::text END,'closure_reason',t.closure_reason,
  'due_date',t.due_date,'competence_date',t.competence_date,'paid_date',t.paid_date,'status',t.status,'display_status',finance_private.display_status(t),
  'counterparty',coalesce((SELECT name FROM public.suppliers WHERE id=t.supplier_id),(SELECT name FROM public.prospects WHERE id=t.prospect_id),
   (SELECT name FROM public.sellers WHERE id=t.seller_id),t.counterparty_label),
  'supplier_id',t.supplier_id,'prospect_id',t.prospect_id,'seller_id',t.seller_id,
  'project_id',t.project_id,'project_name',(SELECT name FROM public.finance_projects WHERE id=t.project_id),'proposal_id',t.proposal_id,
  'account_id',t.account_id,'account_code',(SELECT code FROM public.chart_of_accounts WHERE id=t.account_id),'account_name',(SELECT name FROM public.chart_of_accounts WHERE id=t.account_id),
  'installment_number',t.installment_number,'installment_total',t.installment_total,'origin_type',t.origin_type,'invoice_number',t.invoice_number,'notes',t.notes,
  'estimate',coalesce((t.source_snapshot->>'estimate')::boolean,false),'values_confirmed',t.values_confirmed_at IS NOT NULL,
  'finance_managed',t.finance_managed,'version',t.finance_version);
$$;

CREATE FUNCTION finance_private.payables_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; v_limit integer:=coalesce((p->>'limit')::integer,500); v_rows jsonb; v_total integer;
 v_types text[]; v_search text:=lower(btrim(coalesce(p->>'search','')));
BEGIN
 PERFORM finance_private.fields(p,ARRAY['tab','status','window','project_id','supplier_id','prospect_id','account_id','search',
  'competence_from','competence_to','due_from','due_to','limit']);
 IF p->>'tab' NOT IN ('payable','receivable') THEN RAISE EXCEPTION 'INVALID_REQUEST: tab' USING ERRCODE='22023'; END IF;
 IF p->>'status' IS NOT NULL AND p->>'status' NOT IN ('previsto','a_vencer','vencido','parcial','pago','cancelado','abertas') THEN RAISE EXCEPTION 'INVALID_REQUEST: status' USING ERRCODE='22023'; END IF;
 IF p->>'window' IS NOT NULL AND p->>'window' NOT IN ('overdue','3','7','30') THEN RAISE EXCEPTION 'INVALID_REQUEST: window' USING ERRCODE='22023'; END IF;
 IF v_limit NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: limit' USING ERRCODE='22023'; END IF;
 PERFORM finance_private.iso_date(x) FROM unnest(ARRAY[p->>'competence_from',p->>'competence_to',p->>'due_from',p->>'due_to']) x WHERE x IS NOT NULL;
 v_types:=CASE WHEN p->>'tab'='payable' THEN ARRAY['payable','commission_out'] ELSE ARRAY['receivable','commission_in'] END;
 WITH f AS (
  SELECT t.* FROM public.financial_transactions t
  WHERE t.type=ANY(v_types)
   AND (p->>'status' IS NULL OR (p->>'status'='abertas' AND finance_private.display_status(t) NOT IN ('pago','cancelado')) OR finance_private.display_status(t)=p->>'status')
   AND (p->>'window' IS NULL OR (t.status NOT IN ('paid','cancelled','canceled') AND CASE p->>'window' WHEN 'overdue' THEN t.due_date<today
     ELSE t.due_date BETWEEN today AND today+(p->>'window')::integer END))
   AND (p->>'project_id' IS NULL OR t.project_id=(p->>'project_id')::uuid)
   AND (p->>'supplier_id' IS NULL OR t.supplier_id=(p->>'supplier_id')::uuid)
   AND (p->>'prospect_id' IS NULL OR t.prospect_id=(p->>'prospect_id')::uuid)
   AND (p->>'account_id' IS NULL OR t.account_id=(p->>'account_id')::uuid)
   AND (p->>'competence_from' IS NULL OR t.competence_date>=(p->>'competence_from')::date)
   AND (p->>'competence_to' IS NULL OR t.competence_date<=(p->>'competence_to')::date)
   AND (p->>'due_from' IS NULL OR t.due_date>=(p->>'due_from')::date)
   AND (p->>'due_to' IS NULL OR t.due_date<=(p->>'due_to')::date)
   AND (v_search='' OR lower(t.description) LIKE '%'||v_search||'%' OR lower(coalesce(t.counterparty_label,'')) LIKE '%'||v_search||'%'
    OR EXISTS(SELECT 1 FROM public.suppliers s WHERE s.id=t.supplier_id AND lower(s.name) LIKE '%'||v_search||'%')
    OR EXISTS(SELECT 1 FROM public.prospects s WHERE s.id=t.prospect_id AND lower(s.name) LIKE '%'||v_search||'%'))
 ), page AS (SELECT * FROM f ORDER BY due_date,id LIMIT v_limit)
 SELECT (SELECT count(*) FROM f),coalesce((SELECT jsonb_agg(finance_private.payables_row(page) ORDER BY page.due_date,page.id) FROM page),'[]') INTO v_total,v_rows;
 RETURN jsonb_build_object('rows',v_rows,'total',v_total,'truncated',v_total>v_limit);
END $$;

-- Saldo das contas bancárias hoje: saldo de abertura + baixas a partir da data de abertura.
CREATE FUNCTION finance_private.bank_balances() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('bank_account_id',b.id,'name',b.name,'balance',bal::text,'initial_balance_date',b.initial_balance_date) ORDER BY b.name),'[]')
 FROM (SELECT b.*,coalesce(b.initial_balance,0)+coalesce((
   SELECT sum(CASE WHEN t.type IN ('receivable','commission_in') THEN 1 ELSE -1 END*CASE WHEN s.kind='payment' THEN s.amount ELSE -s.amount END)
   FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id
   WHERE s.bank_account_id=b.id AND (b.initial_balance_date IS NULL OR s.effective_date>=b.initial_balance_date)
    AND s.effective_date<=(now() AT TIME ZONE 'America/Sao_Paulo')::date),0) AS bal
  FROM public.bank_accounts b WHERE b.is_active) b;
$$;

CREATE FUNCTION finance_private.payables_summary(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; eom date; banks jsonb; cash numeric; r jsonb:='{}'; tab text; v_types text[];
 open_in numeric; open_out numeric;
BEGIN
 PERFORM finance_private.fields(p,ARRAY[]::text[]);
 eom:=(date_trunc('month',today)+interval '1 month')::date-1;
 FOREACH tab IN ARRAY ARRAY['payable','receivable'] LOOP
  v_types:=CASE WHEN tab='payable' THEN ARRAY['payable','commission_out'] ELSE ARRAY['receivable','commission_in'] END;
  r:=r||jsonb_build_object(tab,(SELECT jsonb_build_object(
    'overdue',jsonb_build_object('count',count(*) FILTER(WHERE due_date<today),'amount',coalesce(sum(bal) FILTER(WHERE due_date<today),0)::text),
    'due_3',jsonb_build_object('count',count(*) FILTER(WHERE due_date BETWEEN today AND today+3),'amount',coalesce(sum(bal) FILTER(WHERE due_date BETWEEN today AND today+3),0)::text),
    'due_7',jsonb_build_object('count',count(*) FILTER(WHERE due_date BETWEEN today AND today+7),'amount',coalesce(sum(bal) FILTER(WHERE due_date BETWEEN today AND today+7),0)::text),
    'due_30',jsonb_build_object('count',count(*) FILTER(WHERE due_date BETWEEN today AND today+30),'amount',coalesce(sum(bal) FILTER(WHERE due_date BETWEEN today AND today+30),0)::text),
    'until_month_end',coalesce(sum(bal) FILTER(WHERE due_date<=eom),0)::text)
   FROM (SELECT t.due_date,CASE WHEN t.finance_managed THEN greatest(t.amount-finance_private.paid_amount(t.id),0) ELSE t.amount END AS bal
     FROM public.financial_transactions t WHERE t.type=ANY(v_types) AND t.status NOT IN ('paid','cancelled','canceled') AND t.closed_at IS NULL) x));
 END LOOP;
 banks:=finance_private.bank_balances();
 cash:=coalesce((SELECT sum((b->>'balance')::numeric) FROM jsonb_array_elements(banks) b),0);
 open_in:=(r#>>'{receivable,until_month_end}')::numeric; open_out:=(r#>>'{payable,until_month_end}')::numeric;
 RETURN r||jsonb_build_object('today',today,'month_end',eom,'banks',banks,'cash_balance',cash::text,
  'expected_month_end_balance',(cash+open_in-open_out)::text,
  'notes','Saldo previsto = saldo das contas bancárias hoje + a receber até o fim do mês (inclui vencidos) − a pagar até o fim do mês. Baixas antigas sem registro no financeiro novo não entram no saldo.');
END $$;

-- 14. Cadastros: sócios e parâmetros do DAS.
CREATE FUNCTION finance_private.tax_read(kind text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT CASE kind
  WHEN 'partners' THEN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'is_active',is_active,'notes',notes,'version',finance_version) ORDER BY name),'[]') FROM public.finance_partners))
  ELSE (SELECT jsonb_build_object('das_rate',das_rate::text,'das_due_day',das_due_day,'das_account_id',das_account_id,'das_counterparty',das_counterparty,'notes',notes,'version',finance_version,
    'rates',(SELECT coalesce(jsonb_agg(jsonb_build_object('competence_month',competence_month,'rate',rate::text,'notes',notes) ORDER BY competence_month),'[]') FROM public.finance_das_rates))
   FROM public.finance_tax_settings WHERE singleton) END;
$$;

CREATE FUNCTION finance_private.tax_save(p jsonb, kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_partners; v public.finance_tax_settings; m date;
BEGIN
 IF kind='partner' THEN
  PERFORM finance_private.fields(p,ARRAY['id','expected_version','name','is_active','notes']);
  IF p->>'id' IS NULL THEN
   IF length(btrim(coalesce(p->>'name','')))=0 THEN RAISE EXCEPTION 'INVALID_REQUEST: name' USING ERRCODE='22023'; END IF;
   INSERT INTO public.finance_partners(name,notes) VALUES(btrim(p->>'name'),nullif(btrim(p->>'notes'),'')) RETURNING * INTO x;
  ELSE
   SELECT * INTO x FROM public.finance_partners WHERE id=(p->>'id')::uuid FOR UPDATE;
   IF x.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
   IF (p->>'expected_version')::bigint IS DISTINCT FROM x.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
   UPDATE public.finance_partners SET name=CASE WHEN p ? 'name' THEN btrim(p->>'name') ELSE name END,
    is_active=CASE WHEN p ? 'is_active' THEN (p->>'is_active')::boolean ELSE is_active END,
    notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END WHERE id=x.id RETURNING * INTO x;
  END IF;
  RETURN jsonb_build_object('id',x.id,'name',x.name,'is_active',x.is_active,'version',x.finance_version);
 ELSIF kind='settings' THEN
  PERFORM finance_private.fields(p,ARRAY['expected_version','das_rate','das_due_day','das_account_id','das_counterparty','notes']);
  SELECT * INTO v FROM public.finance_tax_settings WHERE singleton FOR UPDATE;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM v.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF (p ? 'das_rate' AND p->>'das_rate' IS NOT NULL AND p->>'das_rate' !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$')
   OR (p ? 'das_due_day' AND p->>'das_due_day' IS NOT NULL AND (p->>'das_due_day')::integer NOT BETWEEN 1 AND 31) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: tax settings' USING ERRCODE='22023'; END IF;
  IF p->>'das_account_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE id=(p->>'das_account_id')::uuid AND is_active) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: account' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_tax_settings SET das_rate=CASE WHEN p ? 'das_rate' THEN (p->>'das_rate')::numeric ELSE das_rate END,
   das_due_day=CASE WHEN p ? 'das_due_day' THEN (p->>'das_due_day')::integer ELSE das_due_day END,
   das_account_id=CASE WHEN p ? 'das_account_id' THEN (p->>'das_account_id')::uuid ELSE das_account_id END,
   das_counterparty=CASE WHEN p ? 'das_counterparty' THEN nullif(btrim(p->>'das_counterparty'),'') ELSE das_counterparty END,
   notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END,updated_at=now() WHERE singleton;
  RETURN finance_private.tax_read('settings');
 ELSE
  PERFORM finance_private.fields(p,ARRAY['competence_month','rate','notes']);
  m:=finance_private.iso_date(p->>'competence_month');
  IF m<>date_trunc('month',m)::date THEN RAISE EXCEPTION 'INVALID_REQUEST: first day of month' USING ERRCODE='22023'; END IF;
  IF p->>'rate' IS NULL THEN DELETE FROM public.finance_das_rates WHERE competence_month=m;
  ELSIF p->>'rate' !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$' THEN RAISE EXCEPTION 'INVALID_REQUEST: rate' USING ERRCODE='22023';
  ELSE INSERT INTO public.finance_das_rates(competence_month,rate,notes) VALUES(m,(p->>'rate')::numeric,nullif(btrim(p->>'notes'),''))
   ON CONFLICT (competence_month) DO UPDATE SET rate=excluded.rate,notes=excluded.notes; END IF;
  PERFORM finance_private.refresh_das(m);
  RETURN finance_private.tax_read('settings');
 END IF;
END $$;

-- 15. Dispatchers.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''settlement.create'' THEN v_result:=finance_private.settle(p_payload,false);' IN def)=0
  OR position('WHEN ''settlement.correct'' THEN v_result:=finance_private.settle(p_payload,true);' IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em finance_command_v1'; END IF;
 def:=replace(def,'WHEN ''settlement.create'' THEN v_result:=finance_private.settle(p_payload,false);',
  E'WHEN ''settlement.create'' THEN v_result:=finance_private.settle_v2(p_payload);\n'||
  E'   WHEN ''settlement.batch'' THEN v_result:=finance_private.settle_batch(p_payload);\n'||
  E'   WHEN ''transaction.batch_patch'' THEN v_result:=finance_private.title_batch(p_payload,''patch'');\n'||
  E'   WHEN ''transaction.confirm_values'' THEN v_result:=finance_private.title_batch(p_payload,''confirm'');\n'||
  E'   WHEN ''das.confirm'' THEN v_result:=finance_private.das_confirm(p_payload);\n'||
  E'   WHEN ''partner.save'' THEN v_result:=finance_private.tax_save(p_payload,''partner'');\n'||
  E'   WHEN ''tax_settings.save'' THEN v_result:=finance_private.tax_save(p_payload,''settings'');\n'||
  E'   WHEN ''das_rate.save'' THEN v_result:=finance_private.tax_save(p_payload,''rate'');');
 def:=replace(def,'WHEN ''settlement.correct'' THEN v_result:=finance_private.settle(p_payload,true);',
  'WHEN ''settlement.correct'' THEN v_result:=finance_private.settle_correct_v2(p_payload);');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''chart.accounts''' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_query_v1'; END IF;
 def:=replace(def,'WHEN ''chart.accounts''',
  E'WHEN ''payables.list'' THEN v_result:=finance_private.payables_list(p_payload);\n'||
  E'  WHEN ''payables.summary'' THEN v_result:=finance_private.payables_summary(p_payload);\n'||
  E'  WHEN ''partners'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);v_result:=finance_private.tax_read(''partners'');\n'||
  E'  WHEN ''tax.settings'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);v_result:=finance_private.tax_read(''settings'');\n'||
  E'  WHEN ''chart.accounts''');
 EXECUTE def;
END $$;

REVOKE ALL ON FUNCTION finance_private.default_competence(), finance_private.title_value(public.financial_transactions),
 finance_private.display_status(public.financial_transactions), finance_private.auto_title(jsonb),
 finance_private.auto_settle(uuid,numeric,date,uuid,text,uuid), finance_private.refresh_das(date), finance_private.das_confirm(jsonb),
 finance_private.method_fee(public.finance_payment_methods,numeric,integer), finance_private.settle_v2(jsonb), finance_private.settle_correct_v2(jsonb),
 finance_private.settle_batch(jsonb), finance_private.title_batch(jsonb,text), finance_private.payables_row(public.financial_transactions),
 finance_private.payables_list(jsonb), finance_private.bank_balances(), finance_private.payables_summary(jsonb),
 finance_private.tax_read(text), finance_private.tax_save(jsonb,text)
 FROM PUBLIC, anon, authenticated;
