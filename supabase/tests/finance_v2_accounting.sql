-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 8.4 (decisão #18 item 4, §5.8): pacote da contabilidade — dados do mês, versão por envio, histórico, pasta do
-- Drive (só sócio), extrato guardado na importação, permissões por perfil e caminhos aceitos no arquivo privado.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.err(r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF r#>>'{error,code}' IS DISTINCT FROM code THEN RAISE EXCEPTION 'ASSERT: % esperava % → %',label,code,r; END IF; END $$;
CREATE FUNCTION pg_temp.q(a text,p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb; BEGIN r:=public.finance_query_v1(a,p); IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: query % → %',a,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.qerr(a text,p jsonb,label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN r:=public.finance_query_v1(a,p);
 IF r#>>'{error,code}' IN ('MODULE_FORBIDDEN','INVALID_REQUEST') THEN RETURN; END IF;
 RAISE EXCEPTION 'ASSERT: % esperava recusa → %',label,r;
EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN RETURN;
END $$;
CREATE FUNCTION pg_temp.cerr(a text,p jsonb,k text,label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN r:=public.finance_command_v1(a,p,k);
 IF r#>>'{error,code}'='MODULE_FORBIDDEN' THEN RETURN; END IF;
 RAISE EXCEPTION 'ASSERT: % esperava recusa → %',label,r;
EXCEPTION WHEN insufficient_privilege THEN RETURN;
END $$;
CREATE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.sub',u::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true); $$;
CREATE FUNCTION pg_temp.exec(sql text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN EXECUTE sql; END $$;
CREATE FUNCTION pg_temp.sver() RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.finance_accounting_settings WHERE singleton $$;
CREATE FUNCTION pg_temp.batch_path(i uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT source_storage_path FROM public.finance_bank_batches WHERE id=i $$;
-- Insere no Storage como o usuário atual (RLS do Storage); devolve true se aceito.
CREATE FUNCTION pg_temp.put(path text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN INSERT INTO storage.objects(bucket_id,name) VALUES ('finance-accounting',path); RETURN true;
EXCEPTION WHEN insufficient_privilege THEN RETURN false; END $$;

CREATE TEMP TABLE tx_fixture (admin_id uuid, fin_id uuid, acc_id uuid, bank_id uuid, supplier_id uuid, account_id uuid, tx uuid, tx_old uuid, doc uuid, doc2 uuid, batch uuid, batch_old uuid);
INSERT INTO tx_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
 gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
INSERT INTO auth.users(id,email,raw_user_meta_data) SELECT admin_id,admin_id::text||'@example.invalid','{"full_name":"LOCAL Sócia"}' FROM tx_fixture;
INSERT INTO auth.users(id,email) SELECT u,u::text||'@example.invalid' FROM tx_fixture,unnest(ARRAY[fin_id,acc_id]) u;
INSERT INTO public.user_roles(user_id,role) SELECT u,'admin'::app_role FROM tx_fixture,unnest(ARRAY[admin_id,fin_id,acc_id]) u;
INSERT INTO public.admin_permissions(user_id,allowed_modules,finance_role) SELECT fin_id,ARRAY['financeiro'],'financeiro' FROM tx_fixture;
INSERT INTO public.admin_permissions(user_id,allowed_modules,finance_role) SELECT acc_id,ARRAY['financeiro'],'contabilidade' FROM tx_fixture;
INSERT INTO public.bank_accounts(id,name,account_type,initial_balance,initial_balance_date,is_active)
 SELECT bank_id,'LOCAL Banco Pacote','checking',0,'2031-01-01',true FROM tx_fixture;
INSERT INTO public.suppliers(id,name,cnpj) SELECT supplier_id,'LOCAL Hotel Pacote','11.222.333/0001-81' FROM tx_fixture;
INSERT INTO public.chart_of_accounts(id,code,name,type,nature) SELECT account_id,'9.98.001','LOCAL Hospedagem pacote','expense','cost' FROM tx_fixture;
INSERT INTO public.financial_transactions(id,type,description,amount,due_date,status,supplier_id,account_id,bank_account_id,competence_date,finance_managed)
 SELECT tx,'payable','LOCAL Hospedagem março',1000,'2031-03-10','partial',supplier_id,account_id,bank_id,'2031-03-01',true FROM tx_fixture;
INSERT INTO public.financial_transactions(id,type,description,amount,due_date,status,supplier_id,competence_date,finance_managed)
 SELECT tx_old,'payable','LOCAL Fevereiro',50,'2031-02-10','pending',supplier_id,'2031-02-01',true FROM tx_fixture;
INSERT INTO public.finance_settlements(transaction_id,amount,kind,bank_account_id,effective_date,created_by,payment_method)
 SELECT tx,900,'payment',bank_id,'2031-03-10',admin_id,'Pix' FROM tx_fixture;
-- Duas notas com o mesmo nome no pacote (a segunda ganha " (2)"); uma delas ligada só pela baixa não entra pelo mês da emissão.
INSERT INTO public.finance_documents(id,kind,direction,number,issue_date,issuer_name,amount,storage_path,file_name)
 SELECT doc,'nfse','recebido','77','2031-03-09','LOCAL Hotel / Pacote',900,'2031/03/a/nota.PDF','nota.PDF' FROM tx_fixture;
INSERT INTO public.finance_documents(id,kind,direction,number,issue_date,issuer_name,amount,storage_path,file_name)
 SELECT doc2,'nfse','recebido','77','2031-03-09','LOCAL Hotel / Pacote',900,'2031/03/b/nota.pdf','nota.pdf' FROM tx_fixture;
INSERT INTO public.finance_document_links(document_id,transaction_id) SELECT doc,tx FROM tx_fixture;
INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,responsible,situation,automatic)
 VALUES ('media','2031-03-01','LOCAL pendência do pacote',10,'documento_fiscal','atmos','resolvido',false);
-- Extrato confirmado com arquivo guardado e outro antigo, sem arquivo.
INSERT INTO public.finance_bank_batches(id,bank_account_id,file_sha256,source_name,rows,rejected,state,created_by,source_storage_path)
 SELECT batch,bank_id,repeat('a',64),'marco.ofx','[]','[]','confirmed',admin_id,'extratos/'||repeat('a',64)||'/marco.ofx' FROM tx_fixture;
INSERT INTO public.finance_bank_batches(id,bank_account_id,file_sha256,source_name,rows,rejected,state,created_by)
 SELECT batch_old,bank_id,repeat('b',64),'antigo.csv','[]','[]','confirmed',admin_id FROM tx_fixture;
INSERT INTO public.bank_reconciliation_lines(bank_account_id,external_id,transaction_date,description,amount,direction,status,batch_id,source_row)
 SELECT bank_id,'LOCAL-1','2031-03-10','Pix hotel',900,'debit','unmatched',batch,1 FROM tx_fixture;
INSERT INTO public.bank_reconciliation_lines(bank_account_id,external_id,transaction_date,description,amount,direction,status,batch_id,source_row)
 SELECT bank_id,'LOCAL-2','2031-03-12','Tarifa',2,'debit','unmatched',batch_old,1 FROM tx_fixture;
GRANT SELECT ON tx_fixture TO authenticated;
SELECT pg_temp.as_user((SELECT admin_id FROM tx_fixture));
SET LOCAL ROLE authenticated;

-- 1. Dados do pacote de março/2031.
DO $$ DECLARE f record; d jsonb; s jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 d:=pg_temp.q('accounting.package_data','{"month":"2031-03-01"}');
 PERFORM pg_temp.check_true(d->>'month_label'='03 - Março' AND d->>'year'='2031' AND (d->>'next_version')::int=1,'cabeçalho: '||(d-'sheets')::text);
 PERFORM pg_temp.check_true((SELECT string_agg(x->>'name',',') FROM jsonb_array_elements(d->'sheets') x)='Resumo,DRE,Lançamentos,Movimentos,Conciliação,Pendências,Documentos','abas');
 SELECT x INTO s FROM jsonb_array_elements(d->'sheets') x WHERE x->>'name'='Lançamentos';
 PERFORM pg_temp.check_true(jsonb_array_length(s->'rows')=1 AND s#>>'{rows,0,3}'='LOCAL Hospedagem março' AND (s#>>'{rows,0,9}')::numeric=1000
  AND (s#>>'{rows,0,10}')::numeric=900 AND s#>>'{rows,0,11}' IN ('Pago parcial','Vencido') AND s#>>'{rows,0,2}'='11.222.333/0001-81','lançamento: '||s::text);
 PERFORM pg_temp.check_true(s#>>'{rows,0,13}'='2031-03-09 NFS-e 77 LOCAL Hotel - Pacote R$ 900,00.pdf','nome do documento no lançamento: '||(s#>>'{rows,0,13}'));
 SELECT x INTO s FROM jsonb_array_elements(d->'sheets') x WHERE x->>'name'='Movimentos';
 PERFORM pg_temp.check_true(jsonb_array_length(s->'rows')=1 AND s#>>'{rows,0,1}'='LOCAL Banco Pacote' AND (s#>>'{rows,0,3}')::numeric=900 AND s#>'{rows,0,2}'='null','movimento: '||s::text);
 SELECT x INTO s FROM jsonb_array_elements(d->'sheets') x WHERE x->>'name'='Conciliação';
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(s->'rows') r WHERE r->>0='LOCAL Banco Pacote' AND (r->>3)::numeric=900),'conciliação: '||s::text);
 SELECT x INTO s FROM jsonb_array_elements(d->'sheets') x WHERE x->>'name'='Pendências';
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(s->'rows') r WHERE r->>2='LOCAL pendência do pacote' AND r->>7='Resolvido'),'pendência resolvida do mês entra');
 SELECT x INTO s FROM jsonb_array_elements(d->'sheets') x WHERE x->>'name'='DRE';
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(s->'rows') r WHERE r->>0='9.98.001' AND (r->>2)::numeric=-1000),'DRE: '||s::text);
 -- Arquivos: duas notas (nome repetido ganha " (2)") e só o extrato com arquivo; o antigo conta no resumo.
 PERFORM pg_temp.check_true((SELECT string_agg(x->>'name',' | ' ORDER BY x->>'name') FROM jsonb_array_elements(d->'files') x)=
  'Extratos/LOCAL Banco Pacote - '||to_char(now() AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD')||' - marco.ofx | Notas e comprovantes/2031-03-09 NFS-e 77 LOCAL Hotel - Pacote R$ 900,00 (2).pdf | Notas e comprovantes/2031-03-09 NFS-e 77 LOCAL Hotel - Pacote R$ 900,00.pdf',
  'arquivos: '||(d->'files')::text);
 SELECT x INTO s FROM jsonb_array_elements(d->'sheets') x WHERE x->>'name'='Resumo';
 PERFORM pg_temp.check_true(EXISTS(SELECT 1 FROM jsonb_array_elements(s->'rows') r WHERE r->>0='Extratos importados sem arquivo guardado' AND (r->>1)::int=1)
  AND EXISTS(SELECT 1 FROM jsonb_array_elements(s->'rows') r WHERE r->>0='Gerado por' AND r->>1='LOCAL Sócia'),'resumo: '||s::text);
 PERFORM pg_temp.qerr('accounting.package_data','{"month":"2031-03-15"}','mês fora do dia 1');
END $$;

-- 2. Registro do envio: .zip precisa existir no arquivo; versão única por mês; Drive com pasta válida.
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 PERFORM pg_temp.check_true(NOT pg_temp.put('outra/x.zip'),'caminho fora do padrão recusado');
 PERFORM pg_temp.err(public.finance_command_v1('accounting.package.register',jsonb_build_object('month','2031-03-01','version',1,'destination','zip',
  'storage_path','pacotes/2031-03/v1-0000aaaa.zip','file_count',3,'size_bytes',100,'manifest','{}'::jsonb),'local-acc-1'),'INVALID_REQUEST','zip inexistente');
 PERFORM pg_temp.check_true(pg_temp.put('pacotes/2031-03/v1-0000aaaa.zip'),'sócia guarda o pacote');
 d:=pg_temp.ok(public.finance_command_v1('accounting.package.register',jsonb_build_object('month','2031-03-01','version',1,'destination','zip',
  'storage_path','pacotes/2031-03/v1-0000aaaa.zip','file_count',3,'size_bytes',100,'sha256',repeat('c',64),'manifest','{"missing":[]}'::jsonb),'local-acc-2'),'registra v1');
 PERFORM pg_temp.check_true((d->>'version')::int=1 AND d->>'created_by_name'='LOCAL Sócia' AND d->>'destination'='zip','v1: '||d::text);
 PERFORM pg_temp.check_true(pg_temp.put('pacotes/2031-03/v1-0000bbbb.zip'),'outro arquivo');
 PERFORM pg_temp.err(public.finance_command_v1('accounting.package.register',jsonb_build_object('month','2031-03-01','version',1,'destination','zip',
  'storage_path','pacotes/2031-03/v1-0000bbbb.zip','file_count',3,'manifest','{}'::jsonb),'local-acc-3'),'VERSION_CONFLICT','versão repetida');
 PERFORM pg_temp.check_true((pg_temp.q('accounting.package_data','{"month":"2031-03-01"}')->>'next_version')::int=2,'próxima versão = 2');
 PERFORM pg_temp.err(public.finance_command_v1('accounting.package.register',jsonb_build_object('month','2031-03-01','version',2,'destination','drive',
  'drive_folder_id','x','file_count',3,'manifest','{}'::jsonb),'local-acc-4'),'INVALID_REQUEST','pasta inválida');
 d:=pg_temp.ok(public.finance_command_v1('accounting.package.register',jsonb_build_object('month','2031-03-01','version',2,'destination','drive',
  'drive_folder_id','1AbCdEfGhIjKlMnOp','file_count',3,'manifest','{}'::jsonb),'local-acc-5'),'registra v2 no Drive');
 PERFORM pg_temp.check_true(d->>'drive_folder_url'='https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp' AND d->>'storage_path' IS NULL,'v2: '||d::text);
 d:=pg_temp.q('accounting.packages','{"month":"2031-03-01"}');
 PERFORM pg_temp.check_true(jsonb_array_length(d->'rows')=2 AND (d#>>'{rows,0,version}')::int=2 AND d#>>'{settings,drive_folder_id}' IS NULL,'histórico: '||d::text);
END $$;

-- 3. Pasta do Drive: só sócio; aceita o link da pasta.
DO $$ DECLARE f record; d jsonb; v bigint; BEGIN SELECT * INTO f FROM tx_fixture;
 v:=pg_temp.sver();
 PERFORM pg_temp.err(public.finance_command_v1('accounting.settings.save',jsonb_build_object('expected_version',v,'drive_folder_id','a b'),'local-acc-6'),'INVALID_REQUEST','pasta inválida');
 d:=pg_temp.ok(public.finance_command_v1('accounting.settings.save',jsonb_build_object('expected_version',v,
  'drive_folder_id','https://drive.google.com/drive/folders/1ZyXwVuTsRqPoNm?usp=sharing'),'local-acc-7'),'pasta pelo link');
 PERFORM pg_temp.check_true(d->>'drive_folder_id'='1ZyXwVuTsRqPoNm','id da pasta: '||d::text);
 PERFORM pg_temp.check_true(pg_temp.q('accounting.package_data','{"month":"2031-03-01"}')->>'drive_folder_id'='1ZyXwVuTsRqPoNm','pacote lê a pasta');
 PERFORM pg_temp.ok(public.finance_command_v1('accounting.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'drive_folder_id',NULL),'local-acc-8'),'volta ao .zip');
 PERFORM pg_temp.as_user(f.fin_id);
 PERFORM pg_temp.cerr('accounting.settings.save',jsonb_build_object('expected_version',pg_temp.sver(),'drive_folder_id',NULL),'local-acc-9','Financeiro não muda a pasta');
 -- Financeiro monta e guarda pacotes.
 PERFORM pg_temp.check_true((pg_temp.q('accounting.package_data','{"month":"2031-03-01"}')->>'next_version')::int=3,'Financeiro monta');
 PERFORM pg_temp.check_true(pg_temp.put('pacotes/2031-03/v3-0000cccc.zip'),'Financeiro guarda');
 -- Contabilidade: só o histórico.
 PERFORM pg_temp.as_user(f.acc_id);
 PERFORM pg_temp.check_true(jsonb_array_length(pg_temp.q('accounting.packages','{}')->'rows')>=2,'Contabilidade vê o histórico');
 PERFORM pg_temp.qerr('accounting.package_data','{"month":"2031-03-01"}','Contabilidade não monta');
 PERFORM pg_temp.cerr('accounting.package.register',jsonb_build_object('month','2031-03-01','version',3,'destination','zip',
  'storage_path','pacotes/2031-03/v3-0000cccc.zip','file_count',1,'manifest','{}'::jsonb),'local-acc-10','Contabilidade não registra');
 PERFORM pg_temp.check_true(NOT pg_temp.put('pacotes/2031-03/v4-0000dddd.zip'),'Contabilidade não guarda arquivo');
 PERFORM pg_temp.as_user(f.admin_id);
END $$;

-- 4. Importação guarda o caminho do extrato (e recusa caminho fora do padrão).
DO $$ DECLARE f record; d jsonb; BEGIN SELECT * INTO f FROM tx_fixture;
 PERFORM pg_temp.err(public.finance_command_v1('bank.preview',jsonb_build_object('bank_account_id',f.bank_id,'source_name','x.csv','file_sha256',repeat('d',64),
  'rows','[]'::jsonb,'parser_rejected','[]'::jsonb,'source_storage_path','../x.csv'),'local-acc-11'),'INVALID_REQUEST','caminho inválido');
 d:=pg_temp.ok(public.finance_command_v1('bank.preview',jsonb_build_object('bank_account_id',f.bank_id,'source_name','abril.csv','file_sha256',repeat('e',64),
  'rows',jsonb_build_array(jsonb_build_object('source_row',1,'date','2031-04-02','amount','10.00','direction','credit','description','LOCAL Pix','external_id','A1')),
  'parser_rejected','[]'::jsonb,'source_storage_path','extratos/'||repeat('e',64)||'/abril.csv'),'local-acc-12'),'prévia com arquivo');
 PERFORM pg_temp.check_true(pg_temp.batch_path((d->>'batch_id')::uuid)='extratos/'||repeat('e',64)||'/abril.csv','caminho gravado no lote');
END $$;

ROLLBACK;
