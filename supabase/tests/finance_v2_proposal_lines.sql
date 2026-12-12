-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 2.2 (decisão #10): orçamento em linhas — validação de custo no item, "Mostrar ao cliente",
-- conta do item, itens gerais (dia 0) e produtos EXT-004..007.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE TEMP TABLE pl_fixture (admin_id uuid, pid uuid, account_id uuid);
INSERT INTO pl_fixture SELECT gen_random_uuid(),NULL,(SELECT id FROM public.chart_of_accounts WHERE code='3.01.007');
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM pl_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM pl_fixture;
INSERT INTO public.suppliers(id,name) VALUES ('00000000-0000-4000-8000-00000000a221','LOCAL fornecedor linhas');
GRANT SELECT,UPDATE ON pl_fixture TO authenticated;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM pl_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM pl_fixture),true);
SET LOCAL ROLE authenticated;
CREATE FUNCTION pg_temp.save(pid uuid,items jsonb,k text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;BEGIN
 r:=public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=pid),
  'proposal','{"title":"LOCAL linhas","segment":"b2c","num_people":4,"num_days":2,"language":"pt"}'::jsonb,'items',items,'costs','[]'::jsonb,'days','[]'::jsonb,'accommodations','[]'::jsonb),k);
 IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: save failed %',r::text;END IF;
 RETURN r->'data';
END $$;
CREATE FUNCTION pg_temp.item(pid uuid,idx int) RETURNS public.proposal_day_items LANGUAGE sql AS $$
 SELECT * FROM public.proposal_day_items WHERE proposal_id=pid AND item_index=idx AND day_number=CASE WHEN idx>=10 THEN 0 ELSE 1 END $$;

