-- Etapa 5.1 (decisão #15, §5.6/§5.13): documentos e pendências no servidor.
-- Arquivo privado de documentos (notas, recibos, comprovantes, guias, extratos), uma nota para vários lançamentos,
-- status documental configurável, pendências automáticas que nascem e fecham sozinhas e pendências manuais.

-- 1. Arquivo privado (download só por link temporário; XML só guardado — leitura automática na Fase 2).
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('finance-documents','finance-documents',false,20971520,
 ARRAY['application/pdf','application/xml','text/xml','image/jpeg','image/png','image/webp','image/heic','image/heif'])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;

-- 2. Status documental (lista configurável; os 11 da planilha).
CREATE TABLE public.finance_document_statuses (
 key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
 label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
 concludes boolean NOT NULL DEFAULT false,
 sort_order integer NOT NULL DEFAULT 100,
 is_active boolean NOT NULL DEFAULT true,
 is_system boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 finance_version bigint NOT NULL DEFAULT 1
);
COMMENT ON TABLE public.finance_document_statuses IS 'Status documental do lançamento (§5.5/§5.13). "concludes" = fecha as pendências de documento do lançamento.';
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_document_statuses FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_document_statuses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_document_statuses FROM anon, authenticated;
INSERT INTO public.finance_document_statuses(key,label,concludes,sort_order,is_system) VALUES
 ('pendente','Pendente',false,10,true),
 ('recebido','Recebido',false,20,true),
 ('foto_recebida','Foto recebida',false,30,false),
 ('validar_iss','Validar ISS',false,40,false),
 ('validar_contador','Validar contador',false,50,false),
 ('pago','Pago',false,60,false),
 ('conferido','Conferido',true,70,true),
 ('conferido_ressalva','Conferido com ressalva',true,80,true),
 ('emitida','Emitida',true,90,true),
 ('encerrado_sem_nf','Encerrado sem NF',true,100,false),
 ('encerrado_sem_documento','Encerrado sem documento fiscal',true,110,false);

ALTER TABLE public.financial_transactions
 ADD COLUMN document_status text REFERENCES public.finance_document_statuses(key) ON UPDATE CASCADE ON DELETE RESTRICT,
 ADD COLUMN document_note text CHECK (length(document_note) <= 1000),
 ADD COLUMN document_checked_at timestamptz,
 ADD COLUMN document_checked_by uuid;
CREATE INDEX financial_transactions_document_status_idx ON public.financial_transactions(document_status);

-- Pendências de documento só a partir desta etapa (lançamentos antigos não geram pendência para trás).
ALTER TABLE finance_private.settings ADD COLUMN doc_pendencies_since timestamptz NOT NULL DEFAULT now();

-- 3. Documentos e ligações (uma nota pode cobrir vários lançamentos; um lançamento pode ter vários documentos).
CREATE TABLE public.finance_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK (kind IN ('nfse','nfe','nfce','recibo','comprovante','guia','extrato','outro')),
 direction text NOT NULL DEFAULT 'recebido' CHECK (direction IN ('recebido','emitido')),
 number text CHECK (length(number) <= 60),
 issue_date date,
 issuer_name text CHECK (length(issuer_name) <= 200),
 issuer_document text CHECK (issuer_document ~ '^([0-9]{11}|[0-9]{14})$'),
 amount numeric(14,2) CHECK (amount >= 0),
 tax_base numeric(14,2) CHECK (tax_base >= 0),
 cbs numeric(14,2) CHECK (cbs >= 0),
 ibs numeric(14,2) CHECK (ibs >= 0),
 storage_path text NOT NULL UNIQUE CHECK (length(storage_path) BETWEEN 3 AND 500),
 file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 300),
 mime_type text,
 size_bytes bigint,
 project_id uuid REFERENCES public.finance_projects(id) ON DELETE RESTRICT,
 notes text CHECK (length(notes) <= 2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid DEFAULT auth.uid(),
 finance_version bigint NOT NULL DEFAULT 1
);
COMMENT ON TABLE public.finance_documents IS 'Documentos do financeiro (§5.6, aba Arquivo-Documentos): arquivo no bucket privado finance-documents + dados preenchidos à mão. CBS/IBS só guardados (crédito na Etapa 8).';
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_documents FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_documents FROM anon, authenticated;

CREATE TABLE public.finance_document_links (
 document_id uuid NOT NULL REFERENCES public.finance_documents(id) ON DELETE CASCADE,
 transaction_id uuid NOT NULL REFERENCES public.financial_transactions(id) ON DELETE RESTRICT,
 settlement_id uuid REFERENCES public.finance_settlements(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid DEFAULT auth.uid(),
 PRIMARY KEY (document_id, transaction_id)
);
CREATE INDEX finance_document_links_tx_idx ON public.finance_document_links(transaction_id);
ALTER TABLE public.finance_document_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_document_links FROM anon, authenticated;

-- Arquivo apagável só enquanto não está registrado como documento.
CREATE FUNCTION public.finance_document_registered(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.finance_documents WHERE storage_path=p_path);
$$;
REVOKE ALL ON FUNCTION public.finance_document_registered(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_document_registered(text) TO authenticated;

DROP POLICY IF EXISTS "Finance reads documents" ON storage.objects;
DROP POLICY IF EXISTS "Finance uploads documents" ON storage.objects;
DROP POLICY IF EXISTS "Finance removes unregistered documents" ON storage.objects;
CREATE POLICY "Finance reads documents" ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='finance-documents' AND public.has_admin_module('financeiro'));
CREATE POLICY "Finance uploads documents" ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='finance-documents' AND public.has_admin_module('financeiro'));
CREATE POLICY "Finance removes unregistered documents" ON storage.objects FOR DELETE TO authenticated
 USING (bucket_id='finance-documents' AND public.has_admin_module('financeiro') AND NOT public.finance_document_registered(name));

