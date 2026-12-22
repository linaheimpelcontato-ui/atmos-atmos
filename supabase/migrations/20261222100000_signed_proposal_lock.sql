-- Decisão #66 (1): depois do contrato assinado, os dados aprovados não mudam (ERP; planilha, "Assinatura e aprovação").
BEGIN;

CREATE OR REPLACE FUNCTION finance_private.signed_proposal_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  -- O que continua livre: andamento, operação e apresentação. Todo o resto é conteúdo aprovado.
  v_free text[] := ARRAY['status','contract_status','payment_status','guide_id','published_at','show_price_breakdown','contract_url',
    'clicksign_document_key','clicksign_request_signature_key','contract_signed_on','finance_version','updated_at'];
BEGIN
  IF coalesce(current_setting('atmos.system_write', true), '') = 'on' THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF coalesce(OLD.contract_status, '') NOT IN ('signed', 'cancelled') THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'INVALID_REQUEST: proposta com contrato assinado não pode ser apagada' USING ERRCODE = '22023';
  END IF;
  IF (to_jsonb(NEW) - v_free) IS DISTINCT FROM (to_jsonb(OLD) - v_free) THEN
    RAISE EXCEPTION 'INVALID_REQUEST: contrato assinado, o conteúdo da proposta não muda mais' USING ERRCODE = '22023';
  END IF;
  -- "Assinado" marcado por engano pode voltar enquanto nada foi lançado no financeiro.
  IF NEW.contract_status IS DISTINCT FROM OLD.contract_status AND (OLD.contract_status = 'cancelled'
     OR EXISTS (SELECT 1 FROM public.finance_projects WHERE proposal_id = OLD.id)) THEN
    RAISE EXCEPTION 'INVALID_REQUEST: contrato já lançado no financeiro, use Cancelar projeto' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER signed_proposal_lock BEFORE UPDATE OR DELETE ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION finance_private.signed_proposal_lock();

CREATE OR REPLACE FUNCTION finance_private.signed_proposal_child_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF coalesce(current_setting('atmos.system_write', true), '') <> 'on' AND EXISTS (
    SELECT 1 FROM public.proposals WHERE contract_status IN ('signed', 'cancelled')
      AND id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.proposal_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.proposal_id END)) THEN
    RAISE EXCEPTION 'INVALID_REQUEST: contrato assinado, o conteúdo da proposta não muda mais' USING ERRCODE = '22023';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION finance_private.signed_proposal_lock(), finance_private.signed_proposal_child_lock() FROM PUBLIC, anon, authenticated;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['proposal_day_items','proposal_days','proposal_costs','proposal_accommodations',
    'proposal_itinerary_lines','proposal_itinerary_days','proposal_texts','proposal_included_cards'] LOOP
    EXECUTE format('CREATE TRIGGER signed_proposal_child_lock BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION finance_private.signed_proposal_child_lock()', t);
  END LOOP;
END $$;

COMMIT;
