-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 2.1 (decisão #8): cálculo v2 do resumo/DRE da proposta (§5.14 item 6).
-- Caso da Lina — Melhor aos 50: receita bruta 93.000, desconto 5%, custos 51.950, comissão do vendedor 10%,
-- imposto 11% por dentro, 18 pagantes → lucro 32.760,00 (37,1%), total 99.269,66, 5.514,98 por pagante.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE TEMP TABLE pc_fixture (admin_id uuid, module_id uuid, p50 uuid, p_old_draft uuid, p_old_approved uuid);
INSERT INTO pc_fixture SELECT gen_random_uuid(),gen_random_uuid(),NULL,NULL,NULL;
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM pc_fixture
 UNION ALL SELECT module_id,module_id::text||'@example.invalid' FROM pc_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM pc_fixture UNION ALL SELECT module_id,'admin'::app_role FROM pc_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT module_id,ARRAY['b2c'] FROM pc_fixture;
GRANT SELECT,UPDATE ON pc_fixture TO authenticated;

-- Propostas antigas (gravadas antes da regra nova).
UPDATE pc_fixture SET p_old_draft=gen_random_uuid(),p_old_approved=gen_random_uuid();
INSERT INTO public.proposals(id,title,status,segment,num_people,num_days,subtotal,total,discount_percent,tax_percent,calculation_version,atmos_service)
 SELECT p_old_draft,'LOCAL old draft','draft','b2c',20,7,51000,93510.64,10,6,'atmos-2026-09-v1','{"price_per_person_day":300,"num_courtesies":2}'::jsonb FROM pc_fixture
 UNION ALL SELECT p_old_approved,'LOCAL old approved','approved','b2c',20,7,51000,93510.64,10,6,'atmos-2026-09-v1','{"price_per_person_day":300,"num_courtesies":2}'::jsonb FROM pc_fixture;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM pc_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM pc_fixture),true);
SET LOCAL ROLE authenticated;
-- Gravação pela finance-api (proposal.save → apply_bundle_v1); a função antiga do editor também recebeu o mesmo ajuste.
CREATE FUNCTION pg_temp.save(pid uuid,prop jsonb,items jsonb,k text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;BEGIN
 r:=public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=pid),
  'proposal',prop,'items',items,'costs','[]'::jsonb,'days','[]'::jsonb,'accommodations','[]'::jsonb),k);
 IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: save failed %',r::text;END IF;
 RETURN r->'data';
