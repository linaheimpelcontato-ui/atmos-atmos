-- Etapa 4.2 (decisão #14 item 8, §5.4): custos fixos recorrentes.
-- Cadastro (fornecedor, conta, valor, dia de vencimento, mensal/trimestral/anual, início/fim) que mantém os lançamentos
-- criados até o fim do mês seguinte; valor ajustável mês a mês; encerrar sem apagar histórico; sem projeto.

CREATE TABLE public.finance_recurring_costs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
 type text NOT NULL DEFAULT 'payable' CHECK (type IN ('payable','commission_out')),
 supplier_id uuid REFERENCES public.suppliers(id) ON DELETE RESTRICT,
 counterparty_label text CHECK (length(counterparty_label) <= 200),
 account_id uuid REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
 bank_account_id uuid REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
 amount numeric(14,2) NOT NULL CHECK (amount > 0 AND amount < 100000000),
 due_day integer NOT NULL CHECK (due_day BETWEEN 1 AND 31),
 frequency text NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly','quarterly','annual')),
 start_month date NOT NULL CHECK (start_month = date_trunc('month',start_month)::date),
 end_month date CHECK (end_month = date_trunc('month',end_month)::date),
 review_required boolean NOT NULL DEFAULT false,
 notes text CHECK (length(notes) <= 1000),
 legacy_transaction_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid,
 ended_at timestamptz,
 ended_by uuid,
 finance_version bigint NOT NULL DEFAULT 1,
 CHECK (end_month IS NULL OR end_month >= start_month),
 CHECK (supplier_id IS NOT NULL OR length(btrim(coalesce(counterparty_label,''))) > 0)
);
COMMENT ON COLUMN public.finance_recurring_costs.end_month IS 'Último mês com lançamento (incluído). Encerrar não apaga o histórico.';
COMMENT ON COLUMN public.finance_recurring_costs.review_required IS 'Migrado de lançamento recorrente antigo: não gera nada até alguém conferir.';
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_recurring_costs FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_recurring_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_recurring_costs FROM PUBLIC, anon, authenticated;

CREATE UNIQUE INDEX financial_transactions_recurring_key_idx ON public.financial_transactions(source_key) WHERE origin_type='recurring';

-- Meses do cadastro que já deveriam ter lançamento (do início até o fim do mês seguinte, respeitando fim e frequência).
CREATE FUNCTION finance_private.recurring_months(r public.finance_recurring_costs) RETURNS SETOF date
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT m::date FROM generate_series(r.start_month,
  least(coalesce(r.end_month,'9999-12-01'::date),(date_trunc('month',(now() AT TIME ZONE 'America/Sao_Paulo')::date)+interval '1 month')::date),
  CASE r.frequency WHEN 'monthly' THEN interval '1 month' WHEN 'quarterly' THEN interval '3 months' ELSE interval '1 year' END) m;
$$;

CREATE FUNCTION finance_private.recurring_due(r public.finance_recurring_costs, m date) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT least(m+r.due_day-1,((m+interval '1 month')::date-1));
$$;

