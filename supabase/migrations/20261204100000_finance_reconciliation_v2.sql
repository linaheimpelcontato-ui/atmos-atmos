-- Etapa 6.1 — Conciliação (decisão #16, §5.8/§5.13).
-- Extrato (OFX/CSV/XLSX) com saldo final, sugestão de vínculo por valor/data/contraparte, uma linha cobrindo várias baixas,
-- "baixar e vincular", lançamento criado pela linha (rendimento, tarifa, transferência, outro), resumo mensal por conta
-- igual à aba Resumo, fechar o mês só com diferença zero (trava) e reabrir com motivo (só sócio).
BEGIN;

-- 1. Saldo do banco e fechamento por mês e conta; histórico de eventos.
CREATE TABLE public.finance_bank_months (
 bank_account_id uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
 month date NOT NULL CHECK (month=date_trunc('month',month)::date),
 bank_balance numeric(18,2),
 balance_source text CHECK (balance_source IN ('ofx','manual')),
 balance_batch_id uuid REFERENCES public.finance_bank_batches(id) ON DELETE RESTRICT,
 balance_set_at timestamptz, balance_set_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
 closed_at timestamptz, closed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT, close_snapshot jsonb,
 finance_version bigint NOT NULL DEFAULT 1,
 PRIMARY KEY (bank_account_id,month),
 CHECK ((bank_balance IS NULL)=(balance_source IS NULL)),
 CHECK ((closed_at IS NULL)=(closed_by IS NULL))
);
CREATE TABLE public.finance_bank_month_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 bank_account_id uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
 month date NOT NULL,
 event text NOT NULL CHECK (event IN ('balance','close','reopen')),
 reason text CHECK (length(reason)<=1000),
 snapshot jsonb,
 created_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX finance_bank_month_events_idx ON public.finance_bank_month_events(bank_account_id,month,created_at);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['finance_bank_months','finance_bank_month_events'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon,authenticated',t);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
  EXECUTE format('CREATE POLICY finance_bank_read ON public.%I FOR SELECT TO authenticated USING(public.has_admin_module(''financeiro''))',t);
  EXECUTE format('CREATE TRIGGER finance_bank_command_only BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION finance_private.command_only()',t);
 END LOOP;
END $$;

-- Saldo final informado no extrato (OFX: LEDGERBAL).
ALTER TABLE public.finance_bank_batches ADD COLUMN ledger_balance numeric(18,2), ADD COLUMN ledger_date date;

-- Lançamentos criados pela linha do extrato: um por linha (e a outra perna da transferência).
CREATE UNIQUE INDEX financial_transactions_bank_line_key_idx ON public.financial_transactions(source_key)
 WHERE origin_type IN ('bank_income','bank_fee','bank_transfer','bank_line');

-- 2. Categorias de conta para rendimento (5.01.001) e tarifa bancária (a verificar com a contabilidade).
INSERT INTO public.finance_category_accounts(key,label,account_id,sort,notes)
SELECT 'rendimento_bancario','Rendimento bancário',(SELECT id FROM public.chart_of_accounts WHERE code='5.01.001'),
 coalesce((SELECT max(sort) FROM public.finance_category_accounts),0)+1,'Rendimento lançado pela linha do extrato (conciliação).'
WHERE NOT EXISTS (SELECT 1 FROM public.finance_category_accounts WHERE key='rendimento_bancario');
INSERT INTO public.finance_category_accounts(key,label,account_id,sort,notes)
SELECT 'tarifas_bancarias','Tarifas bancárias',NULL,coalesce((SELECT max(sort) FROM public.finance_category_accounts),0)+1,
 'Tarifa lançada pela linha do extrato (conciliação). O plano de contas da planilha não tem conta de tarifa: a confirmar com a contabilidade.'
WHERE NOT EXISTS (SELECT 1 FROM public.finance_category_accounts WHERE key='tarifas_bancarias');

-- Rendimento, tarifa e transferência entre contas não pedem nota nem geram pendência de documento.
CREATE OR REPLACE FUNCTION finance_private.needs_document(t public.financial_transactions) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT t.finance_managed AND coalesce(t.origin_type,'') NOT IN ('payment_fee','partner_refund','bank_income','bank_fee','bank_transfer');
$$;

-- 3. Trava do mês fechado.
CREATE FUNCTION finance_private.bank_month_closed(p_bank uuid, p_date date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT p_bank IS NOT NULL AND p_date IS NOT NULL AND EXISTS(SELECT 1 FROM public.finance_bank_months
  WHERE bank_account_id=p_bank AND month=date_trunc('month',p_date)::date AND closed_at IS NOT NULL);
$$;

-- Baixa, estorno ou correção com data num mês fechado daquela conta: recusado.
CREATE FUNCTION finance_private.bank_closed_settlement_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP IN ('UPDATE','DELETE') AND finance_private.bank_month_closed(OLD.bank_account_id,OLD.effective_date)
  AND (TG_OP='DELETE' OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.effective_date IS DISTINCT FROM OLD.effective_date
   OR NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id OR NEW.kind IS DISTINCT FROM OLD.kind) THEN
  RAISE EXCEPTION 'INVALID_TRANSITION: bank month closed' USING ERRCODE='55000'; END IF;
 IF TG_OP IN ('INSERT','UPDATE') AND finance_private.bank_month_closed(NEW.bank_account_id,NEW.effective_date) THEN
  IF TG_OP='INSERT' OR NEW.amount IS DISTINCT FROM OLD.amount OR NEW.effective_date IS DISTINCT FROM OLD.effective_date
   OR NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id OR NEW.kind IS DISTINCT FROM OLD.kind THEN
   RAISE EXCEPTION 'INVALID_TRANSITION: bank month closed' USING ERRCODE='55000'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER finance_bank_closed_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_settlements
 FOR EACH ROW EXECUTE FUNCTION finance_private.bank_closed_settlement_guard();

-- Vincular ou desfazer vínculo de linha de mês fechado: recusado.
CREATE FUNCTION finance_private.bank_closed_match_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE l public.bank_reconciliation_lines;
BEGIN
 SELECT * INTO l FROM public.bank_reconciliation_lines WHERE id=coalesce(NEW.line_id,OLD.line_id);
 IF finance_private.bank_month_closed(l.bank_account_id,l.transaction_date) THEN
  RAISE EXCEPTION 'INVALID_TRANSITION: bank month closed' USING ERRCODE='55000'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER finance_bank_closed_match_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_bank_matches
 FOR EACH ROW EXECUTE FUNCTION finance_private.bank_closed_match_guard();

-- Importar linha com data num mês fechado: a linha é pulada (o resto do extrato entra).
CREATE FUNCTION finance_private.bank_closed_line_skip() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF finance_private.bank_month_closed(NEW.bank_account_id,NEW.transaction_date) THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_bank_closed_line_skip BEFORE INSERT ON public.bank_reconciliation_lines
 FOR EACH ROW EXECUTE FUNCTION finance_private.bank_closed_line_skip();

-- 4. Auxiliares.
CREATE FUNCTION finance_private.signed_money(p text) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
BEGIN
 IF p IS NULL THEN RETURN NULL; END IF;
 IF left(p,1)='-' THEN RETURN -finance_private.money(substr(p,2),true); END IF;
 RETURN finance_private.money(p,true);
END $$;

CREATE FUNCTION finance_private.norm_text(t text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT lower(translate(coalesce(t,''),'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'));
$$;

-- Nome da contraparte aparece na descrição do extrato (palavra de 4+ letras do nome, fora termos genéricos).
CREATE FUNCTION finance_private.name_in_text(p_name text, p_text text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM regexp_split_to_table(finance_private.norm_text(p_name),'[^a-z0-9]+') w
  WHERE length(w)>=4 AND w NOT IN ('ltda','eireli','servicos','servico','comercio','brasil','turismo','pagamento','transferencia','recebido','enviado')
   AND finance_private.norm_text(p_text) ~ ('(^|[^a-z0-9])'||w||'([^a-z0-9]|$)'));
$$;

CREATE FUNCTION finance_private.counterparty_name(t public.financial_transactions) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce((SELECT coalesce(nullif(s.name,''),s.legal_name) FROM public.suppliers s WHERE s.id=t.supplier_id),
  (SELECT coalesce(nullif(p.company_name,''),p.name) FROM public.prospects p WHERE p.id=t.prospect_id),t.counterparty_label);
$$;

-- 5. Candidatos de uma linha: baixas da mesma conta ainda sem linha (±10 dias, qualquer sentido, para combinar com taxa)
-- e contas em aberto do mesmo sentido (vencimento ±10 dias, ou saldo igual ao valor da linha até 60 dias).
CREATE FUNCTION finance_private.bank_candidates_v2(p_line uuid, p_limit integer DEFAULT 30)
RETURNS TABLE(kind text, transaction_id uuid, settlement_id uuid, title_version bigint, description text, counterparty text, type text,
 direction text, amount numeric, candidate_date date, date_diff integer, exact boolean, name_match boolean, score integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH l AS (SELECT * FROM public.bank_reconciliation_lines WHERE id=p_line),
 c AS (
  SELECT 'settlement'::text AS kind,t.id AS tid,s.id AS sid,t.finance_version AS ver,t.description,finance_private.counterparty_name(t) AS cp,t.type,
   CASE WHEN t.type IN ('receivable','commission_in') THEN 'credit' ELSE 'debit' END AS dir,finance_private.settlement_net(s) AS amt,s.effective_date AS d
  FROM l JOIN public.finance_settlements s ON s.bank_account_id=l.bank_account_id AND s.kind='payment' AND abs(s.effective_date-l.transaction_date)<=10
  JOIN public.financial_transactions t ON t.id=s.transaction_id
  WHERE finance_private.settlement_net(s)>0
   AND NOT EXISTS(SELECT 1 FROM public.finance_bank_matches m WHERE m.settlement_id=s.id AND m.undone_at IS NULL)
  UNION ALL
  SELECT 'title',t.id,NULL::uuid,t.finance_version,t.description,finance_private.counterparty_name(t),t.type,
   CASE WHEN t.type IN ('receivable','commission_in') THEN 'credit' ELSE 'debit' END,t.amount-finance_private.paid_amount(t.id),t.due_date
  FROM l JOIN public.financial_transactions t ON t.finance_managed AND t.status NOT IN ('paid','cancelled','canceled') AND t.closed_at IS NULL
   AND (t.type IN ('receivable','commission_in'))=(l.direction='credit')
  WHERE t.amount-finance_private.paid_amount(t.id)>0
   AND (abs(t.due_date-l.transaction_date)<=10 OR (t.amount-finance_private.paid_amount(t.id)=l.amount AND abs(t.due_date-l.transaction_date)<=60))
   AND NOT EXISTS(SELECT 1 FROM public.finance_bank_matches m WHERE m.transaction_id=t.id AND m.settlement_id IS NULL AND m.undone_at IS NULL)
 ), s AS (
  SELECT c.*,abs(c.d-l.transaction_date) AS diff,(c.amt=l.amount AND c.dir=l.direction AND abs(c.d-l.transaction_date)<=5) AS ex,
   finance_private.name_in_text(c.cp,l.description) AS nm
  FROM c CROSS JOIN l
 )
 SELECT kind,tid,sid,ver,description,cp,type,dir,amt,d,diff,ex,nm,
  (CASE WHEN ex THEN 60 ELSE 0 END)+greatest(0,20-4*diff)+(CASE WHEN nm THEN 20 ELSE 0 END)+(CASE WHEN kind='settlement' THEN 5 ELSE 0 END) AS score
 FROM s ORDER BY score DESC,diff,tid LIMIT greatest(1,least(coalesce(p_limit,30),100));
$$;

-- 6. Resumo do mês por conta (aba Resumo).
CREATE FUNCTION finance_private.bank_month_summary(p_bank uuid, p_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE b public.bank_accounts; m date:=date_trunc('month',p_month)::date; e date:=(date_trunc('month',p_month)+interval '1 month')::date;
 mo public.finance_bank_months; v_open numeric; v_in numeric; v_out numeric; v_inc numeric; v_calc numeric; v_diff numeric; v_sit text;
 v_lines integer; v_unmatched integer; v_legacy integer; v_unset integer; v_closer text;
BEGIN
 SELECT * INTO b FROM public.bank_accounts WHERE id=p_bank;
 IF b.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 SELECT * INTO mo FROM public.finance_bank_months WHERE bank_account_id=p_bank AND month=m;
 WITH x AS (
  SELECT s.effective_date AS d,CASE WHEN s.kind='payment' THEN s.amount ELSE -s.amount END AS v,
   t.type IN ('receivable','commission_in') AS inc,coalesce(a.nature,'')='financial_income' AS fin
  FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id
  LEFT JOIN public.chart_of_accounts a ON a.id=t.account_id
  WHERE s.bank_account_id=p_bank AND (b.initial_balance_date IS NULL OR s.effective_date>=b.initial_balance_date) AND s.effective_date<e)
 SELECT coalesce(sum(CASE WHEN d<m THEN CASE WHEN inc THEN v ELSE -v END END),0),
  coalesce(sum(CASE WHEN d>=m AND inc AND NOT fin THEN v END),0),
  coalesce(sum(CASE WHEN d>=m AND NOT inc THEN v END),0),
  coalesce(sum(CASE WHEN d>=m AND inc AND fin THEN v END),0)
 INTO v_open,v_in,v_out,v_inc FROM x;
 v_open:=round(coalesce(b.initial_balance,0)+v_open,2); v_in:=round(v_in,2); v_out:=round(v_out,2); v_inc:=round(v_inc,2);
 v_calc:=v_open+v_in-v_out+v_inc;
 v_diff:=mo.bank_balance-v_calc;
 SELECT count(*),
  count(*) FILTER (WHERE l.batch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.finance_bank_matches x WHERE x.line_id=l.id AND x.undone_at IS NULL)),
  count(*) FILTER (WHERE l.batch_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.finance_bank_matches x WHERE x.line_id=l.id AND x.undone_at IS NULL))
 INTO v_lines,v_unmatched,v_legacy
 FROM public.bank_reconciliation_lines l WHERE l.bank_account_id=p_bank AND l.transaction_date>=m AND l.transaction_date<e;
 SELECT count(*) INTO v_unset FROM public.finance_settlements s
 WHERE s.bank_account_id=p_bank AND s.kind='payment' AND s.effective_date>=m AND s.effective_date<e
  AND (b.initial_balance_date IS NULL OR s.effective_date>=b.initial_balance_date)
  AND finance_private.settlement_net(s)>0 AND NOT EXISTS(SELECT 1 FROM public.finance_bank_matches x WHERE x.settlement_id=s.id AND x.undone_at IS NULL);
 v_sit:=CASE WHEN mo.closed_at IS NOT NULL THEN 'fechado'
  WHEN b.initial_balance_date IS NOT NULL AND b.initial_balance_date>=e THEN 'antes_abertura'
  WHEN mo.bank_balance IS NULL THEN 'sem_saldo'
  WHEN v_diff=0 THEN 'conferido' ELSE 'diferenca' END;
 IF mo.closed_by IS NOT NULL THEN
  SELECT coalesce(nullif(raw_user_meta_data->>'full_name',''),email) INTO v_closer FROM auth.users WHERE id=mo.closed_by;
 END IF;
 RETURN jsonb_build_object('bank_account_id',b.id,'bank_account_name',b.name,'month',m,
  'opening',v_open::text,'inflows',v_in::text,'outflows',v_out::text,'income',v_inc::text,'calculated',v_calc::text,
  'bank_balance',mo.bank_balance::text,'balance_source',mo.balance_source,'difference',v_diff::text,'situation',v_sit,
  'statement_lines',v_lines,'unmatched_lines',v_unmatched,'legacy_lines',v_legacy,'unmatched_settlements',v_unset,
  'initial_balance_date',b.initial_balance_date,'closed_at',mo.closed_at,'closed_by_name',v_closer,'version',coalesce(mo.finance_version,0));
END $$;

-- 7. Consultas: meses (resumo por conta) e extrato do mês (linhas com vínculos e sugestões).
CREATE FUNCTION finance_private.bank_months(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_from date; v_to date; today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; r jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['bank_account_id','from','to']);
 IF coalesce(p->>'to','') !~ '^(\d{4}-\d{2}(-\d{2})?)?$' OR coalesce(p->>'from','') !~ '^(\d{4}-\d{2}(-\d{2})?)?$' THEN
  RAISE EXCEPTION 'INVALID_REQUEST: month YYYY-MM' USING ERRCODE='22023'; END IF;
 v_to:=CASE WHEN coalesce(p->>'to','')='' THEN date_trunc('month',today)::date ELSE finance_private.iso_date(left(p->>'to',7)||'-01') END;
 v_from:=CASE WHEN coalesce(p->>'from','')='' THEN (v_to-interval '11 month')::date ELSE finance_private.iso_date(left(p->>'from',7)||'-01') END;
 IF v_from>v_to OR v_from<(v_to-interval '35 month')::date THEN RAISE EXCEPTION 'INVALID_REQUEST: period up to 36 months' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(finance_private.bank_month_summary(b.id,g.m::date) ORDER BY b.name,b.id,g.m DESC),'[]') INTO r
 FROM public.bank_accounts b CROSS JOIN generate_series(v_from,v_to,interval '1 month') g(m)
 WHERE (p->>'bank_account_id' IS NULL OR b.id=(p->>'bank_account_id')::uuid)
  AND (b.is_active OR EXISTS(SELECT 1 FROM public.finance_bank_months x WHERE x.bank_account_id=b.id));
 RETURN jsonb_build_object('rows',r,'from',v_from,'to',v_to);
END $$;

CREATE FUNCTION finance_private.bank_statement(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date; e date; v_bank uuid; v_lines jsonb; v_sets jsonb; v_events jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['bank_account_id','month']);
 v_bank:=(p->>'bank_account_id')::uuid;
 IF v_bank IS NULL OR coalesce(p->>'month','') !~ '^\d{4}-\d{2}(-01)?$' THEN RAISE EXCEPTION 'INVALID_REQUEST: bank account and month' USING ERRCODE='22023'; END IF;
 m:=finance_private.iso_date(left(p->>'month',7)||'-01'); e:=(m+interval '1 month')::date;
 WITH ln AS (
  SELECT l.* FROM public.bank_reconciliation_lines l WHERE l.bank_account_id=v_bank AND l.transaction_date>=m AND l.transaction_date<e
 ), act AS (
  SELECT ln.id AS line_id,jsonb_agg(jsonb_build_object('match_id',x.id,'transaction_id',x.transaction_id,'settlement_id',x.settlement_id,'amount',x.amount::text,
   'description',t.description,'type',t.type,'counterparty',finance_private.counterparty_name(t),'effective_date',s.effective_date,
   'payment_method',s.payment_method) ORDER BY x.created_at,x.id) AS matches
  FROM ln JOIN public.finance_bank_matches x ON x.line_id=ln.id AND x.undone_at IS NULL
  JOIN public.financial_transactions t ON t.id=x.transaction_id LEFT JOIN public.finance_settlements s ON s.id=x.settlement_id
  GROUP BY ln.id
 ), cand AS (
  SELECT ln.id AS line_id,c.* FROM ln CROSS JOIN LATERAL finance_private.bank_candidates_v2(ln.id,30) c
  WHERE NOT EXISTS(SELECT 1 FROM act WHERE act.line_id=ln.id)
 ), ex AS (SELECT line_id,count(*) AS n FROM cand WHERE exact GROUP BY line_id),
 exref AS (SELECT coalesce(settlement_id,transaction_id) AS ref,count(DISTINCT line_id) AS n FROM cand WHERE exact GROUP BY 1),
 best AS (SELECT DISTINCT ON (line_id) * FROM cand ORDER BY line_id,score DESC,date_diff,transaction_id)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',ln.id,'date',ln.transaction_date,'description',ln.description,'amount',ln.amount::text,
   'direction',ln.direction,'external_id',ln.external_id,'version',ln.finance_version,'legacy',ln.batch_id IS NULL,'source_name',bt.source_name,
   'matched',act.line_id IS NOT NULL,'matches',coalesce(act.matches,'[]'),
   'suggestion',CASE WHEN best.line_id IS NOT NULL THEN jsonb_build_object('kind',best.kind,'transaction_id',best.transaction_id,'settlement_id',best.settlement_id,
     'title_version',best.title_version,'description',best.description,'counterparty',best.counterparty,'type',best.type,'direction',best.direction,
     'amount',best.amount::text,'date',best.candidate_date,'date_diff',best.date_diff,'exact',best.exact,'name_match',best.name_match,'score',best.score) END,
   'exact_count',coalesce(ex.n,0),
   'unique_exact',coalesce(ex.n,0)=1 AND coalesce(best.exact,false) AND (SELECT n FROM exref WHERE ref=coalesce(best.settlement_id,best.transaction_id))=1
  ) ORDER BY ln.transaction_date,ln.source_row NULLS LAST,ln.id),'[]')
 INTO v_lines
 FROM ln LEFT JOIN act ON act.line_id=ln.id LEFT JOIN best ON best.line_id=ln.id LEFT JOIN ex ON ex.line_id=ln.id
 LEFT JOIN public.finance_bank_batches bt ON bt.id=ln.batch_id;
 -- Baixas do mês nesta conta ainda sem linha do extrato.
 SELECT coalesce(jsonb_agg(jsonb_build_object('settlement_id',s.id,'transaction_id',t.id,'description',t.description,'type',t.type,
   'counterparty',finance_private.counterparty_name(t),'amount',finance_private.settlement_net(s)::text,'effective_date',s.effective_date,
   'payment_method',s.payment_method,'direction',CASE WHEN t.type IN ('receivable','commission_in') THEN 'credit' ELSE 'debit' END)
  ORDER BY s.effective_date,s.created_at),'[]') INTO v_sets
 FROM public.finance_settlements s JOIN public.financial_transactions t ON t.id=s.transaction_id
 JOIN public.bank_accounts b ON b.id=s.bank_account_id
 WHERE s.bank_account_id=v_bank AND s.kind='payment' AND s.effective_date>=m AND s.effective_date<e
  AND (b.initial_balance_date IS NULL OR s.effective_date>=b.initial_balance_date)
  AND finance_private.settlement_net(s)>0 AND NOT EXISTS(SELECT 1 FROM public.finance_bank_matches x WHERE x.settlement_id=s.id AND x.undone_at IS NULL);
 SELECT coalesce(jsonb_agg(jsonb_build_object('event',ev.event,'reason',ev.reason,'created_at',ev.created_at,
   'created_by_name',(SELECT coalesce(nullif(u.raw_user_meta_data->>'full_name',''),u.email) FROM auth.users u WHERE u.id=ev.created_by),
   'bank_balance',ev.snapshot->>'bank_balance') ORDER BY ev.created_at DESC),'[]') INTO v_events
 FROM public.finance_bank_month_events ev WHERE ev.bank_account_id=v_bank AND ev.month=m;
 RETURN jsonb_build_object('summary',finance_private.bank_month_summary(v_bank,m),'lines',v_lines,'unmatched_settlements',v_sets,'events',v_events);
