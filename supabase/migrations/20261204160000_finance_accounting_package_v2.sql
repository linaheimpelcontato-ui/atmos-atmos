-- Etapa 8.4 — Pacote da contabilidade (decisão #18 item 4, §5.8).
-- Por mês: planilha (Resumo, DRE, Lançamentos, Movimentos, Conciliação, Pendências, Documentos) + notas e comprovantes
-- renomeados + extratos importados. Destino: pasta do Google Drive configurada (conta de serviço) ou .zip guardado no
-- arquivo privado. Cada envio é uma versão nova do mês, com histórico.
BEGIN;

-- 1. Arquivo privado do pacote e dos extratos importados (sem restrição de tipo; até 200 MB).
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('finance-accounting','finance-accounting',false,209715200,NULL)
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=NULL;
DROP POLICY IF EXISTS "Finance reads accounting files" ON storage.objects;
DROP POLICY IF EXISTS "Finance uploads accounting files" ON storage.objects;
CREATE POLICY "Finance reads accounting files" ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='finance-accounting' AND public.has_admin_module('financeiro'));
-- Só pacotes e extratos, nos caminhos esperados; ninguém apaga nem substitui (sem política de UPDATE/DELETE).
CREATE POLICY "Finance uploads accounting files" ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='finance-accounting' AND public.has_admin_module('financeiro') AND public.finance_role() IS DISTINCT FROM 'contabilidade'
  AND (name ~ '^extratos/[0-9a-f]{64}/[^/]+$' OR name ~ '^pacotes/[0-9]{4}-[0-9]{2}/v[0-9]+-[0-9a-f]{8}\.zip$'));

-- 2. Extrato importado guarda o arquivo original.
ALTER TABLE public.finance_bank_batches ADD COLUMN source_storage_path text
 CHECK (source_storage_path IS NULL OR source_storage_path ~ '^extratos/[0-9a-f]{64}/[^/]+$');

DO $$
DECLARE def text; a text;
BEGIN
 def:=pg_get_functiondef('finance_private.bank_preview_v2(jsonb)'::regprocedure);
 a:='r:=finance_private.bank_import(p-''ledger_balance''-''ledger_date'',false);';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.4: preview anchor'; END IF;
 def:=replace(def,a,'IF p->>''source_storage_path'' IS NOT NULL AND p->>''source_storage_path'' !~ ''^extratos/[0-9a-f]{64}/[^/]+$'' THEN
  RAISE EXCEPTION ''INVALID_REQUEST: source_storage_path'' USING ERRCODE=''22023''; END IF;
 r:=finance_private.bank_import(p-''ledger_balance''-''ledger_date''-''source_storage_path'',false);
 IF p->>''source_storage_path'' IS NOT NULL THEN
  UPDATE public.finance_bank_batches SET source_storage_path=p->>''source_storage_path'' WHERE id=(r->>''batch_id'')::uuid AND state=''preview'';
 END IF;');
 EXECUTE def;
END $$;

-- 3. Configuração: pasta do Drive (vazio = sai .zip para baixar).
CREATE TABLE public.finance_accounting_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 drive_folder_id text CHECK (drive_folder_id IS NULL OR drive_folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
 notes text,
 finance_version bigint NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid
);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_accounting_settings FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_accounting_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_accounting_settings FROM PUBLIC, anon, authenticated;
INSERT INTO public.finance_accounting_settings(singleton) VALUES (true);

-- 4. Histórico de envios (uma versão por envio do mês).
CREATE TABLE public.finance_accounting_packages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 month date NOT NULL CHECK (month=date_trunc('month',month)::date),
 version integer NOT NULL CHECK (version>0),
 destination text NOT NULL CHECK (destination IN ('zip','drive')),
 storage_path text CHECK (storage_path IS NULL OR storage_path ~ '^pacotes/[0-9]{4}-[0-9]{2}/v[0-9]+-[0-9a-f]{8}\.zip$'),
 drive_folder_id text,
 drive_folder_url text,
 file_count integer NOT NULL CHECK (file_count>=0),
 size_bytes bigint CHECK (size_bytes>=0),
 sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
 manifest jsonb NOT NULL DEFAULT '{}',
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (month,version),
 CHECK ((destination='zip' AND storage_path IS NOT NULL) OR (destination='drive' AND drive_folder_id IS NOT NULL))
);
ALTER TABLE public.finance_accounting_packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_accounting_packages FROM PUBLIC, anon, authenticated;

