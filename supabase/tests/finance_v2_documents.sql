-- Disposable LOCAL database only. All fixture changes roll back.
-- Etapa 5.1 (decisão #15): documentos, status documental e pendências automáticas e manuais.
BEGIN;
CREATE FUNCTION pg_temp.check_true(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.ok(r jsonb,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF r ? 'error' THEN RAISE EXCEPTION 'ASSERT: % → %',label,r; END IF; RETURN r->'data'; END $$;
CREATE FUNCTION pg_temp.ver(i uuid) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_version FROM public.financial_transactions WHERE id=i $$;
CREATE FUNCTION pg_temp.dstatus(i uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT finance_private.doc_status(x) FROM public.financial_transactions x WHERE id=i $$;
CREATE FUNCTION pg_temp.pend(c text,i uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
 SELECT string_agg(situation,',' ORDER BY created_at,source_key) FROM public.finance_pendencies WHERE code=c AND transaction_id=i $$;
CREATE FUNCTION pg_temp.prow(c text,i uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
 SELECT to_jsonb(d) FROM public.finance_pendencies d WHERE code=c AND transaction_id=i ORDER BY created_at LIMIT 1 $$;
CREATE FUNCTION pg_temp.psource(k text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$ SELECT to_jsonb(d) FROM public.finance_pendencies d WHERE source_key=k $$;
CREATE FUNCTION pg_temp.das_id(m text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.financial_transactions WHERE source_key='finance_das:'||m $$;
CREATE FUNCTION pg_temp.doc_exists(i uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.finance_documents WHERE id=i) $$;
CREATE FUNCTION pg_temp.upload(path text) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
 INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('finance-documents',path,jsonb_build_object('mimetype','application/pdf','size',1234)) $$;
CREATE TEMP TABLE doc_fixture (admin_id uuid, bank_id uuid, supplier_id uuid, noinv_id uuid, third_id uuid, today date, ids jsonb DEFAULT '{}');
INSERT INTO doc_fixture SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),(now() AT TIME ZONE 'America/Sao_Paulo')::date;
INSERT INTO auth.users(id,email) SELECT admin_id,admin_id::text||'@example.invalid' FROM doc_fixture;
INSERT INTO public.user_roles(user_id,role) SELECT admin_id,'admin'::app_role FROM doc_fixture;
INSERT INTO public.bank_accounts(id,name) SELECT bank_id,'LOCAL Banco' FROM doc_fixture;
INSERT INTO public.suppliers(id,name,issues_invoice) SELECT supplier_id,'LOCAL Pousada',true FROM doc_fixture;
INSERT INTO public.suppliers(id,name,issues_invoice,document_required) SELECT noinv_id,'LOCAL Guia',false,true FROM doc_fixture;
-- Fornecedor com conta bancária de outro titular (conta de terceiro).
INSERT INTO public.suppliers(id,name,cnpj) SELECT third_id,'LOCAL Agência','11222333000181' FROM doc_fixture;
INSERT INTO public.supplier_bank_accounts(supplier_id,holder_name,holder_document) SELECT third_id,'LOCAL Terceiro','52998224725' FROM doc_fixture;
GRANT SELECT,UPDATE ON doc_fixture TO authenticated;

DO $$ BEGIN
 PERFORM pg_temp.check_true((SELECT count(*)=11 FROM public.finance_document_statuses),'11 status da planilha');
 PERFORM pg_temp.check_true((SELECT array_agg(key ORDER BY key) FROM public.finance_document_statuses WHERE concludes)
  =ARRAY['conferido','conferido_ressalva','emitida','encerrado_sem_documento','encerrado_sem_nf'],'status que concluem');
 PERFORM pg_temp.check_true((SELECT NOT public AND file_size_limit=20971520 FROM storage.buckets WHERE id='finance-documents'),'arquivo privado, 20 MB');
 PERFORM pg_temp.check_true((SELECT bank_third_party FROM public.suppliers WHERE id=(SELECT third_id FROM doc_fixture)),'fixture: conta de terceiro');
END $$;

SELECT set_config('request.jwt.claim.sub',(SELECT admin_id::text FROM doc_fixture),true);
SELECT set_config('request.jwt.claims',(SELECT jsonb_build_object('sub',admin_id,'role','authenticated')::text FROM doc_fixture),true);
SET LOCAL ROLE authenticated;

-- Pagamento sem documento: status Pendente e pendência; fornecedor sem NF pede recibo; taxa e reembolso não geram.
DO $$ DECLARE f record;a jsonb;b jsonb;g jsonb;r jsonb;BEGIN SELECT * INTO f FROM doc_fixture;
 a:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Parcela 1 Pousada','amount','1000.00',
  'due_date',f.today,'supplier_id',f.supplier_id,'scope','corporate'),'local-doc-1'),'a');
 b:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Parcela 2 Pousada','amount','2000.00',
  'due_date',f.today,'supplier_id',f.supplier_id,'scope','corporate'),'local-doc-2'),'b');
 g:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Guia','amount','300.00',
  'due_date',f.today,'supplier_id',f.noinv_id,'scope','corporate'),'local-doc-3'),'g');
 PERFORM pg_temp.check_true(pg_temp.dstatus((a->>'id')::uuid) IS NULL,'conta não paga fica sem status');
 r:=pg_temp.ok(public.finance_command_v1('settlement.batch',jsonb_build_object('items',jsonb_build_array(
   jsonb_build_object('transaction_id',a->>'id','expected_version',1),jsonb_build_object('transaction_id',b->>'id','expected_version',1),
   jsonb_build_object('transaction_id',g->>'id','expected_version',1)),
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-doc-4'),'baixa em lote');
 PERFORM pg_temp.check_true(pg_temp.dstatus((a->>'id')::uuid)='pendente' AND pg_temp.pend('DOC_MISSING',(a->>'id')::uuid)='pendente','pago sem documento → Pendente + pendência');
 PERFORM pg_temp.check_true((SELECT x->>'next_action' LIKE 'Fornecedor não emite NF%documento exigido antes do pagamento.' AND x->>'responsible'='fornecedor' AND x->>'kind'='documento_fiscal'
  FROM pg_temp.prow('DOC_MISSING',(g->>'id')::uuid) x),'sem NF: pedir recibo');
 PERFORM pg_temp.check_true(pg_temp.pend('NFSE_MISSING',(a->>'id')::uuid) IS NULL,'conta a pagar não pede NFS-e');
 UPDATE doc_fixture SET ids=ids||jsonb_build_object('a',a->>'id','b',b->>'id','g',g->>'id');
END $$;

-- Uma nota cobrindo duas parcelas (como Vila Natur): Recebido; conferir fecha a pendência.
DO $$ DECLARE f record;d jsonb;r jsonb;BEGIN SELECT * INTO f FROM doc_fixture;
 r:=public.finance_command_v1('document.save',jsonb_build_object('storage_path','local/nao-existe.pdf','kind','nfse'),'local-doc-10');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','arquivo não enviado: '||r::text);
 r:=public.finance_command_v1('transaction.document_status',jsonb_build_object('transaction_id',f.ids->>'a','expected_version',pg_temp.ver((f.ids->>'a')::uuid),'status','conferido'),'local-doc-11');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','conferir sem documento: '||r::text);
 PERFORM pg_temp.upload('local/nota-pousada.pdf');
 PERFORM pg_temp.check_true((SELECT count(*)=1 FROM storage.objects WHERE bucket_id='finance-documents' AND name='local/nota-pousada.pdf'),'financeiro lê o arquivo');
 d:=pg_temp.ok(public.finance_command_v1('document.save',jsonb_build_object('storage_path','local/nota-pousada.pdf','kind','nfse','number','123',
  'issue_date',f.today,'issuer_name','LOCAL Pousada','issuer_document','11.222.333/0001-81','amount','3000.00','cbs','10.00',
  'links',jsonb_build_array(jsonb_build_object('transaction_id',f.ids->>'a'),jsonb_build_object('transaction_id',f.ids->>'b'))),'local-doc-12'),'nota');
 PERFORM pg_temp.check_true(d->>'file_name'='nota-pousada.pdf' AND d->>'issuer_document'='11222333000181' AND jsonb_array_length(d->'links')=2
  AND d->>'amount_difference' IS NULL,'nota com 2 lançamentos: '||d::text);
 PERFORM pg_temp.check_true(pg_temp.dstatus((f.ids->>'a')::uuid)='recebido' AND pg_temp.dstatus((f.ids->>'b')::uuid)='recebido','anexada → Recebido');
 r:=public.finance_command_v1('document.save',jsonb_build_object('storage_path','local/nota-pousada.pdf','kind','nfse'),'local-doc-13');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','arquivo já registrado: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('transaction.document_status',jsonb_build_object('transaction_id',f.ids->>'a','expected_version',pg_temp.ver((f.ids->>'a')::uuid),
  'status','conferido'),'local-doc-14'),'conferir');
 PERFORM pg_temp.check_true(r->>'document_status'='conferido' AND (r->>'document_concludes')::boolean AND (r->>'documents_count')::int=1,'linha conferida: '||r::text);
 PERFORM pg_temp.check_true(pg_temp.pend('DOC_MISSING',(f.ids->>'a')::uuid)='resolvido' AND pg_temp.pend('DOC_MISSING',(f.ids->>'b')::uuid)='pendente','só a conferida fecha');
 r:=pg_temp.ok(public.finance_query_v1('documents',jsonb_build_object('transaction_id',f.ids->>'b')),'documentos da parcela 2');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'rows')=1,'documento achado pelo lançamento');
 r:=pg_temp.ok(public.finance_query_v1('documents',jsonb_build_object('search','11222333')),'busca por CNPJ');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'rows')>=1,'busca por CNPJ');
 UPDATE doc_fixture SET ids=ids||jsonb_build_object('nota',d->>'id','nota_v',d->>'version');