-- 4. Regras auxiliares.
CREATE FUNCTION finance_private.fiscal_kind(k text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT k IN ('nfse','nfe','nfce','recibo'); $$;

-- Valor líquido de uma baixa (descontados os estornos).
CREATE FUNCTION finance_private.settlement_net(e public.finance_settlements) RETURNS numeric
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT e.amount-coalesce((SELECT sum(c.amount) FROM public.finance_settlements c WHERE c.reverses_id=e.id),0);
$$;

-- Lançamento precisa de documento: contas a pagar (menos taxa da maquininha e reembolso à sócia), DAS (guia) e recebimentos (NFS-e da ATMOS).
CREATE FUNCTION finance_private.needs_document(t public.financial_transactions) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$
 SELECT t.finance_managed AND coalesce(t.origin_type,'') NOT IN ('payment_fee','partner_refund');
$$;

-- Status documental efetivo: o gravado; sem gravado, "Pendente" quando a conta que precisa de documento teve baixa nova
-- (calculado, não gravado: a baixa não muda a versão da conta).
CREATE FUNCTION finance_private.doc_status(t public.financial_transactions) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(t.document_status,CASE WHEN finance_private.needs_document(t) AND finance_private.paid_amount(t.id)>0
  AND EXISTS(SELECT 1 FROM public.finance_settlements e WHERE e.transaction_id=t.id AND e.kind='payment'
   AND e.created_at>=(SELECT doc_pendencies_since FROM finance_private.settings WHERE singleton)) THEN 'pendente' END);
$$;

CREATE FUNCTION finance_private.resolution_for(v_status text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE v_status WHEN 'conferido_ressalva' THEN 'resolvido_ressalva' WHEN 'encerrado_sem_nf' THEN 'resolvido_sem_nf'
  WHEN 'encerrado_sem_documento' THEN 'resolvido_sem_nf' ELSE 'resolvido' END;
$$;

-- Nota com valor diferente do pago: compara a nota com a soma paga dos lançamentos ligados, quando todos já foram quitados.
CREATE FUNCTION finance_private.doc_mismatch(d public.finance_documents) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT CASE WHEN finance_private.fiscal_kind(d.kind) AND d.amount IS NOT NULL AND count(*)>0
   AND bool_and(t.status='paid') AND sum(finance_private.paid_amount(t.id))<>d.amount
  THEN sum(finance_private.paid_amount(t.id))-d.amount END
 FROM public.finance_document_links l JOIN public.financial_transactions t ON t.id=l.transaction_id
 WHERE l.document_id=d.id AND t.status NOT IN ('cancelled','canceled');
$$;

CREATE FUNCTION finance_private.doc_amount_refresh(did uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.finance_documents; diff numeric; all_concl boolean; any_ressalva boolean; tx public.financial_transactions;
BEGIN
 SELECT * INTO d FROM public.finance_documents WHERE id=did;
 IF d.id IS NULL THEN RETURN; END IF;
 diff:=finance_private.doc_mismatch(d);
 SELECT coalesce(bool_and(coalesce(s.concludes,false)),false),coalesce(bool_or(t.document_status='conferido_ressalva'),false)
  INTO all_concl,any_ressalva
  FROM public.finance_document_links l JOIN public.financial_transactions t ON t.id=l.transaction_id
  LEFT JOIN public.finance_document_statuses s ON s.key=t.document_status WHERE l.document_id=d.id;
 IF diff IS NOT NULL AND NOT all_concl THEN
  SELECT t.* INTO tx FROM public.finance_document_links l JOIN public.financial_transactions t ON t.id=l.transaction_id
   WHERE l.document_id=d.id ORDER BY t.due_date,t.id LIMIT 1;
  INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,code,automatic,source_key)
  VALUES('media',coalesce(tx.competence_date,date_trunc('month',tx.due_date)::date),
   left('Nota com valor diferente do pago: '||upper(d.kind)||coalesce(' '||d.number,'')||' · nota '||d.amount::text||' · pago '||(d.amount+diff)::text,500),
   diff,'documento_fiscal','Pedir nota complementar ou conferir com ressalva, explicando a diferença.','atmos','pendente',
   coalesce(d.project_id,tx.project_id),tx.proposal_id,tx.id,'DOC_AMOUNT',true,'doc_amount:'||d.id)
  ON CONFLICT (source_key) DO UPDATE SET amount=EXCLUDED.amount,item=EXCLUDED.item
   WHERE finance_pendencies.situation IN ('pendente','previsto');
 ELSE
  UPDATE public.finance_pendencies SET situation=CASE WHEN diff IS NOT NULL OR any_ressalva THEN 'resolvido_ressalva' ELSE 'resolvido' END,
   priority='concluida',resolved_at=now(),resolved_by=auth.uid()
  WHERE source_key='doc_amount:'||d.id AND automatic AND situation IN ('pendente','previsto');
 END IF;
END $$;

-- 5. Pendências automáticas e status documental automático de um lançamento.
CREATE FUNCTION finance_private.doc_refresh(tid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t public.financial_transactions; s public.suppliers; e public.finance_settlements; v_since timestamptz; v_paid numeric; v_new boolean;
 v_concl boolean; v_sit text; v_month date; v_out boolean; v_has_doc boolean; v_has_nfse boolean; v_has_guia boolean; v_status text; did uuid;
BEGIN
 SELECT * INTO t FROM public.financial_transactions WHERE id=tid;
 IF t.id IS NULL OR NOT finance_private.needs_document(t) THEN RETURN; END IF;
 SELECT doc_pendencies_since INTO v_since FROM finance_private.settings WHERE singleton;
 v_paid:=finance_private.paid_amount(t.id);
 v_new:=EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=t.id AND kind='payment' AND created_at>=v_since);
 v_out:=t.type IN ('payable','commission_out');
 v_month:=coalesce(t.competence_date,date_trunc('month',t.due_date)::date);
 v_has_doc:=EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_documents d ON d.id=l.document_id
  WHERE l.transaction_id=t.id AND d.kind NOT IN ('comprovante','extrato'));
 v_has_nfse:=EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_documents d ON d.id=l.document_id
  WHERE l.transaction_id=t.id AND d.kind='nfse' AND d.direction='emitido');
 v_has_guia:=EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_documents d ON d.id=l.document_id
  WHERE l.transaction_id=t.id AND d.kind='guia');

 -- Status automático: sem documento = Pendente (só baixas novas); documento anexado = Recebido; NFS-e emitida = Emitida.
 v_status:=t.document_status;
 IF v_status IS NULL OR v_status='pendente' THEN
  IF NOT v_out AND v_has_nfse THEN v_status:='emitida';
  ELSIF v_out AND v_has_doc THEN v_status:='recebido';
  END IF;
 ELSIF (v_status='recebido' AND NOT v_has_doc) OR (v_status='emitida' AND NOT v_has_nfse) THEN
  v_status:=NULL;
 END IF;
 IF v_status IS DISTINCT FROM t.document_status THEN
  UPDATE public.financial_transactions SET document_status=v_status WHERE id=t.id RETURNING * INTO t;
 END IF;
 SELECT coalesce(concludes,false) INTO v_concl FROM public.finance_document_statuses WHERE key=t.document_status;
 v_concl:=coalesce(v_concl,false);
 v_sit:=finance_private.resolution_for(t.document_status);

 IF v_out AND coalesce(t.origin_type,'')<>'das' THEN
  SELECT * INTO s FROM public.suppliers WHERE id=t.supplier_id;
  -- Pagamento sem documento (fecha quando o documento é conferido ou encerrado).
  IF v_paid>0 AND v_new AND NOT v_concl THEN
   INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,code,automatic,source_key)
   VALUES('media',v_month,left('Documento do pagamento: '||t.description,500),v_paid,'documento_fiscal',
    left(CASE WHEN s.issues_invoice IS FALSE THEN 'Fornecedor não emite NF: pedir recibo e anexar, ou encerrar sem NF.'
     ELSE 'Pedir a nota fiscal (ou recibo) e anexar; depois conferir.' END||CASE WHEN s.document_required THEN ' Fornecedor com documento exigido antes do pagamento.' ELSE '' END,1000),
    'fornecedor','pendente',t.project_id,t.proposal_id,t.id,'DOC_MISSING',true,'doc_missing:'||t.id)
   ON CONFLICT (source_key) DO UPDATE SET amount=EXCLUDED.amount WHERE finance_pendencies.situation IN ('pendente','previsto');
  END IF;
  UPDATE public.finance_pendencies SET situation=CASE WHEN v_concl THEN v_sit ELSE 'resolvido' END,priority='concluida',resolved_at=now(),resolved_by=auth.uid(),
   notes=CASE WHEN NOT v_concl THEN left(coalesce(notes||' · ','')||'Pagamento estornado.',2000) ELSE notes END
  WHERE source_key='doc_missing:'||t.id AND automatic AND situation IN ('pendente','previsto') AND (v_concl OR v_paid=0);
  -- Pagamento para conta de terceiro (alerta na baixa; fecha quando o documento é conferido).
  IF v_paid>0 AND v_new AND NOT v_concl AND coalesce(s.bank_third_party,false)
   AND EXISTS(SELECT 1 FROM public.finance_settlements WHERE transaction_id=t.id AND kind='payment' AND bank_account_id IS NOT NULL AND created_at>=v_since) THEN
   INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,code,automatic,source_key)
   VALUES('alta',v_month,left('Pagamento para conta de terceiro: '||t.description,500),v_paid,'fiscal',
    'Conferir que quem recebeu é quem emitiu a nota; registrar a justificativa ao conferir.','atmos','pendente',
    t.project_id,t.proposal_id,t.id,'THIRD_PARTY',true,'third_party:'||t.id)
   ON CONFLICT (source_key) DO NOTHING;
  END IF;
  UPDATE public.finance_pendencies SET situation=CASE WHEN v_concl THEN v_sit ELSE 'resolvido' END,priority='concluida',resolved_at=now(),resolved_by=auth.uid()
  WHERE source_key='third_party:'||t.id AND automatic AND situation IN ('pendente','previsto') AND (v_concl OR v_paid=0);
 END IF;

 -- DAS pago sem a guia.
 IF t.origin_type='das' THEN
  IF v_paid>0 AND v_new AND NOT v_has_guia AND NOT v_concl THEN
   INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,next_action,responsible,situation,project_id,transaction_id,code,automatic,source_key)
   VALUES('media',v_month,left('Guia do DAS paga sem anexo: '||t.description,500),v_paid,'tributo','Anexar a guia do DAS (e o comprovante).','contador','pendente',
    t.project_id,t.id,'DAS_GUIDE',true,'das_guide:'||t.id)
   ON CONFLICT (source_key) DO NOTHING;
  END IF;
  UPDATE public.finance_pendencies SET situation=CASE WHEN v_concl THEN v_sit ELSE 'resolvido' END,priority='concluida',resolved_at=now(),resolved_by=auth.uid()
  WHERE source_key='das_guide:'||t.id AND automatic AND situation IN ('pendente','previsto') AND (v_has_guia OR v_concl OR v_paid=0);
 END IF;

 -- Recebimento sem NFS-e da ATMOS: uma pendência por recebimento.
 IF NOT v_out THEN
  FOR e IN SELECT * FROM public.finance_settlements x WHERE x.transaction_id=t.id AND x.kind='payment' AND x.created_at>=v_since LOOP
   IF finance_private.settlement_net(e)>0 AND NOT (v_concl AND t.document_status<>'emitida') AND NOT EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_documents d ON d.id=l.document_id
     WHERE l.transaction_id=t.id AND d.kind='nfse' AND d.direction='emitido' AND (l.settlement_id IS NULL OR l.settlement_id=e.id)) THEN
    INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,code,automatic,source_key)
    VALUES('media',date_trunc('month',e.effective_date)::date,left('Recebimento sem NFS-e da ATMOS: '||t.description,500),finance_private.settlement_net(e),'fiscal',
     'Emitir a NFS-e deste recebimento e anexar.','atmos','pendente',t.project_id,t.proposal_id,t.id,'NFSE_MISSING',true,'nfse:'||e.id)
    ON CONFLICT (source_key) DO NOTHING;
   END IF;
  END LOOP;
  UPDATE public.finance_pendencies dp SET situation=CASE WHEN v_concl AND t.document_status<>'emitida' THEN v_sit ELSE 'resolvido' END,priority='concluida',resolved_at=now(),resolved_by=auth.uid()
  WHERE dp.code='NFSE_MISSING' AND dp.automatic AND dp.transaction_id=t.id AND dp.situation IN ('pendente','previsto')
   AND ((v_concl AND t.document_status<>'emitida') OR EXISTS(SELECT 1 FROM public.finance_settlements es WHERE es.transaction_id=t.id AND 'nfse:'||es.id::text=dp.source_key
    AND (finance_private.settlement_net(es)<=0 OR EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_documents d ON d.id=l.document_id
     WHERE l.transaction_id=t.id AND d.kind='nfse' AND d.direction='emitido' AND (l.settlement_id IS NULL OR l.settlement_id=es.id)))));
 END IF;

 FOR did IN SELECT document_id FROM public.finance_document_links WHERE transaction_id=t.id LOOP
  PERFORM finance_private.doc_amount_refresh(did);
 END LOOP;
