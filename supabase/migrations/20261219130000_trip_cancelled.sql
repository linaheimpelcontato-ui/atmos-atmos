-- Viagem cancelada (decisão #65, achado da verificação geral): o cancelamento total do projeto só mexia no financeiro.
-- A proposta continuava "contrato assinado", então a viagem seguia no calendário, no portal do guia, em "Minhas viagens",
-- nos lembretes automáticos e no card. Agora o contrato fica "cancelled", a proposta é recolhida e rejeitada, e o card
-- vai para "Perdido" com o motivo (se o cliente não tiver outra viagem confirmada).
BEGIN;

-- 1. Gravação feita pelo próprio sistema: o perfil Financeiro cancela projeto e recebe parcela, mas não edita
--    propostas nem cards. A marca só é ligada dentro das funções internas abaixo, e só até o fim da gravação.
DO $$ DECLARE def text; new_def text; BEGIN
  def := pg_get_functiondef('public.enforce_admin_module_write()'::regprocedure);
  IF def NOT LIKE '%atmos.system_write%' THEN
  new_def := replace(def, E'BEGIN\n IF current_setting(''role'',true)=''authenticated''',
    E'BEGIN\n IF TG_TABLE_NAME IN (''proposals'',''prospects'',''prospect_interactions'') AND current_setting(''atmos.system_write'',true)=''on'' THEN\n  IF TG_OP=''DELETE'' THEN RETURN OLD; ELSE RETURN NEW; END IF;\n END IF;\n IF current_setting(''role'',true)=''authenticated''');
  IF new_def = def THEN RAISE EXCEPTION 'enforce_admin_module_write mudou: revisar esta migration'; END IF;
  EXECUTE new_def;
  END IF;

  def := pg_get_functiondef('public.pipeline_move(uuid,text,text,boolean)'::regprocedure);
  IF def NOT LIKE '%atmos.system_write%' THEN
  new_def := replace(def, '  UPDATE public.prospects SET stage_id = tgt.id', E'  PERFORM set_config(''atmos.system_write'', ''on'', true);\n  UPDATE public.prospects SET stage_id = tgt.id');
  new_def := replace(new_def, E'  RETURN true;\nEND', E'  PERFORM set_config(''atmos.system_write'', '''', true);\n  RETURN true;\nEND');
  IF new_def NOT LIKE '%''on'', true)%' OR new_def NOT LIKE '%'''', true)%' THEN RAISE EXCEPTION 'pipeline_move mudou: revisar esta migration'; END IF;
  EXECUTE new_def;
  END IF;
END $$;

-- 2. A data da assinatura fica no histórico do contrato cancelado.
CREATE OR REPLACE FUNCTION finance_private.contract_signed_on() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
 IF NEW.contract_status='signed' AND NEW.contract_signed_on IS NULL
  AND (TG_OP='INSERT' OR OLD.contract_status IS DISTINCT FROM 'signed') THEN
  NEW.contract_signed_on:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 ELSIF coalesce(NEW.contract_status,'') NOT IN ('signed','cancelled') THEN
  NEW.contract_signed_on:=NULL;
 END IF;
 RETURN NEW;
END $$;

-- 3. Efeitos do cancelamento total fora do financeiro.
CREATE OR REPLACE FUNCTION finance_private.trip_cancelled(p_project uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE pr record; v_reason text;
BEGIN
  SELECT p.id, p.prospect_id, c.segment INTO pr
    FROM public.finance_projects fp JOIN public.proposals p ON p.id = fp.proposal_id
    LEFT JOIN public.prospects c ON c.id = p.prospect_id
   WHERE fp.id = p_project AND fp.status = 'cancelled' AND p.contract_status = 'signed';
  IF NOT FOUND THEN RETURN; END IF;
  SELECT reason INTO v_reason FROM public.finance_project_cancellations WHERE project_id = p_project AND total ORDER BY created_at DESC LIMIT 1;
  PERFORM set_config('atmos.system_write', 'on', true);
  UPDATE public.proposals SET contract_status = 'cancelled', status = 'rejected', published_at = NULL WHERE id = pr.id;
  PERFORM set_config('atmos.system_write', '', true);
  IF pr.prospect_id IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.proposals WHERE prospect_id = pr.prospect_id AND contract_status = 'signed') THEN
    PERFORM public.pipeline_recompute_safe(pr.prospect_id);
    RETURN;
  END IF;
  PERFORM public.pipeline_move(pr.prospect_id, pr.segment || '_perdido', 'viagem cancelada', false);
  PERFORM set_config('atmos.system_write', 'on', true);
  UPDATE public.prospects SET lost_reason = left('Viagem cancelada' || coalesce(': ' || v_reason, ''), 500)
   WHERE id = pr.prospect_id AND stage_id IN (SELECT id FROM public.pipeline_stages WHERE key LIKE '%perdido');
  PERFORM set_config('atmos.system_write', '', true);
END $$;
REVOKE ALL ON FUNCTION finance_private.trip_cancelled(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION finance_private.on_project_cancelled() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN PERFORM finance_private.trip_cancelled(NEW.id); RETURN NULL; END $$;
REVOKE ALL ON FUNCTION finance_private.on_project_cancelled() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS on_project_cancelled ON public.finance_projects;
CREATE TRIGGER on_project_cancelled AFTER UPDATE OF status ON public.finance_projects
  FOR EACH ROW WHEN (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled')
  EXECUTE FUNCTION finance_private.on_project_cancelled();

-- Projetos já cancelados antes desta correção.
SELECT finance_private.trip_cancelled(id) FROM public.finance_projects WHERE status = 'cancelled' AND proposal_id IS NOT NULL;

-- 4. Resumo do cancelamento: marca as contas automáticas (taxa da maquininha, reembolso à sócia), que não são sinal de fornecedor.
DO $$ DECLARE def text; new_def text; BEGIN
  def := pg_get_functiondef('finance_private.project_cancel_draft(jsonb)'::regprocedure);
  IF def LIKE '%''automatic''%' THEN RETURN; END IF;
  new_def := replace(def, '''version'',t.finance_version,''supplier_id'',t.supplier_id,',
    '''version'',t.finance_version,''supplier_id'',t.supplier_id,''automatic'',EXISTS(SELECT 1 FROM public.finance_settlements s WHERE s.fee_transaction_id=t.id OR s.refund_transaction_id=t.id),');
  IF new_def = def THEN RAISE EXCEPTION 'project_cancel_draft mudou: revisar esta migration'; END IF;
  EXECUTE new_def;
END $$;
COMMIT;