END $$;

-- Pagamento maior que a nota (como Kairos): pendência de valor; conferir só com ressalva e observação.
DO $$ DECLARE f record;c jsonb;d jsonb;r jsonb;BEGIN SELECT * INTO f FROM doc_fixture;
 c:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Transfer','amount','500.00',
  'due_date',f.today,'supplier_id',f.supplier_id,'scope','corporate'),'local-doc-20'),'c');
 PERFORM pg_temp.upload('local/nota-transfer.pdf');
 d:=pg_temp.ok(public.finance_command_v1('document.save',jsonb_build_object('storage_path','local/nota-transfer.pdf','kind','nfse','amount','500.00',
  'links',jsonb_build_array(jsonb_build_object('transaction_id',c->>'id'))),'local-doc-21'),'nota antes do pagamento');
 PERFORM pg_temp.check_true(pg_temp.dstatus((c->>'id')::uuid)='recebido' AND pg_temp.pend('DOC_AMOUNT',(c->>'id')::uuid) IS NULL,'nota antes de pagar: sem pendência de valor');
 r:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',c->>'id','expected_version',pg_temp.ver((c->>'id')::uuid),'amount','560.72',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix','close',true,'difference_reason','Pedágio'),'local-doc-22'),'pagar a mais');
 PERFORM pg_temp.check_true(pg_temp.pend('DOC_AMOUNT',(c->>'id')::uuid)='pendente','pendência de valor diferente');
 PERFORM pg_temp.check_true((pg_temp.psource('doc_amount:'||(d->>'id'))->>'amount')::numeric=60.72,'diferença 60,72');
 PERFORM pg_temp.check_true((pg_temp.psource('doc_amount:'||(d->>'id'))->>'item') ~ ' · nota R\$ [0-9.]+,[0-9]{2} · pago R\$ [0-9.]+,[0-9]{2}$','texto da pendência em reais');
 PERFORM pg_temp.check_true(pg_temp.pend('DOC_MISSING',(c->>'id')::uuid)='pendente','documento recebido mas não conferido mantém a pendência');
 r:=public.finance_command_v1('transaction.document_status',jsonb_build_object('transaction_id',c->>'id','expected_version',pg_temp.ver((c->>'id')::uuid),'status','conferido'),'local-doc-23');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='ADJUSTMENT_REQUIRED','conferido bloqueado: '||r::text);
 r:=public.finance_command_v1('transaction.document_status',jsonb_build_object('transaction_id',c->>'id','expected_version',pg_temp.ver((c->>'id')::uuid),'status','conferido_ressalva'),'local-doc-24');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','ressalva sem observação: '||r::text);
 r:=pg_temp.ok(public.finance_command_v1('transaction.document_status',jsonb_build_object('transaction_id',c->>'id','expected_version',pg_temp.ver((c->>'id')::uuid),
  'status','conferido_ressalva','note','Pedágio pago a mais, sem nota'),'local-doc-25'),'ressalva');
 PERFORM pg_temp.check_true(pg_temp.pend('DOC_AMOUNT',(c->>'id')::uuid)='resolvido_ressalva' AND pg_temp.pend('DOC_MISSING',(c->>'id')::uuid)='resolvido_ressalva','fecham com ressalva');
 UPDATE doc_fixture SET ids=ids||jsonb_build_object('c',c->>'id');