END $$;

-- Toda baixa nova (e todo estorno) reavalia o lançamento.
CREATE FUNCTION finance_private.settlement_doc_refresh() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM finance_private.doc_refresh(NEW.transaction_id);
 RETURN NULL;
END $$;
CREATE TRIGGER finance_settlement_doc_refresh AFTER INSERT ON public.finance_settlements FOR EACH ROW EXECUTE FUNCTION finance_private.settlement_doc_refresh();
-- A conta só vira "paga" depois da baixa: reavalia quando o status muda (nota com valor diferente compara contas quitadas).
CREATE FUNCTION finance_private.title_doc_refresh() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM finance_private.doc_refresh(NEW.id);
 RETURN NULL;
END $$;
CREATE TRIGGER finance_title_doc_refresh AFTER UPDATE OF status, closed_at ON public.financial_transactions FOR EACH ROW
 WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.closed_at IS DISTINCT FROM NEW.closed_at) EXECUTE FUNCTION finance_private.title_doc_refresh();

-- 6. Leituras.
CREATE FUNCTION finance_private.document_json(d public.finance_documents) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',d.id,'kind',d.kind,'direction',d.direction,'number',d.number,'issue_date',d.issue_date,'issuer_name',d.issuer_name,
  'issuer_document',d.issuer_document,'amount',d.amount::text,'tax_base',d.tax_base::text,'cbs',d.cbs::text,'ibs',d.ibs::text,
  'storage_path',d.storage_path,'file_name',d.file_name,'mime_type',d.mime_type,'size_bytes',d.size_bytes,
  'project_id',d.project_id,'project_name',(SELECT name FROM public.finance_projects WHERE id=d.project_id),'notes',d.notes,
  'created_at',d.created_at,'version',d.finance_version,'amount_difference',finance_private.doc_mismatch(d)::text,
  'links',(SELECT coalesce(jsonb_agg(jsonb_build_object('transaction_id',t.id,'settlement_id',l.settlement_id,'description',t.description,'type',t.type,
    'amount',t.amount::text,'due_date',t.due_date,'document_status',finance_private.doc_status(t),
    'document_status_label',(SELECT label FROM public.finance_document_statuses WHERE key=finance_private.doc_status(t))) ORDER BY t.due_date,t.id),'[]')
   FROM public.finance_document_links l JOIN public.financial_transactions t ON t.id=l.transaction_id WHERE l.document_id=d.id));