-- 5. Dados do pacote.
CREATE FUNCTION finance_private.month_label(m date) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT to_char(m,'MM')||' - '||(ARRAY['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'])[extract(month FROM m)::int];
$$;

-- Nome do arquivo no pacote: "AAAA-MM-DD Tipo Nº Emitente R$ valor.ext", sem caracteres proibidos.
CREATE FUNCTION finance_private.doc_package_name(d public.finance_documents) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT left(btrim(regexp_replace(regexp_replace(
   to_char(coalesce(d.issue_date,(d.created_at AT TIME ZONE 'America/Sao_Paulo')::date),'YYYY-MM-DD')||' '||
   CASE d.kind WHEN 'nfse' THEN 'NFS-e' WHEN 'nfe' THEN 'NF-e' WHEN 'nfce' THEN 'NFC-e' WHEN 'recibo' THEN 'Recibo' WHEN 'comprovante' THEN 'Comprovante'
    WHEN 'guia' THEN 'Guia' WHEN 'extrato' THEN 'Extrato' ELSE 'Documento' END||
   CASE WHEN d.direction='emitido' THEN ' emitida' ELSE '' END||
   coalesce(' '||nullif(btrim(d.number),''),'')||coalesce(' '||nullif(btrim(d.issuer_name),''),'')||
   coalesce(' R$ '||replace(d.amount::text,'.',','),''),
  '[\\/:*?"<>|\x01-\x1f]+','-','g'),'\s+',' ','g')),150)||
  coalesce(lower(substring(d.file_name FROM '(\.[A-Za-z0-9]{1,8})$')),'');
$$;

