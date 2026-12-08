-- Etapa 8.2 — Cancelamento do projeto, reembolso e crédito do cliente (decisão #18, §5.9).
-- Cancelar (total ou parcial) com resumo antes:
--  * contas em aberto sem baixa → canceladas (ficam no histórico, saem dos totais);
--  * total: contas com baixa parcial são encerradas com a diferença (motivo = cancelamento);
--  * o já recebido do cliente se divide, por valor, em reembolso a pagar ao cliente, multa retida
--    (fica como receita, nada novo é lançado) e crédito para viagem futura (saldo no cadastro do cliente);
--  * sinal pago a fornecedor: "devolvido" (vira conta a receber do fornecedor) ou "perdido" (fica como custo).
-- Valores de multa e crédito são digitados por quem cancela: a política de cancelamento (D09) não define cálculo.
-- Contas de reembolso ao cliente e de devolução de fornecedor ficam "a verificar" com a contabilidade.
BEGIN;

INSERT INTO public.finance_category_accounts(key,label,account_id,sort,notes)
SELECT 'reembolso_cliente','Reembolso de cancelamento ao cliente',NULL,coalesce((SELECT max(sort) FROM public.finance_category_accounts),0)+1,
 'Devolução ao cliente quando a viagem é cancelada. A conta (dedução da receita ou Não DRE) é a confirmar com a contabilidade.'
WHERE NOT EXISTS (SELECT 1 FROM public.finance_category_accounts WHERE key='reembolso_cliente');
INSERT INTO public.finance_category_accounts(key,label,account_id,sort,notes)
SELECT 'devolucao_fornecedor','Devolução de sinal de fornecedor',NULL,coalesce((SELECT max(sort) FROM public.finance_category_accounts),0)+1,
 'Sinal pago a fornecedor que ele devolve no cancelamento. A conta é a confirmar com a contabilidade.'
WHERE NOT EXISTS (SELECT 1 FROM public.finance_category_accounts WHERE key='devolucao_fornecedor');

ALTER TABLE public.finance_project_events DROP CONSTRAINT finance_project_events_event_check;
ALTER TABLE public.finance_project_events ADD CONSTRAINT finance_project_events_event_check
 CHECK (event IN ('close','reopen','commission','cancel','partial_cancel'));

CREATE TABLE public.finance_project_cancellations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES public.finance_projects(id) ON DELETE RESTRICT,
 total boolean NOT NULL,
 reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
 received numeric(14,2) NOT NULL DEFAULT 0,
 refund numeric(14,2) NOT NULL DEFAULT 0,
 penalty numeric(14,2) NOT NULL DEFAULT 0,
 credit numeric(14,2) NOT NULL DEFAULT 0,
 summary jsonb NOT NULL DEFAULT '{}',
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.finance_project_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_project_cancellations FROM PUBLIC,anon,authenticated;

CREATE TABLE public.finance_client_credits(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 prospect_id uuid NOT NULL REFERENCES public.prospects(id) ON DELETE RESTRICT,
 amount numeric(14,2) NOT NULL CHECK (amount>0),
 project_id uuid REFERENCES public.finance_projects(id) ON DELETE RESTRICT,
 cancellation_id uuid REFERENCES public.finance_project_cancellations(id) ON DELETE RESTRICT,
 note text CHECK (length(note)<=1000),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX finance_client_credits_prospect ON public.finance_client_credits(prospect_id);
ALTER TABLE public.finance_client_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_client_credits FROM PUBLIC,anon,authenticated;

-- Baixa paga com crédito do cliente: sem conta bancária, marcada com o cliente dono do crédito.
ALTER TABLE public.finance_settlements ADD COLUMN client_credit_prospect_id uuid REFERENCES public.prospects(id) ON DELETE RESTRICT;
ALTER TABLE public.finance_settlements DROP CONSTRAINT finance_settlement_payer;
ALTER TABLE public.finance_settlements ADD CONSTRAINT finance_settlement_payer
 CHECK (kind='correction' OR num_nonnulls(bank_account_id,partner_id,client_credit_prospect_id)=1);

CREATE FUNCTION finance_private.client_credit_used(p_prospect uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(sum(s.amount),0)-coalesce((SELECT sum(c.amount) FROM public.finance_settlements c JOIN public.finance_settlements o ON o.id=c.reverses_id
   WHERE o.client_credit_prospect_id=p_prospect),0)
 FROM public.finance_settlements s WHERE s.client_credit_prospect_id=p_prospect AND s.reverses_id IS NULL;
$$;
CREATE FUNCTION finance_private.client_credit_balance(p_prospect uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce((SELECT sum(amount) FROM public.finance_client_credits WHERE prospect_id=p_prospect),0)-finance_private.client_credit_used(p_prospect);
$$;
REVOKE ALL ON FUNCTION finance_private.client_credit_used(uuid),finance_private.client_credit_balance(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.client_credits(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pid uuid;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['prospect_id']);
 pid:=nullif(p->>'prospect_id','')::uuid;
 IF pid IS NULL THEN
  RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('prospect_id',x.prospect_id,'prospect_name',(SELECT name FROM public.prospects WHERE id=x.prospect_id),
    'granted',x.granted::text,'used',finance_private.client_credit_used(x.prospect_id)::text,'balance',finance_private.client_credit_balance(x.prospect_id)::text)
    ORDER BY (SELECT name FROM public.prospects WHERE id=x.prospect_id)),'[]')
   FROM (SELECT prospect_id,sum(amount) granted FROM public.finance_client_credits GROUP BY prospect_id) x));
 END IF;
 RETURN jsonb_build_object('prospect_id',pid,'balance',finance_private.client_credit_balance(pid)::text,
  'credits',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'amount',c.amount::text,'project_id',c.project_id,
     'project_name',(SELECT name FROM public.finance_projects WHERE id=c.project_id),'note',c.note,'created_at',c.created_at) ORDER BY c.created_at),'[]')
   FROM public.finance_client_credits c WHERE c.prospect_id=pid),
  'uses',(SELECT coalesce(jsonb_agg(jsonb_build_object('settlement_id',s.id,'transaction_id',s.transaction_id,'amount',s.amount::text,'effective_date',s.effective_date,
     'description',(SELECT description FROM public.financial_transactions WHERE id=s.transaction_id),
     'reversed',EXISTS(SELECT 1 FROM public.finance_settlements c WHERE c.reverses_id=s.id)) ORDER BY s.effective_date),'[]')
   FROM public.finance_settlements s WHERE s.client_credit_prospect_id=pid AND s.reverses_id IS NULL));