$$;

CREATE FUNCTION finance_private.documents_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_limit integer:=coalesce((p->>'limit')::integer,500); v_search text:=lower(btrim(coalesce(p->>'search',''))); v_total integer; v_rows jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['transaction_id','project_id','kind','direction','date_from','date_to','search','limit']);
 IF v_limit NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: limit' USING ERRCODE='22023'; END IF;
 PERFORM finance_private.iso_date(x) FROM unnest(ARRAY[p->>'date_from',p->>'date_to']) x WHERE x IS NOT NULL;
 WITH f AS (
  SELECT d.* FROM public.finance_documents d
  WHERE (p->>'transaction_id' IS NULL OR EXISTS(SELECT 1 FROM public.finance_document_links l WHERE l.document_id=d.id AND l.transaction_id=(p->>'transaction_id')::uuid))
   AND (p->>'project_id' IS NULL OR d.project_id=(p->>'project_id')::uuid)
   AND (p->>'kind' IS NULL OR d.kind=p->>'kind')
   AND (p->>'direction' IS NULL OR d.direction=p->>'direction')
   AND (p->>'date_from' IS NULL OR coalesce(d.issue_date,d.created_at::date)>=(p->>'date_from')::date)
   AND (p->>'date_to' IS NULL OR coalesce(d.issue_date,d.created_at::date)<=(p->>'date_to')::date)
   AND (v_search='' OR lower(coalesce(d.number,'')||' '||coalesce(d.issuer_name,'')||' '||d.file_name||' '||coalesce(d.notes,'')) LIKE '%'||v_search||'%'
    OR coalesce(d.issuer_document,'') LIKE '%'||regexp_replace(v_search,'\D','','g')||'%' AND regexp_replace(v_search,'\D','','g')<>'')
 ), page AS (SELECT * FROM f ORDER BY coalesce(issue_date,created_at::date) DESC,created_at DESC LIMIT v_limit)
 SELECT (SELECT count(*) FROM f),coalesce((SELECT jsonb_agg(finance_private.document_json(page) ORDER BY coalesce(page.issue_date,page.created_at::date) DESC,page.created_at DESC) FROM page),'[]')
  INTO v_total,v_rows;
 RETURN jsonb_build_object('rows',v_rows,'total',v_total,'truncated',v_total>v_limit);
END $$;

CREATE FUNCTION finance_private.document_statuses() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object('key',s.key,'label',s.label,'concludes',s.concludes,'sort_order',s.sort_order,
  'is_active',s.is_active,'is_system',s.is_system,'version',s.finance_version,
  'in_use',(SELECT count(*) FROM public.financial_transactions t WHERE t.document_status=s.key)) ORDER BY s.sort_order,s.label),'[]'))
 FROM public.finance_document_statuses s;
$$;

-- Pendência com o lançamento e o projeto (mesma assinatura da Etapa 3; campos a mais).
CREATE OR REPLACE FUNCTION finance_private.pendency_json(d public.finance_pendencies) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',d.id,'priority',d.priority,'competence_date',d.competence_date,'item',d.item,'amount',d.amount::text,'kind',d.kind,
  'next_action',d.next_action,'responsible',d.responsible,'situation',d.situation,'project_id',d.project_id,'proposal_id',d.proposal_id,
  'transaction_id',d.transaction_id,'origin_key',d.origin_key,'code',d.code,'automatic',d.automatic,'notes',d.notes,'created_at',d.created_at,
  'resolved_at',d.resolved_at,'version',d.finance_version,
  'project_name',(SELECT name FROM public.finance_projects WHERE id=d.project_id),
  'transaction_description',(SELECT description FROM public.financial_transactions WHERE id=d.transaction_id),
  'transaction_type',(SELECT type FROM public.financial_transactions WHERE id=d.transaction_id));
$$;

CREATE FUNCTION finance_private.pendencies_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_limit integer:=coalesce((p->>'limit')::integer,500); v_search text:=lower(btrim(coalesce(p->>'search',''))); v_total integer; v_rows jsonb; v_counts jsonb;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['project_id','transaction_id','situation','kind','responsible','priority','automatic',
  'competence_from','competence_to','search','limit','cursor']);
 IF v_limit NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: limit' USING ERRCODE='22023'; END IF;
 IF p->>'situation' IS NOT NULL AND p->>'situation' NOT IN ('abertas','concluidas','pendente','previsto','resolvido','resolvido_ressalva','resolvido_sem_nf') THEN
  RAISE EXCEPTION 'INVALID_REQUEST: situation' USING ERRCODE='22023'; END IF;
 PERFORM finance_private.iso_date(x) FROM unnest(ARRAY[p->>'competence_from',p->>'competence_to']) x WHERE x IS NOT NULL;
 WITH f AS (
  SELECT d.* FROM public.finance_pendencies d
  WHERE (p->>'project_id' IS NULL OR d.project_id=(p->>'project_id')::uuid)
   AND (p->>'transaction_id' IS NULL OR d.transaction_id=(p->>'transaction_id')::uuid)
   AND (p->>'situation' IS NULL OR (p->>'situation'='abertas' AND d.situation IN ('pendente','previsto'))
    OR (p->>'situation'='concluidas' AND d.situation NOT IN ('pendente','previsto')) OR d.situation=p->>'situation')
   AND (p->>'kind' IS NULL OR d.kind=p->>'kind')
   AND (p->>'responsible' IS NULL OR d.responsible=p->>'responsible')
   AND (p->>'priority' IS NULL OR d.priority=p->>'priority')
   AND (p->>'automatic' IS NULL OR d.automatic=(p->>'automatic')::boolean)
   AND (p->>'competence_from' IS NULL OR d.competence_date>=(p->>'competence_from')::date)
   AND (p->>'competence_to' IS NULL OR d.competence_date<=(p->>'competence_to')::date)
   AND (v_search='' OR lower(d.item||' '||coalesce(d.next_action,'')||' '||coalesce(d.notes,'')) LIKE '%'||v_search||'%')
 ), page AS (SELECT * FROM f ORDER BY array_position(ARRAY['alta','media','programada','concluida'],priority),competence_date NULLS LAST,created_at DESC LIMIT v_limit)
 SELECT (SELECT count(*) FROM f),
  coalesce((SELECT jsonb_agg(finance_private.pendency_json(page) ORDER BY array_position(ARRAY['alta','media','programada','concluida'],page.priority),
   page.competence_date NULLS LAST,page.created_at DESC) FROM page),'[]')
  INTO v_total,v_rows;
 SELECT jsonb_build_object('abertas',count(*) FILTER (WHERE situation IN ('pendente','previsto')),
  'alta',count(*) FILTER (WHERE situation IN ('pendente','previsto') AND priority='alta'),
  'concluidas',count(*) FILTER (WHERE situation NOT IN ('pendente','previsto'))) INTO v_counts FROM public.finance_pendencies;
 RETURN jsonb_build_object('rows',v_rows,'total',v_total,'truncated',v_total>v_limit,'counts',v_counts,'next_cursor',NULL);