END $$;

CREATE FUNCTION finance_private.bank_suggestions(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE l public.bank_reconciliation_lines; r jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['line_id','limit']);
 SELECT * INTO l FROM public.bank_reconciliation_lines WHERE id=(p->>'line_id')::uuid;
 IF l.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('amount',c.amount::text)),'[]') INTO r
 FROM finance_private.bank_candidates_v2(l.id,coalesce((p->>'limit')::integer,30)) c;
 RETURN jsonb_build_object('line_id',l.id,'version',l.finance_version,'amount',l.amount::text,'direction',l.direction,'date',l.transaction_date,'candidates',r);
END $$;

-- 8. Importação: saldo final do extrato na prévia; na confirmação, linhas de mês fechado puladas e saldo do mês preenchido
-- (só quando o saldo é do último dia do mês e ninguém digitou um saldo para ele).
CREATE FUNCTION finance_private.bank_preview_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r jsonb; v_bal numeric; v_date date; v_closed integer;
BEGIN
 IF p ? 'ledger_balance' OR p ? 'ledger_date' THEN
  v_bal:=finance_private.signed_money(p->>'ledger_balance'); v_date:=finance_private.iso_date(p->>'ledger_date');
 END IF;
 r:=finance_private.bank_import(p-'ledger_balance'-'ledger_date',false);
 IF v_date IS NOT NULL THEN
  UPDATE public.finance_bank_batches SET ledger_balance=v_bal,ledger_date=v_date WHERE id=(r->>'batch_id')::uuid AND state='preview';
 END IF;
 SELECT count(*) INTO v_closed FROM jsonb_array_elements(r->'rows') x
 WHERE finance_private.bank_month_closed((p->>'bank_account_id')::uuid,(x->>'date')::date);
 RETURN r||(SELECT jsonb_build_object('ledger_balance',ledger_balance::text,'ledger_date',ledger_date,'closed_month_rows',v_closed)
  FROM public.finance_bank_batches WHERE id=(r->>'batch_id')::uuid);
