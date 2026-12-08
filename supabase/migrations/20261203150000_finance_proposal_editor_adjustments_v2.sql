-- Etapa 2.4 (decisão #12): ajustes do editor de propostas (§5.14 itens 1.1–1.3, 2.2–2.5 e 8).
-- 1. Tabela única de tarifas de venda do guia (aba "Tarifas guias"): faixa × veículo × 1/2/3+ pessoas, valor por pessoa.
-- 2. Cachoeiras: Nível passa a Econômico/Intermediário/Complexo/Premium e ganha limite de pessoas por guia,
--    preenchidos da planilha pelo nome exato; sem par (ou "Elevado") fica a verificar.
-- 3. Proposta ganha a composição do grupo (adultos, crianças 6–12, 60+).
-- 4. Dias gravados como "4×4 ATMOS" em propostas não travadas viram "4×4 do guia" (era o comportamento real).
BEGIN;

CREATE TABLE public.guide_tariffs (
  tier text NOT NULL CHECK (tier IN ('economico','intermediario','complexo','premium')),
  vehicle text NOT NULL CHECK (vehicle IN ('carroTurista','4x4')),
  pax text NOT NULL CHECK (pax IN ('1','2','3plus')),
  price numeric(10,2) CHECK (price >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid(),
  PRIMARY KEY (tier, vehicle, pax)
);
COMMENT ON TABLE public.guide_tariffs IS 'Tarifa de venda do guia por pessoa (§5.14 2.4). Alterar aqui reflete em todas as cachoeiras da faixa.';
ALTER TABLE public.guide_tariffs ENABLE ROW LEVEL SECURITY;
CREATE POLICY admin_all ON public.guide_tariffs FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(),'admin'::app_role));
GRANT SELECT, INSERT, UPDATE ON public.guide_tariffs TO authenticated;
CREATE FUNCTION public.guide_tariffs_touch() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $$
BEGIN NEW.updated_at:=now(); NEW.updated_by:=auth.uid(); RETURN NEW; END $$;
CREATE TRIGGER guide_tariffs_touch BEFORE UPDATE ON public.guide_tariffs FOR EACH ROW EXECUTE FUNCTION public.guide_tariffs_touch();
INSERT INTO public.guide_tariffs(tier, vehicle, pax, price) VALUES
 ('economico','carroTurista','1',600),('economico','carroTurista','2',300),('economico','carroTurista','3plus',200),
 ('economico','4x4','1',1500),('economico','4x4','2',750),('economico','4x4','3plus',500),
 ('intermediario','carroTurista','1',750),('intermediario','carroTurista','2',375),('intermediario','carroTurista','3plus',250),
 ('intermediario','4x4','1',1700),('intermediario','4x4','2',850),('intermediario','4x4','3plus',550),
 ('complexo','carroTurista','1',900),('complexo','carroTurista','2',450),('complexo','carroTurista','3plus',300),
 ('complexo','4x4','1',1800),('complexo','4x4','2',950),('complexo','4x4','3plus',650),
 ('premium','carroTurista','1',1050),('premium','carroTurista','2',525),('premium','carroTurista','3plus',350),
 ('premium','4x4','1',2100),('premium','4x4','2',1050),('premium','4x4','3plus',700);

-- Faixa e limite por guia da planilha (aba "Tarifas guias"), casados pelo nome normalizado (sem acento, caixa, pontuação).
CREATE TEMP TABLE sheet_tiers(name text, tier text, guide_limit int) ON COMMIT DROP;
INSERT INTO sheet_tiers VALUES
 ('Água Fria','intermediario',10),
 ('Almécegas I e II & São Bento','economico',10),
 ('Alpes Goianos','economico',10),
 ('Anjos e Arcanjos','economico',10),
 ('Bocaina do Farias','complexo',10),
 ('Bona Espero','economico',10),
 ('Boqueirão','complexo',7),
 ('Brancas','economico',10),
 ('Candaru','complexo',6),
 ('Cânions e Cariocas | Parque Nacional','intermediario',10),
 ('Cânions São Félix e Boa Brisa','complexo',10),
 ('Canjica e Águas Lindas','complexo',7),
 ('Cantinho','complexo',10),
 ('Capivara','complexo',6),
 ('Caracol','intermediario',10),
 ('Carrossel | Parque Nacional','intermediario',10),
 ('Catoá','premium',10),
 ('Chapada Alta','intermediario',10),
 ('Complexo Veadeiros','intermediario',10),
 ('Couros','intermediario',10),
 ('Curriola (Guardião)','premium',6),
 ('Dragão','complexo',8),
 ('Fzda. Volta da Serra','economico',10),
 ('Label','intermediario',10),
 ('Loquinhas','economico',10),
 ('Macacão','complexo',10),
 ('Macaquinhos','intermediario',10),
 ('Mirante da Janela','intermediario',10),
 ('Mirante Morro da Baleia','intermediario',10),
 ('Morada do Sol','economico',10),
 ('Papagaio','economico',10),
 ('Paraíso dos Pandavas','intermediario',10),
 ('Ponte de Pedra','complexo',7),
 ('Prata','complexo',7),
 ('Raizama','intermediario',10),
 ('Rio Lages','premium',10),
 ('Saltos e Corredeiras | Parque Nacional','intermediario',10),
 ('Santa Bárbara','complexo',6),
 ('Segredo','economico',10),
 ('Sertão Zen','complexo',10),
 ('Sete Quedas | Parque Nacional','complexo',10),
 ('Simão Correia','complexo',10),
 ('Urucum | Coca Cola','intermediario',10),
 ('Vale da Lua','economico',10);