END $$;
REVOKE ALL ON FUNCTION finance_private.client_credits(jsonb) FROM PUBLIC,anon,authenticated;

-- Resumo para o assistente de cancelamento.
CREATE FUNCTION finance_private.project_cancel_draft(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_projects;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['project_id']);
 SELECT * INTO x FROM public.finance_projects WHERE id=(p->>'project_id')::uuid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 RETURN jsonb_build_object('project',finance_private.project_json(x),
  'titles',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'type',t.type,'description',t.description,'amount',t.amount::text,'due_date',t.due_date,
     'status',t.status,'paid',finance_private.paid_amount(t.id)::text,'balance',greatest(t.amount-finance_private.paid_amount(t.id),0)::text,
     'closed',t.closed_at IS NOT NULL,'version',t.finance_version,'supplier_id',t.supplier_id,
     'counterparty',coalesce((SELECT name FROM public.suppliers WHERE id=t.supplier_id),(SELECT name FROM public.prospects WHERE id=t.prospect_id),
       (SELECT name FROM public.sellers WHERE id=t.seller_id),t.counterparty_label)) ORDER BY t.type,t.due_date,t.description),'[]')
   FROM public.financial_transactions t WHERE t.project_id=x.id AND t.status NOT IN ('cancelled','canceled') AND t.finance_managed),
  'received',(SELECT coalesce(sum(finance_private.paid_amount(t.id)),0)::text FROM public.financial_transactions t
   WHERE t.project_id=x.id AND t.type='receivable' AND t.status NOT IN ('cancelled','canceled')),
  'client_credit_balance',CASE WHEN x.prospect_id IS NOT NULL THEN finance_private.client_credit_balance(x.prospect_id)::text END,
  'cancellations',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'total',c.total,'reason',c.reason,'received',c.received::text,'refund',c.refund::text,
     'penalty',c.penalty::text,'credit',c.credit::text,'summary',c.summary,'created_at',c.created_at,'created_by_name',finance_private.actor_name(c.created_by)) ORDER BY c.created_at DESC),'[]')
   FROM public.finance_project_cancellations c WHERE c.project_id=x.id));
