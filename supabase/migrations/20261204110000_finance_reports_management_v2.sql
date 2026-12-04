-- Etapa 7.1 (decisão #17, §5.8/§5.9): DRE gerencial por grupo e mês, fluxo de caixa realizado + projetado,
-- resultado do projeto (previsto × realizado, DAS rateado, comissão final do vendedor), fechamento com checklist e trava,
-- painel de gestão e filtros salvos.
BEGIN;

-- 1. Fechamento do projeto: quem e quando, retrato do resultado, histórico.
ALTER TABLE public.finance_projects ADD COLUMN closed_at timestamptz, ADD COLUMN closed_by uuid, ADD COLUMN close_snapshot jsonb;

CREATE TABLE public.finance_project_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES public.finance_projects(id) ON DELETE CASCADE,
 event text NOT NULL CHECK (event IN ('close','reopen','commission')),
 reason text CHECK (length(reason) <= 1000),
 snapshot jsonb,
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX finance_project_events_project_idx ON public.finance_project_events(project_id, created_at);

-- 2. Filtros salvos com nome, por usuário e tela (§5.9).
CREATE TABLE public.finance_saved_filters (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,
 screen text NOT NULL CHECK (screen ~ '^[a-z0-9_.-]{1,60}$'),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
 filters jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(filters) = 'object' AND length(filters::text) <= 4000),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (user_id, screen, name)
);

ALTER TABLE public.finance_project_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_saved_filters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_project_events, public.finance_saved_filters FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.finance_project_events, public.finance_saved_filters TO authenticated;
CREATE POLICY finance_project_events_read ON public.finance_project_events FOR SELECT TO authenticated USING (public.has_admin_module('financeiro'));
CREATE POLICY finance_saved_filters_read ON public.finance_saved_filters FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE TRIGGER finance_project_events_command_only BEFORE INSERT OR UPDATE OR DELETE ON public.finance_project_events FOR EACH ROW EXECUTE FUNCTION finance_private.command_only();
CREATE TRIGGER finance_saved_filters_command_only BEFORE INSERT OR UPDATE OR DELETE ON public.finance_saved_filters FOR EACH ROW EXECUTE FUNCTION finance_private.command_only();

-- 3. Trava do projeto fechado: nenhuma conta nova, mudança de valor/estado ou baixa no projeto.
CREATE FUNCTION finance_private.project_locked(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT p_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.finance_projects WHERE id=p_id AND status='closed');
$$;

CREATE FUNCTION finance_private.project_lock_titles() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP<>'INSERT' AND finance_private.project_locked(OLD.project_id) AND (TG_OP='DELETE' OR
  (OLD.amount,OLD.status,OLD.due_date,OLD.competence_date,OLD.account_id,OLD.project_id,OLD.type,OLD.cancelled_at,OLD.closed_at)
  IS DISTINCT FROM (NEW.amount,NEW.status,NEW.due_date,NEW.competence_date,NEW.account_id,NEW.project_id,NEW.type,NEW.cancelled_at,NEW.closed_at)) THEN
  RAISE EXCEPTION 'INVALID_TRANSITION: project closed' USING ERRCODE='55000';
 END IF;
 IF TG_OP<>'DELETE' AND finance_private.project_locked(NEW.project_id) AND (TG_OP='INSERT' OR OLD.project_id IS DISTINCT FROM NEW.project_id) THEN
  RAISE EXCEPTION 'INVALID_TRANSITION: project closed' USING ERRCODE='55000';
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER finance_project_lock BEFORE INSERT OR UPDATE OR DELETE ON public.financial_transactions FOR EACH ROW EXECUTE FUNCTION finance_private.project_lock_titles();

CREATE FUNCTION finance_private.project_lock_settlements() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF finance_private.project_locked((SELECT project_id FROM public.financial_transactions WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.transaction_id ELSE NEW.transaction_id END)) THEN
  RAISE EXCEPTION 'INVALID_TRANSITION: project closed' USING ERRCODE='55000';
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER finance_project_lock BEFORE INSERT OR UPDATE OR DELETE ON public.finance_settlements FOR EACH ROW EXECUTE FUNCTION finance_private.project_lock_settlements();

-- Projeto fechado só volta a aberto pelo "reabrir" (motivo, só sócio).
CREATE OR REPLACE FUNCTION finance_private.project_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_id uuid:=(p->>'id')::uuid; x public.finance_projects; v_row jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['id','expected_version','name','notes','prospect_id','segment','start_date','end_date','status']);
 IF v_id IS NOT NULL THEN
  SELECT * INTO x FROM public.finance_projects WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM x.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF x.kind='proposal' AND (p ?| ARRAY['prospect_id','segment','start_date','end_date','status']) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: proposal project fields' USING ERRCODE='22023'; END IF;
  IF p ? 'status' AND p->>'status' IS DISTINCT FROM x.status AND (p->>'status'='closed' OR x.status='closed') THEN
   RAISE EXCEPTION 'INVALID_TRANSITION: use project close/reopen' USING ERRCODE='55000'; END IF;
  IF x.status='closed' AND (p ?| ARRAY['prospect_id','segment','start_date','end_date']) THEN
   RAISE EXCEPTION 'INVALID_TRANSITION: project closed' USING ERRCODE='55000'; END IF;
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

CREATE OR REPLACE FUNCTION finance_private.project_json(x public.finance_projects) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',x.id,'name',x.name,'kind',x.kind,'proposal_id',x.proposal_id,'prospect_id',x.prospect_id,
  'prospect_name',(SELECT name FROM public.prospects WHERE id=x.prospect_id),'segment',x.segment,'start_date',x.start_date,'end_date',x.end_date,
  'status',x.status,'notes',x.notes,'created_at',x.created_at,'version',x.finance_version,
  'closed_at',x.closed_at,'closed_by_name',(SELECT email FROM auth.users WHERE id=x.closed_by),
  'closed_margin_percent',x.close_snapshot#>>'{realized,margin_percent}',
  'receivable',(SELECT coalesce(sum(amount),0)::text FROM public.financial_transactions WHERE project_id=x.id AND type IN ('receivable','commission_in') AND status NOT IN ('cancelled','canceled')),
  'payable',(SELECT coalesce(sum(amount),0)::text FROM public.financial_transactions WHERE project_id=x.id AND type IN ('payable','commission_out') AND status NOT IN ('cancelled','canceled')),
  'open_pendencies',(SELECT count(*) FROM public.finance_pendencies WHERE project_id=x.id AND situation IN ('pendente','previsto')));
$$;

-- 4. Apoio: sinal da conta, contraparte, segmento e valor previsto (o valor da conta quando nasceu).
CREATE FUNCTION finance_private.tsign(p_type text) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$ SELECT CASE WHEN p_type IN ('receivable','commission_in') THEN 1 ELSE -1 END $$;