END $$;

CREATE FUNCTION finance_private.bank_confirm_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE b public.finance_bank_batches; r jsonb; v_closed integer:=0; m date; mo public.finance_bank_months; v_balance_set boolean:=false;
BEGIN
 SELECT * INTO b FROM public.finance_bank_batches WHERE id=(p->>'batch_id')::uuid;
 IF b.id IS NOT NULL AND b.state<>'confirmed' THEN
  SELECT count(*) INTO v_closed FROM jsonb_array_elements(b.rows) x
  WHERE finance_private.bank_month_closed(b.bank_account_id,(x->>'date')::date)
   AND (nullif(btrim(x->>'external_id'),'') IS NULL OR NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_lines l
    WHERE l.bank_account_id=b.bank_account_id AND l.external_id=btrim(x->>'external_id')));
 END IF;
 r:=finance_private.bank_import(p,true);
 IF coalesce((r->>'already_imported')::boolean,false) THEN RETURN r; END IF;
 r:=r||jsonb_build_object('duplicates',greatest(coalesce((r->>'duplicates')::integer,0)-v_closed,0),'closed_skipped',v_closed);
 -- Saldo final do mês pelo OFX.
 IF b.ledger_date IS NOT NULL AND b.ledger_date=(date_trunc('month',b.ledger_date)+interval '1 month - 1 day')::date THEN
  m:=date_trunc('month',b.ledger_date)::date;
  SELECT * INTO mo FROM public.finance_bank_months WHERE bank_account_id=b.bank_account_id AND month=m FOR UPDATE;
  IF mo.closed_at IS NULL AND mo.balance_source IS DISTINCT FROM 'manual' THEN
   INSERT INTO public.finance_bank_months(bank_account_id,month,bank_balance,balance_source,balance_batch_id,balance_set_at,balance_set_by)
   VALUES(b.bank_account_id,m,b.ledger_balance,'ofx',b.id,now(),auth.uid())
   ON CONFLICT (bank_account_id,month) DO UPDATE SET bank_balance=EXCLUDED.bank_balance,balance_source='ofx',balance_batch_id=EXCLUDED.balance_batch_id,
    balance_set_at=now(),balance_set_by=auth.uid(),finance_version=finance_bank_months.finance_version+1;
   INSERT INTO public.finance_bank_month_events(bank_account_id,month,event,reason,snapshot,created_by)
   VALUES(b.bank_account_id,m,'balance','Saldo final do extrato '||b.source_name,jsonb_build_object('bank_balance',b.ledger_balance::text,'source','ofx'),auth.uid());
   v_balance_set:=true;
  END IF;
 END IF;
 RETURN r||jsonb_build_object('month_balance_set',v_balance_set,'ledger_balance',b.ledger_balance::text,'ledger_date',b.ledger_date);