END $$;
REVOKE ALL ON FUNCTION finance_private.project_cancel_draft(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION finance_private.project_cancel(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_projects; t public.financial_transactions; v_total boolean; v_reason text; v_received numeric; v_refund numeric; v_penalty numeric; v_credit numeric;
 v_cid uuid:=gen_random_uuid(); v_ids uuid[]; i jsonb; v_amount numeric; v_paid numeric; v_due date; v_tx uuid; v_cancelled jsonb:='[]'; v_closed jsonb:='[]';
 v_suppliers jsonb:='[]'; v_refund_tx uuid; v_credit_id uuid; v_client text;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['project_id','expected_version','reason','total','cancel_ids','refund_amount','refund_due_date','penalty_amount','credit_amount','suppliers']);
 SELECT * INTO x FROM public.finance_projects WHERE id=(p->>'project_id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM x.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF x.status<>'open' THEN RAISE EXCEPTION 'INVALID_TRANSITION: project not open' USING ERRCODE='55000'; END IF;
 v_reason:=btrim(coalesce(p->>'reason',''));
 IF length(v_reason) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'INVALID_REQUEST: reason required' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p->'total') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_REQUEST: total boolean' USING ERRCODE='22023'; END IF;
 v_total:=(p->>'total')::boolean;
 v_refund:=CASE WHEN p ? 'refund_amount' THEN finance_private.money(p->>'refund_amount',true) ELSE 0 END;
 v_penalty:=CASE WHEN p ? 'penalty_amount' THEN finance_private.money(p->>'penalty_amount',true) ELSE 0 END;
 v_credit:=CASE WHEN p ? 'credit_amount' THEN finance_private.money(p->>'credit_amount',true) ELSE 0 END;
 SELECT coalesce(sum(finance_private.paid_amount(id)),0) INTO v_received FROM public.financial_transactions
  WHERE project_id=x.id AND type='receivable' AND status NOT IN ('cancelled','canceled');
 IF v_refund+v_penalty+v_credit>v_received THEN RAISE EXCEPTION 'INVALID_REQUEST: refund + penalty + credit exceed received' USING ERRCODE='22023'; END IF;
 IF v_total AND v_refund+v_penalty+v_credit<>v_received THEN
  RAISE EXCEPTION 'DECISION_REQUIRED: allocate everything received (refund, penalty or credit)' USING ERRCODE='22023'; END IF;
 IF (v_refund>0 OR v_credit>0) AND x.prospect_id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: project without client' USING ERRCODE='22023'; END IF;
 v_client:=(SELECT name FROM public.prospects WHERE id=x.prospect_id);

 -- Contas a cancelar.
 IF v_total THEN
  SELECT array_agg(id) INTO v_ids FROM public.financial_transactions WHERE project_id=x.id AND finance_managed
   AND status NOT IN ('cancelled','canceled','paid') AND closed_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.finance_settlements s WHERE s.transaction_id=financial_transactions.id);
 ELSE
  IF p ? 'cancel_ids' AND jsonb_typeof(p->'cancel_ids')<>'array' THEN RAISE EXCEPTION 'INVALID_REQUEST: cancel_ids' USING ERRCODE='22023'; END IF;
  SELECT array_agg(value::uuid) INTO v_ids FROM jsonb_array_elements_text(coalesce(p->'cancel_ids','[]'));
 END IF;
 FOR t IN SELECT * FROM public.financial_transactions WHERE id=ANY(coalesce(v_ids,'{}')) ORDER BY due_date,id LOOP
  IF t.project_id IS DISTINCT FROM x.id THEN RAISE EXCEPTION 'INVALID_REQUEST: title outside project' USING ERRCODE='22023'; END IF;
  PERFORM finance_private.edit_title(jsonb_build_object('transaction_id',t.id,'expected_version',t.finance_version,'cancel',true,
   'reason','Cancelamento do projeto: '||v_reason),true);
  v_cancelled:=v_cancelled||jsonb_build_object('id',t.id,'type',t.type,'description',t.description,'amount',t.amount::text);
 END LOOP;
 IF array_length(v_ids,1) IS DISTINCT FROM (SELECT count(*) FROM public.financial_transactions WHERE id=ANY(coalesce(v_ids,'{}')))::int AND v_ids IS NOT NULL THEN
  RAISE EXCEPTION 'NOT_FOUND: title' USING ERRCODE='P0002'; END IF;

 -- Total: encerra o saldo das contas com baixa parcial.
 IF v_total THEN
  FOR t IN SELECT * FROM public.financial_transactions WHERE project_id=x.id AND finance_managed AND status NOT IN ('cancelled','canceled','paid') AND closed_at IS NULL
    ORDER BY due_date,id FOR UPDATE LOOP
   UPDATE public.financial_transactions SET closed_at=now(),closed_by=auth.uid(),closure_reason=left('Cancelamento do projeto: '||v_reason,1000) WHERE id=t.id;
   PERFORM finance_private.refresh_title(t.id);
   v_closed:=v_closed||jsonb_build_object('id',t.id,'type',t.type,'description',t.description,'amount',t.amount::text,'paid',finance_private.paid_amount(t.id)::text);
  END LOOP;
 END IF;

 -- Sinais pagos a fornecedor.
 IF p ? 'suppliers' AND jsonb_typeof(p->'suppliers')<>'array' THEN RAISE EXCEPTION 'INVALID_REQUEST: suppliers' USING ERRCODE='22023'; END IF;
 FOR i IN SELECT value FROM jsonb_array_elements(coalesce(p->'suppliers','[]')) LOOP
  IF jsonb_typeof(i)<>'object' OR i->>'outcome' NOT IN ('returned','lost') OR EXISTS(SELECT 1 FROM jsonb_object_keys(i) k WHERE k NOT IN ('transaction_id','outcome','amount','due_date')) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: supplier item' USING ERRCODE='22023'; END IF;
  SELECT * INTO t FROM public.financial_transactions WHERE id=(i->>'transaction_id')::uuid;
  IF t.id IS NULL OR t.project_id IS DISTINCT FROM x.id OR t.type<>'payable' THEN RAISE EXCEPTION 'INVALID_REQUEST: supplier title' USING ERRCODE='22023'; END IF;
  v_paid:=finance_private.paid_amount(t.id);
  IF v_paid<=0 THEN RAISE EXCEPTION 'INVALID_REQUEST: nothing paid to this supplier' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_suppliers) s WHERE s->>'transaction_id'=t.id::text) THEN RAISE EXCEPTION 'INVALID_REQUEST: duplicated supplier item' USING ERRCODE='22023'; END IF;
  v_tx:=NULL; v_amount:=NULL;
  IF i->>'outcome'='returned' THEN
   v_amount:=finance_private.money(i->>'amount');
   IF v_amount>v_paid THEN RAISE EXCEPTION 'INVALID_REQUEST: returned exceeds paid' USING ERRCODE='22023'; END IF;
   v_due:=finance_private.iso_date(i->>'due_date');
   v_tx:=finance_private.auto_title(jsonb_build_object('type','receivable','description','Devolução de sinal · '||t.description,'amount',v_amount::text,
    'due_date',v_due,'competence_date',date_trunc('month',v_due)::date,'proposal_id',t.proposal_id,'project_id',x.id,
    'account_id',(SELECT account_id FROM public.finance_category_accounts WHERE key='devolucao_fornecedor'),
    'counterparty_label',coalesce((SELECT name FROM public.suppliers WHERE id=t.supplier_id),t.counterparty_label),
    'origin_type','supplier_return','origin_id',t.id::text,'source_key','finance_supplier_return:'||v_cid||':'||t.id,
    'snapshot',jsonb_build_object('cancellation_id',v_cid,'paid_transaction_id',t.id),'confirmed',false));
   UPDATE public.financial_transactions SET supplier_id=t.supplier_id WHERE id=v_tx;
  END IF;
  v_suppliers:=v_suppliers||jsonb_build_object('transaction_id',t.id,'description',t.description,'paid',v_paid::text,'outcome',i->>'outcome',
   'amount',v_amount::text,'receivable_id',v_tx);
 END LOOP;

 INSERT INTO public.finance_project_cancellations(id,project_id,total,reason,received,refund,penalty,credit,summary,created_by)
 VALUES(v_cid,x.id,v_total,v_reason,v_received,v_refund,v_penalty,v_credit,'{}',auth.uid());

 -- Reembolso a pagar ao cliente.
 IF v_refund>0 THEN
  v_due:=finance_private.iso_date(p->>'refund_due_date');
  v_refund_tx:=finance_private.auto_title(jsonb_build_object('type','payable','description','Reembolso de cancelamento · '||x.name,'amount',v_refund::text,
   'due_date',v_due,'competence_date',date_trunc('month',v_due)::date,'proposal_id',x.proposal_id,'project_id',x.id,
   'account_id',(SELECT account_id FROM public.finance_category_accounts WHERE key='reembolso_cliente'),'counterparty_label',v_client,
   'origin_type','client_refund','origin_id',v_cid::text,'source_key','finance_client_refund:'||v_cid,
   'snapshot',jsonb_build_object('cancellation_id',v_cid),'confirmed',false));
  UPDATE public.financial_transactions SET prospect_id=x.prospect_id WHERE id=v_refund_tx;
 END IF;
 -- Crédito para viagem futura.
 IF v_credit>0 THEN
  INSERT INTO public.finance_client_credits(prospect_id,amount,project_id,cancellation_id,note,created_by)
  VALUES(x.prospect_id,v_credit,x.id,v_cid,left('Cancelamento: '||v_reason,1000),auth.uid()) RETURNING id INTO v_credit_id;
 END IF;

 UPDATE public.finance_project_cancellations SET summary=jsonb_build_object('cancelled',v_cancelled,'closed',v_closed,'suppliers',v_suppliers,
  'refund_transaction_id',v_refund_tx,'credit_id',v_credit_id) WHERE id=v_cid;
 IF v_total THEN
  UPDATE public.finance_projects SET status='cancelled',finance_version=finance_version+1 WHERE id=x.id;
 ELSE
  UPDATE public.finance_projects SET finance_version=finance_version+1 WHERE id=x.id;
 END IF;
 INSERT INTO public.finance_project_events(project_id,event,reason,snapshot,created_by)
 VALUES(x.id,CASE WHEN v_total THEN 'cancel' ELSE 'partial_cancel' END,left(v_reason,1000),jsonb_build_object('cancellation_id',v_cid),auth.uid());
 RETURN jsonb_build_object('id',v_cid,'project_id',x.id,'version',(SELECT finance_version FROM public.finance_projects WHERE id=x.id),
  'status',(SELECT status FROM public.finance_projects WHERE id=x.id),'cancelled',jsonb_array_length(v_cancelled),'closed',jsonb_array_length(v_closed),
  'refund_transaction_id',v_refund_tx,'credit_id',v_credit_id,'suppliers',v_suppliers);
