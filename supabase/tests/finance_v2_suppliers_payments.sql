-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 1, parte 2 (decisão #7): fornecedores (fiscal + bancário restrito + conta de terceiro),
-- endereço fiscal do cliente, formas de pagamento e conta padrão por categoria.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE TEMP TABLE sp_fixture (admin_id uuid, module_id uuid, s_own uuid, s_third uuid, s_nodoc uuid);
INSERT INTO sp_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM sp_fixture
 UNION ALL SELECT module_id,module_id::text||'@example.invalid' FROM sp_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM sp_fixture UNION ALL SELECT module_id,'admin'::app_role FROM sp_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules) SELECT module_id,ARRAY['cadastros','financeiro'] FROM sp_fixture;

-- Gravação antiga (colunas de banco em suppliers) continua funcionando e o dado sai de suppliers.
INSERT INTO public.suppliers(id,name,cnpj,pix_key,bank_name) SELECT s_own,'Synthetic own','11.111.111/0001-11','synthetic-pix','Synthetic bank' FROM sp_fixture;
INSERT INTO public.suppliers(id,name,cnpj) SELECT s_third,'Synthetic third','22.222.222/0001-22' FROM sp_fixture;
INSERT INTO public.suppliers(id,name) SELECT s_nodoc,'Synthetic nodoc' FROM sp_fixture;
DO $$ DECLARE f record;BEGIN SELECT * INTO f FROM sp_fixture;
 PERFORM pg_temp.check_true((SELECT pix_key='' AND bank_name='' FROM public.suppliers WHERE id=f.s_own),'legacy bank columns cleared');
 PERFORM pg_temp.check_true(NOT EXISTS(SELECT 1 FROM public.supplier_bank_accounts WHERE supplier_id IN (f.s_third,f.s_nodoc)),'no bank row for suppliers without bank data');
 PERFORM pg_temp.check_true((SELECT pix_key='synthetic-pix' AND bank_name='Synthetic bank' FROM public.supplier_bank_accounts WHERE supplier_id=f.s_own),'legacy bank data moved');
 -- Conta de terceiro.
 UPDATE public.supplier_bank_accounts SET holder_document='11111111000111' WHERE supplier_id=f.s_own;
 PERFORM pg_temp.check_true((SELECT bank_third_party=false FROM public.suppliers WHERE id=f.s_own),'own account is not third party');
 INSERT INTO public.supplier_bank_accounts(supplier_id,holder_name,holder_document) VALUES(f.s_third,'Other holder','33.333.333/0001-33');
 PERFORM pg_temp.check_true((SELECT bank_third_party FROM public.suppliers WHERE id=f.s_third),'other holder is third party');
 UPDATE public.suppliers SET cnpj='33.333.333/0001-33' WHERE id=f.s_third;
 PERFORM pg_temp.check_true((SELECT bank_third_party=false FROM public.suppliers WHERE id=f.s_third),'flag recalculated on document change');
 UPDATE public.suppliers SET cpf='444.444.444-44',cnpj=NULL WHERE id=f.s_third;
 PERFORM pg_temp.check_true((SELECT bank_third_party FROM public.suppliers WHERE id=f.s_third),'cpf mismatch is third party');
 INSERT INTO public.supplier_bank_accounts(supplier_id,holder_document) VALUES(f.s_nodoc,'55555555555');
 PERFORM pg_temp.check_true((SELECT bank_third_party IS NULL FROM public.suppliers WHERE id=f.s_nodoc),'no supplier document → a verificar');
 DELETE FROM public.supplier_bank_accounts WHERE supplier_id=f.s_third;
 PERFORM pg_temp.check_true((SELECT bank_third_party IS NULL FROM public.suppliers WHERE id=f.s_third),'flag cleared when bank data removed');
END $$;
GRANT SELECT ON sp_fixture TO authenticated;