END $$;

-- 7. Comandos: documento.
CREATE FUNCTION finance_private.digits(v text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT nullif(regexp_replace(coalesce(v,''),'\D','','g'),''); $$;

CREATE FUNCTION finance_private.document_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.finance_documents; o storage.objects; it jsonb; tx public.financial_transactions; e public.finance_settlements;
 old_tx uuid[]:='{}'; new_tx uuid[]:='{}'; tid uuid; v_creating boolean:=p->>'document_id' IS NULL; v_doc text; v_project uuid;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['document_id','expected_version','storage_path','kind','direction','number','issue_date','issuer_name',
  'issuer_document','amount','tax_base','cbs','ibs','project_id','notes','links']);
 IF p ? 'links' AND (jsonb_typeof(p->'links')<>'array' OR jsonb_array_length(p->'links')>200) THEN RAISE EXCEPTION 'INVALID_REQUEST: links' USING ERRCODE='22023'; END IF;
 IF v_creating THEN
  IF p->>'storage_path' IS NULL OR p->>'kind' IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: storage_path and kind required' USING ERRCODE='22023'; END IF;
  SELECT * INTO o FROM storage.objects WHERE bucket_id='finance-documents' AND name=p->>'storage_path';
  IF o.id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: file not uploaded' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_documents WHERE storage_path=o.name) THEN RAISE EXCEPTION 'INVALID_REQUEST: file already registered' USING ERRCODE='22023'; END IF;
  INSERT INTO public.finance_documents(kind,direction,storage_path,file_name,mime_type,size_bytes)
  VALUES(p->>'kind',coalesce(p->>'direction','recebido'),o.name,left(regexp_replace(o.name,'^.*/',''),300),o.metadata->>'mimetype',(o.metadata->>'size')::bigint)
  RETURNING * INTO d;
 ELSE
  SELECT * INTO d FROM public.finance_documents WHERE id=(p->>'document_id')::uuid FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM d.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF p ? 'storage_path' AND p->>'storage_path' IS DISTINCT FROM d.storage_path THEN RAISE EXCEPTION 'INVALID_REQUEST: file cannot change' USING ERRCODE='22023'; END IF;
 END IF;
 v_doc:=finance_private.digits(p->>'issuer_document');
 IF p ? 'issuer_document' AND v_doc IS NOT NULL AND length(v_doc) NOT IN (11,14) THEN RAISE EXCEPTION 'INVALID_REQUEST: CPF or CNPJ' USING ERRCODE='22023'; END IF;
 IF p ? 'issue_date' AND p->>'issue_date' IS NOT NULL THEN PERFORM finance_private.iso_date(p->>'issue_date'); END IF;
 IF p ? 'project_id' AND p->>'project_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.finance_projects WHERE id=(p->>'project_id')::uuid) THEN
  RAISE EXCEPTION 'INVALID_REQUEST: project' USING ERRCODE='22023'; END IF;
 UPDATE public.finance_documents SET
  kind=coalesce(p->>'kind',kind),
  direction=coalesce(p->>'direction',direction),
  number=CASE WHEN p ? 'number' THEN nullif(btrim(p->>'number'),'') ELSE number END,
  issue_date=CASE WHEN p ? 'issue_date' THEN (p->>'issue_date')::date ELSE issue_date END,
  issuer_name=CASE WHEN p ? 'issuer_name' THEN nullif(btrim(p->>'issuer_name'),'') ELSE issuer_name END,
  issuer_document=CASE WHEN p ? 'issuer_document' THEN v_doc ELSE issuer_document END,
  amount=CASE WHEN p ? 'amount' THEN CASE WHEN p->>'amount' IS NULL THEN NULL ELSE finance_private.money(p->>'amount',true) END ELSE amount END,
  tax_base=CASE WHEN p ? 'tax_base' THEN CASE WHEN p->>'tax_base' IS NULL THEN NULL ELSE finance_private.money(p->>'tax_base',true) END ELSE tax_base END,
  cbs=CASE WHEN p ? 'cbs' THEN CASE WHEN p->>'cbs' IS NULL THEN NULL ELSE finance_private.money(p->>'cbs',true) END ELSE cbs END,
  ibs=CASE WHEN p ? 'ibs' THEN CASE WHEN p->>'ibs' IS NULL THEN NULL ELSE finance_private.money(p->>'ibs',true) END ELSE ibs END,
  project_id=CASE WHEN p ? 'project_id' THEN (p->>'project_id')::uuid ELSE project_id END,
  notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END
 WHERE id=d.id;

 -- Ligações: a lista enviada substitui a anterior.
 IF p ? 'links' THEN
  SELECT coalesce(array_agg(transaction_id),'{}') INTO old_tx FROM public.finance_document_links WHERE document_id=d.id;
  DELETE FROM public.finance_document_links WHERE document_id=d.id;
  FOR it IN SELECT value FROM jsonb_array_elements(p->'links') LOOP
   PERFORM finance_private.fields(it,ARRAY['transaction_id','settlement_id']);
   SELECT * INTO tx FROM public.financial_transactions WHERE id=(it->>'transaction_id')::uuid;
   IF tx.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND: transaction' USING ERRCODE='P0002'; END IF;
   IF tx.id=ANY(new_tx) THEN RAISE EXCEPTION 'INVALID_REQUEST: duplicate link' USING ERRCODE='22023'; END IF;
   IF it->>'settlement_id' IS NOT NULL THEN
    SELECT * INTO e FROM public.finance_settlements WHERE id=(it->>'settlement_id')::uuid AND transaction_id=tx.id AND kind='payment';
    IF e.id IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: settlement of another title' USING ERRCODE='22023'; END IF;
   END IF;
   INSERT INTO public.finance_document_links(document_id,transaction_id,settlement_id) VALUES(d.id,tx.id,(it->>'settlement_id')::uuid);
   new_tx:=new_tx||tx.id;
   v_project:=coalesce(v_project,tx.project_id);
  END LOOP;
  UPDATE public.finance_documents SET project_id=v_project WHERE id=d.id AND project_id IS NULL AND NOT(p ? 'project_id') AND v_project IS NOT NULL;
 END IF;
 SELECT * INTO d FROM public.finance_documents WHERE id=d.id;
 IF d.direction='emitido' AND d.kind NOT IN ('nfse','nfe','recibo','outro') THEN RAISE EXCEPTION 'INVALID_REQUEST: issued document kind' USING ERRCODE='22023'; END IF;
 FOR tid IN SELECT DISTINCT x FROM unnest(old_tx||new_tx||coalesce((SELECT array_agg(transaction_id) FROM public.finance_document_links WHERE document_id=d.id),'{}')) x LOOP
  PERFORM finance_private.doc_refresh(tid);
 END LOOP;
 PERFORM finance_private.doc_amount_refresh(d.id);
 SELECT * INTO d FROM public.finance_documents WHERE id=d.id;
 RETURN finance_private.document_json(d)||jsonb_build_object('created',v_creating);