CREATE FUNCTION pg_temp.norm(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT trim(regexp_replace(lower(translate(t,'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')),'[^a-z0-9]+',' ','g')) $$;
UPDATE public.products p SET variables = (coalesce(p.variables,'{}'::jsonb) - 'priceTier')
  || jsonb_build_object('priceTier', s.tier, 'guideLimit', s.guide_limit)
FROM sheet_tiers s WHERE p.type='waterfall' AND pg_temp.norm(p.name)=pg_temp.norm(s.name);
-- "Elevado" não existe na planilha: fica a verificar.
UPDATE public.products SET variables = variables - 'priceTier'
WHERE type='waterfall' AND variables->>'priceTier' NOT IN ('economico','intermediario','complexo','premium');

-- Composição do grupo (§5.14 1.2).
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS group_composition jsonb;
COMMENT ON COLUMN public.proposals.group_composition IS 'Composição do grupo (§5.14 1.2): {adults, children_6_12, seniors_60}; vazio = a definir.';

CREATE OR REPLACE FUNCTION finance_private.validate_group_composition(p jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
DECLARE k text;
BEGIN
 IF p IS NULL OR jsonb_typeof(p)='null' THEN RETURN; END IF;
 IF jsonb_typeof(p)<>'object' THEN RAISE EXCEPTION 'INVALID_REQUEST: group_composition' USING ERRCODE='22023'; END IF;
 FOR k IN SELECT jsonb_object_keys(p) LOOP
  IF k NOT IN ('adults','children_6_12','seniors_60')
   OR (jsonb_typeof(p->k)<>'null' AND (p->>k) !~ '^[0-9]{1,4}$') THEN
   RAISE EXCEPTION 'INVALID_REQUEST: group_composition' USING ERRCODE='22023';
  END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION finance_private.validate_group_composition(jsonb) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE def text;
 a_cols constant text:='payment_terms, calculation_version';
 a_white constant text:='''payment_terms'',''show_price_breakdown'']);';
 n int;
BEGIN
 def:=pg_get_functiondef('finance_private.apply_bundle_v1(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
 n:=(length(def)-length(replace(def,a_cols,'')))/length(a_cols);
 IF n<>4 THEN RAISE EXCEPTION 'Âncora de patch em apply_bundle_v1: % ocorrências', n; END IF;
 def:=replace(def,a_cols,a_cols||', group_composition');
 EXECUTE def;

 def:=pg_get_functiondef('finance_private.save_proposal(jsonb)'::regprocedure);
 IF position(a_white IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em save_proposal'; END IF;
 def:=replace(def,a_white,'''payment_terms'',''show_price_breakdown'',''group_composition'']);'||E'\n PERFORM finance_private.validate_group_composition(v_proposal->''group_composition'');');
 EXECUTE def;
END $$;

-- "4×4 ATMOS" gravado antes exigia guia com 4×4 e usava o custo 4×4 do guia: vira "4×4 do guia" (propostas não travadas).
UPDATE public.proposal_day_items i SET vehicle_type='4x4Guia'
FROM public.proposals p
WHERE p.id=i.proposal_id AND i.vehicle_type='4x4Atmos'
  AND NOT (p.status IN ('approved','accepted') OR p.contract_status='signed');

-- Proposta visual (§5.14 item 8): na regra v2 o resumo usa a receita bruta (itens + Serviço ATMOS + hospedagem via ATMOS),
-- o desconto sobre ela e o imposto por dentro, para subtotal − desconto + imposto = total. Propostas v1 ficam como estavam.
DO $$
DECLARE def text;
 a_decl constant text:='v_net_per_person numeric;';
 a_calc constant text:='v_items_discount_amount := v_items_subtotal * (v_proposal.discount_percent / 100) + v_proposal.discount_fixed;';
 a_out constant text:='''items_discount_amount'', v_items_discount_amount,';
BEGIN
 def:=pg_get_functiondef('public.get_public_proposal(text)'::regprocedure);
 IF position(a_decl IN def)=0 OR position(a_calc IN def)=0 OR position(a_out IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em get_public_proposal'; END IF;
 def:=replace(def,a_decl,a_decl||' v_dre jsonb; v_tax_amount numeric; v_summary_basis text := ''items'';');
 def:=replace(def,a_calc,a_calc||E'\n  IF v_proposal.calculation_version IS DISTINCT FROM ''atmos-2026-09-v1'' THEN\n    v_dre := finance_private.proposal_result(v_proposal.id)->''dre'';\n    v_items_subtotal := (v_dre->>''gross_revenue'')::numeric;\n    v_items_discount_amount := (v_dre->>''discount'')::numeric;\n    v_tax_amount := (v_dre->>''tax'')::numeric;\n    v_summary_basis := ''gross'';\n  END IF;');
 def:=replace(def,a_out,a_out||' ''tax_amount'', v_tax_amount, ''summary_basis'', v_summary_basis,');
 EXECUTE def;
END $$;

COMMIT;
