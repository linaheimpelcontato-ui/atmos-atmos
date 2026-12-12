-- Decisão #32: ligar o fornecedor a uma conta a pagar já criada (pendência "Fornecedor a verificar").
-- Leva junto as outras parcelas abertas do mesmo item sem fornecedor e fecha a pendência do item.
BEGIN;

CREATE FUNCTION finance_private.title_supplier(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t public.financial_transactions; s public.suppliers; origin text; n int; closed int;
BEGIN
 PERFORM finance_private.fields(p, ARRAY['transaction_id','expected_version','supplier_id']);
 SELECT * INTO t FROM public.financial_transactions WHERE id=(p->>'transaction_id')::uuid FOR UPDATE;
 IF t.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF NOT t.finance_managed THEN RAISE EXCEPTION 'LEGACY_REVIEW_REQUIRED' USING ERRCODE='55000'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM t.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF t.type <> 'payable' THEN RAISE EXCEPTION 'INVALID_REQUEST: supplier only on payables' USING ERRCODE='22023'; END IF;
 IF t.status IN ('cancelled','canceled') THEN RAISE EXCEPTION 'INVALID_TRANSITION: cancelled title' USING ERRCODE='55000'; END IF;
 SELECT * INTO s FROM public.suppliers WHERE id=(p->>'supplier_id')::uuid;
 IF s.id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: supplier_id' USING ERRCODE='22023'; END IF;

 UPDATE public.financial_transactions SET supplier_id=s.id, counterparty_label=s.name WHERE id=t.id;
 n:=1;
 origin:=substring(t.source_key FROM '^finance_v1:(.+):[^:]+$');
 IF origin IS NOT NULL THEN
  UPDATE public.financial_transactions x SET supplier_id=s.id, counterparty_label=s.name
   WHERE x.id<>t.id AND x.proposal_id IS NOT DISTINCT FROM t.proposal_id AND x.finance_managed AND x.supplier_id IS NULL
     AND x.type='payable' AND x.status NOT IN ('cancelled','canceled') AND x.source_key LIKE 'finance_v1:'||origin||':%';
  GET DIAGNOSTICS closed = ROW_COUNT; n:=n+closed;
 END IF;
 UPDATE public.finance_pendencies d SET situation='resolvido', resolved_at=now(), resolved_by=auth.uid()
  WHERE d.automatic AND d.code='SUPPLIER_REQUIRED' AND d.situation='pendente'
    AND (d.transaction_id=t.id OR (origin IS NOT NULL AND d.origin_key=origin AND d.proposal_id IS NOT DISTINCT FROM t.proposal_id));
 GET DIAGNOSTICS closed = ROW_COUNT;
 RETURN jsonb_build_object('transaction_id', t.id, 'supplier_id', s.id, 'supplier_name', s.name, 'titles_updated', n, 'pendencies_resolved', closed);
END $$;
REVOKE ALL ON FUNCTION finance_private.title_supplier(jsonb) FROM PUBLIC;

DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''team.role.save'' THEN' IN def)=0 THEN RAISE EXCEPTION '#32: command anchor'; END IF;
 def:=replace(def,'WHEN ''team.role.save'' THEN','WHEN ''transaction.supplier'' THEN v_result:=finance_private.title_supplier(p_payload);
   WHEN ''team.role.save'' THEN');
 EXECUTE def;
END $$;

COMMIT;