CREATE FUNCTION finance_private.title_counterparty(t public.financial_transactions) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce((SELECT name FROM public.suppliers WHERE id=t.supplier_id),(SELECT name FROM public.prospects WHERE id=t.prospect_id),
  (SELECT name FROM public.sellers WHERE id=t.seller_id),t.counterparty_label);
$$;

CREATE FUNCTION finance_private.title_segment(t public.financial_transactions) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce((SELECT segment FROM public.finance_projects WHERE id=t.project_id),(SELECT segment FROM public.proposals WHERE id=t.proposal_id));
$$;

CREATE FUNCTION finance_private.title_planned(t public.financial_transactions) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce((SELECT (a.before_value->>'amount')::numeric FROM public.finance_adjustments a WHERE a.transaction_id=t.id ORDER BY a.created_at,a.id LIMIT 1),t.amount);
$$;

-- 5. Movimentos da DRE: competência (valor da conta; realizado se fechou com diferença) ou caixa (baixas na data).
CREATE FUNCTION finance_private.dre_movements(v_from date, v_to date, v_basis text, v_project uuid, v_segment text)
RETURNS TABLE(movement_id uuid, transaction_id uuid, report_date date, account_id uuid, value numeric, type text, description text, counterparty text, project_id uuid, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT t.id,t.id,t.competence_date,t.account_id,finance_private.tsign(t.type)*finance_private.title_value(t),t.type,t.description,
  finance_private.title_counterparty(t),t.project_id,t.status
 FROM public.financial_transactions t
 WHERE v_basis='competence' AND t.status NOT IN ('cancelled','canceled') AND t.type IN ('receivable','payable','commission_in','commission_out')
  AND t.competence_date BETWEEN v_from AND v_to
  AND (v_project IS NULL OR t.project_id=v_project) AND (v_segment IS NULL OR finance_private.title_segment(t)=v_segment)
 UNION ALL
 SELECT s.id,t.id,s.effective_date,t.account_id,finance_private.tsign(t.type)*CASE WHEN s.kind='correction' THEN -s.amount ELSE s.amount END,t.type,t.description,
  finance_private.title_counterparty(t),t.project_id,t.status
 FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id
 WHERE v_basis='cash' AND s.effective_date BETWEEN v_from AND v_to
  AND (v_project IS NULL OR t.project_id=v_project) AND (v_segment IS NULL OR finance_private.title_segment(t)=v_segment);
$$;

CREATE FUNCTION finance_private.report_period(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $$
DECLARE v_from date:=finance_private.iso_date(p->>'from'); v_to date:=finance_private.iso_date(p->>'to'); v_basis text:=coalesce(p->>'basis','competence');
BEGIN
 IF v_from>v_to OR date_trunc('month',v_to)>date_trunc('month',v_from)+interval '35 months' OR v_basis NOT IN ('competence','cash')
  OR (p->>'segment' IS NOT NULL AND p->>'segment' NOT IN ('b2b','b2c')) THEN
  RAISE EXCEPTION 'INVALID_REQUEST: period up to 36 months, basis competence|cash' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('from',v_from,'to',v_to,'basis',v_basis);
END $$;

-- 6. DRE gerencial (§5.8): seções pela natureza do plano, linhas por conta, colunas por mês, total e % da receita bruta.
CREATE FUNCTION finance_private.dre_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE per jsonb; v_from date; v_to date; v_basis text; v_project uuid; v_segment text; v_months jsonb; v_rows jsonb; v_sections jsonb:='[]';
 v_gross numeric; sec record; v_tot jsonb:='{}'; v_sub jsonb:='[]'; v_pend jsonb; v_labels jsonb:=jsonb_build_object(
  'revenue','Receita bruta','deduction','Deduções da receita','cost','Custos diretos','expense','Despesas operacionais',
  'financial_income','Resultado financeiro','unclassified','Sem classificação');
BEGIN
 PERFORM finance_private.fields(p,ARRAY['from','to','basis','project_id','segment']);
 per:=finance_private.report_period(p); v_from:=(per->>'from')::date; v_to:=(per->>'to')::date; v_basis:=per->>'basis';
 v_project:=(p->>'project_id')::uuid; v_segment:=p->>'segment';
 SELECT jsonb_agg(to_char(m,'YYYY-MM') ORDER BY m) INTO v_months FROM generate_series(date_trunc('month',v_from),date_trunc('month',v_to),interval '1 month') m;

 IF to_regclass('pg_temp.dre_acc') IS NULL THEN CREATE TEMP TABLE dre_acc(section text, account_id uuid, code text, name text, dre_group text, month text, value numeric) ON COMMIT DROP; END IF;
 DELETE FROM pg_temp.dre_acc;
 INSERT INTO pg_temp.dre_acc
 SELECT CASE WHEN a.id IS NULL THEN 'unclassified' ELSE a.nature END,a.id,a.code,coalesce(a.name,'Sem conta do plano'),a.dre_group,
  to_char(mv.report_date,'YYYY-MM'),sum(mv.value)
 FROM finance_private.dre_movements(v_from,v_to,v_basis,v_project,v_segment) mv LEFT JOIN public.chart_of_accounts a ON a.id=mv.account_id
 WHERE a.id IS NULL OR (a.nature<>'non_dre' AND a.in_dre IS NOT FALSE)
 GROUP BY 1,2,3,4,5,6;

 v_gross:=coalesce((SELECT sum(value) FROM pg_temp.dre_acc WHERE section='revenue'),0);
 FOR sec IN SELECT s.key,s.ord FROM (VALUES ('revenue',1),('deduction',2),('cost',3),('expense',4),('financial_income',5),('unclassified',6)) s(key,ord) ORDER BY s.ord LOOP
  SELECT coalesce(jsonb_agg(r ORDER BY r->>'code' NULLS LAST),'[]') INTO v_rows FROM (
   SELECT jsonb_build_object('account_id',account_id,'code',code,'name',name,'dre_group',dre_group,
    'total',round(sum(value),2)::text,'months',jsonb_object_agg(month,round(value,2)::text),
    'percent',CASE WHEN v_gross<>0 THEN round(sum(value)/v_gross*100,2)::text END) r
   FROM pg_temp.dre_acc WHERE section=sec.key GROUP BY account_id,code,name,dre_group) x;
  IF sec.key='unclassified' AND jsonb_array_length(v_rows)=0 THEN CONTINUE; END IF;
  v_tot:=v_tot||jsonb_build_object(sec.key,coalesce((SELECT sum(value) FROM pg_temp.dre_acc WHERE section=sec.key),0));
  v_sections:=v_sections||jsonb_build_array(jsonb_build_object('key',sec.key,
   'label',coalesce((SELECT dre_group FROM pg_temp.dre_acc WHERE section=sec.key AND dre_group IS NOT NULL ORDER BY code LIMIT 1),v_labels->>sec.key),
   'total',round((v_tot->>sec.key)::numeric,2)::text,
   'months',(SELECT coalesce(jsonb_object_agg(m,coalesce((SELECT round(sum(value),2) FROM pg_temp.dre_acc WHERE section=sec.key AND month=m),0)::text),'{}') FROM jsonb_array_elements_text(v_months) m),
   'percent',CASE WHEN v_gross<>0 THEN round((v_tot->>sec.key)::numeric/v_gross*100,2)::text END,'rows',v_rows));
 END LOOP;

 -- Subtotais da planilha: receita líquida, margem de contribuição, resultado operacional, resultado líquido.
 SELECT jsonb_agg(jsonb_build_object('key',k.key,'label',k.label,'after',k.after,
   'total',round(coalesce((SELECT sum(value) FROM pg_temp.dre_acc WHERE section=ANY(k.secs)),0),2)::text,
   'months',(SELECT coalesce(jsonb_object_agg(m,round(coalesce((SELECT sum(value) FROM pg_temp.dre_acc WHERE section=ANY(k.secs) AND month=m),0),2)::text),'{}') FROM jsonb_array_elements_text(v_months) m),
   'percent',CASE WHEN v_gross<>0 THEN round(coalesce((SELECT sum(value) FROM pg_temp.dre_acc WHERE section=ANY(k.secs)),0)/v_gross*100,2)::text END) ORDER BY k.ord)
 INTO v_sub FROM (VALUES
  (1,'net_revenue','Receita líquida','deduction',ARRAY['revenue','deduction']),
  (2,'contribution','Margem de contribuição','cost',ARRAY['revenue','deduction','cost']),
  (3,'operating_result','Resultado operacional','expense',ARRAY['revenue','deduction','cost','expense']),
  (4,'net_result','Resultado líquido gerencial','unclassified',ARRAY['revenue','deduction','cost','expense','financial_income','unclassified'])) k(ord,key,label,after,secs);

 SELECT jsonb_build_object(
  'missing_competence',count(*) FILTER (WHERE v_basis='competence' AND t.competence_date IS NULL AND t.status NOT IN ('cancelled','canceled')
    AND t.type IN ('receivable','payable','commission_in','commission_out') AND t.due_date BETWEEN v_from AND v_to),
  'unclassified',(SELECT count(*) FROM finance_private.dre_movements(v_from,v_to,v_basis,v_project,v_segment) WHERE account_id IS NULL))
 INTO v_pend FROM public.financial_transactions t
 WHERE (v_project IS NULL OR t.project_id=v_project) AND (v_segment IS NULL OR finance_private.title_segment(t)=v_segment);

 RETURN jsonb_build_object('report_version','finance-v2-dre','basis',v_basis,'from',v_from,'to',v_to,'project_id',v_project,'segment',v_segment,
  'months',v_months,'sections',v_sections,'subtotals',coalesce(v_sub,'[]'),'gross_revenue',round(v_gross,2)::text,'pending_counts',v_pend);
END $$;

-- Lançamentos de uma célula da DRE (clicar no número).
CREATE FUNCTION finance_private.dre_detail(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE per jsonb; v_from date; v_to date; v_rows jsonb; v_total numeric; v_section text:=p->>'section'; v_acc text:=p->>'account_id'; v_month text:=p->>'month';
BEGIN
 PERFORM finance_private.fields(p,ARRAY['from','to','basis','project_id','segment','account_id','section','month']);
 per:=finance_private.report_period(p); v_from:=(per->>'from')::date; v_to:=(per->>'to')::date;
 IF v_month IS NOT NULL THEN
  IF v_month !~ '^\d{4}-\d{2}$' THEN RAISE EXCEPTION 'INVALID_REQUEST: month' USING ERRCODE='22023'; END IF;
  v_from:=greatest(v_from,(v_month||'-01')::date); v_to:=least(v_to,((v_month||'-01')::date+interval '1 month')::date-1);
 END IF;
 IF v_acc IS NULL AND v_section IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: account_id or section' USING ERRCODE='22023'; END IF;
 WITH mv AS (
  SELECT mv.*,a.code,a.name AS account_name,CASE WHEN a.id IS NULL THEN 'unclassified' ELSE a.nature END AS section
  FROM finance_private.dre_movements(v_from,v_to,per->>'basis',(p->>'project_id')::uuid,p->>'segment') mv LEFT JOIN public.chart_of_accounts a ON a.id=mv.account_id
  WHERE (a.id IS NULL OR (a.nature<>'non_dre' AND a.in_dre IS NOT FALSE))
 ), f AS (
  SELECT * FROM mv WHERE (v_acc IS NULL OR (v_acc='none' AND mv.account_id IS NULL) OR mv.account_id::text=v_acc)
   AND (v_section IS NULL OR mv.section=v_section OR (v_section='net_result') OR (v_section='net_revenue' AND mv.section IN ('revenue','deduction'))
    OR (v_section='contribution' AND mv.section IN ('revenue','deduction','cost')) OR (v_section='operating_result' AND mv.section IN ('revenue','deduction','cost','expense')))
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('movement_id',movement_id,'transaction_id',transaction_id,'date',report_date,'description',description,
   'counterparty',counterparty,'type',type,'value',round(value,2)::text,'account_code',code,'account_name',account_name,'project_id',project_id,
   'project_name',(SELECT name FROM public.finance_projects WHERE id=f.project_id),'status',status) ORDER BY report_date,description) FILTER (WHERE rn<=500),'[]'),
  coalesce(sum(value),0)
 INTO v_rows,v_total FROM (SELECT *,row_number() OVER (ORDER BY report_date,description) rn FROM f) f;
 RETURN jsonb_build_object('rows',v_rows,'total',round(v_total,2)::text,'truncated',jsonb_array_length(v_rows)>=500);
END $$;

-- 7. Fluxo de caixa (§5.8): realizado pelas baixas em conta bancária + projetado pelas contas em aberto (a partir de hoje).
CREATE FUNCTION finance_private.cash_projection(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_from date; v_to date; v_gran text:=coalesce(p->>'granularity','month'); v_bank uuid:=(p->>'bank_account_id')::uuid;
 v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; v_open numeric; v_periods jsonb; v_banks jsonb; v_count integer;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['from','to','granularity','bank_account_id']);
 v_from:=finance_private.iso_date(p->>'from'); v_to:=finance_private.iso_date(p->>'to');
 IF v_from>v_to OR v_gran NOT IN ('day','week','month') OR (v_gran='day' AND v_to-v_from>400) OR v_to-v_from>1100 THEN
  RAISE EXCEPTION 'INVALID_REQUEST: period (day up to 400 days, otherwise 36 months)' USING ERRCODE='22023'; END IF;
 IF v_bank IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.bank_accounts WHERE id=v_bank) THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;

 IF to_regclass('pg_temp.cf_ev') IS NULL THEN CREATE TEMP TABLE cf_ev(bank_id uuid, d date, value numeric, projected boolean, overdue boolean) ON COMMIT DROP; END IF;
 DELETE FROM pg_temp.cf_ev;
 -- Saldo de abertura de cada conta como entrada na data dele (sem data: desde sempre).
 INSERT INTO pg_temp.cf_ev SELECT b.id,coalesce(b.initial_balance_date,'1900-01-01'),coalesce(b.initial_balance,0),false,false
  FROM public.bank_accounts b WHERE (v_bank IS NULL OR b.id=v_bank) AND coalesce(b.initial_balance,0)<>0;
 INSERT INTO pg_temp.cf_ev
 SELECT coalesce(s.bank_account_id,r.bank_account_id),s.effective_date,finance_private.tsign(t.type)*CASE WHEN s.kind='correction' THEN -s.amount ELSE s.amount END,false,false
 FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id LEFT JOIN public.finance_settlements r ON r.id=s.reverses_id
 WHERE coalesce(s.bank_account_id,r.bank_account_id) IS NOT NULL AND (v_bank IS NULL OR coalesce(s.bank_account_id,r.bank_account_id)=v_bank)
  AND s.effective_date<=v_to;
 -- Projetado: saldo em aberto pelo vencimento; vencido entra hoje.
 INSERT INTO pg_temp.cf_ev
 SELECT t.bank_account_id,greatest(t.due_date,v_today),finance_private.tsign(t.type)*(t.amount-finance_private.paid_amount(t.id)),true,t.due_date<v_today
 FROM public.financial_transactions t
 WHERE t.status NOT IN ('cancelled','canceled','paid') AND t.closed_at IS NULL AND t.type IN ('receivable','payable','commission_in','commission_out')
  AND t.amount-finance_private.paid_amount(t.id)>0 AND greatest(t.due_date,v_today) BETWEEN greatest(v_from,v_today) AND v_to
  AND (v_bank IS NULL OR t.bank_account_id=v_bank);

 v_open:=coalesce((SELECT sum(value) FROM pg_temp.cf_ev WHERE NOT projected AND d<v_from),0);
 WITH per AS (
  SELECT ps::date AS start,
   CASE v_gran WHEN 'day' THEN ps::date WHEN 'week' THEN (ps+interval '6 days')::date ELSE (ps+interval '1 month'-interval '1 day')::date END AS finish
  FROM generate_series(CASE v_gran WHEN 'day' THEN v_from::timestamp WHEN 'week' THEN date_trunc('week',v_from) ELSE date_trunc('month',v_from) END,
   v_to,CASE v_gran WHEN 'day' THEN interval '1 day' WHEN 'week' THEN interval '7 days' ELSE interval '1 month' END) ps
 ), agg AS (
  SELECT per.start,per.finish,
   coalesce(sum(e.value) FILTER (WHERE NOT e.projected AND e.value>0),0) AS in_r,
   coalesce(-sum(e.value) FILTER (WHERE NOT e.projected AND e.value<0),0) AS out_r,
   coalesce(sum(e.value) FILTER (WHERE e.projected AND e.value>0),0) AS in_p,
   coalesce(-sum(e.value) FILTER (WHERE e.projected AND e.value<0),0) AS out_p,
   coalesce(sum(abs(e.value)) FILTER (WHERE e.overdue),0) AS overdue
  FROM per LEFT JOIN pg_temp.cf_ev e ON e.d BETWEEN greatest(per.start,v_from) AND least(per.finish,v_to)
  GROUP BY per.start,per.finish
 )
 SELECT jsonb_agg(jsonb_build_object('start',start,'finish',finish,'inflow_realized',round(in_r,2)::text,'outflow_realized',round(out_r,2)::text,
   'inflow_projected',round(in_p,2)::text,'outflow_projected',round(out_p,2)::text,'overdue_projected',round(overdue,2)::text,
   'opening',round(v_open+cum-net,2)::text,'closing',round(v_open+cum,2)::text) ORDER BY start), count(*)
 INTO v_periods,v_count FROM (SELECT agg.*,in_r-out_r+in_p-out_p AS net,sum(in_r-out_r+in_p-out_p) OVER (ORDER BY start) AS cum FROM agg) agg;
 IF v_count>400 THEN RAISE EXCEPTION 'INVALID_REQUEST: too many periods' USING ERRCODE='22023'; END IF;

 SELECT coalesce(jsonb_agg(jsonb_build_object('bank_account_id',b.id,'name',b.name,'is_active',b.is_active,
   'opening',round(coalesce((SELECT sum(value) FROM pg_temp.cf_ev WHERE bank_id=b.id AND NOT projected AND d<v_from),0),2)::text,
   'inflows',round(coalesce((SELECT sum(value) FROM pg_temp.cf_ev WHERE bank_id=b.id AND NOT projected AND d BETWEEN v_from AND v_to AND value>0),0),2)::text,
   'outflows',round(coalesce((SELECT -sum(value) FROM pg_temp.cf_ev WHERE bank_id=b.id AND NOT projected AND d BETWEEN v_from AND v_to AND value<0),0),2)::text,
   'closing',round(coalesce((SELECT sum(value) FROM pg_temp.cf_ev WHERE bank_id=b.id AND NOT projected AND d<=least(v_to,v_today)),0),2)::text) ORDER BY b.name),'[]')
 INTO v_banks FROM public.bank_accounts b WHERE (v_bank IS NULL OR b.id=v_bank) AND (b.is_active OR EXISTS(SELECT 1 FROM pg_temp.cf_ev WHERE bank_id=b.id));

 RETURN jsonb_build_object('report_version','finance-v2-cash','from',v_from,'to',v_to,'granularity',v_gran,'bank_account_id',v_bank,'today',v_today,
  'opening',round(v_open,2)::text,'periods',coalesce(v_periods,'[]'),'banks',v_banks,
  'unassigned_projected',round(coalesce((SELECT sum(value) FROM pg_temp.cf_ev WHERE projected AND bank_id IS NULL),0),2)::text);
END $$;

-- 8. Resultado do projeto (§5.9): previsto × realizado por conta e item, DAS rateado e comissão final do vendedor (decisão #17).
CREATE FUNCTION finance_private.project_result_calc(x public.finance_projects) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_items jsonb; v_accounts jsonb; v_outside jsonb; rp numeric; rr numeric; cp numeric; cr numeric; dp numeric; dr numeric; sp numeric; sr numeric;
 v_rate numeric; v_pct numeric; v_final numeric; v_das jsonb; v_seller public.financial_transactions; v_base numeric;
BEGIN
 IF to_regclass('pg_temp.pr_t') IS NULL THEN CREATE TEMP TABLE pr_t(id uuid, kind text, type text, origin_type text, description text, counterparty text, account_id uuid,
  code text, account_name text, planned numeric, realized numeric, status text, cancelled boolean, estimate boolean, due_date date) ON COMMIT DROP; END IF;
 DELETE FROM pg_temp.pr_t;
 INSERT INTO pg_temp.pr_t
 SELECT t.id,
  CASE WHEN a.nature='non_dre' THEN 'outside'
   WHEN t.origin_type='seller_commission' THEN 'seller'
   WHEN t.type IN ('receivable','commission_in') AND (a.id IS NULL OR a.nature IN ('revenue','financial_income')) THEN 'revenue'
   WHEN t.type IN ('receivable','commission_in') THEN 'revenue_other'
   ELSE 'cost' END,
  t.type,t.origin_type,t.description,finance_private.title_counterparty(t),t.account_id,a.code,a.name,
  finance_private.title_planned(t),
  CASE WHEN t.status IN ('cancelled','canceled') THEN 0 ELSE finance_private.paid_amount(t.id) END,
  finance_private.display_status(t),t.status IN ('cancelled','canceled'),coalesce((t.source_snapshot->>'estimate')::boolean,false),t.due_date
 FROM public.financial_transactions t LEFT JOIN public.chart_of_accounts a ON a.id=t.account_id
 WHERE t.project_id=x.id AND t.type IN ('receivable','payable','commission_in','commission_out');
 -- Conta cancelada sai do previsto (fica listada com previsto 0 → realizado 0).
 UPDATE pg_temp.pr_t SET planned=0 WHERE cancelled;
 -- Receita de outra natureza (ex.: reembolso) conta como redução de custo.
 UPDATE pg_temp.pr_t SET kind='cost', planned=-planned, realized=-realized WHERE kind='revenue_other';

 rp:=coalesce((SELECT sum(planned) FROM pg_temp.pr_t WHERE kind='revenue'),0); rr:=coalesce((SELECT sum(realized) FROM pg_temp.pr_t WHERE kind='revenue'),0);
 cp:=coalesce((SELECT sum(planned) FROM pg_temp.pr_t WHERE kind='cost'),0);    cr:=coalesce((SELECT sum(realized) FROM pg_temp.pr_t WHERE kind='cost'),0);
 sp:=coalesce((SELECT sum(planned) FROM pg_temp.pr_t WHERE kind='seller'),0);  sr:=coalesce((SELECT sum(realized) FROM pg_temp.pr_t WHERE kind='seller'),0);

 -- DAS rateado: DAS do mês × recebido do projeto no mês ÷ recebido no mês (mesma base da previsão do DAS).
 WITH rec AS (
  SELECT date_trunc('month',s.effective_date)::date m,
   sum(CASE WHEN s.kind='payment' THEN s.amount ELSE -s.amount END) FILTER (WHERE t.project_id=x.id) proj,
   sum(CASE WHEN s.kind='payment' THEN s.amount ELSE -s.amount END) total
  FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id LEFT JOIN public.chart_of_accounts a ON a.id=t.account_id
  WHERE t.type IN ('receivable','commission_in') AND (a.id IS NULL OR a.nature='revenue')
   AND date_trunc('month',s.effective_date) IN (SELECT date_trunc('month',s2.effective_date) FROM public.finance_settlements s2 JOIN public.financial_transactions t2 ON t2.id=s2.transaction_id WHERE t2.project_id=x.id)
  GROUP BY 1
 ), das AS (
  SELECT rec.m,coalesce(rec.proj,0) proj,rec.total,
   coalesce((SELECT sum(finance_private.title_value(d)) FROM public.financial_transactions d WHERE d.origin_type='das' AND d.competence_date=rec.m AND d.status NOT IN ('cancelled','canceled')),0) das_value
  FROM rec WHERE coalesce(rec.proj,0)<>0
 )
 SELECT coalesce(sum(CASE WHEN total<>0 THEN round(das_value*proj/total,2) ELSE 0 END),0),
  coalesce(jsonb_agg(jsonb_build_object('month',to_char(m,'YYYY-MM'),'project_receipts',round(proj,2)::text,'month_receipts',round(total,2)::text,
   'das',round(das_value,2)::text,'allocated',CASE WHEN total<>0 THEN round(das_value*proj/total,2) ELSE 0 END::text) ORDER BY m),'[]')
 INTO dr,v_das FROM das;
 v_rate:=(SELECT das_rate FROM public.finance_tax_settings WHERE singleton);
 dp:=round(rp*coalesce(v_rate,0)/100,2);

 -- Comissão final do vendedor: % da proposta × (recebido − pago − DAS rateado), nunca negativa (a confirmar com a Lina).
 v_pct:=CASE WHEN x.proposal_id IS NOT NULL THEN coalesce((SELECT (atmos_service->>'seller_commission_percent')::numeric FROM public.proposals WHERE id=x.proposal_id),0) ELSE 0 END;
 v_base:=rr-cr-dr;
 v_final:=CASE WHEN v_pct>0 THEN round(greatest(v_base,0)*v_pct/100,2) ELSE 0 END;
 SELECT * INTO v_seller FROM public.financial_transactions WHERE project_id=x.id AND origin_type='seller_commission' AND status NOT IN ('cancelled','canceled') ORDER BY created_at LIMIT 1;

 SELECT coalesce(jsonb_agg(jsonb_build_object('transaction_id',id,'kind',kind,'type',type,'origin_type',origin_type,'description',description,'counterparty',counterparty,
   'account_id',account_id,'account_code',code,'account_name',account_name,'planned',round(planned,2)::text,'realized',round(realized,2)::text,
   'difference',round(realized-planned,2)::text,'difference_percent',CASE WHEN planned<>0 THEN round((realized-planned)/abs(planned)*100,2)::text END,
   'status',status,'cancelled',cancelled,'estimate',estimate,'due_date',due_date) ORDER BY kind,code NULLS LAST,due_date,description),'[]')
 INTO v_items FROM pg_temp.pr_t;
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',kind,'account_id',account_id,'account_code',code,'account_name',coalesce(account_name,'Sem conta do plano'),
   'planned',round(pl,2)::text,'realized',round(re,2)::text,'difference',round(re-pl,2)::text,
   'difference_percent',CASE WHEN pl<>0 THEN round((re-pl)/abs(pl)*100,2)::text END,'count',n) ORDER BY kind,code NULLS LAST),'[]')
 INTO v_accounts FROM (SELECT kind,account_id,code,account_name,sum(planned) pl,sum(realized) re,count(*) n FROM pg_temp.pr_t GROUP BY 1,2,3,4) g;

 RETURN jsonb_build_object('project_id',x.id,'items',v_items,'accounts',v_accounts,'das_allocation',v_das,'das_rate',v_rate::text,
  'seller_commission',jsonb_build_object('percent',v_pct::text,'base',round(v_base,2)::text,'final',v_final::text,
    'transaction_id',v_seller.id,'current',coalesce(v_seller.amount,0)::text,'paid',CASE WHEN v_seller.id IS NOT NULL THEN finance_private.paid_amount(v_seller.id)::text ELSE '0' END,
    'settled',coalesce((v_seller.source_snapshot->>'final')::boolean,false) AND v_seller.amount=v_final OR (v_seller.id IS NULL AND v_final=0),
    'version',v_seller.finance_version),
  'planned',jsonb_build_object('revenue',round(rp,2)::text,'das',dp::text,'costs',round(cp,2)::text,'contribution',round(rp-dp-cp,2)::text,
    'margin_percent',CASE WHEN rp<>0 THEN round((rp-dp-cp)/rp*100,2)::text END,'seller_commission',round(sp,2)::text,'profit',round(rp-dp-cp-sp,2)::text),
  'realized',jsonb_build_object('revenue',round(rr,2)::text,'das',dr::text,'costs',round(cr,2)::text,'contribution',round(rr-dr-cr,2)::text,
    'margin_percent',CASE WHEN rr<>0 THEN round((rr-dr-cr)/rr*100,2)::text END,'seller_commission',round(sr,2)::text,'profit',round(rr-dr-cr-sr,2)::text),
  'outside',(SELECT jsonb_build_object('planned',round(coalesce(sum(planned*finance_private.tsign(type)),0),2)::text,'realized',round(coalesce(sum(realized*finance_private.tsign(type)),0),2)::text,'count',count(*)) FROM pg_temp.pr_t WHERE kind='outside'));
