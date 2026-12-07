-- Correção achada no ensaio da ida para produção (decisão #21): duas migrations da v2 usavam
-- NOT (status IN ('approved','accepted') OR contract_status = 'signed') para achar propostas não travadas.
-- Com contract_status vazio (NULL, o caso de todo rascunho), a expressão dá NULL e a proposta ficava de fora:
--   * 20261203130000: os custos operacionais não viravam "Itens gerais da viagem";
--   * 20261203150000: o veículo "4x4Atmos" não virava "4x4Guia".
-- Aqui as duas são refeitas com o vazio tratado como "não assinado". Idempotente: o que já foi movido/convertido não muda.

WITH moved AS (
 SELECT c.*, row_number() OVER (PARTITION BY c.proposal_id ORDER BY c.created_at, c.id) - 1
   + coalesce((SELECT max(item_index)+1 FROM public.proposal_day_items x WHERE x.proposal_id=c.proposal_id AND x.day_number=0),0) idx
 FROM public.proposal_costs c JOIN public.proposals p ON p.id=c.proposal_id
 WHERE NOT (coalesce(p.status,'') IN ('approved','accepted') OR coalesce(p.contract_status,'')='signed')
  AND NOT EXISTS (SELECT 1 FROM public.financial_transactions t WHERE t.origin_type='operating_cost' AND t.origin_id=c.id::text)
), ins AS (
 INSERT INTO public.proposal_day_items(proposal_id, day_number, day_label, category, item_name, item_index, value, quantity, cost_price, commission_percent, supplier_id, account_id, show_to_client)
 SELECT proposal_id, 0, 'Itens gerais', 'Itens gerais', coalesce(nullif(description,''),'Custo operacional'), idx, 0, 1, amount, 0, supplier_id, account_id, false FROM moved
 RETURNING 1
)
DELETE FROM public.proposal_costs c USING moved m WHERE c.id=m.id;

UPDATE public.proposal_day_items i SET vehicle_type='4x4Guia'
FROM public.proposals p
WHERE p.id=i.proposal_id AND i.vehicle_type='4x4Atmos'
  AND NOT (coalesce(p.status,'') IN ('approved','accepted') OR coalesce(p.contract_status,'')='signed');