-- Cria os lançamentos que faltam (um por mês e cadastro; cancelado não volta). Devolve quantos criou.
CREATE FUNCTION finance_private.recurring_sync(p_id uuid DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r public.finance_recurring_costs; m date; n integer:=0; k text;
BEGIN
 FOR r IN SELECT * FROM public.finance_recurring_costs WHERE (p_id IS NULL OR id=p_id) AND NOT review_required ORDER BY id FOR UPDATE LOOP
  FOR m IN SELECT * FROM finance_private.recurring_months(r) LOOP
   k:='finance_recurring:'||r.id||':'||to_char(m,'YYYY-MM');
   IF NOT EXISTS(SELECT 1 FROM public.financial_transactions WHERE origin_type='recurring' AND source_key=k) THEN
    INSERT INTO public.financial_transactions(type,description,amount,due_date,competence_date,supplier_id,account_id,bank_account_id,counterparty_label,
     finance_managed,origin_type,origin_id,source_key,source_snapshot,status,finance_scope,notes)
    VALUES(r.type,r.description||' · '||to_char(m,'MM/YYYY'),r.amount,finance_private.recurring_due(r,m),m,r.supplier_id,r.account_id,r.bank_account_id,
     CASE WHEN r.supplier_id IS NULL THEN r.counterparty_label END,true,'recurring',r.id::text,k,
     jsonb_build_object('recurring_cost_id',r.id,'month',m,'frequency',r.frequency),'pending','corporate',r.notes);
    n:=n+1;
   END IF;
  END LOOP;
 END LOOP;
 RETURN n;
END $$;

CREATE FUNCTION finance_private.recurring_row(r public.finance_recurring_costs) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',r.id,'description',r.description,'type',r.type,'supplier_id',r.supplier_id,
  'supplier_name',(SELECT name FROM public.suppliers WHERE id=r.supplier_id),'counterparty_label',r.counterparty_label,
  'account_id',r.account_id,'account_code',(SELECT code FROM public.chart_of_accounts WHERE id=r.account_id),
  'account_name',(SELECT name FROM public.chart_of_accounts WHERE id=r.account_id),'bank_account_id',r.bank_account_id,
  'amount',r.amount::text,'due_day',r.due_day,'frequency',r.frequency,'start_month',r.start_month,'end_month',r.end_month,
  'review_required',r.review_required,'notes',r.notes,'ended_at',r.ended_at,
  'status',CASE WHEN r.review_required THEN 'revisar'
   WHEN r.end_month IS NOT NULL AND r.end_month<date_trunc('month',(now() AT TIME ZONE 'America/Sao_Paulo')::date)::date THEN 'encerrado'
   ELSE 'ativo' END,
  'titles',(SELECT count(*) FROM public.financial_transactions WHERE origin_type='recurring' AND origin_id=r.id::text),
  'open_titles',(SELECT count(*) FROM public.financial_transactions WHERE origin_type='recurring' AND origin_id=r.id::text AND status NOT IN ('paid','cancelled','canceled')),
  'next_due',(SELECT min(due_date) FROM public.financial_transactions WHERE origin_type='recurring' AND origin_id=r.id::text AND status NOT IN ('paid','cancelled','canceled')),
  'version',r.finance_version);
$$;

CREATE FUNCTION finance_private.recurring_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM finance_private.fields(p,ARRAY[]::text[]);
 RETURN jsonb_build_object('rows',coalesce((SELECT jsonb_agg(finance_private.recurring_row(r) ORDER BY r.review_required DESC,r.ended_at NULLS FIRST,r.due_day,r.description)
  FROM public.finance_recurring_costs r),'[]'),
  'monthly_total',(SELECT coalesce(sum(CASE frequency WHEN 'monthly' THEN amount WHEN 'quarterly' THEN amount/3 ELSE amount/12 END),0)::numeric(14,2)::text
   FROM public.finance_recurring_costs WHERE NOT review_required
    AND (end_month IS NULL OR end_month>=date_trunc('month',(now() AT TIME ZONE 'America/Sao_Paulo')::date)::date)));
END $$;

-- Lançamento aberto, sem baixa e sem ajuste à mão: pode acompanhar o cadastro.
CREATE FUNCTION finance_private.recurring_title_untouched(t public.financial_transactions) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT t.status='pending' AND t.values_confirmed_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=t.id)
  AND NOT EXISTS(SELECT 1 FROM public.finance_adjustments WHERE transaction_id=t.id);
$$;

