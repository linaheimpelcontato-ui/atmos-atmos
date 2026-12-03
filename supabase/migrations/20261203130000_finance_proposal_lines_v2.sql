-- Etapa 2.2 (decisão #10): orçamento da proposta em linhas (§5.14 itens 2.1, 3.1, 4.1, 5).
-- 1. Item ganha "Mostrar ao cliente", conta do plano e validação de custo (quem/quando) gravada no próprio item.
-- 2. Validação perde-se sozinha quando muda custo, produto, variação ou fornecedor (garantido aqui, não na tela).
-- 3. "Itens gerais da viagem" = itens com dia 0; custos operacionais de propostas não travadas viram itens gerais.
-- 4. Produtos EXT-004..007 da planilha entram sem preço/custo ("A verificar"), inativos.
-- 5. Proposta visual não lista itens com "Mostrar ao cliente = Não".
BEGIN;

ALTER TABLE public.proposal_day_items
  ADD COLUMN IF NOT EXISTS show_to_client boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES public.chart_of_accounts(id),
  ADD COLUMN IF NOT EXISTS cost_validated_at timestamptz,
  ADD COLUMN IF NOT EXISTS cost_validated_by uuid;
COMMENT ON COLUMN public.proposal_day_items.show_to_client IS 'Mostrar ao cliente (§5.14 2.1/4.1): Não = entra no preço, mas não aparece listado na proposta visual.';
COMMENT ON COLUMN public.proposal_day_items.account_id IS 'Conta do plano do item (padrão vem da categoria do catálogo; troca possível).';
COMMENT ON COLUMN public.proposal_day_items.cost_validated_at IS 'Custo validado (§5.14 item 5). Limpo pelo servidor se custo, produto, variação ou fornecedor mudar.';

-- Conferências antigas (proposal_cost_checks) migram para a linha.
UPDATE public.proposal_day_items i SET cost_validated_at=c.updated_at
FROM (SELECT DISTINCT ON (i2.id) i2.id item_id, coalesce(c.updated_at,c.created_at,now()) updated_at
      FROM public.proposal_cost_checks c
      JOIN public.proposal_day_items i2 ON i2.proposal_id=c.proposal_id
       AND (i2.id=c.item_id OR (c.item_id IS NULL AND i2.day_number=c.day_number AND i2.item_index=c.item_index))
      WHERE c.is_verified AND c.day_number>=0
      ORDER BY i2.id, c.updated_at DESC NULLS LAST) c
WHERE i.id=c.item_id AND i.cost_validated_at IS NULL;

-- Validação do item na gravação: 'new' valida agora; null limpa; omitido/'keep' mantém se nada da identidade mudou.
CREATE OR REPLACE FUNCTION finance_private.item_cost_validation(old public.proposal_day_items, new public.proposal_day_items, req jsonb,
  OUT validated_at timestamptz, OUT validated_by uuid)
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public' AS $$
BEGIN
 IF req ? 'cost_validation' AND req->>'cost_validation' IS NULL THEN RETURN; END IF;
 IF req->>'cost_validation'='new' THEN validated_at:=now(); validated_by:=auth.uid(); RETURN; END IF;
 IF old.id IS NOT NULL AND old.cost_validated_at IS NOT NULL
  AND ROW(old.cost_price,old.catalog_item_id,old.variation_id,old.supplier_id) IS NOT DISTINCT FROM ROW(new.cost_price,new.catalog_item_id,new.variation_id,new.supplier_id) THEN
  validated_at:=old.cost_validated_at; validated_by:=old.cost_validated_by;
 END IF;
END $$;
REVOKE ALL ON FUNCTION finance_private.item_cost_validation(public.proposal_day_items,public.proposal_day_items,jsonb) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE def text;
 a_loop constant text:='WHERE proposal_id=p_id AND is_verified AND day_number >= 0 LOOP';
 a_cols constant text:='commission_percent, supplier_id, start_time, end_time)';
 a_vals constant text:='x.supplier_id, x.start_time, x.end_time';
 a_from constant text:='FROM jsonb_populate_record(v_item, v_row) x';
 a_set constant text:='end_time = EXCLUDED.end_time;';
 a_white constant text:='''supplier_id'',''start_time'',''end_time'']);';
 a_check constant text:='PERFORM finance_private.unit_money(v_row->>''value'');PERFORM finance_private.unit_money(v_row->>''cost_price'');';
 a_origin constant text:='''service_cost'',''origin_id'',i.id,';
 a_public constant text:='FROM public.proposal_day_items i WHERE i.proposal_id = v_proposal.id';
 n int;
BEGIN
 -- Gravação pela finance-api (apply_bundle_v1).
 def:=pg_get_functiondef('finance_private.apply_bundle_v1(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
 FOREACH n IN ARRAY ARRAY[
  (length(def)-length(replace(def,a_loop,'')))/length(a_loop),
  (length(def)-length(replace(def,a_cols,'')))/length(a_cols),
  (length(def)-length(replace(def,a_vals,'')))/length(a_vals),
  (length(def)-length(replace(def,a_from,'')))/length(a_from),
  (length(def)-length(replace(def,a_set,'')))/length(a_set)] LOOP
  IF n<>1 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em apply_bundle_v1'; END IF;
 END LOOP;
 -- A trava antiga por proposal_cost_checks sai: a validação agora vive no item e cai sozinha (decisão #10).
 def:=replace(def,a_loop,'WHERE proposal_id=p_id AND is_verified AND day_number >= 0 AND false /* decisão #10: validação no item */ LOOP');
 def:=replace(def,a_cols,'commission_percent, supplier_id, start_time, end_time, show_to_client, account_id, cost_validated_at, cost_validated_by)');
 def:=replace(def,a_vals,'x.supplier_id, x.start_time, x.end_time, coalesce(x.show_to_client,true), x.account_id, cv.validated_at, cv.validated_by');
 def:=replace(def,a_from,'FROM jsonb_populate_record(v_item, v_row - ''cost_validated_at'' - ''cost_validated_by'') x CROSS JOIN LATERAL finance_private.item_cost_validation(v_item, x, v_row) cv');
 def:=replace(def,a_set,'end_time = EXCLUDED.end_time, show_to_client = EXCLUDED.show_to_client, account_id = EXCLUDED.account_id, cost_validated_at = EXCLUDED.cost_validated_at, cost_validated_by = EXCLUDED.cost_validated_by;');
 EXECUTE def;

 -- Lista de campos aceitos no proposal.save.
 def:=pg_get_functiondef('finance_private.save_proposal(jsonb)'::regprocedure);
 IF position(a_white IN def)=0 OR position(a_check IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em save_proposal'; END IF;
 def:=replace(def,a_white,'''supplier_id'',''start_time'',''end_time'',''show_to_client'',''account_id'',''cost_validation'']);');
 def:=replace(def,a_check,a_check||E'\n  IF v_row ? ''show_to_client'' AND jsonb_typeof(v_row->''show_to_client'') IS DISTINCT FROM ''boolean'' OR v_row ? ''account_id'' AND v_row->>''account_id'' IS NOT NULL AND v_row->>''account_id'' !~ ''^[0-9a-fA-F-]{36}$'' OR v_row ? ''cost_validation'' AND v_row->>''cost_validation'' IS NOT NULL AND v_row->>''cost_validation'' NOT IN (''new'',''keep'') THEN RAISE EXCEPTION ''INVALID_REQUEST: item show_to_client/account_id/cost_validation'' USING ERRCODE=''22023'';END IF;');
 EXECUTE def;

 -- Origens da proposta levam a conta do item.
 def:=pg_get_functiondef('finance_private.origins(uuid)'::regprocedure);
 IF position(a_origin IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em origins'; END IF;
 def:=replace(def,a_origin,a_origin||'''account_id'',i.account_id,');
 EXECUTE def;

 -- Proposta visual: só o que é para mostrar ao cliente.
 def:=pg_get_functiondef('public.get_public_proposal(text)'::regprocedure);
 IF position(a_public IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em get_public_proposal'; END IF;
 def:=replace(def,a_public,a_public||' AND i.show_to_client');
 EXECUTE def;
END $$;

-- Custos operacionais → "Itens gerais da viagem" (dia 0, venda 0: o resultado não muda).
-- Só em proposta não travada e sem lançamento financeiro ligado ao custo; as travadas mantêm o bloco antigo.
WITH moved AS (
 SELECT c.*, row_number() OVER (PARTITION BY c.proposal_id ORDER BY c.created_at, c.id) - 1
   + coalesce((SELECT max(item_index)+1 FROM public.proposal_day_items x WHERE x.proposal_id=c.proposal_id AND x.day_number=0),0) idx
 FROM public.proposal_costs c JOIN public.proposals p ON p.id=c.proposal_id
 WHERE NOT (p.status IN ('approved','accepted') OR p.contract_status='signed')
  AND NOT EXISTS (SELECT 1 FROM public.financial_transactions t WHERE t.origin_type='operating_cost' AND t.origin_id=c.id::text)
), ins AS (
 INSERT INTO public.proposal_day_items(proposal_id, day_number, day_label, category, item_name, item_index, value, quantity, cost_price, commission_percent, supplier_id, account_id, show_to_client)
 SELECT proposal_id, 0, 'Itens gerais', 'Itens gerais', coalesce(nullif(description,''),'Custo operacional'), idx, 0, 1, amount, 0, supplier_id, account_id, false FROM moved
 RETURNING 1
)
DELETE FROM public.proposal_costs c USING moved m WHERE c.id=m.id;

-- Produtos da planilha para os itens gerais (§5.14 4.1). Preço e custo "A verificar".
INSERT INTO public.products(name, type, category, description, unit_price, cost_price, is_active, source_type, source_id, variables)
SELECT v.name, 'service', 'extra', 'Preço e custo a verificar (planilha Base de Dados, catálogo Serviços Extras).', 0, 0, false, 'planilha', v.code, '{}'::jsonb
FROM (VALUES ('EXT-004','Seguro Aventura'),('EXT-005','Produtora/Staff'),('EXT-006','Verba de Segurança'),('EXT-007','Equipe ATMOS')) v(code,name)
WHERE NOT EXISTS (SELECT 1 FROM public.products p WHERE p.source_id=v.code);
INSERT INTO public.finance_product_category_map(product_type, product_category, category_key)
VALUES ('service','extra','servicos_extras') ON CONFLICT (product_type, product_category) DO NOTHING;

-- Editor da proposta lê a conta padrão da categoria do produto (só leitura; gravação segue pela finance-api).
CREATE POLICY proposal_editor_read ON public.finance_category_accounts FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'::app_role));
CREATE POLICY proposal_editor_read ON public.finance_product_category_map FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'::app_role));
GRANT SELECT ON public.finance_category_accounts, public.finance_product_category_map TO authenticated;

COMMIT;