CREATE FUNCTION finance_private.accounting_package_data(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date; v_end date; v_dre jsonb; s jsonb; st jsonb; v_rows jsonb:='[]'; v_tx jsonb; v_mov jsonb; v_rec jsonb; v_pend jsonb; v_docs jsonb;
 v_files jsonb; v_stmt jsonb; v_missing_stmt integer; v_next integer; v_resumo jsonb; v_set public.finance_accounting_settings;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['month']);
 m:=finance_private.iso_date(p->>'month');
 IF m<>date_trunc('month',m)::date THEN RAISE EXCEPTION 'INVALID_REQUEST: first day of month' USING ERRCODE='22023'; END IF;
 v_end:=(m+interval '1 month')::date;

 -- DRE do mês (competência): seção, contas e subtotais na ordem do relatório.
 v_dre:=finance_private.dre_v2(jsonb_build_object('from',m,'to',v_end-1));
 FOR s IN SELECT x FROM jsonb_array_elements(v_dre->'sections') x LOOP
  v_rows:=v_rows||jsonb_build_array(jsonb_build_array('',s->>'label',(s->>'total')::numeric,(s->>'percent')::numeric));
  v_rows:=v_rows||coalesce((SELECT jsonb_agg(jsonb_build_array(coalesce(r->>'code',''),'   '||(r->>'name'),(r->>'total')::numeric,(r->>'percent')::numeric))
   FROM jsonb_array_elements(s->'rows') r),'[]');
  FOR st IN SELECT x FROM jsonb_array_elements(v_dre->'subtotals') x WHERE x->>'after'=s->>'key' LOOP
   v_rows:=v_rows||jsonb_build_array(jsonb_build_array('','= '||(st->>'label'),(st->>'total')::numeric,(st->>'percent')::numeric));
  END LOOP;
 END LOOP;
 FOR st IN SELECT x FROM jsonb_array_elements(v_dre->'subtotals') x
  WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_dre->'sections') y WHERE y->>'key'=x->>'after') LOOP
  v_rows:=v_rows||jsonb_build_array(jsonb_build_array('','= '||(st->>'label'),(st->>'total')::numeric,(st->>'percent')::numeric));
 END LOOP;

 -- Lançamentos com competência no mês.
 SELECT coalesce(jsonb_agg(jsonb_build_array(
   CASE t.type WHEN 'receivable' THEN 'A receber' ELSE 'A pagar' END,
   coalesce(sp.name,pr.name,(SELECT name FROM public.sellers WHERE id=t.seller_id),t.counterparty_label,''),
   coalesce(nullif(sp.cnpj,''),nullif(sp.cpf,''),pr.document,''),
   coalesce(t.description,''),coalesce(pj.name,''),coalesce(ca.code,''),coalesce(ca.name,''),
   to_char(t.competence_date,'MM/YYYY'),to_char(t.due_date,'DD/MM/YYYY'),t.amount,
   CASE WHEN t.finance_managed THEN finance_private.paid_amount(t.id) END,
   CASE finance_private.display_status(t) WHEN 'cancelado' THEN 'Cancelado' WHEN 'pago' THEN CASE t.type WHEN 'receivable' THEN 'Recebido' ELSE 'Pago' END
    WHEN 'vencido' THEN 'Vencido' WHEN 'parcial' THEN CASE t.type WHEN 'receivable' THEN 'Recebido parcial' ELSE 'Pago parcial' END
    WHEN 'a_vencer' THEN 'A vencer' ELSE 'Previsto' END,
   coalesce((SELECT label FROM public.finance_document_statuses WHERE key=finance_private.doc_status(t)),''),
   coalesce((SELECT string_agg(finance_private.doc_package_name(d),' | ' ORDER BY d.issue_date,d.id) FROM public.finance_document_links l
     JOIN public.finance_documents d ON d.id=l.document_id WHERE l.transaction_id=t.id),''),
   concat_ws(' · ',nullif(t.notes,''),nullif(t.closure_reason,''),nullif(t.document_note,'')))
  ORDER BY t.type DESC,t.due_date,t.id),'[]') INTO v_tx
 FROM public.financial_transactions t
 LEFT JOIN public.suppliers sp ON sp.id=t.supplier_id LEFT JOIN public.prospects pr ON pr.id=t.prospect_id
 LEFT JOIN public.finance_projects pj ON pj.id=t.project_id LEFT JOIN public.chart_of_accounts ca ON ca.id=t.account_id
 WHERE t.competence_date>=m AND t.competence_date<v_end;

 -- Movimentos de caixa: baixas com data no mês (estornos descontados).
 SELECT coalesce(jsonb_agg(jsonb_build_array(
   to_char(e.effective_date,'DD/MM/YYYY'),
   CASE WHEN e.bank_account_id IS NOT NULL THEN (SELECT name FROM public.bank_accounts WHERE id=e.bank_account_id)
    WHEN e.partner_id IS NOT NULL THEN 'Pago pela sócia ('||(SELECT name FROM public.finance_partners WHERE id=e.partner_id)||')'
    ELSE 'Crédito do cliente' END,
   CASE WHEN t.type='receivable' THEN finance_private.settlement_net(e) END,
   CASE WHEN t.type='payable' THEN finance_private.settlement_net(e) END,
   e.amount-finance_private.settlement_net(e),
   coalesce(sp.name,pr.name,(SELECT name FROM public.sellers WHERE id=t.seller_id),t.counterparty_label,''),
   coalesce(t.description,''),coalesce(ca.code,''),coalesce(ca.name,''),
   coalesce(e.payment_method,(SELECT name FROM public.finance_payment_methods WHERE id=e.payment_method_id),''),
   coalesce(to_char(t.competence_date,'MM/YYYY'),''),coalesce(pj.name,''),coalesce(e.reason,''))
  ORDER BY e.effective_date,e.created_at),'[]') INTO v_mov
 FROM public.finance_settlements e JOIN public.financial_transactions t ON t.id=e.transaction_id
 LEFT JOIN public.suppliers sp ON sp.id=t.supplier_id LEFT JOIN public.prospects pr ON pr.id=t.prospect_id
 LEFT JOIN public.finance_projects pj ON pj.id=t.project_id LEFT JOIN public.chart_of_accounts ca ON ca.id=t.account_id
 WHERE e.kind='payment' AND e.effective_date>=m AND e.effective_date<v_end;

 -- Conciliação do mês por conta (mesma regra da tela).
 SELECT coalesce(jsonb_agg(jsonb_build_array(x->>'bank_account_name',(x->>'opening')::numeric,(x->>'inflows')::numeric,(x->>'outflows')::numeric,
   (x->>'income')::numeric,(x->>'calculated')::numeric,(x->>'bank_balance')::numeric,(x->>'difference')::numeric,
   CASE x->>'situation' WHEN 'fechado' THEN 'Fechado' WHEN 'conferido' THEN 'Conferido' WHEN 'diferenca' THEN 'Com diferença' WHEN 'antes_abertura' THEN 'Antes da abertura'
    WHEN 'sem_saldo' THEN 'Sem saldo do banco' ELSE coalesce(x->>'situation','') END,
   (x->>'unmatched_lines')::int,(x->>'unmatched_settlements')::int,
   coalesce(to_char((x->>'closed_at')::timestamptz AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'),''))),'[]') INTO v_rec
 FROM jsonb_array_elements(finance_private.bank_months(jsonb_build_object('from',to_char(m,'YYYY-MM'),'to',to_char(m,'YYYY-MM')))->'rows') x;

 -- Pendências abertas e as do mês (qualquer situação).
 SELECT coalesce(jsonb_agg(jsonb_build_array(
   CASE d.priority WHEN 'alta' THEN 'Alta' WHEN 'media' THEN 'Média' WHEN 'programada' THEN 'Programada' ELSE 'Concluída' END,
   coalesce(to_char(d.competence_date,'MM/YYYY'),''),d.item,d.amount,initcap(replace(d.kind,'_',' ')),coalesce(d.next_action,''),
   initcap(coalesce(d.responsible,'')),
   CASE d.situation WHEN 'pendente' THEN 'Pendente' WHEN 'previsto' THEN 'Previsto' WHEN 'resolvido' THEN 'Resolvido'
    WHEN 'resolvido_ressalva' THEN 'Resolvido com ressalva' WHEN 'resolvido_sem_nf' THEN 'Resolvido sem NF' ELSE d.situation END,
   coalesce(d.notes,''))
  ORDER BY array_position(ARRAY['alta','media','programada','concluida'],d.priority),d.competence_date NULLS LAST,d.created_at),'[]') INTO v_pend
 FROM public.finance_pendencies d
 WHERE d.situation IN ('pendente','previsto') OR (d.competence_date>=m AND d.competence_date<v_end);

 -- Documentos do mês: emitidos no mês ou ligados a lançamento do mês ou a baixa do mês.
 WITH docs AS (
  SELECT DISTINCT d.* FROM public.finance_documents d
  WHERE (d.issue_date>=m AND d.issue_date<v_end)
   OR EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.financial_transactions t ON t.id=l.transaction_id
     WHERE l.document_id=d.id AND t.competence_date>=m AND t.competence_date<v_end)
   OR EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_settlements e ON e.id=l.settlement_id
     WHERE l.document_id=d.id AND e.effective_date>=m AND e.effective_date<v_end)
 ), named AS (
  SELECT d.*, finance_private.doc_package_name(d) AS base_name,
   row_number() OVER (PARTITION BY finance_private.doc_package_name(d) ORDER BY d.created_at,d.id) AS n FROM docs d
 ), final AS (
  SELECT n2.*, CASE WHEN n2.n=1 THEN n2.base_name
   ELSE regexp_replace(n2.base_name,'(\.[A-Za-z0-9]{1,8})?$',' ('||n2.n||')\1') END AS package_name FROM named n2
 )
 SELECT coalesce(jsonb_agg(jsonb_build_array(
   coalesce(to_char(f.issue_date,'DD/MM/YYYY'),''),
   CASE f.kind WHEN 'nfse' THEN 'NFS-e' WHEN 'nfe' THEN 'NF-e' WHEN 'nfce' THEN 'NFC-e' ELSE initcap(f.kind) END,
   CASE f.direction WHEN 'emitido' THEN 'Emitida' ELSE 'Recebida' END,coalesce(f.number,''),coalesce(f.issuer_name,''),coalesce(f.issuer_document,''),
   f.amount,f.cbs,f.ibs,coalesce((SELECT name FROM public.finance_projects WHERE id=f.project_id),''),
   coalesce((SELECT string_agg(coalesce(t.description,'')||' ('||to_char(t.due_date,'DD/MM/YYYY')||')',' | ' ORDER BY t.due_date)
     FROM public.finance_document_links l JOIN public.financial_transactions t ON t.id=l.transaction_id WHERE l.document_id=f.id),''),
   'Notas e comprovantes/'||f.package_name,coalesce(f.notes,'')) ORDER BY f.issue_date NULLS LAST,f.created_at),'[]'),
  coalesce(jsonb_agg(jsonb_build_object('bucket','finance-documents','path',f.storage_path,'name','Notas e comprovantes/'||f.package_name)
   ORDER BY f.issue_date NULLS LAST,f.created_at),'[]')
 INTO v_docs,v_files FROM final f;

 -- Extratos importados com linhas no mês (o arquivo só existe para importações a partir da 8.4).
 SELECT coalesce(jsonb_agg(jsonb_build_object('bucket','finance-accounting','path',b.source_storage_path,
   'name','Extratos/'||left(regexp_replace(ba.name||' - '||to_char(b.created_at AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD')||' - '||b.source_name,'[\\/:*?"<>|\x01-\x1f]+','-','g'),180))
   ORDER BY ba.name,b.created_at) FILTER (WHERE b.source_storage_path IS NOT NULL),'[]'),
  count(*) FILTER (WHERE b.source_storage_path IS NULL)
 INTO v_stmt,v_missing_stmt
 FROM public.finance_bank_batches b JOIN public.bank_accounts ba ON ba.id=b.bank_account_id
 WHERE b.state='confirmed' AND EXISTS(SELECT 1 FROM public.bank_reconciliation_lines l WHERE l.batch_id=b.id AND l.transaction_date>=m AND l.transaction_date<v_end);

 SELECT coalesce(max(version),0)+1 INTO v_next FROM public.finance_accounting_packages WHERE month=m;
 SELECT * INTO v_set FROM public.finance_accounting_settings WHERE singleton;

 v_resumo:=jsonb_build_array(
  jsonb_build_array('Mês',finance_private.month_label(m)||' / '||to_char(m,'YYYY')),
  jsonb_build_array('Versão do envio',v_next),
  jsonb_build_array('Gerado em',to_char(now() AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY HH24:MI')),
  jsonb_build_array('Gerado por',coalesce((SELECT coalesce(raw_user_meta_data->>'full_name',raw_user_meta_data->>'name',email) FROM auth.users WHERE id=auth.uid()),'')),
  jsonb_build_array('Receita bruta (competência)',(v_dre->>'gross_revenue')::numeric),
  jsonb_build_array('Resultado líquido gerencial',(SELECT (x->>'total')::numeric FROM jsonb_array_elements(v_dre->'subtotals') x WHERE x->>'key'='net_result')),
  jsonb_build_array('Lançamentos com competência no mês',jsonb_array_length(v_tx)),
  jsonb_build_array('Movimentos de caixa no mês',jsonb_array_length(v_mov)),
  jsonb_build_array('Pendências abertas',(SELECT count(*) FROM public.finance_pendencies WHERE situation IN ('pendente','previsto'))),
  jsonb_build_array('Documentos',jsonb_array_length(v_docs)),
  jsonb_build_array('Extratos no pacote',jsonb_array_length(v_stmt)),
  jsonb_build_array('Extratos importados sem arquivo guardado',v_missing_stmt),
  jsonb_build_array('Contas sem classificação na DRE',(v_dre#>>'{pending_counts,unclassified}')::int),
  jsonb_build_array('Lançamentos sem competência',(v_dre#>>'{pending_counts,missing_competence}')::int))
  ||coalesce((SELECT jsonb_agg(jsonb_build_array('Conciliação · '||(r->>0),r->>8)) FROM jsonb_array_elements(v_rec) r),'[]');

 RETURN jsonb_build_object('month',m,'year',to_char(m,'YYYY'),'month_label',finance_private.month_label(m),'next_version',v_next,
  'drive_folder_id',v_set.drive_folder_id,
  'sheets',jsonb_build_array(
   jsonb_build_object('name','Resumo','columns',jsonb_build_array('Item','Valor'),'rows',v_resumo),
   jsonb_build_object('name','DRE','columns',jsonb_build_array('Código','Conta','Valor','% da receita bruta'),'rows',v_rows),
   jsonb_build_object('name','Lançamentos','columns',jsonb_build_array('Tipo','Contraparte','CPF/CNPJ','Descrição','Projeto','Código da conta','Conta',
    'Competência','Vencimento','Valor previsto','Valor realizado','Situação','Status documental','Documentos','Observações'),'rows',v_tx),
   jsonb_build_object('name','Movimentos','columns',jsonb_build_array('Data','Conta / origem','Entrada','Saída','Estornado','Contraparte','Descrição',
    'Código da conta','Conta','Forma','Competência','Projeto','Motivo'),'rows',v_mov),
   jsonb_build_object('name','Conciliação','columns',jsonb_build_array('Conta','Saldo inicial','Entradas','Saídas','Rendimento','Saldo calculado',
    'Saldo do banco','Diferença','Situação','Linhas sem vínculo','Baixas sem linha','Fechado em'),'rows',v_rec),
   jsonb_build_object('name','Pendências','columns',jsonb_build_array('Prioridade','Competência','Item','Valor','Tipo','Próxima ação','Responsável',
    'Situação','Observações'),'rows',v_pend),
   jsonb_build_object('name','Documentos','columns',jsonb_build_array('Emissão','Tipo','Recebida/Emitida','Número','Emitente','CPF/CNPJ','Valor','CBS','IBS',
    'Projeto','Lançamentos','Arquivo no pacote','Observações'),'rows',v_docs)),
  'files',v_files||v_stmt);
END $$;

CREATE FUNCTION finance_private.accounting_package_json(k public.finance_accounting_packages) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',k.id,'month',k.month,'version',k.version,'destination',k.destination,'storage_path',k.storage_path,
  'drive_folder_id',k.drive_folder_id,'drive_folder_url',k.drive_folder_url,'file_count',k.file_count,'size_bytes',k.size_bytes,'sha256',k.sha256,
  'manifest',k.manifest,'created_at',k.created_at,
  'created_by_name',(SELECT coalesce(raw_user_meta_data->>'full_name',raw_user_meta_data->>'name',email) FROM auth.users WHERE id=k.created_by));
$$;

CREATE FUNCTION finance_private.accounting_packages(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['month']);
 IF p->>'month' IS NOT NULL THEN m:=finance_private.iso_date(p->>'month'); END IF;
 RETURN jsonb_build_object('rows',coalesce((SELECT jsonb_agg(finance_private.accounting_package_json(k) ORDER BY k.month DESC,k.version DESC)
  FROM (SELECT * FROM public.finance_accounting_packages WHERE m IS NULL OR month=m ORDER BY month DESC,version DESC LIMIT 200) k),'[]'),
  'settings',(SELECT jsonb_build_object('drive_folder_id',drive_folder_id,'notes',notes,'version',finance_version) FROM public.finance_accounting_settings WHERE singleton));
END $$;

CREATE FUNCTION finance_private.accounting_package_register(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date; k public.finance_accounting_packages;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['month','version','destination','storage_path','drive_folder_id','drive_folder_url','file_count','size_bytes','sha256','manifest']);
 m:=finance_private.iso_date(p->>'month');
 IF m<>date_trunc('month',m)::date THEN RAISE EXCEPTION 'INVALID_REQUEST: first day of month' USING ERRCODE='22023'; END IF;
 IF coalesce(p->>'version','') !~ '^[1-9][0-9]{0,5}$' OR coalesce(p->>'file_count','') !~ '^[0-9]{1,6}$'
  OR p->>'destination' NOT IN ('zip','drive') OR jsonb_typeof(coalesce(p->'manifest','{}'))<>'object' THEN
  RAISE EXCEPTION 'INVALID_REQUEST: package' USING ERRCODE='22023'; END IF;
 IF p->>'destination'='zip' AND (p->>'storage_path' IS NULL OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='finance-accounting' AND name=p->>'storage_path')) THEN
  RAISE EXCEPTION 'INVALID_REQUEST: package file not found' USING ERRCODE='22023'; END IF;
 IF p->>'destination'='drive' AND coalesce(p->>'drive_folder_id','') !~ '^[A-Za-z0-9_-]{10,200}$' THEN
  RAISE EXCEPTION 'INVALID_REQUEST: drive folder' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('finance-accounting-package'),(extract(year FROM m)*100+extract(month FROM m))::int);
 IF EXISTS(SELECT 1 FROM public.finance_accounting_packages WHERE month=m AND version=(p->>'version')::int) THEN
  RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 INSERT INTO public.finance_accounting_packages(month,version,destination,storage_path,drive_folder_id,drive_folder_url,file_count,size_bytes,sha256,manifest,created_by)
 VALUES (m,(p->>'version')::int,p->>'destination',CASE WHEN p->>'destination'='zip' THEN p->>'storage_path' END,
  CASE WHEN p->>'destination'='drive' THEN p->>'drive_folder_id' END,
  CASE WHEN p->>'destination'='drive' THEN 'https://drive.google.com/drive/folders/'||(p->>'drive_folder_id') END,
  (p->>'file_count')::int,(p->>'size_bytes')::bigint,p->>'sha256',coalesce(p->'manifest','{}'),auth.uid()) RETURNING * INTO k;
 RETURN finance_private.accounting_package_json(k);
END $$;

CREATE FUNCTION finance_private.accounting_settings_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v public.finance_accounting_settings; v_folder text;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['expected_version','drive_folder_id','notes']);
 SELECT * INTO v FROM public.finance_accounting_settings WHERE singleton FOR UPDATE;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM v.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 -- Aceita o ID ou o link da pasta.
 v_folder:=nullif(btrim(coalesce(substring(p->>'drive_folder_id' FROM 'folders/([A-Za-z0-9_-]+)'),p->>'drive_folder_id')),'');
 IF p ? 'drive_folder_id' AND v_folder IS NOT NULL AND v_folder !~ '^[A-Za-z0-9_-]{10,200}$' THEN
  RAISE EXCEPTION 'INVALID_REQUEST: drive_folder_id' USING ERRCODE='22023'; END IF;
 UPDATE public.finance_accounting_settings SET drive_folder_id=CASE WHEN p ? 'drive_folder_id' THEN v_folder ELSE drive_folder_id END,
  notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END,updated_at=now(),updated_by=auth.uid() WHERE singleton RETURNING * INTO v;
 RETURN jsonb_build_object('drive_folder_id',v.drive_folder_id,'notes',v.notes,'version',v.finance_version);
END $$;

REVOKE ALL ON FUNCTION finance_private.month_label(date),finance_private.doc_package_name(public.finance_documents),
 finance_private.accounting_package_data(jsonb),finance_private.accounting_package_json(public.finance_accounting_packages),
 finance_private.accounting_packages(jsonb),finance_private.accounting_package_register(jsonb),finance_private.accounting_settings_save(jsonb)
 FROM PUBLIC,anon,authenticated;

-- 6. Despachantes e permissões: montar e registrar = sócio e Financeiro; histórico = também a Contabilidade; pasta = só sócio.
DO $$
DECLARE def text; a text;
BEGIN
 def:=pg_get_functiondef('finance_private.authorize_command(text,jsonb)'::regprocedure);
 a:='IF action=''team.role.save'' THEN';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.4: authorize anchor'; END IF;
 def:=replace(def,a,'IF action IN (''team.role.save'',''accounting.settings.save'') THEN');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 a:='WHEN ''tax_regime.save'' THEN';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.4: command anchor'; END IF;
 def:=replace(def,a,'WHEN ''accounting.package.register'' THEN v_result:=finance_private.accounting_package_register(p_payload);
   WHEN ''accounting.settings.save'' THEN v_result:=finance_private.accounting_settings_save(p_payload);
   '||a);
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 a:='''signed.contracts'',''upload.authorize'')';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.4: query role anchor'; END IF;
 def:=replace(def,a,'''signed.contracts'',''upload.authorize'',''accounting.package_data'')');
 a:='WHEN ''upload.authorize'' THEN';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.4: query anchor'; END IF;
 def:=replace(def,a,'WHEN ''accounting.package_data'' THEN v_result:=finance_private.accounting_package_data(p_payload);
  WHEN ''accounting.packages'' THEN v_result:=finance_private.accounting_packages(p_payload);
  '||a);
 EXECUTE def;
END $$;

COMMIT;