END $$;

-- Conta de terceiro e encerrar sem NF.
DO $$ DECLARE f record;t jsonb;r jsonb;BEGIN SELECT * INTO f FROM doc_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Agência','amount','800.00',
  'due_date',f.today,'supplier_id',f.third_id,'scope','corporate'),'local-doc-30'),'t');
 r:=pg_temp.ok(public.finance_query_v1('payables.list',jsonb_build_object('tab','payable','search','LOCAL Agência')),'linha');
 PERFORM pg_temp.check_true((r#>>'{rows,0,third_party}')::boolean,'linha avisa conta de terceiro');
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','800.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-doc-31'),'pagar');
 PERFORM pg_temp.check_true(pg_temp.pend('THIRD_PARTY',(t->>'id')::uuid)='pendente','pendência de conta de terceiro');
 PERFORM pg_temp.check_true((SELECT x->>'priority'='alta' AND x->>'kind'='fiscal' FROM pg_temp.prow('THIRD_PARTY',(t->>'id')::uuid) x),'alta, fiscal');
 PERFORM pg_temp.ok(public.finance_command_v1('transaction.document_status',jsonb_build_object('transaction_id',t->>'id','expected_version',pg_temp.ver((t->>'id')::uuid),
  'status','encerrado_sem_nf','note','Fornecedor informal'),'local-doc-32'),'encerrar sem NF');
 PERFORM pg_temp.check_true(pg_temp.pend('THIRD_PARTY',(t->>'id')::uuid)='resolvido_sem_nf' AND pg_temp.pend('DOC_MISSING',(t->>'id')::uuid)='resolvido_sem_nf','fecham sem NF');
 r:=pg_temp.ok(public.finance_query_v1('payables.list',jsonb_build_object('tab','payable','document_status','pendente','search','LOCAL')),'filtro status documental');
 PERFORM pg_temp.check_true((SELECT bool_and(x->>'document_status'='pendente') AND bool_or(x->>'description'='LOCAL Guia') FROM jsonb_array_elements(r->'rows') x),'filtro por status documental: '||r::text);
END $$;

-- Recebimento: uma pendência de NFS-e por recebimento; a NFS-e de um recebimento fecha só o dele.
DO $$ DECLARE f record;t jsonb;r1 jsonb;r2 jsonb;d jsonb;r jsonb;BEGIN SELECT * INTO f FROM doc_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','receivable','description','LOCAL Comissão hotel','amount','400.00',
  'due_date',f.today,'counterparty_label','LOCAL Hotel','scope','corporate'),'local-doc-40'),'receber');
 r1:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','150.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-doc-41'),'recebimento 1');
 r2:=pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',(r1->>'version')::bigint,'amount','250.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-doc-42'),'recebimento 2');
 PERFORM pg_temp.check_true(pg_temp.pend('NFSE_MISSING',(t->>'id')::uuid)='pendente,pendente' AND pg_temp.pend('DOC_MISSING',(t->>'id')::uuid) IS NULL,'duas pendências de NFS-e');
 PERFORM pg_temp.upload('local/nfse-1.pdf');
 r:=public.finance_command_v1('document.save',jsonb_build_object('storage_path','local/nfse-1.pdf','kind','comprovante','direction','emitido'),'local-doc-43');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','comprovante não é emitido pela ATMOS: '||r::text);
 d:=pg_temp.ok(public.finance_command_v1('document.save',jsonb_build_object('storage_path','local/nfse-1.pdf','kind','nfse','direction','emitido','number','5','amount','150.00',
  'links',jsonb_build_array(jsonb_build_object('transaction_id',t->>'id','settlement_id',r1->>'settlement_id'))),'local-doc-44'),'NFS-e 5');
 PERFORM pg_temp.check_true(pg_temp.pend('NFSE_MISSING',(t->>'id')::uuid) IN ('resolvido,pendente','pendente,resolvido'),'só o recebimento 1 fecha: '||pg_temp.pend('NFSE_MISSING',(t->>'id')::uuid));
 PERFORM pg_temp.check_true(pg_temp.dstatus((t->>'id')::uuid)='emitida','NFS-e anexada → Emitida');
 r:=public.finance_command_v1('document.save',jsonb_build_object('document_id',d->>'id','expected_version',(d->>'version')::bigint,
  'links',jsonb_build_array(jsonb_build_object('transaction_id',t->>'id','settlement_id',gen_random_uuid()))),'local-doc-45');
 PERFORM pg_temp.check_true(r ? 'error','baixa de outro lançamento recusada');
 UPDATE doc_fixture SET ids=ids||jsonb_build_object('rec',t->>'id');