END $$;

-- Excluir documento: a pendência de valor fecha; o arquivo fica liberado para o cliente apagar do bucket.
CREATE FUNCTION finance_private.document_delete(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.finance_documents; old_tx uuid[]; tid uuid;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['document_id','expected_version']);
 SELECT * INTO d FROM public.finance_documents WHERE id=(p->>'document_id')::uuid FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM d.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 SELECT coalesce(array_agg(transaction_id),'{}') INTO old_tx FROM public.finance_document_links WHERE document_id=d.id;
 UPDATE public.finance_pendencies SET situation='resolvido',priority='concluida',resolved_at=now(),resolved_by=auth.uid(),
  notes=left(coalesce(notes||' · ','')||'Documento excluído.',2000)
 WHERE source_key='doc_amount:'||d.id AND situation IN ('pendente','previsto');
 DELETE FROM public.finance_documents WHERE id=d.id;
 FOREACH tid IN ARRAY old_tx LOOP PERFORM finance_private.doc_refresh(tid); END LOOP;
 RETURN jsonb_build_object('id',d.id,'storage_path',d.storage_path,'deleted',true);
END $$;

-- 8. Comando: conferir o documento do lançamento (status documental).
CREATE FUNCTION finance_private.document_status_set(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t public.financial_transactions; s public.finance_document_statuses; did uuid; v_note text:=nullif(btrim(coalesce(p->>'note','')),'');
BEGIN
 PERFORM finance_private.fields(p,ARRAY['transaction_id','expected_version','status','note']);
 SELECT * INTO t FROM public.financial_transactions WHERE id=(p->>'transaction_id')::uuid FOR UPDATE;
 IF t.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM t.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF length(v_note)>1000 THEN RAISE EXCEPTION 'INVALID_REQUEST: note' USING ERRCODE='22023'; END IF;
 IF p->>'status' IS NOT NULL THEN
  SELECT * INTO s FROM public.finance_document_statuses WHERE key=p->>'status' AND is_active;
  IF s.key IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: active document status required' USING ERRCODE='22023'; END IF;
 END IF;
 IF s.key='conferido_ressalva' AND v_note IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: note required for ressalva' USING ERRCODE='22023'; END IF;
 IF s.key='conferido' THEN
  IF NOT EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_documents d ON d.id=l.document_id
    WHERE l.transaction_id=t.id AND d.kind NOT IN ('comprovante','extrato')) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: attach the document before conferring' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_document_links l JOIN public.finance_documents d ON d.id=l.document_id
    WHERE l.transaction_id=t.id AND finance_private.doc_mismatch(d) IS NOT NULL) THEN
   RAISE EXCEPTION 'ADJUSTMENT_REQUIRED: document amount differs from paid; confer with ressalva' USING ERRCODE='55000'; END IF;
 END IF;
 UPDATE public.financial_transactions SET document_status=s.key,
  document_note=CASE WHEN p ? 'note' THEN v_note ELSE document_note END,
  document_checked_at=CASE WHEN s.concludes THEN now() END,document_checked_by=CASE WHEN s.concludes THEN auth.uid() END
 WHERE id=t.id;
 PERFORM finance_private.doc_refresh(t.id);
 FOR did IN SELECT document_id FROM public.finance_document_links WHERE transaction_id=t.id LOOP PERFORM finance_private.doc_amount_refresh(did); END LOOP;
 RETURN (SELECT finance_private.payables_row(x) FROM public.financial_transactions x WHERE x.id=t.id);
END $$;

-- 9. Comando: cadastro dos status documentais (os do sistema só mudam nome e ordem).
CREATE FUNCTION finance_private.document_status_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.finance_document_statuses; v_key text:=p->>'key';
BEGIN
 PERFORM finance_private.fields(p,ARRAY['key','expected_version','label','concludes','sort_order','is_active']);
 IF p ? 'concludes' AND jsonb_typeof(p->'concludes')<>'boolean' OR p ? 'is_active' AND jsonb_typeof(p->'is_active')<>'boolean' THEN
  RAISE EXCEPTION 'INVALID_REQUEST: boolean' USING ERRCODE='22023'; END IF;
 IF p ? 'sort_order' AND ((p->>'sort_order')::integer NOT BETWEEN 0 AND 10000) THEN RAISE EXCEPTION 'INVALID_REQUEST: sort_order' USING ERRCODE='22023'; END IF;
 SELECT * INTO s FROM public.finance_document_statuses WHERE key=v_key FOR UPDATE;
 IF s.key IS NULL THEN
  IF p ? 'expected_version' THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF length(btrim(coalesce(p->>'label','')))=0 THEN RAISE EXCEPTION 'INVALID_REQUEST: label' USING ERRCODE='22023'; END IF;
  v_key:=coalesce(v_key,left(trim(both '_' from regexp_replace(lower(translate(p->>'label','áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
   'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')),'[^a-z0-9]+','_','g')),40));
  IF v_key !~ '^[a-z][a-z0-9_]{1,39}$' OR EXISTS(SELECT 1 FROM public.finance_document_statuses WHERE key=v_key) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: key' USING ERRCODE='22023'; END IF;
  INSERT INTO public.finance_document_statuses(key,label,concludes,sort_order,is_active)
  VALUES(v_key,btrim(p->>'label'),coalesce((p->>'concludes')::boolean,false),coalesce((p->>'sort_order')::integer,200),coalesce((p->>'is_active')::boolean,true))
  RETURNING * INTO s;
 ELSE
  IF (p->>'expected_version')::bigint IS DISTINCT FROM s.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF s.is_system AND (p ? 'concludes' AND (p->>'concludes')::boolean<>s.concludes OR p ? 'is_active' AND NOT (p->>'is_active')::boolean) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: system status keeps its rule' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_document_statuses SET label=coalesce(nullif(btrim(p->>'label'),''),label),
   concludes=coalesce((p->>'concludes')::boolean,concludes),sort_order=coalesce((p->>'sort_order')::integer,sort_order),
   is_active=coalesce((p->>'is_active')::boolean,is_active)
  WHERE key=s.key RETURNING * INTO s;
 END IF;
 RETURN jsonb_build_object('key',s.key,'label',s.label,'concludes',s.concludes,'sort_order',s.sort_order,'is_active',s.is_active,'is_system',s.is_system,'version',s.finance_version);
