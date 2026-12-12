-- Decisão #43 (prioridade 4, parte C): o portal do guia mostra os roteiros vendidos em que ele trabalha,
-- inclusive quando foi escalado num dia da proposta (linha "Guia ATMOS"), sempre sem valores.
BEGIN;
CREATE OR REPLACE FUNCTION public.get_guide_portal_proposals(p_preview_guide_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_id uuid;
BEGIN
  v_id := (public.get_guide_portal_context(p_preview_guide_id)->>'guide_id')::uuid;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Conta sem vínculo de guia; administradores devem selecionar uma prévia' USING ERRCODE='42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
    'id',p.id,'code',p.code,'status',p.status,'start_date',p.start_date,'end_date',p.end_date,'num_people',p.num_people,
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object('day_number',i.day_number,'category',i.category,
      'item_name',i.item_name,'start_time',i.start_time,'end_time',i.end_time) ORDER BY i.day_number,i.item_index,i.id)
      FROM public.proposal_day_items i WHERE i.proposal_id=p.id AND i.day_number > 0), '[]'::jsonb)
    ) ORDER BY p.start_date NULLS LAST,p.id)
    FROM public.proposals p
    WHERE (p.guide_id=v_id OR EXISTS (SELECT 1 FROM public.proposal_day_items g WHERE g.proposal_id=p.id AND g.category='Guia ATMOS' AND g.catalog_item_id=v_id))
      AND (NOT public.has_role(auth.uid(),'admin') OR public.admin_can_access_proposal(p.id,false))
      AND (p.contract_status='signed' OR p.status IN ('approved','accepted'))), '[]'::jsonb);
END $function$;
COMMIT;
