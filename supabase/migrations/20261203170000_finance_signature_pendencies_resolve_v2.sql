-- Etapa 3.2 (decisão #13): ao confirmar de novo o resumo da assinatura com a data que faltava,
-- a pendência automática "Vencimento a definir" daquela parcela fecha sozinha (a conta passou a existir),
-- e as pendências automáticas sem conta ligada passam a apontar para a conta criada.
DO $$
DECLARE def text;
 a_ret text:=' RETURN n;'||chr(10)||'END';
BEGIN
 def:=pg_get_functiondef('finance_private.plan_pendencies(uuid,uuid)'::regprocedure);
 IF (length(def)-length(replace(def,a_ret,'')))/length(a_ret)<>1 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em plan_pendencies';
 END IF;
 def:=replace(def,a_ret,
  ' UPDATE public.finance_pendencies d SET situation=''resolvido'',resolved_at=now(),resolved_by=auth.uid(),'||chr(10)||
  '   transaction_id=t.id'||chr(10)||
  '  FROM public.financial_transactions t'||chr(10)||
  '  WHERE d.automatic AND d.code=''DUE_DATE_REQUIRED'' AND d.situation=''pendente'' AND d.proposal_id=plan.proposal_id'||chr(10)||
  '   AND t.proposal_id=plan.proposal_id AND t.finance_managed'||chr(10)||
  '   AND t.source_key=''finance_v1:''||substr(d.source_key,length(''plan:''||plan.proposal_id||'':DUE_DATE_REQUIRED:'')+1);'||chr(10)||
  ' UPDATE public.finance_pendencies d SET transaction_id=(SELECT t.id FROM public.financial_transactions t'||chr(10)||
  '   WHERE t.proposal_id=plan.proposal_id AND t.source_key LIKE ''finance_v1:''||d.origin_key||'':%'' ORDER BY t.installment_number LIMIT 1)'||chr(10)||
  '  WHERE d.automatic AND d.transaction_id IS NULL AND d.code<>''DUE_DATE_REQUIRED'' AND d.proposal_id=plan.proposal_id AND d.origin_key IS NOT NULL'||chr(10)||
  '   AND EXISTS(SELECT 1 FROM public.financial_transactions t WHERE t.proposal_id=plan.proposal_id AND t.source_key LIKE ''finance_v1:''||d.origin_key||'':%'');'||chr(10)||
  a_ret);
 EXECUTE def;
END $$;
