-- Decisão #64 (achados do teste de ponta a ponta, #63): contrato assinado deixa de contar como negociação.
--  1. Painel de gestão: "Receita no forno" não soma proposta com contrato assinado (ela já virou projeto).
--  2. Página da proposta: a leitura pública informa que o contrato foi assinado, para tirar "Aprovar Proposta".
BEGIN;
DO $$
DECLARE def text; fn regprocedure;
  old text := $o$status IN ('sent','negotiating') AND (v_seg$o$;
BEGIN
  SELECT p.oid::regprocedure INTO fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'finance_private' AND p.proname = 'management_panel';
  def := pg_get_functiondef(fn);
  IF position('contract_status IS DISTINCT FROM' IN def) > 0 THEN RETURN; END IF;
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'management_panel: trecho da receita no forno não encontrado'; END IF;
  EXECUTE replace(def, old, $n$status IN ('sent','negotiating') AND contract_status IS DISTINCT FROM 'signed' AND (v_seg$n$);
END $$;

DO $$
DECLARE def text; old text := $o$'segment', (SELECT segment FROM public.proposals WHERE id = pid),$o$;
BEGIN
  def := pg_get_functiondef('public.get_public_proposal_extras(text)'::regprocedure);
  IF position('contract_signed' IN def) > 0 THEN RETURN; END IF;
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'get_public_proposal_extras: trecho do segmento não encontrado'; END IF;
  EXECUTE replace(def, old, old || $n$
    'contract_signed', (SELECT contract_status = 'signed' FROM public.proposals WHERE id = pid) IS TRUE,$n$);
END $$;
COMMIT;
