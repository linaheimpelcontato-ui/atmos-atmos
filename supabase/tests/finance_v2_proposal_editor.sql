-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 2.4 (decisão #12): tarifas de guia (tabela única) e composição do grupo na proposta.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE TEMP TABLE pe_fixture (admin_id uuid, other_id uuid, pid uuid);
INSERT INTO pe_fixture SELECT gen_random_uuid(),gen_random_uuid(),NULL;
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM pe_fixture UNION ALL SELECT other_id,other_id::text||'@example.invalid' FROM pe_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM pe_fixture;
GRANT SELECT,UPDATE ON pe_fixture TO authenticated;

-- Valores da aba "Tarifas guias".
SELECT pg_temp.check_true((SELECT count(*)=24 FROM public.guide_tariffs),'24 tarifas');
SELECT pg_temp.check_true((SELECT price=650 FROM public.guide_tariffs WHERE tier='complexo' AND vehicle='4x4' AND pax='3plus'),'Complexo 4x4 3+ = 650');
SELECT pg_temp.check_true((SELECT price=600 FROM public.guide_tariffs WHERE tier='economico' AND vehicle='carroTurista' AND pax='1'),'Econômico carro 1 = 600');

-- Quem não é admin não lê nem altera.
SELECT set_config('request.jwt.claim.sub',(SELECT other_id::text FROM pe_fixture),true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_true((SELECT count(*)=0 FROM public.guide_tariffs),'não admin não lê tarifas');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM pe_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM pe_fixture),true);
SET LOCAL ROLE authenticated;
UPDATE public.guide_tariffs SET price=610 WHERE tier='economico' AND vehicle='carroTurista' AND pax='1';
SELECT pg_temp.check_true((SELECT price=610 AND updated_by=(SELECT admin_id FROM pe_fixture) FROM public.guide_tariffs WHERE tier='economico' AND vehicle='carroTurista' AND pax='1'),'admin altera tarifa');
DO $$ BEGIN UPDATE public.guide_tariffs SET price=-1 WHERE tier='premium' AND vehicle='4x4' AND pax='1'; RAISE EXCEPTION 'ASSERT: negativo aceito';
EXCEPTION WHEN check_violation THEN NULL; END $$;

CREATE FUNCTION pg_temp.save(pid uuid,comp jsonb,k text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
 RETURN public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=pid),
  'proposal',jsonb_build_object('title','LOCAL composição','segment','b2c','num_people',16,'num_days',4,'language','pt','group_composition',comp),
  'items','[]'::jsonb,'costs','[]'::jsonb,'days','[]'::jsonb,'accommodations','[]'::jsonb),k);
END $$;
DO $$ DECLARE f record;r jsonb;BEGIN SELECT * INTO f FROM pe_fixture;
 r:=pg_temp.save(NULL,'{"adults":12,"children_6_12":2,"seniors_60":2}','local-pe-create');
 PERFORM pg_temp.check_true(NOT r ? 'error','save com composição: '||r::text);
 f.pid:=(r#>>'{data,id}')::uuid; UPDATE pe_fixture SET pid=f.pid;
 PERFORM pg_temp.check_true((SELECT group_composition='{"adults":12,"children_6_12":2,"seniors_60":2}'::jsonb FROM public.proposals WHERE id=f.pid),'composição gravada');
 -- Omitida → mantém; null → limpa.
 r:=public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',f.pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=f.pid),
  'proposal','{"title":"LOCAL composição 2"}'::jsonb,'items','[]'::jsonb,'costs','[]'::jsonb,'days','[]'::jsonb,'accommodations','[]'::jsonb),'local-pe-keep');
 PERFORM pg_temp.check_true(NOT r ? 'error' AND (SELECT group_composition->>'adults'='12' FROM public.proposals WHERE id=f.pid),'composição omitida mantém: '||r::text);
 r:=pg_temp.save(f.pid,'null','local-pe-null');
 PERFORM pg_temp.check_true(NOT r ? 'error' AND (SELECT group_composition IS NULL FROM public.proposals WHERE id=f.pid),'composição null limpa: '||r::text);
 r:=pg_temp.save(f.pid,'{"adults":-1}','local-pe-neg');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','negativo recusado: '||r::text);
 r:=pg_temp.save(f.pid,'{"babies":1}','local-pe-key');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','chave desconhecida recusada: '||r::text);
END $$;

-- Proposta visual (item 8): na regra v2, subtotal − desconto + imposto = total.
DO $$ DECLARE r jsonb;pid uuid;BEGIN
 r:=public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',NULL,'expected_version',NULL,
  'proposal','{"title":"LOCAL visual","segment":"b2c","num_people":4,"num_days":2,"language":"pt","discount_percent":5,"tax_percent":11,"atmos_service":{"price_per_person_day":100,"num_courtesies":0,"internal_costs":[]}}'::jsonb,
  'items','[{"day_number":1,"day_label":"Dia 1","category":"Experiências","item_name":"LOCAL passeio","item_index":0,"quantity":4,"value":250,"cost_price":100,"commission_percent":0}]'::jsonb,
  'costs','[]'::jsonb,'days','[]'::jsonb,'accommodations','[]'::jsonb),'local-pe-visual');
 PERFORM pg_temp.check_true(NOT r ? 'error','save visual: '||r::text);
 pid:=(r#>>'{data,id}')::uuid;
 UPDATE public.proposals SET slug='local-visual-'||substr(pid::text,1,8) WHERE id=pid;
 r:=public.get_public_proposal('local-visual-'||substr(pid::text,1,8));
 -- bruta 1000 + 800 = 1800; desconto 90; líquida 1710; imposto 1710 × 11 / 89 = 211,35; total 1921,35.
 PERFORM pg_temp.check_true(r->>'summary_basis'='gross' AND (r->>'items_subtotal')::numeric=1800 AND (r->>'items_discount_amount')::numeric=90
   AND (r->>'tax_amount')::numeric=211.35 AND (SELECT total FROM public.proposals WHERE id=pid)=1921.35,'resumo da proposta visual bate com o total: '||jsonb_build_object('s',r->'items_subtotal','d',r->'items_discount_amount','t',r->'tax_amount')::text);
END $$;
ROLLBACK;