END $$;

-- 9. Vínculo v2: uma linha cobre uma ou várias baixas (soma com sinal fecha com a linha); conta ainda não baixada é baixada
-- pela data e valor da linha (regras da Etapa 4) e vinculada. Taxa da maquininha gerada na baixa entra se o extrato vier líquido.
CREATE FUNCTION finance_private.bank_match_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE l public.bank_reconciliation_lines; a jsonb; s public.finance_settlements; t public.financial_transactions; r jsonb;
 v_main uuid[]:='{}'; v_fees uuid[]:='{}'; v_titles uuid[]:='{}'; v_sum numeric:=0; v_fee_sum numeric:=0; v_target numeric; v_net numeric;
 v_created boolean:=false; v_n_title integer; v_ids jsonb:='[]'; v_id uuid; v_use uuid[]; v_sid uuid; v_tx uuid[]:='{}';
BEGIN
 PERFORM finance_private.fields(p,ARRAY['line_id','expected_version','allocations','payment_method','payment_method_id','card_installments','fee_amount']);
 IF jsonb_typeof(p->'allocations') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'allocations') NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'INVALID_REQUEST: allocations' USING ERRCODE='22023'; END IF;
 -- Ordem de trava igual à da baixa: proposta, conta, depois a linha.
 FOR t IN SELECT x.* FROM public.financial_transactions x WHERE x.id IN (
   SELECT coalesce((v->>'transaction_id')::uuid,(SELECT transaction_id FROM public.finance_settlements WHERE id=(v->>'settlement_id')::uuid))
   FROM jsonb_array_elements(p->'allocations') v) ORDER BY x.proposal_id NULLS LAST,x.id LOOP
  IF t.proposal_id IS NOT NULL THEN PERFORM 1 FROM public.proposals WHERE id=t.proposal_id FOR UPDATE; END IF;
  PERFORM 1 FROM public.financial_transactions WHERE id=t.id FOR UPDATE;
 END LOOP;
 SELECT * INTO l FROM public.bank_reconciliation_lines WHERE id=(p->>'line_id')::uuid FOR UPDATE;
 IF l.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM l.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT 1 FROM public.finance_bank_matches WHERE line_id=l.id AND undone_at IS NULL) THEN
  RAISE EXCEPTION 'INVALID_TRANSITION: line already matched' USING ERRCODE='55000'; END IF;
 IF finance_private.bank_month_closed(l.bank_account_id,l.transaction_date) THEN RAISE EXCEPTION 'INVALID_TRANSITION: bank month closed' USING ERRCODE='55000'; END IF;
 v_target:=CASE WHEN l.direction='credit' THEN l.amount ELSE -l.amount END;
 SELECT count(*) INTO v_n_title FROM jsonb_array_elements(p->'allocations') v WHERE v->>'settlement_id' IS NULL;
 IF (p ? 'fee_amount' OR p ? 'card_installments' OR p ? 'payment_method_id') AND v_n_title<>1 THEN
  RAISE EXCEPTION 'INVALID_REQUEST: payment method options need exactly one title to settle' USING ERRCODE='22023'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(p->'allocations') LOOP
  IF a->>'settlement_id' IS NOT NULL THEN
   -- Baixa que já existe.
   PERFORM finance_private.fields(a,ARRAY['settlement_id','transaction_id','amount']);
   SELECT * INTO s FROM public.finance_settlements WHERE id=(a->>'settlement_id')::uuid;
   SELECT * INTO t FROM public.financial_transactions WHERE id=s.transaction_id;
   IF s.id IS NULL OR s.kind<>'payment' OR s.bank_account_id IS DISTINCT FROM l.bank_account_id OR (a->>'transaction_id' IS NOT NULL AND (a->>'transaction_id')::uuid<>s.transaction_id) THEN
    RAISE EXCEPTION 'INVALID_REQUEST: settlement or bank mismatch' USING ERRCODE='22023'; END IF;
   IF NOT t.finance_managed THEN RAISE EXCEPTION 'LEGACY_REVIEW_REQUIRED' USING ERRCODE='55000'; END IF;
   v_net:=finance_private.settlement_net(s);
   IF v_net<=0 OR (a->>'amount' IS NOT NULL AND finance_private.money(a->>'amount')<>v_net) OR s.id=ANY(v_main)
    OR EXISTS(SELECT 1 FROM public.finance_bank_matches WHERE settlement_id=s.id AND undone_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.finance_bank_matches WHERE transaction_id=t.id AND settlement_id IS NULL AND undone_at IS NULL) THEN
    RAISE EXCEPTION 'INVALID_REQUEST: settlement amount or already matched' USING ERRCODE='22023'; END IF;
   v_main:=array_append(v_main,s.id);
   v_sum:=v_sum+CASE WHEN t.type IN ('receivable','commission_in') THEN v_net ELSE -v_net END;
  ELSE
   -- Conta ainda não baixada: baixa pela data e valor da linha, nesta conta bancária.
   PERFORM finance_private.fields(a,ARRAY['transaction_id','expected_version','amount','close','difference_reason']);
   SELECT * INTO t FROM public.financial_transactions WHERE id=(a->>'transaction_id')::uuid;
   IF t.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
   IF t.id=ANY(v_titles) THEN RAISE EXCEPTION 'INVALID_REQUEST: duplicate title' USING ERRCODE='22023'; END IF;
   v_titles:=array_append(v_titles,t.id);
   r:=finance_private.settle_v2(jsonb_strip_nulls(jsonb_build_object('transaction_id',t.id,'expected_version',a->'expected_version',
    'amount',coalesce(a->>'amount',CASE WHEN v_n_title=1 AND jsonb_array_length(p->'allocations')=1 THEN l.amount::text
      ELSE (t.amount-finance_private.paid_amount(t.id))::text END),
    'effective_date',l.transaction_date::text,'bank_account_id',l.bank_account_id,
    'payment_method',coalesce(nullif(btrim(p->>'payment_method'),''),CASE WHEN p->>'payment_method_id' IS NULL THEN 'Conforme extrato' END),
    'payment_method_id',p->'payment_method_id','card_installments',p->'card_installments','fee_amount',p->'fee_amount',
    'close',a->'close','difference_reason',a->'difference_reason')));
   v_created:=true;
   v_sid:=(r->>'settlement_id')::uuid;
   v_main:=array_append(v_main,v_sid);
   SELECT * INTO s FROM public.finance_settlements WHERE id=v_sid;
   v_sum:=v_sum+CASE WHEN t.type IN ('receivable','commission_in') THEN s.amount ELSE -s.amount END;
   IF s.fee_transaction_id IS NOT NULL THEN
    SELECT array_agg(id),coalesce(sum(amount),0) INTO v_use,v_net FROM public.finance_settlements WHERE transaction_id=s.fee_transaction_id AND kind='payment';
    v_fees:=v_fees||coalesce(v_use,'{}'); v_fee_sum:=v_fee_sum+v_net;
   END IF;
  END IF;
 END LOOP;
 -- Extrato bruto (taxa em linha separada) ou líquido (taxa descontada no próprio crédito).
 IF v_sum=v_target THEN v_use:=v_main;
 ELSIF v_fee_sum>0 AND v_sum-v_fee_sum=v_target THEN v_use:=v_main||v_fees;
 ELSE RAISE EXCEPTION 'INVALID_REQUEST: allocation sum mismatch' USING ERRCODE='22023'; END IF;
 FOR s IN SELECT * FROM public.finance_settlements WHERE id=ANY(v_use) ORDER BY created_at,id LOOP
  INSERT INTO public.finance_bank_matches(line_id,transaction_id,settlement_id,amount,created_by)
  VALUES(l.id,s.transaction_id,s.id,finance_private.settlement_net(s),auth.uid()) RETURNING id INTO v_id;
  v_ids:=v_ids||jsonb_build_array(v_id);
  IF NOT s.transaction_id=ANY(v_tx) THEN v_tx:=array_append(v_tx,s.transaction_id); END IF;
 END LOOP;
 UPDATE public.bank_reconciliation_lines SET status='matched',transaction_id=CASE WHEN cardinality(v_tx)=1 THEN v_tx[1] END,finance_version=finance_version+1
 WHERE id=l.id RETURNING * INTO l;
 RETURN jsonb_build_object('line_id',l.id,'version',l.finance_version,'match_ids',v_ids,'matched',true,'settlement_created',v_created,
  'settlement_ids',to_jsonb(v_use),'fee_included',cardinality(v_use)>cardinality(v_main));