END $$;

-- DAS pago sem guia; guia anexada fecha; excluir a guia volta o status para Pendente.
DO $$ DECLARE f record;das uuid;d jsonb;r jsonb;BEGIN SELECT * INTO f FROM doc_fixture;
 das:=pg_temp.das_id(to_char(f.today,'YYYY-MM'));
 PERFORM pg_temp.check_true(das IS NOT NULL,'DAS previsto pelo recebimento');
 PERFORM pg_temp.ok(public.finance_command_v1('das.confirm',jsonb_build_object('transaction_id',das,'expected_version',pg_temp.ver(das),'amount','24.00'),'local-doc-50'),'DAS real');
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',das,'expected_version',pg_temp.ver(das),'amount','24.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-doc-51'),'pagar DAS');
 PERFORM pg_temp.check_true(pg_temp.pend('DAS_GUIDE',das)='pendente' AND pg_temp.pend('DOC_MISSING',das) IS NULL,'DAS pede a guia');
 PERFORM pg_temp.upload('local/guia-das.pdf');
 d:=pg_temp.ok(public.finance_command_v1('document.save',jsonb_build_object('storage_path','local/guia-das.pdf','kind','guia','links',jsonb_build_array(jsonb_build_object('transaction_id',das))),'local-doc-52'),'guia');
 PERFORM pg_temp.check_true(pg_temp.pend('DAS_GUIDE',das)='resolvido' AND pg_temp.dstatus(das)='recebido','guia fecha a pendência');
 r:=pg_temp.ok(public.finance_command_v1('document.delete',jsonb_build_object('document_id',d->>'id','expected_version',(d->>'version')::bigint),'local-doc-53'),'excluir guia');
 PERFORM pg_temp.check_true(r->>'storage_path'='local/guia-das.pdf' AND pg_temp.dstatus(das)='pendente','excluída → Pendente');
 PERFORM pg_temp.check_true(NOT pg_temp.doc_exists((d->>'id')::uuid),'documento excluído');