END $$;
REVOKE ALL ON FUNCTION finance_private.project_cancel(jsonb) FROM PUBLIC,anon,authenticated;

-- Baixa com crédito do cliente (recebimento sem banco, consome o saldo do cliente da conta).
DO $$
DECLARE def text; a text; b text;
BEGIN
 def:=pg_get_functiondef('finance_private.settle_v2(jsonb)'::regprocedure);
 a:=' v_inst integer:=(p->>''card_installments'')::integer;';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.2: anchor 1'; END IF;
 def:=replace(def,a,' v_credit boolean:=coalesce((p->>''client_credit'')::boolean,false); v_inst integer:=(p->>''card_installments'')::integer;');
 a:='''card_installments'',''fee_amount'',''partner_id'',''close'',''difference_reason'',''reference'']);';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.2: anchor 2'; END IF;
 def:=replace(def,a,'''card_installments'',''fee_amount'',''partner_id'',''close'',''difference_reason'',''reference'',''client_credit'']);');
 a:=' IF (p->>''bank_account_id'' IS NULL)=(p->>''partner_id'' IS NULL) THEN RAISE EXCEPTION ''INVALID_REQUEST: bank account or partner required'' USING ERRCODE=''22023''; END IF;
 IF p->>''partner_id'' IS NOT NULL THEN';
 b:=' IF v_credit THEN
  IF NOT v_incoming OR t.type<>''receivable'' OR t.prospect_id IS NULL OR p->>''bank_account_id'' IS NOT NULL OR p->>''partner_id'' IS NOT NULL OR p ? ''fee_amount'' THEN
   RAISE EXCEPTION ''INVALID_REQUEST: client credit pays only client receivables, without bank'' USING ERRCODE=''22023''; END IF;
  PERFORM 1 FROM public.prospects WHERE id=t.prospect_id FOR UPDATE;
  IF v_amount>finance_private.client_credit_balance(t.prospect_id) THEN RAISE EXCEPTION ''INVALID_REQUEST: amount exceeds client credit'' USING ERRCODE=''22023''; END IF;
 ELSIF (p->>''bank_account_id'' IS NULL)=(p->>''partner_id'' IS NULL) THEN RAISE EXCEPTION ''INVALID_REQUEST: bank account or partner required'' USING ERRCODE=''22023''; END IF;
 IF v_credit THEN NULL;
 ELSIF p->>''partner_id'' IS NOT NULL THEN';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.2: anchor 3'; END IF;
 def:=replace(def,a,b);
 a:='m.name,CASE WHEN partner.id IS NOT NULL THEN ''Pago pela sócia'' END);';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.2: anchor 4'; END IF;
 def:=replace(def,a,'m.name,CASE WHEN partner.id IS NOT NULL THEN ''Pago pela sócia'' WHEN v_credit THEN ''Crédito do cliente'' END);');
 a:='created_by,partner_id,payment_method_id,card_installments)
 VALUES(t.id,v_amount,''payment'',v_bank,v_date,v_method,p->>''reference'',auth.uid(),partner.id,m.id,v_inst) RETURNING id INTO eid;';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.2: anchor 5'; END IF;
 def:=replace(def,a,'created_by,partner_id,payment_method_id,card_installments,client_credit_prospect_id)
 VALUES(t.id,v_amount,''payment'',v_bank,v_date,v_method,p->>''reference'',auth.uid(),partner.id,m.id,v_inst,CASE WHEN v_credit THEN t.prospect_id END) RETURNING id INTO eid;');
 EXECUTE def;
END $$;

-- Dispatchers.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''team.role.save'' THEN' IN def)=0 THEN RAISE EXCEPTION '8.2: command anchor'; END IF;
 def:=replace(def,'WHEN ''team.role.save'' THEN','WHEN ''project.cancel'' THEN v_result:=finance_private.project_cancel(p_payload);
   WHEN ''team.role.save'' THEN');
 EXECUTE def;
 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''me.role'' THEN' IN def)=0 THEN RAISE EXCEPTION '8.2: query anchor'; END IF;
 def:=replace(def,'WHEN ''me.role'' THEN','WHEN ''project.cancel_draft'' THEN v_result:=finance_private.project_cancel_draft(p_payload);
  WHEN ''client.credits'' THEN v_result:=finance_private.client_credits(p_payload);
  WHEN ''me.role'' THEN');
 EXECUTE def;
END $$;

COMMIT;