END $$;

-- Vários vínculos de uma vez (sugestões exatas): tudo ou nada.
CREATE FUNCTION finance_private.bank_match_batch(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE it jsonb; res jsonb:='[]'; n integer;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['items']);
 IF jsonb_typeof(p->'items')<>'array' THEN RAISE EXCEPTION 'INVALID_REQUEST: items' USING ERRCODE='22023'; END IF;
 n:=jsonb_array_length(p->'items');
 IF n NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'INVALID_REQUEST: 1 to 500 items' USING ERRCODE='22023'; END IF;
 IF (SELECT count(DISTINCT x->>'line_id') FROM jsonb_array_elements(p->'items') x)<>n THEN RAISE EXCEPTION 'INVALID_REQUEST: duplicate line' USING ERRCODE='22023'; END IF;
 FOR it IN SELECT value FROM jsonb_array_elements(p->'items') LOOP
  res:=res||jsonb_build_array(finance_private.bank_match_v2(it));
 END LOOP;
 RETURN jsonb_build_object('items',res,'count',n);
END $$;

-- Desfazer: todos os vínculos ativos da linha (a baixa continua; estorno é na tela de contas).
CREATE FUNCTION finance_private.bank_undo_v2(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x public.finance_bank_matches; l public.bank_reconciliation_lines; n integer;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['match_id','line_id','reason']);
 IF (p->>'match_id' IS NULL)=(p->>'line_id' IS NULL) THEN RAISE EXCEPTION 'INVALID_REQUEST: match or line' USING ERRCODE='22023'; END IF;
 IF p->>'match_id' IS NOT NULL THEN
  SELECT * INTO x FROM public.finance_bank_matches WHERE id=(p->>'match_id')::uuid;
  IF x.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 END IF;
 SELECT * INTO l FROM public.bank_reconciliation_lines WHERE id=coalesce(x.line_id,(p->>'line_id')::uuid) FOR UPDATE;
 IF l.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF length(btrim(coalesce(p->>'reason','')))=0 OR length(p->>'reason')>1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: undo reason' USING ERRCODE='22023'; END IF;
 IF x.id IS NOT NULL AND x.undone_at IS NOT NULL THEN RETURN jsonb_build_object('id',x.id,'line_id',l.id,'already_undone',true,'undone',true); END IF;
 UPDATE public.finance_bank_matches SET undone_at=now(),undone_by=auth.uid(),undo_reason=btrim(p->>'reason') WHERE line_id=l.id AND undone_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RETURN jsonb_build_object('line_id',l.id,'already_undone',true,'undone',true); END IF;
 UPDATE public.bank_reconciliation_lines SET status='unmatched',transaction_id=NULL,finance_version=finance_version+1 WHERE id=l.id RETURNING * INTO l;
 RETURN jsonb_build_object('id',x.id,'line_id',l.id,'version',l.finance_version,'undone',true,'count',n);