END $$;

-- 10. Comandos: pendências manuais, edição, resolver/reabrir e excluir.
CREATE FUNCTION finance_private.pendency_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.finance_pendencies; tx public.financial_transactions; v_locked text[]:=ARRAY['item','amount','kind','competence_date','project_id','transaction_id'];
BEGIN
 PERFORM finance_private.fields(p,ARRAY['pendency_id','expected_version','priority','competence_date','item','amount','kind','next_action','responsible',
  'situation','project_id','transaction_id','notes']);
 IF p ? 'situation' AND p->>'situation' NOT IN ('pendente','previsto') THEN RAISE EXCEPTION 'INVALID_REQUEST: use resolve to close' USING ERRCODE='22023'; END IF;
 IF p ? 'priority' AND p->>'priority'='concluida' THEN RAISE EXCEPTION 'INVALID_REQUEST: use resolve to close' USING ERRCODE='22023'; END IF;
 IF p ? 'competence_date' AND p->>'competence_date' IS NOT NULL THEN PERFORM finance_private.iso_date(p->>'competence_date'); END IF;
 IF p->>'transaction_id' IS NOT NULL THEN
  SELECT * INTO tx FROM public.financial_transactions WHERE id=(p->>'transaction_id')::uuid;
  IF tx.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND: transaction' USING ERRCODE='P0002'; END IF;
 END IF;
 IF p->>'project_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.finance_projects WHERE id=(p->>'project_id')::uuid) THEN
  RAISE EXCEPTION 'INVALID_REQUEST: project' USING ERRCODE='22023'; END IF;
 IF p->>'pendency_id' IS NULL THEN
  IF length(btrim(coalesce(p->>'item','')))=0 OR p->>'kind' IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: item and kind required' USING ERRCODE='22023'; END IF;
  INSERT INTO public.finance_pendencies(priority,competence_date,item,amount,kind,next_action,responsible,situation,project_id,proposal_id,transaction_id,automatic,notes)
  VALUES(coalesce(p->>'priority','media'),(p->>'competence_date')::date,btrim(p->>'item'),
   CASE WHEN p->>'amount' IS NOT NULL THEN finance_private.money(p->>'amount',true) END,p->>'kind',nullif(btrim(p->>'next_action'),''),p->>'responsible',
   coalesce(p->>'situation','pendente'),coalesce((p->>'project_id')::uuid,tx.project_id),tx.proposal_id,tx.id,false,nullif(btrim(p->>'notes'),''))
  RETURNING * INTO d;
 ELSE
  SELECT * INTO d FROM public.finance_pendencies WHERE id=(p->>'pendency_id')::uuid FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF (p->>'expected_version')::bigint IS DISTINCT FROM d.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF d.situation NOT IN ('pendente','previsto') THEN RAISE EXCEPTION 'INVALID_TRANSITION: reopen before editing' USING ERRCODE='55000'; END IF;
  IF d.automatic AND EXISTS(SELECT 1 FROM jsonb_object_keys(p) k WHERE k=ANY(v_locked)) THEN
   RAISE EXCEPTION 'INVALID_REQUEST: automatic pendency keeps its origin fields' USING ERRCODE='22023'; END IF;
  IF p ? 'item' AND length(btrim(coalesce(p->>'item','')))=0 THEN RAISE EXCEPTION 'INVALID_REQUEST: item' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_pendencies SET
   priority=coalesce(p->>'priority',priority),
   competence_date=CASE WHEN p ? 'competence_date' THEN (p->>'competence_date')::date ELSE competence_date END,
   item=coalesce(btrim(p->>'item'),item),
   amount=CASE WHEN p ? 'amount' THEN CASE WHEN p->>'amount' IS NULL THEN NULL ELSE finance_private.money(p->>'amount',true) END ELSE amount END,
   kind=coalesce(p->>'kind',kind),
   next_action=CASE WHEN p ? 'next_action' THEN nullif(btrim(p->>'next_action'),'') ELSE next_action END,
   responsible=CASE WHEN p ? 'responsible' THEN p->>'responsible' ELSE responsible END,
   situation=coalesce(p->>'situation',situation),
   project_id=CASE WHEN p ? 'project_id' THEN (p->>'project_id')::uuid ELSE project_id END,
   transaction_id=CASE WHEN p ? 'transaction_id' THEN tx.id ELSE transaction_id END,
   proposal_id=CASE WHEN p ? 'transaction_id' THEN tx.proposal_id ELSE proposal_id END,
   notes=CASE WHEN p ? 'notes' THEN nullif(btrim(p->>'notes'),'') ELSE notes END
  WHERE id=d.id RETURNING * INTO d;
 END IF;
 RETURN finance_private.pendency_json(d);
END $$;

