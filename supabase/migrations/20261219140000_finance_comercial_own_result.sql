-- Comercial vê o resultado dos projetos em que é o vendedor (decisão #18, §5.11), mesmo sem o
-- módulo do segmento da proposta (achado na verificação geral, decisão #65: a lista "Meus
-- projetos" mostrava o projeto B2C e o resultado voltava 403 para um vendedor só com o B2B).
-- A entrada do finance_query_v1 já recusa projeto de outro vendedor para o Comercial.
BEGIN;
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('finance_private.project_result(jsonb)'::regprocedure);
 IF position('finance_private.project_is_mine(x.id)' IN def)>0 THEN RETURN; END IF;
 IF position(' IF x.proposal_id IS NOT NULL AND NOT public.admin_can_access_proposal(x.proposal_id,false) THEN' IN def)=0 THEN
  RAISE EXCEPTION 'comercial_own_result: anchor not found in project_result'; END IF;
 def:=replace(def,' IF x.proposal_id IS NOT NULL AND NOT public.admin_can_access_proposal(x.proposal_id,false) THEN',
  ' IF x.proposal_id IS NOT NULL AND NOT (public.finance_role()=''comercial'' AND finance_private.project_is_mine(x.id))
    AND NOT public.admin_can_access_proposal(x.proposal_id,false) THEN');
 EXECUTE def;
END $$;
COMMIT;