END $$;

-- 10. Lançamento criado pela linha: rendimento, tarifa, transferência entre contas ou outro (Pix não previsto).
CREATE FUNCTION finance_private.bank_line_create(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE l public.bank_reconciliation_lines; b public.bank_accounts; tb public.bank_accounts; k text:=p->>'kind'; v_type text; v_account uuid;
 v_label text; v_desc text; v_comp date; v_origin text; tid uuid; tid2 uuid; sid uuid; sid2 uuid; mid uuid; v_month date; v_proj uuid;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['line_id','expected_version','kind','description','account_id','project_id','supplier_id','prospect_id',
  'counterparty_label','target_bank_account_id','competence_date','notes']);
 SELECT * INTO l FROM public.bank_reconciliation_lines WHERE id=(p->>'line_id')::uuid FOR UPDATE;
 IF l.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM l.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT 1 FROM public.finance_bank_matches WHERE line_id=l.id AND undone_at IS NULL) THEN RAISE EXCEPTION 'INVALID_TRANSITION: line already matched' USING ERRCODE='55000'; END IF;
 IF l.amount<=0 THEN RAISE EXCEPTION 'INVALID_REQUEST: zero line' USING ERRCODE='22023'; END IF;
 SELECT * INTO b FROM public.bank_accounts WHERE id=l.bank_account_id;
 IF NOT b.is_active THEN RAISE EXCEPTION 'INVALID_REQUEST: active bank account required' USING ERRCODE='22023'; END IF;
 v_type:=CASE WHEN l.direction='credit' THEN 'receivable' ELSE 'payable' END;
 v_month:=date_trunc('month',l.transaction_date)::date;
 v_comp:=CASE WHEN coalesce(p->>'competence_date','')='' THEN v_month ELSE date_trunc('month',finance_private.iso_date(p->>'competence_date'))::date END;
 IF k='rendimento' THEN
  IF l.direction<>'credit' THEN RAISE EXCEPTION 'INVALID_REQUEST: income must be a credit' USING ERRCODE='22023'; END IF;
  v_account:=(SELECT account_id FROM public.finance_category_accounts WHERE key='rendimento_bancario');
  v_label:=coalesce(nullif(b.bank,''),b.name); v_desc:=coalesce(nullif(btrim(p->>'description'),''),'Rendimento · '||b.name||' · '||to_char(l.transaction_date,'DD/MM/YYYY'));
  v_origin:='bank_income';
 ELSIF k='tarifa' THEN
  IF l.direction<>'debit' THEN RAISE EXCEPTION 'INVALID_REQUEST: fee must be a debit' USING ERRCODE='22023'; END IF;
  v_account:=(SELECT account_id FROM public.finance_category_accounts WHERE key='tarifas_bancarias');
  v_label:=coalesce(nullif(b.bank,''),b.name); v_desc:=coalesce(nullif(btrim(p->>'description'),''),'Tarifa bancária · '||b.name||' · '||coalesce(nullif(l.description,''),to_char(l.transaction_date,'DD/MM/YYYY')));
  v_origin:='bank_fee';
 ELSIF k='transferencia' THEN
  SELECT * INTO tb FROM public.bank_accounts WHERE id=(p->>'target_bank_account_id')::uuid AND is_active;
  IF tb.id IS NULL OR tb.id=b.id THEN RAISE EXCEPTION 'INVALID_REQUEST: other active bank account required' USING ERRCODE='22023'; END IF;
  v_account:=(SELECT id FROM public.chart_of_accounts WHERE code='6.01.001');
  v_label:=tb.name;
  v_desc:=coalesce(nullif(btrim(p->>'description'),''),CASE WHEN l.direction='debit' THEN 'Transferência para '||tb.name ELSE 'Transferência de '||tb.name END);
  v_origin:='bank_transfer';
 ELSIF k='outro' THEN
  IF p->>'account_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.chart_of_accounts WHERE id=(p->>'account_id')::uuid AND is_active) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: active account required' USING ERRCODE='22023'; END IF;
  IF p->>'supplier_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id=(p->>'supplier_id')::uuid) THEN RAISE EXCEPTION 'INVALID_REQUEST: supplier' USING ERRCODE='22023'; END IF;
  IF p->>'prospect_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.prospects WHERE id=(p->>'prospect_id')::uuid) THEN RAISE EXCEPTION 'INVALID_REQUEST: client' USING ERRCODE='22023'; END IF;
  v_label:=nullif(btrim(p->>'counterparty_label'),'');
  IF coalesce(p->>'supplier_id',p->>'prospect_id',v_label) IS NULL THEN RAISE EXCEPTION 'FINANCIAL_DATA_REQUIRED: counterparty required' USING ERRCODE='22023'; END IF;
  v_account:=(p->>'account_id')::uuid;
  v_desc:=coalesce(nullif(btrim(p->>'description'),''),nullif(l.description,''),'Lançamento do extrato');
  v_origin:='bank_line';
 ELSE RAISE EXCEPTION 'INVALID_REQUEST: kind' USING ERRCODE='22023';
 END IF;
 IF p->>'project_id' IS NOT NULL THEN
  IF k IN ('transferencia','rendimento') THEN RAISE EXCEPTION 'INVALID_REQUEST: no project for this kind' USING ERRCODE='22023'; END IF;
  SELECT id INTO v_proj FROM public.finance_projects WHERE id=(p->>'project_id')::uuid;
  IF v_proj IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: project' USING ERRCODE='22023'; END IF;
 END IF;
 IF length(v_desc)>2000 OR length(coalesce(p->>'notes',''))>2000 THEN RAISE EXCEPTION 'INVALID_REQUEST: text too long' USING ERRCODE='22023'; END IF;

 INSERT INTO public.financial_transactions(type,description,amount,due_date,competence_date,project_id,account_id,counterparty_label,supplier_id,prospect_id,
  notes,finance_managed,origin_type,origin_id,source_key,source_snapshot,status,finance_scope,values_confirmed_at,values_confirmed_by,bank_account_id)
 VALUES(v_type,left(v_desc,2000),l.amount,l.transaction_date,v_comp,v_proj,v_account,left(v_label,200),(p->>'supplier_id')::uuid,(p->>'prospect_id')::uuid,
  nullif(btrim(p->>'notes'),''),true,v_origin,l.id::text,'bank_line:'||l.id,
  jsonb_build_object('bank_line_id',l.id,'line_description',l.description,'kind',k),'pending','corporate',now(),auth.uid(),b.id)
 RETURNING id INTO tid;
 sid:=finance_private.auto_settle(tid,l.amount,l.transaction_date,b.id,'Conforme extrato',NULL);
 IF k='transferencia' THEN
  INSERT INTO public.financial_transactions(type,description,amount,due_date,competence_date,account_id,counterparty_label,
   finance_managed,origin_type,origin_id,source_key,source_snapshot,status,finance_scope,values_confirmed_at,values_confirmed_by,bank_account_id)
  VALUES(CASE WHEN v_type='payable' THEN 'receivable' ELSE 'payable' END,
   CASE WHEN l.direction='debit' THEN 'Transferência de '||b.name ELSE 'Transferência para '||b.name END,
   l.amount,l.transaction_date,v_comp,v_account,left(b.name,200),true,'bank_transfer',l.id::text,'bank_transfer_pair:'||l.id,
   jsonb_build_object('bank_line_id',l.id,'pair_transaction_id',tid,'kind','transferencia'),'pending','corporate',now(),auth.uid(),tb.id)
  RETURNING id INTO tid2;
  sid2:=finance_private.auto_settle(tid2,l.amount,l.transaction_date,tb.id,'Conforme extrato',NULL);
  UPDATE public.financial_transactions SET source_snapshot=source_snapshot||jsonb_build_object('pair_transaction_id',tid2) WHERE id=tid;
 END IF;
 INSERT INTO public.finance_bank_matches(line_id,transaction_id,settlement_id,amount,created_by) VALUES(l.id,tid,sid,l.amount,auth.uid()) RETURNING id INTO mid;
 UPDATE public.bank_reconciliation_lines SET status='matched',transaction_id=tid,finance_version=finance_version+1 WHERE id=l.id RETURNING * INTO l;
 -- Recebimento de receita (Pix não previsto) entra na previsão do DAS.
 IF v_type='receivable' AND k='outro' THEN PERFORM finance_private.refresh_das(l.transaction_date); END IF;
 RETURN jsonb_build_object('transaction_id',tid,'settlement_id',sid,'match_id',mid,'line_id',l.id,'line_version',l.finance_version,
  'pair_transaction_id',tid2,'pair_settlement_id',sid2,'kind',k,'account_missing',v_account IS NULL);