DO $$ DECLARE f record;r jsonb;items jsonb;it public.proposal_day_items;t0 timestamptz;BEGIN SELECT * INTO f FROM pl_fixture;
 items:=jsonb_build_array(
  jsonb_build_object('day_number',1,'day_label','Dia 1','category','Experiências','item_name','LOCAL passeio','item_index',0,'quantity',4,'value',100,'cost_price',60,'commission_percent',0,'cost_validation','new'),
  jsonb_build_object('day_number',1,'day_label','Dia 1','category','Experiências','item_name','LOCAL interno','item_index',1,'quantity',4,'value',50,'cost_price',20,'commission_percent',0,'show_to_client',false),
  jsonb_build_object('day_number',0,'day_label','Itens gerais','category','Serviços Extras','item_name','LOCAL seguro','item_index',10,'quantity',8,'value',0,'cost_price',15,'commission_percent',0,'account_id',f.account_id,'show_to_client',false));
 r:=pg_temp.save(NULL,items,'local-pl-create');
 UPDATE pl_fixture SET pid=(r->>'id')::uuid; f.pid:=(r->>'id')::uuid;
 it:=pg_temp.item(f.pid,0);
 PERFORM pg_temp.check_true(it.cost_validated_at IS NOT NULL AND it.cost_validated_by=f.admin_id,'validação nova grava quem/quando');
 t0:=it.cost_validated_at;
 PERFORM pg_temp.check_true((SELECT cost_validated_at IS NULL AND NOT show_to_client FROM pg_temp.item(f.pid,1)),'item interno sem validação e escondido');
 it:=pg_temp.item(f.pid,10);
 PERFORM pg_temp.check_true(it.day_number=0 AND it.account_id=f.account_id AND NOT it.show_to_client,'item geral dia 0 com conta');
 -- Custo dos itens gerais entra no resultado (venda 0).
 PERFORM pg_temp.check_true((SELECT (d->>'items_cost')::numeric=60*4+20*4+15*8 FROM (SELECT public.finance_query_v1('proposal.result',jsonb_build_object('proposal_id',f.pid))#>'{data,dre}' d) x),'custo de itens gerais no resultado');

 -- Mesma identidade, só quantidade mudou → validação continua.
 items:=jsonb_set(items,'{0}',(items->0)-'cost_validation'||jsonb_build_object('id',(pg_temp.item(f.pid,0)).id,'quantity',5));
 items:=jsonb_set(items,'{1,id}',to_jsonb((pg_temp.item(f.pid,1)).id));
 items:=jsonb_set(items,'{2,id}',to_jsonb((pg_temp.item(f.pid,10)).id));
 PERFORM pg_temp.save(f.pid,items,'local-pl-qty');
 PERFORM pg_temp.check_true((SELECT cost_validated_at=t0 FROM pg_temp.item(f.pid,0)),'quantidade não derruba validação');
 -- 'keep' explícito também mantém.
 PERFORM pg_temp.save(f.pid,jsonb_set(items,'{0,cost_validation}','"keep"'),'local-pl-keep');
 PERFORM pg_temp.check_true((SELECT cost_validated_at=t0 FROM pg_temp.item(f.pid,0)),'keep mantém validação');
 -- Custo mudou → validação cai (mesmo pedindo keep).
 PERFORM pg_temp.save(f.pid,jsonb_set(jsonb_set(items,'{0,cost_price}','61'),'{0,cost_validation}','"keep"'),'local-pl-cost');
 PERFORM pg_temp.check_true((SELECT cost_validated_at IS NULL AND cost_validated_by IS NULL FROM pg_temp.item(f.pid,0)),'custo alterado derruba validação');
 -- Valida de novo e troca o fornecedor → cai.
 items:=jsonb_set(items,'{0,cost_price}','61');
 PERFORM pg_temp.save(f.pid,jsonb_set(items,'{0,cost_validation}','"new"'),'local-pl-revalidate');
 PERFORM pg_temp.check_true((SELECT cost_validated_at IS NOT NULL FROM pg_temp.item(f.pid,0)),'revalidação');
 PERFORM pg_temp.save(f.pid,jsonb_set(items,'{0,supplier_id}','"00000000-0000-4000-8000-00000000a221"'::jsonb),'local-pl-supplier');
 PERFORM pg_temp.check_true((SELECT cost_validated_at IS NULL FROM pg_temp.item(f.pid,0)),'fornecedor alterado derruba validação');
 -- Desmarcar (null) limpa.
 PERFORM pg_temp.save(f.pid,jsonb_set(items,'{0,cost_validation}','"new"'),'local-pl-revalidate-2');
 PERFORM pg_temp.save(f.pid,jsonb_set(items,'{0,cost_validation}','null'),'local-pl-unvalidate');
 PERFORM pg_temp.check_true((SELECT cost_validated_at IS NULL FROM pg_temp.item(f.pid,0)),'desmarcar limpa validação');
 -- Cliente não grava a data da validação diretamente.
 r:=public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',f.pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=f.pid),
  'proposal','{"title":"x"}'::jsonb,'items',jsonb_set(items,'{0,cost_validated_at}','"2020-01-01T00:00:00Z"'),'costs','[]','days','[]','accommodations','[]'),'local-pl-forge');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','campo de validação forjado recusado: '||r::text);
 r:=public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',f.pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=f.pid),
  'proposal','{"title":"x"}'::jsonb,'items',jsonb_set(items,'{0,cost_validation}','"sim"'),'costs','[]','days','[]','accommodations','[]'),'local-pl-bad-flag');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','cost_validation inválido recusado: '||r::text);
 r:=public.finance_command_v1('proposal.save',jsonb_build_object('proposal_id',f.pid,'expected_version',(SELECT finance_version FROM public.proposals WHERE id=f.pid),
  'proposal','{"title":"x"}'::jsonb,'items',jsonb_set(items,'{1,show_to_client}','"no"'),'costs','[]','days','[]','accommodations','[]'),'local-pl-bad-show');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','show_to_client não booleano recusado: '||r::text);

 -- Proposta visual não lista o que não é para mostrar ao cliente.
 UPDATE public.proposals SET slug='local-linhas-'||substr(f.pid::text,1,8) WHERE id=f.pid;
 r:=public.get_public_proposal('local-linhas-'||substr(f.pid::text,1,8));
 PERFORM pg_temp.check_true(jsonb_array_length(r->'proposal_day_items')=1 AND r#>>'{proposal_day_items,0,item_name}'='LOCAL passeio','proposta visual esconde itens: '||(r->'proposal_day_items')::text);
END $$;
RESET ROLE;

DO $$ DECLARE f record;o jsonb;BEGIN SELECT * INTO f FROM pl_fixture;
 o:=finance_private.origins(f.pid);
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(o->'origins') e
   WHERE e->>'origin_id'=(SELECT id::text FROM pg_temp.item(f.pid,10)) AND e->>'account_id'=f.account_id::text AND e->>'amount'='120.00'),'origem do item geral com conta: '||o::text);
 PERFORM pg_temp.check_true((SELECT count(*)=4 FROM public.products WHERE source_id IN ('EXT-004','EXT-005','EXT-006','EXT-007') AND type='service' AND category='extra'),'produtos EXT-004..007 existem como Serviço Extra (valores e status vêm da carga do cadastro, decisão #27)');
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM public.finance_product_category_map WHERE product_type='service' AND product_category='extra' AND category_key='servicos_extras'),'Serviço Extra → Serviços Extras');
END $$;
ROLLBACK;