CREATE FUNCTION finance_private.pendency_resolve(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.finance_pendencies; v_notes text:=nullif(btrim(coalesce(p->>'notes','')),'');
BEGIN
 PERFORM finance_private.fields(p,ARRAY['pendency_id','expected_version','situation','notes']);
 SELECT * INTO d FROM public.finance_pendencies WHERE id=(p->>'pendency_id')::uuid FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM d.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF p->>'situation' NOT IN ('resolvido','resolvido_ressalva','resolvido_sem_nf','pendente') THEN RAISE EXCEPTION 'INVALID_REQUEST: situation' USING ERRCODE='22023'; END IF;
 IF p->>'situation' IN ('resolvido_ressalva','resolvido_sem_nf') AND v_notes IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: notes required' USING ERRCODE='22023'; END IF;
 IF length(v_notes)>2000 THEN RAISE EXCEPTION 'INVALID_REQUEST: notes' USING ERRCODE='22023'; END IF;
 IF p->>'situation'='pendente' THEN
  IF d.situation IN ('pendente','previsto') THEN RAISE EXCEPTION 'INVALID_TRANSITION: already open' USING ERRCODE='55000'; END IF;
  UPDATE public.finance_pendencies SET situation='pendente',priority='media',resolved_at=NULL,resolved_by=NULL,
   notes=CASE WHEN v_notes IS NOT NULL THEN left(coalesce(notes||' · ','')||v_notes,2000) ELSE notes END
  WHERE id=d.id RETURNING * INTO d;
 ELSE
  IF d.situation NOT IN ('pendente','previsto') THEN RAISE EXCEPTION 'INVALID_TRANSITION: already resolved' USING ERRCODE='55000'; END IF;
  UPDATE public.finance_pendencies SET situation=p->>'situation',priority='concluida',resolved_at=now(),resolved_by=auth.uid(),
   notes=CASE WHEN v_notes IS NOT NULL THEN left(coalesce(notes||' · ','')||v_notes,2000) ELSE notes END
  WHERE id=d.id RETURNING * INTO d;
 END IF;
 RETURN finance_private.pendency_json(d);
END $$;

CREATE FUNCTION finance_private.pendency_delete(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.finance_pendencies;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['pendency_id','expected_version']);
 SELECT * INTO d FROM public.finance_pendencies WHERE id=(p->>'pendency_id')::uuid FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0002'; END IF;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM d.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF d.automatic THEN RAISE EXCEPTION 'INVALID_REQUEST: automatic pendency closes by itself or by resolve' USING ERRCODE='22023'; END IF;
 DELETE FROM public.finance_pendencies WHERE id=d.id;
 RETURN jsonb_build_object('id',d.id,'deleted',true);
END $$;

-- 11. Tela de contas: status documental, documentos e conta de terceiro na linha; filtro por status documental.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('finance_private.payables_row(public.financial_transactions)'::regprocedure);
 IF position('''finance_managed'',t.finance_managed,''version'',t.finance_version);' IN def)=0 THEN RAISE EXCEPTION 'Âncora de patch não encontrada em payables_row'; END IF;
 def:=replace(def,'''finance_managed'',t.finance_managed,''version'',t.finance_version);',
  '''finance_managed'',t.finance_managed,''version'',t.finance_version,'||chr(10)||
  '  ''document_status'',finance_private.doc_status(t),''document_status_label'',(SELECT label FROM public.finance_document_statuses WHERE key=finance_private.doc_status(t)),'||chr(10)||
  '  ''document_concludes'',coalesce((SELECT concludes FROM public.finance_document_statuses WHERE key=t.document_status),false),''document_note'',t.document_note,'||chr(10)||
  '  ''documents_count'',(SELECT count(*) FROM public.finance_document_links l WHERE l.transaction_id=t.id),'||chr(10)||
  '  ''open_pendencies'',(SELECT count(*) FROM public.finance_pendencies d WHERE d.transaction_id=t.id AND d.situation IN (''pendente'',''previsto'')),'||chr(10)||
  '  ''third_party'',coalesce((SELECT bank_third_party FROM public.suppliers WHERE id=t.supplier_id),false));');
 EXECUTE def;

 def:=pg_get_functiondef('finance_private.payables_list(jsonb)'::regprocedure);
 IF position('''competence_from'',''competence_to'',''due_from'',''due_to'',''limit'']' IN def)=0
  OR position('AND (p->>''account_id'' IS NULL OR t.account_id=(p->>''account_id'')::uuid)' IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em payables_list'; END IF;
 def:=replace(def,'''competence_from'',''competence_to'',''due_from'',''due_to'',''limit'']',
  '''competence_from'',''competence_to'',''due_from'',''due_to'',''limit'',''document_status'']');
 def:=replace(def,'AND (p->>''account_id'' IS NULL OR t.account_id=(p->>''account_id'')::uuid)',
  'AND (p->>''account_id'' IS NULL OR t.account_id=(p->>''account_id'')::uuid)'||chr(10)||
  '   AND (p->>''document_status'' IS NULL OR (p->>''document_status''=''sem'' AND finance_private.doc_status(t) IS NULL) OR finance_private.doc_status(t)=p->>''document_status'')');
 EXECUTE def;
END $$;

-- 12. Dispatchers.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 IF position('WHEN ''recurring.save'' THEN v_result:=finance_private.recurring_save(p_payload);' IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em finance_command_v1'; END IF;
 def:=replace(def,'WHEN ''recurring.save'' THEN v_result:=finance_private.recurring_save(p_payload);',
  E'WHEN ''recurring.save'' THEN v_result:=finance_private.recurring_save(p_payload);\n'||
  E'   WHEN ''document.save'' THEN v_result:=finance_private.document_save(p_payload);\n'||
  E'   WHEN ''document.delete'' THEN v_result:=finance_private.document_delete(p_payload);\n'||
  E'   WHEN ''transaction.document_status'' THEN v_result:=finance_private.document_status_set(p_payload);\n'||
  E'   WHEN ''document_status.save'' THEN v_result:=finance_private.document_status_save(p_payload);\n'||
  E'   WHEN ''pendency.save'' THEN v_result:=finance_private.pendency_save(p_payload);\n'||
  E'   WHEN ''pendency.resolve'' THEN v_result:=finance_private.pendency_resolve(p_payload);\n'||
  E'   WHEN ''pendency.delete'' THEN v_result:=finance_private.pendency_delete(p_payload);');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 IF position('WHEN ''pendencies'' THEN v_result:=finance_private.project_read(p_payload,''pendencies'');' IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em finance_query_v1'; END IF;
 def:=replace(def,'WHEN ''pendencies'' THEN v_result:=finance_private.project_read(p_payload,''pendencies'');',
  E'WHEN ''pendencies'' THEN v_result:=finance_private.pendencies_list(p_payload);\n'||
  E'  WHEN ''documents'' THEN v_result:=finance_private.documents_list(p_payload);\n'||
  E'  WHEN ''document.statuses'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);v_result:=finance_private.document_statuses();');
 EXECUTE def;
END $$;

REVOKE ALL ON FUNCTION finance_private.fiscal_kind(text), finance_private.doc_status(public.financial_transactions), finance_private.settlement_net(public.finance_settlements),
 finance_private.needs_document(public.financial_transactions), finance_private.resolution_for(text), finance_private.doc_mismatch(public.finance_documents),
 finance_private.doc_amount_refresh(uuid), finance_private.doc_refresh(uuid), finance_private.settlement_doc_refresh(), finance_private.title_doc_refresh(),
 finance_private.document_json(public.finance_documents), finance_private.documents_list(jsonb), finance_private.document_statuses(),
 finance_private.pendencies_list(jsonb), finance_private.digits(text), finance_private.document_save(jsonb), finance_private.document_delete(jsonb),
 finance_private.document_status_set(jsonb), finance_private.document_status_save(jsonb), finance_private.pendency_save(jsonb),
 finance_private.pendency_resolve(jsonb), finance_private.pendency_delete(jsonb)
 FROM PUBLIC, anon, authenticated;