CREATE FUNCTION finance_private.recurring_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r public.finance_recurring_costs; v_new boolean:=p->>'id' IS NULL; cur date:=date_trunc('month',(now() AT TIME ZONE 'America/Sao_Paulo')::date)::date;
 n integer; changed boolean;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['id','expected_version','description','type','supplier_id','counterparty_label','account_id','bank_account_id',
  'amount','due_day','frequency','start_month','end_month','notes','review_done']);
 IF NOT v_new THEN
  SELECT * INTO r FROM public.finance_recurring_costs WHERE id=(p->>'id')::uuid FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM r.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 END IF;
 IF p ? 'start_month' THEN PERFORM finance_private.iso_date(p->>'start_month'); END IF;
 IF p->>'end_month' IS NOT NULL THEN PERFORM finance_private.iso_date(p->>'end_month'); END IF;
 IF p ? 'due_day' AND ((p->>'due_day') !~ '^[0-9]{1,2}$' OR (p->>'due_day')::integer NOT BETWEEN 1 AND 31) THEN RAISE EXCEPTION 'INVALID_REQUEST: due_day' USING ERRCODE='22023'; END IF;
 IF p->>'account_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE id=(p->>'account_id')::uuid AND is_active) THEN RAISE EXCEPTION 'INVALID_REQUEST: account' USING ERRCODE='22023'; END IF;
 IF p->>'bank_account_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.bank_accounts WHERE id=(p->>'bank_account_id')::uuid AND is_active) THEN RAISE EXCEPTION 'INVALID_REQUEST: bank account' USING ERRCODE='22023'; END IF;
 IF p ? 'review_done' AND jsonb_typeof(p->'review_done')<>'boolean' THEN RAISE EXCEPTION 'INVALID_REQUEST: review_done' USING ERRCODE='22023'; END IF;
 IF v_new THEN
  INSERT INTO public.finance_recurring_costs(description,type,supplier_id,counterparty_label,account_id,bank_account_id,amount,due_day,frequency,start_month,end_month,notes,created_by)
  VALUES(btrim(p->>'description'),coalesce(p->>'type','payable'),(p->>'supplier_id')::uuid,nullif(btrim(p->>'counterparty_label'),''),(p->>'account_id')::uuid,
   (p->>'bank_account_id')::uuid,finance_private.money(p->>'amount'),(p->>'due_day')::integer,coalesce(p->>'frequency','monthly'),
   date_trunc('month',coalesce((p->>'start_month')::date,cur))::date,date_trunc('month',(p->>'end_month')::date)::date,nullif(btrim(p->>'notes'),''),auth.uid())
  RETURNING * INTO r;
 ELSE
  -- Início não muda depois que já há lançamentos (o histórico é dele).
  IF p ? 'start_month' AND date_trunc('month',(p->>'start_month')::date)::date<>r.start_month
   AND EXISTS(SELECT 1 FROM public.financial_transactions WHERE origin_type='recurring' AND origin_id=r.id::text) THEN
   RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: start month has titles' USING ERRCODE='55000'; END IF;
  UPDATE public.finance_recurring_costs SET
   description=CASE WHEN p ? 'description' THEN btrim(p->>'description') ELSE description END,
   type=CASE WHEN p ? 'type' THEN p->>'type' ELSE type END,
   supplier_id=CASE WHEN p ? 'supplier_id' THEN (p->>'supplier_id')::uuid ELSE supplier_id END,
   counterparty_label=CASE WHEN p ? 'counterparty_label' THEN nullif(btrim(p->>'counterparty_label'),'') ELSE counterparty_label END,
   account_id=CASE WHEN p ? 'account_id' THEN (p->>'account_id')::uuid ELSE account_id END,
   bank_account_id=CASE WHEN p ? 'bank_account_id' THEN (p->>'bank_account_id')::uuid ELSE bank_account_id END,
   amount=CASE WHEN p ? 'amount' THEN finance_private.money(p->>'amount') ELSE amount END,
   due_day=CASE WHEN p ? 'due_day' THEN (p->>'due_day')::integer ELSE due_day END,
   frequency=CASE WHEN p ? 'frequency' THEN p->>'frequency' ELSE frequency END,
   start_month=CASE WHEN p ? 'start_month' THEN date_trunc('month',(p->>'start_month')::date)::date ELSE start_month END,
   end_month=CASE WHEN p ? 'end_month' THEN date_trunc('month',(p->>'end_month')::date)::date ELSE end_month END,
   ended_at=CASE WHEN p ? 'end_month' THEN CASE WHEN p->>'end_month' IS NULL THEN NULL ELSE now() END ELSE ended_at END,
   ended_by=CASE WHEN p ? 'end_month' THEN CASE WHEN p->>'end_month' IS NULL THEN NULL ELSE auth.uid() END ELSE ended_by END,
   review_required=CASE WHEN coalesce((p->>'review_done')::boolean,false) THEN false ELSE review_required END,
   notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END
  WHERE id=r.id RETURNING * INTO r;
  -- Lançamentos abertos do mês corrente em diante, sem baixa, conferência nem ajuste, acompanham o cadastro;
  -- os que ficaram depois do fim são cancelados (ficam no histórico).
  UPDATE public.financial_transactions t SET amount=r.amount,description=r.description||' · '||to_char(t.competence_date,'MM/YYYY'),
   due_date=finance_private.recurring_due(r,t.competence_date),supplier_id=r.supplier_id,account_id=r.account_id,bank_account_id=r.bank_account_id,
   counterparty_label=CASE WHEN r.supplier_id IS NULL THEN r.counterparty_label END,type=r.type
  WHERE t.origin_type='recurring' AND t.origin_id=r.id::text AND t.competence_date>=cur AND finance_private.recurring_title_untouched(t)
   AND (r.end_month IS NULL OR t.competence_date<=r.end_month)
   AND ROW(t.amount,t.due_date,t.supplier_id,t.account_id,t.bank_account_id,t.type) IS DISTINCT FROM
    ROW(r.amount,finance_private.recurring_due(r,t.competence_date),r.supplier_id,r.account_id,r.bank_account_id,r.type);
  UPDATE public.financial_transactions t SET status='cancelled',cancelled_at=now()
  WHERE t.origin_type='recurring' AND t.origin_id=r.id::text AND r.end_month IS NOT NULL AND t.competence_date>r.end_month
   AND t.status='pending' AND NOT EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=t.id);
 END IF;
 IF r.supplier_id IS NULL AND r.counterparty_label IS NULL THEN RAISE EXCEPTION 'FINANCIAL_DATA_REQUIRED: counterparty required' USING ERRCODE='22023'; END IF;
 n:=finance_private.recurring_sync(r.id);
 RETURN finance_private.recurring_row(r)||jsonb_build_object('created_titles',n);