END $$;

-- 11. Saldo do banco, fechar e reabrir o mês.
CREATE FUNCTION finance_private.bank_month_command(p jsonb, kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_bank uuid; m date; mo public.finance_bank_months; sm jsonb; v_bal numeric;
BEGIN
 IF kind='balance' THEN PERFORM finance_private.fields(p,ARRAY['bank_account_id','month','expected_version','bank_balance']);
 ELSIF kind='close' THEN PERFORM finance_private.fields(p,ARRAY['bank_account_id','month','expected_version']);
 ELSE PERFORM finance_private.fields(p,ARRAY['bank_account_id','month','expected_version','reason']); END IF;
 v_bank:=(p->>'bank_account_id')::uuid;
 IF v_bank IS NULL OR coalesce(p->>'month','') !~ '^\d{4}-\d{2}(-01)?$' THEN RAISE EXCEPTION 'INVALID_REQUEST: bank account and month' USING ERRCODE='22023'; END IF;
 m:=finance_private.iso_date(left(p->>'month',7)||'-01');
 PERFORM 1 FROM public.bank_accounts WHERE id=v_bank FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 SELECT * INTO mo FROM public.finance_bank_months WHERE bank_account_id=v_bank AND month=m FOR UPDATE;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM coalesce(mo.finance_version,0) THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF kind='balance' THEN
  IF mo.closed_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION: bank month closed' USING ERRCODE='55000'; END IF;
  IF jsonb_typeof(p->'bank_balance') NOT IN ('string','null') OR NOT (p ? 'bank_balance') THEN RAISE EXCEPTION 'INVALID_REQUEST: bank balance' USING ERRCODE='22023'; END IF;
  v_bal:=finance_private.signed_money(p->>'bank_balance');
  INSERT INTO public.finance_bank_months(bank_account_id,month,bank_balance,balance_source,balance_set_at,balance_set_by)
  VALUES(v_bank,m,v_bal,CASE WHEN v_bal IS NOT NULL THEN 'manual' END,now(),auth.uid())
  ON CONFLICT (bank_account_id,month) DO UPDATE SET bank_balance=EXCLUDED.bank_balance,balance_source=EXCLUDED.balance_source,balance_batch_id=NULL,
   balance_set_at=now(),balance_set_by=auth.uid(),finance_version=finance_bank_months.finance_version+1;
  INSERT INTO public.finance_bank_month_events(bank_account_id,month,event,reason,snapshot,created_by)
  VALUES(v_bank,m,'balance',CASE WHEN v_bal IS NULL THEN 'Saldo do banco apagado' ELSE 'Saldo do banco digitado' END,
   jsonb_build_object('bank_balance',v_bal::text,'source','manual','previous',mo.bank_balance::text),auth.uid());
 ELSIF kind='close' THEN
  IF mo.closed_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION: already closed' USING ERRCODE='55000'; END IF;
  sm:=finance_private.bank_month_summary(v_bank,m);
  IF sm->>'situation'='antes_abertura' THEN RAISE EXCEPTION 'INVALID_TRANSITION: month before opening balance' USING ERRCODE='55000'; END IF;
  IF sm->>'bank_balance' IS NULL THEN RAISE EXCEPTION 'FINANCIAL_DATA_REQUIRED: bank balance required' USING ERRCODE='22023'; END IF;
  IF (sm->>'difference')::numeric<>0 THEN RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: difference must be zero' USING ERRCODE='55000'; END IF;
  UPDATE public.finance_bank_months SET closed_at=now(),closed_by=auth.uid(),close_snapshot=sm,finance_version=finance_version+1
  WHERE bank_account_id=v_bank AND month=m;
  INSERT INTO public.finance_bank_month_events(bank_account_id,month,event,snapshot,created_by) VALUES(v_bank,m,'close',sm,auth.uid());
 ELSE
  -- Reabrir: só sócio (administrador sem módulos restritos), com motivo (§5.11).
  IF NOT public.is_full_admin(auth.uid()) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN: partners only' USING ERRCODE='42501'; END IF;
  IF mo.closed_at IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION: month not closed' USING ERRCODE='55000'; END IF;
  IF length(btrim(coalesce(p->>'reason','')))=0 OR length(p->>'reason')>1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: reopen reason' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_bank_months SET closed_at=NULL,closed_by=NULL,close_snapshot=NULL,finance_version=finance_version+1 WHERE bank_account_id=v_bank AND month=m;
  INSERT INTO public.finance_bank_month_events(bank_account_id,month,event,reason,snapshot,created_by)
  VALUES(v_bank,m,'reopen',btrim(p->>'reason'),mo.close_snapshot,auth.uid());
 END IF;
 RETURN finance_private.bank_month_summary(v_bank,m);
END $$;

-- 12. Roteadores.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''bank.preview'' THEN v_result:=finance_private.bank_import(p_payload,false);' IN def)=0
  OR position('WHEN ''bank.confirm'' THEN v_result:=finance_private.bank_import(p_payload,true);' IN def)=0
  OR position('WHEN ''bank.match'' THEN v_result:=finance_private.bank_match(p_payload,false);' IN def)=0
  OR position('WHEN ''bank.undo'' THEN v_result:=finance_private.bank_match(p_payload,true);' IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em finance_command_v1'; END IF;
 def:=replace(def,'WHEN ''bank.preview'' THEN v_result:=finance_private.bank_import(p_payload,false);',
  'WHEN ''bank.preview'' THEN v_result:=finance_private.bank_preview_v2(p_payload);');
 def:=replace(def,'WHEN ''bank.confirm'' THEN v_result:=finance_private.bank_import(p_payload,true);',
  'WHEN ''bank.confirm'' THEN v_result:=finance_private.bank_confirm_v2(p_payload);');
 def:=replace(def,'WHEN ''bank.match'' THEN v_result:=finance_private.bank_match(p_payload,false);',
  E'WHEN ''bank.match'' THEN v_result:=finance_private.bank_match_v2(p_payload);\n'||
  E'   WHEN ''bank.match_batch'' THEN v_result:=finance_private.bank_match_batch(p_payload);\n'||
  E'   WHEN ''bank.line.create'' THEN v_result:=finance_private.bank_line_create(p_payload);\n'||
  E'   WHEN ''bank.month.balance'' THEN v_result:=finance_private.bank_month_command(p_payload,''balance'');\n'||
  E'   WHEN ''bank.month.close'' THEN v_result:=finance_private.bank_month_command(p_payload,''close'');\n'||
  E'   WHEN ''bank.month.reopen'' THEN v_result:=finance_private.bank_month_command(p_payload,''reopen'');');
 def:=replace(def,'WHEN ''bank.undo'' THEN v_result:=finance_private.bank_match(p_payload,true);',
  'WHEN ''bank.undo'' THEN v_result:=finance_private.bank_undo_v2(p_payload);');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''chart.accounts''' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em finance_query_v1'; END IF;
 def:=replace(def,'WHEN ''chart.accounts''',
  E'WHEN ''bank.months'' THEN v_result:=finance_private.bank_months(p_payload);\n'||
  E'  WHEN ''bank.statement'' THEN v_result:=finance_private.bank_statement(p_payload);\n'||
  E'  WHEN ''bank.suggestions'' THEN v_result:=finance_private.bank_suggestions(p_payload);\n'||
  E'  WHEN ''chart.accounts''');
 EXECUTE def;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA finance_private FROM PUBLIC,anon,authenticated;
COMMIT;