END $$;

-- Checklist do fechamento (§5.9): tudo recebido, tudo pago, documentos conferidos, sem pendência, comissão acertada.
CREATE FUNCTION finance_private.project_checklist(x public.finance_projects, res jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH t AS (SELECT * FROM public.financial_transactions WHERE project_id=x.id AND status NOT IN ('cancelled','canceled')
   AND type IN ('receivable','payable','commission_in','commission_out')),
 c AS (SELECT
  (SELECT count(*) FROM t WHERE type IN ('receivable','commission_in') AND status<>'paid') recv,
  (SELECT count(*) FROM t WHERE type IN ('payable','commission_out') AND status<>'paid') pay,
  (SELECT count(*) FROM public.financial_transactions t2 WHERE t2.id IN (SELECT id FROM t) AND finance_private.needs_document(t2) AND NOT EXISTS(
     SELECT 1 FROM public.finance_document_statuses ds WHERE ds.key=t2.document_status AND ds.concludes)) docs,
  (SELECT count(*) FROM public.finance_pendencies d WHERE d.situation IN ('pendente','previsto')
     AND (d.project_id=x.id OR d.transaction_id IN (SELECT id FROM t))) pend)
 SELECT jsonb_build_array(
  jsonb_build_object('key','received','label','Tudo recebido','ok',recv=0,'count',recv),
  jsonb_build_object('key','paid','label','Tudo pago','ok',pay=0,'count',pay),
  jsonb_build_object('key','documents','label','Documentos conferidos','ok',docs=0,'count',docs),
  jsonb_build_object('key','pendencies','label','Sem pendências abertas','ok',pend=0,'count',pend),
  jsonb_build_object('key','commission','label','Comissão do vendedor acertada','ok',coalesce((res#>>'{seller_commission,settled}')::boolean,false),'count',0))
 FROM c;
$$;

CREATE FUNCTION finance_private.project_result(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_projects; res jsonb; chk jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['project_id']);
 SELECT * INTO x FROM public.finance_projects WHERE id=(p->>'project_id')::uuid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF x.proposal_id IS NOT NULL AND NOT public.admin_can_access_proposal(x.proposal_id,false) THEN RAISE EXCEPTION 'RECORD_FORBIDDEN' USING ERRCODE='42501'; END IF;
 res:=finance_private.project_result_calc(x);
 chk:=finance_private.project_checklist(x,res);
 RETURN res||jsonb_build_object('project',finance_private.project_json(x),'checklist',chk,
  'ready_to_close',x.status='open' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(chk) i WHERE NOT (i->>'ok')::boolean),
  'close_snapshot',x.close_snapshot,
  'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('event',e.event,'reason',e.reason,'created_at',e.created_at,
     'created_by_name',(SELECT email FROM auth.users WHERE id=e.created_by)) ORDER BY e.created_at DESC),'[]') FROM public.finance_project_events e WHERE e.project_id=x.id));