END $$;

-- Apaga só cadastro sem lançamento; com lançamento, encerrar.
CREATE FUNCTION finance_private.recurring_delete(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r public.finance_recurring_costs;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['id','expected_version']);
 SELECT * INTO r FROM public.finance_recurring_costs WHERE id=(p->>'id')::uuid FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM r.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_transactions WHERE origin_type='recurring' AND origin_id=r.id::text) THEN
  RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: recurring cost has titles; end it instead' USING ERRCODE='55000'; END IF;
 DELETE FROM public.finance_recurring_costs WHERE id=r.id;
 RETURN jsonb_build_object('id',r.id,'deleted',true);
END $$;

-- Recorrentes antigos (is_recurring) viram cadastros "a revisar"; os lançamentos que existem ficam como estão.
-- Um cadastro por descrição/tipo, com o valor e o dia do lançamento mais recente, começando no mês seguinte a ele.
INSERT INTO public.finance_recurring_costs(description,type,supplier_id,counterparty_label,account_id,bank_account_id,amount,due_day,frequency,start_month,
 review_required,notes,legacy_transaction_id)
SELECT left(btrim(t.description),300),CASE WHEN t.type='commission_out' THEN 'commission_out' ELSE 'payable' END,t.supplier_id,
 CASE WHEN t.supplier_id IS NULL THEN coalesce(nullif(btrim(t.counterparty_label),''),'A verificar') END,
 t.account_id,t.bank_account_id,t.amount,coalesce(nullif(t.recurrence_day,0),extract(day FROM t.due_date)::integer,1),'monthly',
 (date_trunc('month',coalesce(t.due_date,now()::date))+interval '1 month')::date,true,
 'Migrado do lançamento recorrente antigo: conferir valor, dia, fornecedor e conta antes de ativar.',t.id
FROM (SELECT DISTINCT ON (lower(btrim(description)),type) * FROM public.financial_transactions
  WHERE is_recurring AND type IN ('payable','commission_out','expense') AND amount>0 AND amount<100000000 AND length(btrim(coalesce(description,'')))>0
  ORDER BY lower(btrim(description)),type,due_date DESC NULLS LAST,created_at DESC) t;

-- Dispatchers.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''partner.save'' THEN' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_command_v1'; END IF;
 def:=replace(def,'WHEN ''partner.save'' THEN',
  E'WHEN ''recurring.save'' THEN v_result:=finance_private.recurring_save(p_payload);\n'||
  E'   WHEN ''recurring.delete'' THEN v_result:=finance_private.recurring_delete(p_payload);\n'||
  E'   WHEN ''recurring.sync'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);v_result:=jsonb_build_object(''created_titles'',finance_private.recurring_sync(NULL));\n'||
  E'   WHEN ''partner.save'' THEN');
 EXECUTE def;
 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''partners'' THEN' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_query_v1'; END IF;
 def:=replace(def,'WHEN ''partners'' THEN',E'WHEN ''recurring.costs'' THEN v_result:=finance_private.recurring_list(p_payload);\n  WHEN ''partners'' THEN');
 EXECUTE def;
END $$;

REVOKE ALL ON FUNCTION finance_private.recurring_months(public.finance_recurring_costs), finance_private.recurring_due(public.finance_recurring_costs,date),
 finance_private.recurring_sync(uuid), finance_private.recurring_row(public.finance_recurring_costs), finance_private.recurring_list(jsonb),
 finance_private.recurring_title_untouched(public.financial_transactions), finance_private.recurring_save(jsonb), finance_private.recurring_delete(jsonb)
 FROM PUBLIC, anon, authenticated;