END $$;

-- Pendências manuais e lista da tela.
DO $$ DECLARE f record;p jsonb;r jsonb;auto uuid;BEGIN SELECT * INTO f FROM doc_fixture;
 p:=pg_temp.ok(public.finance_command_v1('pendency.save',jsonb_build_object('item','LOCAL NFC-e sem identificação da ATMOS','kind','documento_fiscal',
  'transaction_id',f.ids->>'b','responsible','fornecedor','amount','120.00'),'local-doc-60'),'manual');
 PERFORM pg_temp.check_true(NOT (p->>'automatic')::boolean AND p->>'situation'='pendente' AND p->>'transaction_description'='LOCAL Parcela 2 Pousada','manual criada');
 p:=pg_temp.ok(public.finance_command_v1('pendency.save',jsonb_build_object('pendency_id',p->>'id','expected_version',(p->>'version')::bigint,'priority','alta'),'local-doc-61'),'editar');
 r:=public.finance_command_v1('pendency.resolve',jsonb_build_object('pendency_id',p->>'id','expected_version',(p->>'version')::bigint,'situation','resolvido_ressalva'),'local-doc-62');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','ressalva pede observação');
 p:=pg_temp.ok(public.finance_command_v1('pendency.resolve',jsonb_build_object('pendency_id',p->>'id','expected_version',(p->>'version')::bigint,
  'situation','resolvido_ressalva','notes','Cupom aceito pelo contador'),'local-doc-63'),'resolver');
 PERFORM pg_temp.check_true(p->>'priority'='concluida' AND p->>'resolved_at' IS NOT NULL,'concluída');
 p:=pg_temp.ok(public.finance_command_v1('pendency.resolve',jsonb_build_object('pendency_id',p->>'id','expected_version',(p->>'version')::bigint,'situation','pendente'),'local-doc-64'),'reabrir');
 PERFORM pg_temp.check_true(p->>'situation'='pendente' AND p->>'resolved_at' IS NULL,'reaberta');
 PERFORM pg_temp.ok(public.finance_command_v1('pendency.delete',jsonb_build_object('pendency_id',p->>'id','expected_version',(p->>'version')::bigint),'local-doc-65'),'excluir manual');
 auto:=(pg_temp.prow('DOC_MISSING',(f.ids->>'b')::uuid)->>'id')::uuid;
 r:=public.finance_command_v1('pendency.delete',jsonb_build_object('pendency_id',auto,'expected_version',(pg_temp.prow('DOC_MISSING',(f.ids->>'b')::uuid)->>'finance_version')::bigint),'local-doc-66');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','automática não se exclui');
 r:=public.finance_command_v1('pendency.save',jsonb_build_object('pendency_id',auto,'expected_version',(pg_temp.prow('DOC_MISSING',(f.ids->>'b')::uuid)->>'finance_version')::bigint,'item','outro'),'local-doc-67');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','automática mantém o item');
 r:=pg_temp.ok(public.finance_query_v1('pendencies',jsonb_build_object('situation','abertas','kind','documento_fiscal')),'lista');
 PERFORM pg_temp.check_true((SELECT bool_and(x->>'situation' IN ('pendente','previsto') AND x->>'kind'='documento_fiscal') FROM jsonb_array_elements(r->'rows') x)
  AND (r#>>'{counts,abertas}')::int>=1,'lista filtrada com contadores');
 r:=pg_temp.ok(public.finance_query_v1('pendencies',jsonb_build_object('situation','concluidas','transaction_id',f.ids->>'c')),'arquivo');
 PERFORM pg_temp.check_true(jsonb_array_length(r->'rows')=2,'arquivo com as concluídas da conta');
END $$;

-- Cadastro do status documental.
DO $$ DECLARE r jsonb;s jsonb;BEGIN
 s:=pg_temp.ok(public.finance_command_v1('document_status.save',jsonb_build_object('label','Aguardando contador'),'local-doc-70'),'novo status');
 PERFORM pg_temp.check_true(s->>'key'='aguardando_contador' AND NOT (s->>'concludes')::boolean,'chave gerada pelo nome');
 r:=public.finance_command_v1('document_status.save',jsonb_build_object('key','conferido','expected_version',1,'concludes',false),'local-doc-71');
 PERFORM pg_temp.check_true(r#>>'{error,code}'='INVALID_REQUEST','status do sistema mantém a regra');
 r:=pg_temp.ok(public.finance_command_v1('document_status.save',jsonb_build_object('key','validar_iss','expected_version',1,'label','Validar ISS retido'),'local-doc-72'),'renomear');
 r:=pg_temp.ok(public.finance_query_v1('document.statuses','{}'),'lista');
 PERFORM pg_temp.check_true(r->'rows' @> '[{"key":"validar_iss","label":"Validar ISS retido"}]','renomeado');
END $$;

-- Lançamentos antigos: baixa anterior ao início da etapa não gera pendência para trás.
RESET ROLE;
UPDATE finance_private.settings SET doc_pendencies_since=now()+interval '1 day' WHERE singleton;
SET LOCAL ROLE authenticated;
DO $$ DECLARE f record;t jsonb;BEGIN SELECT * INTO f FROM doc_fixture;
 t:=pg_temp.ok(public.finance_command_v1('transaction.create',jsonb_build_object('type','payable','description','LOCAL Antigo','amount','90.00',
  'due_date',f.today,'supplier_id',f.supplier_id,'scope','corporate'),'local-doc-80'),'antigo');
 PERFORM pg_temp.ok(public.finance_command_v1('settlement.create',jsonb_build_object('transaction_id',t->>'id','expected_version',1,'amount','90.00',
  'effective_date',f.today,'bank_account_id',f.bank_id,'payment_method','Pix'),'local-doc-81'),'pagar');
 PERFORM pg_temp.check_true(pg_temp.pend('DOC_MISSING',(t->>'id')::uuid) IS NULL AND pg_temp.dstatus((t->>'id')::uuid) IS NULL,'sem pendência nem status para trás');
END $$;

ROLLBACK;