END $$;

-- 9. Comandos: acertar comissão, fechar e reabrir.
CREATE FUNCTION finance_private.project_command(p jsonb, action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_projects; res jsonb; chk jsonb; v_final numeric; t public.financial_transactions; v_new jsonb; v_id uuid;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['project_id','expected_version','reason']);
 SELECT * INTO x FROM public.finance_projects WHERE id=(p->>'project_id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM x.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF action='reopen' AND NOT public.is_full_admin(auth.uid()) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN: partners only' USING ERRCODE='42501'; END IF;
 IF x.proposal_id IS NOT NULL AND NOT public.admin_can_access_proposal(x.proposal_id,true) THEN RAISE EXCEPTION 'RECORD_FORBIDDEN' USING ERRCODE='42501'; END IF;

 IF action='reopen' THEN
  IF x.status<>'closed' THEN RAISE EXCEPTION 'INVALID_TRANSITION: project not closed' USING ERRCODE='55000'; END IF;
  IF length(btrim(coalesce(p->>'reason','')))=0 THEN RAISE EXCEPTION 'INVALID_REQUEST: reason required' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_projects SET status='open',closed_at=NULL,closed_by=NULL WHERE id=x.id RETURNING * INTO x;
  INSERT INTO public.finance_project_events(project_id,event,reason,snapshot,created_by) VALUES(x.id,'reopen',btrim(p->>'reason'),x.close_snapshot,auth.uid());
  RETURN finance_private.project_json(x);
 END IF;

 IF x.status<>'open' THEN RAISE EXCEPTION 'INVALID_TRANSITION: project not open' USING ERRCODE='55000'; END IF;
 res:=finance_private.project_result_calc(x);

 IF action='commission' THEN
  IF x.proposal_id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: project without proposal' USING ERRCODE='22023'; END IF;
  v_final:=(res#>>'{seller_commission,final}')::numeric;
  SELECT * INTO t FROM public.financial_transactions WHERE id=(res#>>'{seller_commission,transaction_id}')::uuid FOR UPDATE;
  v_new:=jsonb_build_object('estimate',false,'final',true,'base',res#>>'{seller_commission,base}','percent',res#>>'{seller_commission,percent}');
  IF t.id IS NOT NULL THEN
   IF EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=t.id) AND t.amount<>v_final THEN
    RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: commission already paid' USING ERRCODE='55000'; END IF;
   IF v_final>0 THEN
    UPDATE public.financial_transactions SET amount=v_final,source_snapshot=coalesce(source_snapshot,'{}')||v_new,
     description=replace(description,' (estimativa, acerto no fechamento)','') WHERE id=t.id;
   ELSE
    UPDATE public.financial_transactions SET status='cancelled',cancelled_at=now(),source_snapshot=coalesce(source_snapshot,'{}')||v_new WHERE id=t.id;
   END IF;
   INSERT INTO public.finance_adjustments(transaction_id,before_value,after_value,reason,created_by)
   VALUES(t.id,to_jsonb(t),(SELECT to_jsonb(y) FROM public.financial_transactions y WHERE id=t.id),'Acerto da comissão no fechamento do projeto',auth.uid());
  ELSIF v_final>0 THEN
   v_id:=finance_private.auto_title(jsonb_build_object('type','commission_out','description','Comissão vendedor','amount',v_final::text,
    'due_date',coalesce(x.end_date,(now() AT TIME ZONE 'America/Sao_Paulo')::date),'proposal_id',x.proposal_id,'project_id',x.id,
    'counterparty_label',(SELECT s.name FROM public.sellers s JOIN public.proposals pr ON pr.seller_id=s.id WHERE pr.id=x.proposal_id),
    'origin_type','seller_commission','origin_id',x.proposal_id::text,'source_key','finance_seller_final:'||x.id,'snapshot',v_new));
   UPDATE public.financial_transactions SET seller_id=(SELECT seller_id FROM public.proposals WHERE id=x.proposal_id) WHERE id=v_id;
  END IF;
  INSERT INTO public.finance_project_events(project_id,event,reason,snapshot,created_by)
  VALUES(x.id,'commission','Comissão final '||v_final::text,res->'seller_commission',auth.uid());
  UPDATE public.finance_projects SET notes=notes WHERE id=x.id RETURNING * INTO x;
  RETURN finance_private.project_result(jsonb_build_object('project_id',x.id));
 END IF;

 IF action='close' THEN
  chk:=finance_private.project_checklist(x,res);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(chk) i WHERE NOT (i->>'ok')::boolean) THEN
   RAISE EXCEPTION 'INVALID_TRANSITION: project checklist incomplete' USING ERRCODE='55000'; END IF;
  UPDATE public.finance_projects SET status='closed',closed_at=now(),closed_by=auth.uid(),
   close_snapshot=res-'items'||jsonb_build_object('closed_at',now(),'checklist',chk) WHERE id=x.id RETURNING * INTO x;
  INSERT INTO public.finance_project_events(project_id,event,reason,snapshot,created_by) VALUES(x.id,'close',nullif(btrim(coalesce(p->>'reason','')),''),x.close_snapshot,auth.uid());
  RETURN finance_private.project_json(x);
 END IF;
 RAISE EXCEPTION 'INVALID_REQUEST: action' USING ERRCODE='22023';
END $$;

-- 10. Painel de gestão (§5.9): primeira tela do financeiro.
CREATE FUNCTION finance_private.management_panel(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; v_from date; v_to date; v_seg text:=p->>'segment';
 v_month date; v_year date; v_cash numeric; v_fixed numeric; v_fix_from date; v_fix_to date; r jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['from','to','segment']);
 v_from:=CASE WHEN p->>'from' IS NULL THEN date_trunc('year',v_today)::date ELSE finance_private.iso_date(p->>'from') END;
 v_to:=CASE WHEN p->>'to' IS NULL THEN v_today ELSE finance_private.iso_date(p->>'to') END;
 IF v_from>v_to OR v_to-v_from>1100 OR (v_seg IS NOT NULL AND v_seg NOT IN ('b2b','b2c')) THEN RAISE EXCEPTION 'INVALID_REQUEST: period' USING ERRCODE='22023'; END IF;
 v_month:=date_trunc('month',v_today)::date; v_year:=date_trunc('year',v_today)::date;
 v_fix_to:=v_month-1; v_fix_from:=(v_month-interval '3 months')::date;

 -- Saldo dos bancos hoje (abertura + baixas) e despesas pagas nos 3 meses fechados.
 v_cash:=coalesce((SELECT sum(coalesce(initial_balance,0)) FROM public.bank_accounts),0)
  +coalesce((SELECT sum(finance_private.tsign(t.type)*CASE WHEN s.kind='correction' THEN -s.amount ELSE s.amount END)
   FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id LEFT JOIN public.finance_settlements o ON o.id=s.reverses_id
   WHERE coalesce(s.bank_account_id,o.bank_account_id) IS NOT NULL AND s.effective_date<=v_today),0);
 v_fixed:=coalesce((SELECT sum(CASE WHEN s.kind='correction' THEN -s.amount ELSE s.amount END)
   FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id JOIN public.chart_of_accounts a ON a.id=t.account_id
   WHERE a.nature='expense' AND t.type IN ('payable','commission_out') AND s.effective_date BETWEEN v_fix_from AND v_fix_to),0)/3;

 WITH rev AS (
  SELECT mv.report_date,mv.value FROM finance_private.dre_movements(least(v_from,v_year),greatest(v_to,(v_year+interval '1 year')::date-1),'competence',NULL,v_seg) mv
  JOIN public.chart_of_accounts a ON a.id=mv.account_id WHERE a.nature='revenue'
 ), proj AS (
  SELECT f.id,f.segment,f.status,f.close_snapshot,
   coalesce((SELECT num_people FROM public.proposals WHERE id=f.proposal_id),0) people,
   coalesce((SELECT sum(finance_private.title_value(t)) FROM public.financial_transactions t LEFT JOIN public.chart_of_accounts a ON a.id=t.account_id
     WHERE t.project_id=f.id AND t.type IN ('receivable','commission_in') AND t.status NOT IN ('cancelled','canceled') AND (a.id IS NULL OR a.nature='revenue')),0) revenue
  FROM public.finance_projects f
  WHERE f.status<>'cancelled' AND (v_seg IS NULL OR f.segment=v_seg) AND coalesce(f.start_date,f.created_at::date) BETWEEN v_from AND v_to
 ), open_t AS (
  SELECT t.type,t.due_date,t.amount-finance_private.paid_amount(t.id) bal FROM public.financial_transactions t
  WHERE t.status NOT IN ('cancelled','canceled','paid') AND t.closed_at IS NULL AND t.type IN ('receivable','payable','commission_in','commission_out')
   AND (v_seg IS NULL OR finance_private.title_segment(t)=v_seg)
 )
 SELECT jsonb_build_object(
  'today',v_today,'from',v_from,'to',v_to,'segment',v_seg,
  'revenue',jsonb_build_object('month',round(coalesce((SELECT sum(value) FROM rev WHERE report_date>=v_month AND report_date<(v_month+interval '1 month')::date),0),2)::text,
    'year',round(coalesce((SELECT sum(value) FROM rev WHERE report_date>=v_year AND report_date<(v_year+interval '1 year')::date),0),2)::text,
    'period',round(coalesce((SELECT sum(value) FROM rev WHERE report_date BETWEEN v_from AND v_to),0),2)::text,
    'month_start',v_month,'year_start',v_year),
  'closed_projects',(SELECT jsonb_build_object('count',count(*),
    'average_margin_percent',round(avg((f.close_snapshot#>>'{realized,margin_percent}')::numeric),2)::text)
    FROM public.finance_projects f WHERE f.status='closed' AND (v_seg IS NULL OR f.segment=v_seg)
     AND coalesce(f.end_date,f.closed_at::date) BETWEEN v_from AND v_to),
  'tickets',(SELECT coalesce(jsonb_agg(jsonb_build_object('segment',seg,'projects',n,'revenue',round(rv,2)::text,'people',pp,
     'per_project',CASE WHEN n>0 THEN round(rv/n,2)::text END,'per_person',CASE WHEN pp>0 THEN round(rv/pp,2)::text END) ORDER BY seg),'[]')
    FROM (SELECT coalesce(segment,'sem') seg,count(*) n,sum(revenue) rv,sum(people) pp FROM proj WHERE revenue>0 GROUP BY 1) s),
  'cash',jsonb_build_object('balance',round(v_cash,2)::text,'average_expenses',round(v_fixed,2)::text,
    'months',CASE WHEN v_fixed>0 THEN round(v_cash/v_fixed,1)::text END,'expenses_from',v_fix_from,'expenses_to',v_fix_to),
  'pipeline',(SELECT jsonb_build_object('count',count(*),'total',round(coalesce(sum(total),0),2)::text)
    FROM public.proposals WHERE status IN ('sent','negotiating') AND (v_seg IS NULL OR segment=v_seg)),
  'next_30',jsonb_build_object(
    'receivable',round(coalesce((SELECT sum(bal) FROM open_t WHERE type IN ('receivable','commission_in') AND due_date BETWEEN v_today AND v_today+30),0),2)::text,
    'payable',round(coalesce((SELECT sum(bal) FROM open_t WHERE type IN ('payable','commission_out') AND due_date BETWEEN v_today AND v_today+30),0),2)::text),
  'overdue',jsonb_build_object(
    'receivable',round(coalesce((SELECT sum(bal) FROM open_t WHERE type IN ('receivable','commission_in') AND due_date<v_today),0),2)::text,
    'receivable_count',(SELECT count(*) FROM open_t WHERE type IN ('receivable','commission_in') AND due_date<v_today),
    'payable',round(coalesce((SELECT sum(bal) FROM open_t WHERE type IN ('payable','commission_out') AND due_date<v_today),0),2)::text,
    'payable_count',(SELECT count(*) FROM open_t WHERE type IN ('payable','commission_out') AND due_date<v_today)))
 INTO r;
 RETURN r;
END $$;

-- 11. Filtros salvos.
CREATE FUNCTION finance_private.saved_filters(p jsonb, action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE f public.finance_saved_filters;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF action='list' THEN
  PERFORM finance_private.fields(p,ARRAY['screen']);
  RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'screen',screen,'name',name,'filters',filters,'updated_at',updated_at) ORDER BY name),'[]')
   FROM public.finance_saved_filters WHERE user_id=auth.uid() AND (p->>'screen' IS NULL OR screen=p->>'screen')));
 ELSIF action='save' THEN
  PERFORM finance_private.fields(p,ARRAY['screen','name','filters']);
  IF p->>'screen' IS NULL OR p->>'screen' !~ '^[a-z0-9_.-]{1,60}$' OR length(btrim(coalesce(p->>'name','')))  NOT BETWEEN 1 AND 80
   OR jsonb_typeof(p->'filters') IS DISTINCT FROM 'object' OR length((p->'filters')::text)>4000 THEN
   RAISE EXCEPTION 'INVALID_REQUEST: saved filter' USING ERRCODE='22023'; END IF;
  INSERT INTO public.finance_saved_filters(user_id,screen,name,filters) VALUES(auth.uid(),p->>'screen',btrim(p->>'name'),p->'filters')
  ON CONFLICT (user_id,screen,name) DO UPDATE SET filters=EXCLUDED.filters,updated_at=now() RETURNING * INTO f;
  RETURN jsonb_build_object('id',f.id,'screen',f.screen,'name',f.name,'filters',f.filters,'updated_at',f.updated_at);
 ELSIF action='delete' THEN
  PERFORM finance_private.fields(p,ARRAY['filter_id']);
  DELETE FROM public.finance_saved_filters WHERE id=(p->>'filter_id')::uuid AND user_id=auth.uid() RETURNING * INTO f;
  IF f.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  RETURN jsonb_build_object('id',f.id);
 END IF;
 RAISE EXCEPTION 'INVALID_REQUEST: action' USING ERRCODE='22023';
END $$;

-- 12. Dispatchers.
DO $$
DECLARE def text; a text:='WHEN ''project.save'' THEN v_result:=finance_private.project_save(p_payload);';
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position(a IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_command_v1'; END IF;
 def:=replace(def,a,a||E'\n   WHEN ''project.close'' THEN v_result:=finance_private.project_command(p_payload,''close'');'
  ||E'\n   WHEN ''project.reopen'' THEN v_result:=finance_private.project_command(p_payload,''reopen'');'
  ||E'\n   WHEN ''project.commission'' THEN v_result:=finance_private.project_command(p_payload,''commission'');'
  ||E'\n   WHEN ''filter.save'' THEN v_result:=finance_private.saved_filters(p_payload,''save'');'
  ||E'\n   WHEN ''filter.delete'' THEN v_result:=finance_private.saved_filters(p_payload,''delete'');');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''chart.accounts''' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_query_v1'; END IF;
 def:=replace(def,'WHEN ''chart.accounts''',
  E'WHEN ''report.dre_v2'' THEN v_result:=finance_private.dre_v2(p_payload);\n'||
  E'  WHEN ''report.dre_detail'' THEN v_result:=finance_private.dre_detail(p_payload);\n'||
  E'  WHEN ''report.cash_projection'' THEN v_result:=finance_private.cash_projection(p_payload);\n'||
  E'  WHEN ''project.result'' THEN v_result:=finance_private.project_result(p_payload);\n'||
  E'  WHEN ''management.panel'' THEN v_result:=finance_private.management_panel(p_payload);\n'||
  E'  WHEN ''filters'' THEN v_result:=finance_private.saved_filters(p_payload,''list'');\n'||
  E'  WHEN ''chart.accounts''');
 EXECUTE def;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA finance_private FROM PUBLIC,anon,authenticated;
COMMIT;