END $$;
DO $$ DECLARE f record;r jsonb;d jsonb;items jsonb;payload jsonb;old_items jsonb;BEGIN SELECT * INTO f FROM pc_fixture;
 payload:='{"title":"LOCAL Melhor aos 50","segment":"b2c","num_people":20,"num_days":7,"language":"pt","discount_percent":5,"tax_percent":11,
   "atmos_service":{"price_per_person_day":300,"num_courtesies":2,"seller_commission_percent":10,"internal_costs":[]}}';
 items:='[{"day_number":1,"day_label":"Dia 1","category":"Experiências","item_name":"LOCAL roteiro","item_index":0,"quantity":20,"value":2550,"cost_price":2597.5,"commission_percent":0}]';
 r:=pg_temp.save(NULL,payload,items,'pc-p50-create');
 UPDATE pc_fixture SET p50=(r->>'id')::uuid;
 PERFORM pg_temp.check_true((SELECT calculation_version='atmos-2026-12-v2' AND subtotal=51000 AND total=99269.66 FROM public.proposals WHERE id=(r->>'id')::uuid),
  'Melhor aos 50 total 99.269,66 com regra v2');

 r:=public.finance_query_v1('proposal.result',jsonb_build_object('proposal_id',(SELECT p50 FROM pc_fixture)))->'data';
 d:=r->'dre';
 PERFORM pg_temp.check_true(r->>'calculation_version'='atmos-2026-12-v2','result v2: '||r::text);
 PERFORM pg_temp.check_true((d->>'gross_revenue')::numeric=93000 AND (d->>'discount')::numeric=4650 AND (d->>'net_revenue')::numeric=88350,'bruta/desconto/líquida: '||d::text);
 PERFORM pg_temp.check_true((d->>'costs')::numeric=51950 AND (d->>'profit_before_seller')::numeric=36400,'custos e lucro antes da comissão: '||d::text);
 PERFORM pg_temp.check_true((d->>'seller_commission')::numeric=3640 AND (d->>'profit')::numeric=32760,'comissão vendedor sobre lucro antes: '||d::text);
 PERFORM pg_temp.check_true((r->>'planned_profit')::numeric=32760 AND (r->>'planned_margin_percent')::numeric=37.08,'lucro % sobre receita líquida: '||r::text);
 PERFORM pg_temp.check_true((d->>'tax')::numeric=10919.66 AND (d->>'total')::numeric=99269.66 AND (d->>'per_paying')::numeric=5514.98 AND (d->>'paying')::int=18,'imposto, total, por pagante: '||d::text);

 -- Lucro antes negativo → comissão do vendedor zero.
 PERFORM pg_temp.save((SELECT p50 FROM pc_fixture),payload||'{"atmos_service":{"price_per_person_day":0,"num_courtesies":2,"seller_commission_percent":10,"internal_costs":[]}}',
  jsonb_set(items,'{0,id}',to_jsonb((SELECT id FROM public.proposal_day_items WHERE proposal_id=(SELECT p50 FROM pc_fixture)))),'pc-p50-loss-case');
 d:=public.finance_query_v1('proposal.result',jsonb_build_object('proposal_id',(SELECT p50 FROM pc_fixture)))#>'{data,dre}';
 PERFORM pg_temp.check_true((d->>'profit_before_seller')::numeric<0 AND (d->>'seller_commission')::numeric=0,'sem comissão de vendedor sobre prejuízo: '||d::text);

 -- Desconto maior que a receita bruta é recusado.
 BEGIN PERFORM public.proposal_pricing_from_bundle('{"num_people":1,"num_days":1,"discount_fixed":101}','[{"value":100,"quantity":1}]','[]');
  RAISE EXCEPTION 'ASSERT: discount above gross accepted';
 EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
 -- Desconto sobre o serviço ATMOS também (v1 recusava desconto maior que os itens).
 r:=public.proposal_pricing_from_bundle('{"num_people":1,"num_days":1,"discount_fixed":150,"atmos_service":{"price_per_person_day":100}}','[{"value":100,"quantity":1}]','[]');
 PERFORM pg_temp.check_true((r->>'total')::numeric=50,'desconto sobre a receita bruta: '||r::text);

 old_items:='[{"day_number":1,"day_label":"Dia 1","category":"Experiências","item_name":"LOCAL","item_index":0,"quantity":20,"value":2550,"cost_price":1000,"commission_percent":0}]';
 -- Rascunho antigo passa à regra nova no próximo salvamento.
 PERFORM pg_temp.save(f.p_old_draft,'{"title":"LOCAL old draft"}',old_items,'pc-old-draft-save');
 PERFORM pg_temp.check_true((SELECT calculation_version='atmos-2026-12-v2' AND total=89042.55 FROM public.proposals WHERE id=f.p_old_draft),'rascunho antigo vira v2');
 -- Aprovada antiga mantém a regra antiga e o mesmo total.
 PERFORM pg_temp.save(f.p_old_approved,'{"title":"LOCAL old approved edited"}',old_items,'pc-old-approved');
 PERFORM pg_temp.check_true((SELECT calculation_version='atmos-2026-09-v1' AND total=93510.64 FROM public.proposals WHERE id=f.p_old_approved),'aprovada antiga mantém v1');
 r:=public.finance_query_v1('proposal.result',jsonb_build_object('proposal_id',f.p_old_approved))->'data';
 PERFORM pg_temp.check_true(r->>'calculation_version'='atmos-2026-09-v1' AND NOT r ? 'dre','resultado da aprovada pela regra v1: '||r::text);

 -- Parâmetros da proposta.
 r:=public.finance_query_v1('proposal.parameters','{}')->'data';
 PERFORM pg_temp.check_true(r->>'default_tax_percent'='11.00' AND r->>'min_profit_percent'='20.00','parâmetros semeados: '||r::text);
 r:=public.finance_command_v1('proposal_parameters.save',jsonb_build_object('expected_version',(r->>'version')::bigint,'min_profit_percent','25'),'pc-params-1');
 PERFORM pg_temp.check_true(r#>>'{data,min_profit_percent}'='25.00','lucro mínimo alterado: '||r::text);
 r:=public.finance_command_v1('proposal_parameters.save',jsonb_build_object('expected_version',(SELECT finance_version-1 FROM public.finance_proposal_parameters),'min_profit_percent','30'),'pc-params-stale');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='VERSION_CONFLICT','versão antiga recusada: '||r::text);
 r:=public.finance_command_v1('proposal_parameters.save',jsonb_build_object('expected_version',(SELECT finance_version FROM public.finance_proposal_parameters),'default_tax_percent','100'),'pc-params-bad');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','imposto inválido recusado: '||r::text);
 PERFORM pg_temp.check_true((SELECT min_profit_percent=25 FROM public.finance_proposal_parameters),'editor lê os parâmetros direto');
END $$;
RESET ROLE;

-- Usuário só com o módulo B2C (propostas) lê os parâmetros (o editor precisa), mas não grava.
SELECT set_config('request.jwt.claim.sub',(SELECT module_id::text FROM pc_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',module_id,'role','authenticated')::text FROM pc_fixture),true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 PERFORM pg_temp.check_true((SELECT count(*)=1 FROM public.finance_proposal_parameters),'módulo de propostas lê parâmetros');
 BEGIN UPDATE public.finance_proposal_parameters SET min_profit_percent=1; RAISE EXCEPTION 'ASSERT: direct write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.finance_command_v1('proposal_parameters.save','{"expected_version":2}','pc-params-module');
  RAISE EXCEPTION 'ASSERT: non-finance user saved parameters';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MODULE_FORBIDDEN' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
ROLLBACK;