-- Usuário com módulos (não é sócio): vê o fornecedor e a flag, não vê dados bancários.
SELECT set_config('request.jwt.claim.sub',(SELECT module_id::text FROM sp_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',module_id,'role','authenticated')::text FROM sp_fixture),true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE f record;BEGIN SELECT * INTO f FROM sp_fixture;
 PERFORM pg_temp.check_true((SELECT count(*) FROM public.supplier_bank_accounts WHERE supplier_id=f.s_own)=0,'module user cannot read bank data');
 PERFORM pg_temp.check_true((SELECT bank_third_party IS NOT NULL FROM public.suppliers WHERE id=f.s_own),'module user sees the flag');
 UPDATE public.supplier_bank_accounts SET pix_key='hijack' WHERE supplier_id=f.s_own;
 PERFORM pg_temp.check_true(NOT FOUND,'module user cannot write bank data');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM sp_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM sp_fixture),true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE f record;r jsonb;mid uuid;cid uuid;aid uuid;v bigint;BEGIN SELECT * INTO f FROM sp_fixture;
 PERFORM pg_temp.check_true((SELECT pix_key='synthetic-pix' FROM public.supplier_bank_accounts WHERE supplier_id=f.s_own),'full admin reads bank data');
 -- Tabelas de configuração: leitura direta só para o editor de propostas (Etapa 2.3); gravação só pela API.
 BEGIN UPDATE public.finance_payment_methods SET notes='x'; RAISE EXCEPTION 'ASSERT: direct write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- Formas de pagamento: seed da planilha.
 r:=public.finance_query_v1('payment.methods','{}');
 PERFORM pg_temp.check_true(r::text LIKE '%Pix – maquininha PagBank%' AND r::text LIKE '%"12": "22.59"%','seeded payment methods: '||r::text);
 r:=public.finance_command_v1('payment_method.save',jsonb_build_object('name','Synthetic boleto','fee_percent','1.5','fee_fixed','3.49','installment_fees',jsonb_build_object('3','7.1'),'settlement_days',2,'fee_payer','client'),'sp-pm-create');
 PERFORM pg_temp.check_true(r->'error' IS NULL AND r#>>'{data,fee_fixed}'='3.49' AND r#>>'{data,installment_fees,3}'='7.1','payment method created: '||r::text);
 mid:=(r#>>'{data,id}')::uuid;
 r:=public.finance_command_v1('payment_method.save',jsonb_build_object('name','Bad','installment_fees',jsonb_build_object('13','1')),'sp-pm-bad-inst');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','installment 13x rejected');
 r:=public.finance_command_v1('payment_method.save',jsonb_build_object('name','Bad2','fee_percent','1,5'),'sp-pm-bad-pct');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','comma percent rejected');
 r:=public.finance_command_v1('payment_method.save',jsonb_build_object('name','synthetic BOLETO'),'sp-pm-dup');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','duplicate name rejected');
 r:=public.finance_command_v1('payment_method.save',jsonb_build_object('id',mid,'expected_version',1,'fee_payer',NULL,'is_active',false),'sp-pm-update');
 PERFORM pg_temp.check_true(r#>>'{data,fee_payer}' IS NULL AND NOT (r#>>'{data,is_active}')::boolean AND (r#>>'{data,version}')::int=2,'payment method updated: '||r::text);
 r:=public.finance_command_v1('payment_method.save',jsonb_build_object('id',mid,'expected_version',1,'name','x'),'sp-pm-conflict');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='VERSION_CONFLICT','payment method version conflict');
 r:=public.finance_command_v1('payment_method.delete',jsonb_build_object('id',mid,'expected_version',2),'sp-pm-del');
 PERFORM pg_temp.check_true(r->'error' IS NULL,'payment method deleted');

 -- Conta padrão por categoria.
 r:=public.finance_query_v1('category.accounts','{}');
 PERFORM pg_temp.check_true(jsonb_array_length(r#>'{data,rows}')=17,'12 categorias do guia + Taxas de pagamento (Etapa 4.1) + Rendimento e Tarifas bancárias (Etapa 6.1) + Reembolso ao cliente e Devolução de fornecedor (Etapa 8.2)');
 PERFORM pg_temp.check_true(r::text LIKE '%"account_code": "3.01.004"%','cachoeiras default account listed');
 SELECT (e->>'id')::uuid,(e->>'version')::bigint INTO cid,v FROM jsonb_array_elements(r#>'{data,rows}') e WHERE e->>'key'='guias';
 PERFORM pg_temp.check_true((SELECT e->>'account_id' IS NULL FROM jsonb_array_elements(r#>'{data,rows}') e WHERE e->>'key'='guias'),'guias stays a verificar');
 r:=public.finance_command_v1('chart.save',jsonb_build_object('code','SP.1','name','Synthetic guias','nature','cost'),'sp-chart-create');
 aid:=(r#>>'{data,id}')::uuid;
 r:=public.finance_command_v1('category_account.save',jsonb_build_object('id',cid,'expected_version',v,'account_id',aid),'sp-cat-save');
 PERFORM pg_temp.check_true(r->'error' IS NULL AND (r#>>'{data,account_id}')::uuid=aid,'category account set: '||r::text);
 r:=public.finance_command_v1('chart.delete',jsonb_build_object('id',aid,'expected_version',1),'sp-chart-del');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='ADJUSTMENT_REQUIRED','default account cannot be deleted');
 r:=public.finance_command_v1('chart.save',jsonb_build_object('id',aid,'expected_version',1,'is_active',false),'sp-chart-off');
 r:=public.finance_command_v1('category_account.save',jsonb_build_object('id',cid,'expected_version',v+1,'account_id',aid),'sp-cat-inactive');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','inactive account rejected');
 r:=public.finance_command_v1('category_map.save',jsonb_build_object('product_type','service','product_category','especial','category_key','servicos_extras'),'sp-map-add');
 PERFORM pg_temp.check_true(r->'error' IS NULL AND public.finance_query_v1('category.accounts','{}')::text LIKE '%"product_category": "especial"%','map added');
 r:=public.finance_command_v1('category_map.save',jsonb_build_object('product_type','service','product_category','especial','category_key',NULL),'sp-map-del');
 PERFORM pg_temp.check_true(public.finance_query_v1('category.accounts','{}')::text NOT LIKE '%"product_category": "especial"%','map removed');
 r:=public.finance_command_v1('category_map.save',jsonb_build_object('product_type','service','category_key','nope'),'sp-map-bad');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','unknown category rejected');
END $$;
RESET ROLE;
-- Apagar fornecedor leva junto os dados bancários.
DO $$ DECLARE f record;BEGIN SELECT * INTO f FROM sp_fixture;
 DELETE FROM public.suppliers WHERE id=f.s_own;
 PERFORM pg_temp.check_true(NOT EXISTS(SELECT 1 FROM public.supplier_bank_accounts WHERE supplier_id=f.s_own),'bank data cascades');
 PERFORM pg_temp.check_true((SELECT count(*) FROM information_schema.columns WHERE table_name='prospects' AND column_name='fiscal_address')=1,'client fiscal address');
END $$;
ROLLBACK;
