-- Etapa 8.5 — Cobrança e avisos (decisão #18 item 5, §5.5/§5.9).
-- Lembrete antes da parcela (com a chave Pix da ATMOS), recibo ao receber, aviso de atraso e resumo diário à equipe
-- (vencidas e a vencer em 3 dias). Textos, dias e chave Pix configuráveis; registro de cada envio; rotina diária
-- (pg_cron) que também gera os custos fixos. Envio por e-mail (Resend) feito pela finance-api; sem chave do provedor
-- (ambiente local) a mensagem é registrada como "simulado". Tudo nasce desligado até o sócio ativar.
BEGIN;

-- 1. Configuração.
CREATE TABLE public.finance_billing_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 enabled boolean NOT NULL DEFAULT false,
 enabled_at timestamptz,
 pix_key text CHECK (pix_key IS NULL OR length(pix_key) BETWEEN 3 AND 140),
 pix_key_type text CHECK (pix_key_type IN ('cpf','cnpj','email','telefone','aleatoria')),
 sender_name text NOT NULL DEFAULT 'ATMOS' CHECK (length(sender_name) BETWEEN 1 AND 80),
 sender_email text CHECK (sender_email IS NULL OR sender_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
 reply_to text CHECK (reply_to IS NULL OR reply_to ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
 team_emails text[] NOT NULL DEFAULT '{}',
 reminder_days integer[] NOT NULL DEFAULT '{3}',
 overdue_days integer[] NOT NULL DEFAULT '{1,7}',
 send_receipt boolean NOT NULL DEFAULT true,
 daily_summary boolean NOT NULL DEFAULT true,
 reminder_subject text NOT NULL DEFAULT 'ATMOS · Lembrete: parcela de {valor} vence em {vencimento}',
 reminder_body text NOT NULL DEFAULT E'Olá, {cliente}!\n\nPassando para lembrar que a parcela "{descricao}" ({projeto}), no valor de {valor}, vence em {vencimento}.\n\nPara pagar por Pix, use a chave {pix}.\n\nSe já pagou, desconsidere esta mensagem.\n\nEquipe ATMOS',
 receipt_subject text NOT NULL DEFAULT 'ATMOS · Recebemos seu pagamento de {valor}',
 receipt_body text NOT NULL DEFAULT E'Olá, {cliente}!\n\nConfirmamos o recebimento de {valor} em {data_pagamento}, referente a "{descricao}" ({projeto}).\n\nObrigado!\n\nEquipe ATMOS',
 overdue_subject text NOT NULL DEFAULT 'ATMOS · Parcela de {valor} em aberto desde {vencimento}',
 overdue_body text NOT NULL DEFAULT E'Olá, {cliente}!\n\nNão identificamos o pagamento da parcela "{descricao}" ({projeto}), no valor de {valor}, que venceu em {vencimento} ({dias} dia(s) atrás).\n\nPara pagar por Pix, use a chave {pix}. Se já pagou, responda este e-mail com o comprovante.\n\nEquipe ATMOS',
 summary_subject text NOT NULL DEFAULT 'ATMOS · Financeiro: vencidas e a vencer em {data}',
 finance_version bigint NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid
);
CREATE TRIGGER finance_directory_version BEFORE UPDATE ON public.finance_billing_settings FOR EACH ROW EXECUTE FUNCTION finance_private.directory_version();
ALTER TABLE public.finance_billing_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_billing_settings FROM PUBLIC, anon, authenticated;
INSERT INTO public.finance_billing_settings(singleton) VALUES (true);

-- 2. Registro de envios (fila + histórico). A chave evita mandar a mesma mensagem duas vezes.
CREATE TABLE public.finance_billing_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK (kind IN ('lembrete','recibo','atraso','resumo')),
 transaction_id uuid REFERENCES public.financial_transactions(id) ON DELETE SET NULL,
 settlement_id uuid REFERENCES public.finance_settlements(id) ON DELETE SET NULL,
 run_date date NOT NULL,
 recipient text,
 subject text NOT NULL,
 body text NOT NULL,
 dedupe_key text NOT NULL UNIQUE,
 status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviando','enviado','simulado','falhou','ignorado')),
 reason text,
 provider_id text,
 attempts integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 claimed_at timestamptz,
 sent_at timestamptz
);
CREATE INDEX finance_billing_messages_status ON public.finance_billing_messages(status,created_at);
CREATE INDEX finance_billing_messages_run ON public.finance_billing_messages(run_date DESC);
ALTER TABLE public.finance_billing_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_billing_messages FROM PUBLIC, anon, authenticated;

-- 3. Montagem das mensagens.
CREATE FUNCTION finance_private.brl(v numeric) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT 'R$ '||translate(to_char(coalesce(v,0),'FM999,999,999,990.00'),',.','.,');
$$;

CREATE FUNCTION finance_private.billing_render(tpl text, vars jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE k text; v text; r text:=tpl;
BEGIN
 FOR k,v IN SELECT key,value FROM jsonb_each_text(vars) LOOP r:=replace(r,'{'||k||'}',coalesce(v,'')); END LOOP;
 RETURN r;
END $$;

-- Gera as mensagens do dia (idempotente). Só age com a cobrança ativada.
CREATE FUNCTION finance_private.billing_enqueue(p_today date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.finance_billing_settings; n_before integer; x record; v jsonb; v_list text; v_pay text;
BEGIN
 SELECT * INTO s FROM public.finance_billing_settings WHERE singleton;
 IF NOT s.enabled THEN RETURN jsonb_build_object('enabled',false,'created',0); END IF;
 SELECT count(*) INTO n_before FROM public.finance_billing_messages;
 v_pay:=coalesce(s.pix_key,'');

 -- Lembretes e avisos de atraso: contas a receber do cliente com saldo em aberto.
 FOR x IN
  SELECT t.*, p.name AS client_name, nullif(btrim(p.email),'') AS client_email, pj.name AS project_name,
   t.amount-finance_private.paid_amount(t.id) AS balance, t.due_date-p_today AS until_due
  FROM public.financial_transactions t JOIN public.prospects p ON p.id=t.prospect_id
  LEFT JOIN public.finance_projects pj ON pj.id=t.project_id
  WHERE t.type='receivable' AND t.finance_managed AND t.closed_at IS NULL AND t.status NOT IN ('paid','cancelled','canceled')
   AND t.amount-finance_private.paid_amount(t.id)>0
   AND ((t.due_date-p_today)=ANY(s.reminder_days) OR (p_today-t.due_date)=ANY(s.overdue_days))
 LOOP
  v:=jsonb_build_object('cliente',x.client_name,'valor',finance_private.brl(x.balance),'vencimento',to_char(x.due_date,'DD/MM/YYYY'),
   'descricao',x.description,'projeto',coalesce(x.project_name,'sua viagem'),'pix',v_pay,'dias',abs(x.until_due));
  INSERT INTO public.finance_billing_messages(kind,transaction_id,run_date,recipient,subject,body,dedupe_key,status,reason)
  VALUES (CASE WHEN x.until_due>=0 THEN 'lembrete' ELSE 'atraso' END,x.id,p_today,x.client_email,
   finance_private.billing_render(CASE WHEN x.until_due>=0 THEN s.reminder_subject ELSE s.overdue_subject END,v),
   finance_private.billing_render(CASE WHEN x.until_due>=0 THEN s.reminder_body ELSE s.overdue_body END,v),
   CASE WHEN x.until_due>=0 THEN 'lembrete:' ELSE 'atraso:' END||x.id||':'||x.due_date||':'||abs(x.until_due),
   CASE WHEN x.client_email IS NULL OR v_pay='' THEN 'ignorado' ELSE 'pendente' END,
   CASE WHEN x.client_email IS NULL THEN 'Cliente sem e-mail no cadastro.' WHEN v_pay='' THEN 'Chave Pix da ATMOS não configurada.' END)
  ON CONFLICT (dedupe_key) DO NOTHING;
 END LOOP;

 -- Recibos: recebimentos do cliente registrados depois da ativação (últimos 7 dias), sem estorno total.
 IF s.send_receipt THEN
  FOR x IN
   SELECT e.*, t.description, p.name AS client_name, nullif(btrim(p.email),'') AS client_email, pj.name AS project_name, finance_private.settlement_net(e) AS net
   FROM public.finance_settlements e JOIN public.financial_transactions t ON t.id=e.transaction_id
   JOIN public.prospects p ON p.id=t.prospect_id LEFT JOIN public.finance_projects pj ON pj.id=t.project_id
   WHERE e.kind='payment' AND t.type='receivable' AND e.created_at>=s.enabled_at AND e.effective_date>=p_today-7
    AND finance_private.settlement_net(e)>0
  LOOP
   v:=jsonb_build_object('cliente',x.client_name,'valor',finance_private.brl(x.net),'data_pagamento',to_char(x.effective_date,'DD/MM/YYYY'),
    'descricao',x.description,'projeto',coalesce(x.project_name,'sua viagem'),'pix',v_pay);
   INSERT INTO public.finance_billing_messages(kind,transaction_id,settlement_id,run_date,recipient,subject,body,dedupe_key,status,reason)
   VALUES ('recibo',x.transaction_id,x.id,p_today,x.client_email,finance_private.billing_render(s.receipt_subject,v),
    finance_private.billing_render(s.receipt_body,v),'recibo:'||x.id,
    CASE WHEN x.client_email IS NULL THEN 'ignorado' ELSE 'pendente' END,CASE WHEN x.client_email IS NULL THEN 'Cliente sem e-mail no cadastro.' END)
   ON CONFLICT (dedupe_key) DO NOTHING;
  END LOOP;
 END IF;

 -- Resumo diário à equipe: vencidas e a vencer em até 3 dias (a pagar e a receber).
 IF s.daily_summary AND cardinality(s.team_emails)>0 THEN
  SELECT string_agg(line,E'\n' ORDER BY grp,due,line) INTO v_list FROM (
   SELECT CASE WHEN t.due_date<p_today THEN 1 ELSE 2 END AS grp, t.due_date AS due,
    CASE WHEN t.due_date<p_today THEN '[VENCIDA] ' ELSE '[vence '||to_char(t.due_date,'DD/MM')||'] ' END||
    CASE t.type WHEN 'receivable' THEN 'A receber · ' ELSE 'A pagar · ' END||
    coalesce((SELECT name FROM public.suppliers WHERE id=t.supplier_id),(SELECT name FROM public.prospects WHERE id=t.prospect_id),t.counterparty_label,'—')||
    ' · '||coalesce(t.description,'')||' · '||finance_private.brl(t.amount-finance_private.paid_amount(t.id))||' · venc. '||to_char(t.due_date,'DD/MM/YYYY') AS line
   FROM public.financial_transactions t
   WHERE t.finance_managed AND t.closed_at IS NULL AND t.status NOT IN ('paid','cancelled','canceled')
    AND t.amount-finance_private.paid_amount(t.id)>0 AND t.due_date<=p_today+3) z;
  INSERT INTO public.finance_billing_messages(kind,run_date,recipient,subject,body,dedupe_key)
  VALUES ('resumo',p_today,array_to_string(s.team_emails,','),
   finance_private.billing_render(s.summary_subject,jsonb_build_object('data',to_char(p_today,'DD/MM/YYYY'))),
   'Resumo do financeiro em '||to_char(p_today,'DD/MM/YYYY')||E'.\n\n'||coalesce(v_list,'Nenhuma conta vencida ou a vencer nos próximos 3 dias.'),
   'resumo:'||p_today)
  ON CONFLICT (dedupe_key) DO NOTHING;
 END IF;

 RETURN jsonb_build_object('enabled',true,'created',(SELECT count(*) FROM public.finance_billing_messages)-n_before);
END $$;

-- Reserva mensagens para envio (pendentes, falhas com menos de 3 tentativas ou presas há 15 minutos).
CREATE FUNCTION finance_private.billing_claim(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_limit integer:=coalesce((p->>'limit')::integer,50); r jsonb; s public.finance_billing_settings;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['limit']);
 IF v_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_REQUEST: limit' USING ERRCODE='22023'; END IF;
 SELECT * INTO s FROM public.finance_billing_settings WHERE singleton;
 WITH c AS (
  SELECT id FROM public.finance_billing_messages
  WHERE status='pendente' OR (status='falhou' AND attempts<3) OR (status='enviando' AND claimed_at<now()-interval '15 minutes')
  ORDER BY created_at LIMIT v_limit FOR UPDATE SKIP LOCKED
 ), u AS (
  UPDATE public.finance_billing_messages m SET status='enviando',claimed_at=now(),attempts=m.attempts+1 FROM c WHERE m.id=c.id RETURNING m.*
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'kind',u.kind,'to',string_to_array(u.recipient,','),'subject',u.subject,'body',u.body) ORDER BY u.created_at),'[]') INTO r FROM u;
 RETURN jsonb_build_object('messages',r,'from_name',s.sender_name,'from_email',s.sender_email,'reply_to',s.reply_to);
END $$;

CREATE FUNCTION finance_private.billing_mark(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE x jsonb; n integer:=0;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['results']);
 IF jsonb_typeof(p->'results')<>'array' OR jsonb_array_length(p->'results')>100 THEN RAISE EXCEPTION 'INVALID_REQUEST: results' USING ERRCODE='22023'; END IF;
 FOR x IN SELECT * FROM jsonb_array_elements(p->'results') LOOP
  IF x->>'status' NOT IN ('enviado','simulado','falhou') THEN RAISE EXCEPTION 'INVALID_REQUEST: status' USING ERRCODE='22023'; END IF;
  UPDATE public.finance_billing_messages SET status=x->>'status',provider_id=left(x->>'provider_id',200),
   reason=CASE WHEN x->>'status'='falhou' THEN left(coalesce(x->>'error','Falha no envio.'),500) END,
   sent_at=CASE WHEN x->>'status'<>'falhou' THEN now() END
  WHERE id=(x->>'id')::uuid AND status='enviando';
  IF FOUND THEN n:=n+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('updated',n);
END $$;

CREATE FUNCTION finance_private.billing_settings_json() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT to_jsonb(s)-'singleton'-'finance_version'-'updated_by'||jsonb_build_object('version',s.finance_version)
 FROM public.finance_billing_settings s WHERE singleton;
$$;

CREATE FUNCTION finance_private.billing_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM finance_private.fields(p,ARRAY['kind','status','from','to']);
 IF p->>'kind' IS NOT NULL AND p->>'kind' NOT IN ('lembrete','recibo','atraso','resumo') THEN RAISE EXCEPTION 'INVALID_REQUEST: kind' USING ERRCODE='22023'; END IF;
 IF p->>'status' IS NOT NULL AND p->>'status' NOT IN ('pendente','enviando','enviado','simulado','falhou','ignorado') THEN RAISE EXCEPTION 'INVALID_REQUEST: status' USING ERRCODE='22023'; END IF;
 PERFORM finance_private.iso_date(x) FROM unnest(ARRAY[p->>'from',p->>'to']) x WHERE x IS NOT NULL;
 RETURN jsonb_build_object('settings',finance_private.billing_settings_json(),
  'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind,'run_date',m.run_date,'recipient',m.recipient,'subject',m.subject,'body',m.body,
    'status',m.status,'reason',m.reason,'attempts',m.attempts,'created_at',m.created_at,'sent_at',m.sent_at,'transaction_id',m.transaction_id,
    'transaction_description',(SELECT description FROM public.financial_transactions WHERE id=m.transaction_id)) ORDER BY m.created_at DESC)
   FROM (SELECT * FROM public.finance_billing_messages WHERE (p->>'kind' IS NULL OR kind=p->>'kind') AND (p->>'status' IS NULL OR status=p->>'status')
     AND (p->>'from' IS NULL OR run_date>=(p->>'from')::date) AND (p->>'to' IS NULL OR run_date<=(p->>'to')::date)
     ORDER BY created_at DESC LIMIT 300) m),'[]'),
  'counts',(SELECT jsonb_object_agg(status,c) FROM (SELECT status,count(*) c FROM public.finance_billing_messages GROUP BY status) z));
END $$;

CREATE FUNCTION finance_private.billing_settings_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.finance_billing_settings; e text; d integer; k text;
BEGIN
 PERFORM finance_private.fields(p,ARRAY['expected_version','enabled','pix_key','pix_key_type','sender_name','sender_email','reply_to','team_emails',
  'reminder_days','overdue_days','send_receipt','daily_summary','reminder_subject','reminder_body','receipt_subject','receipt_body',
  'overdue_subject','overdue_body','summary_subject']);
 SELECT * INTO s FROM public.finance_billing_settings WHERE singleton FOR UPDATE;
 IF (p->>'expected_version')::bigint IS DISTINCT FROM s.finance_version THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 FOREACH k IN ARRAY ARRAY['team_emails','reminder_days','overdue_days'] LOOP
  IF p ? k AND jsonb_typeof(p->k)<>'array' THEN RAISE EXCEPTION 'INVALID_REQUEST: %',k USING ERRCODE='22023'; END IF;
 END LOOP;
 FOR e IN SELECT jsonb_array_elements_text(coalesce(p->'team_emails','[]')) LOOP
  IF e !~* '^[^@\s,]+@[^@\s,]+\.[^@\s,]+$' THEN RAISE EXCEPTION 'INVALID_REQUEST: team_emails' USING ERRCODE='22023'; END IF;
 END LOOP;
 FOR k IN SELECT jsonb_array_elements_text(coalesce(p->'reminder_days','[]')||coalesce(p->'overdue_days','[]')) LOOP
  IF k !~ '^[0-9]{1,2}$' OR k::int>60 THEN RAISE EXCEPTION 'INVALID_REQUEST: days 0-60' USING ERRCODE='22023'; END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['reminder_subject','reminder_body','receipt_subject','receipt_body','overdue_subject','overdue_body','summary_subject','sender_name'] LOOP
  IF p ? k AND (nullif(btrim(p->>k),'') IS NULL OR length(p->>k)>5000) THEN RAISE EXCEPTION 'INVALID_REQUEST: %',k USING ERRCODE='22023'; END IF;
 END LOOP;
 BEGIN
  UPDATE public.finance_billing_settings SET
   enabled=coalesce((p->>'enabled')::boolean,enabled),
   enabled_at=CASE WHEN (p->>'enabled')::boolean AND NOT enabled THEN now() ELSE enabled_at END,
   pix_key=CASE WHEN p ? 'pix_key' THEN nullif(btrim(p->>'pix_key'),'') ELSE pix_key END,
   pix_key_type=CASE WHEN p ? 'pix_key_type' THEN nullif(p->>'pix_key_type','') ELSE pix_key_type END,
   sender_name=coalesce(btrim(p->>'sender_name'),sender_name),
   sender_email=CASE WHEN p ? 'sender_email' THEN nullif(btrim(p->>'sender_email'),'') ELSE sender_email END,
   reply_to=CASE WHEN p ? 'reply_to' THEN nullif(btrim(p->>'reply_to'),'') ELSE reply_to END,
   team_emails=CASE WHEN p ? 'team_emails' THEN ARRAY(SELECT DISTINCT lower(btrim(x)) FROM jsonb_array_elements_text(p->'team_emails') x) ELSE team_emails END,
   reminder_days=CASE WHEN p ? 'reminder_days' THEN ARRAY(SELECT DISTINCT x::int FROM jsonb_array_elements_text(p->'reminder_days') x ORDER BY 1) ELSE reminder_days END,
   overdue_days=CASE WHEN p ? 'overdue_days' THEN ARRAY(SELECT DISTINCT x::int FROM jsonb_array_elements_text(p->'overdue_days') x WHERE x::int>0 ORDER BY 1) ELSE overdue_days END,
   send_receipt=coalesce((p->>'send_receipt')::boolean,send_receipt),daily_summary=coalesce((p->>'daily_summary')::boolean,daily_summary),
   reminder_subject=coalesce(p->>'reminder_subject',reminder_subject),reminder_body=coalesce(p->>'reminder_body',reminder_body),
   receipt_subject=coalesce(p->>'receipt_subject',receipt_subject),receipt_body=coalesce(p->>'receipt_body',receipt_body),
   overdue_subject=coalesce(p->>'overdue_subject',overdue_subject),overdue_body=coalesce(p->>'overdue_body',overdue_body),
   summary_subject=coalesce(p->>'summary_subject',summary_subject),updated_at=now(),updated_by=auth.uid()
  WHERE singleton RETURNING * INTO s;
 EXCEPTION WHEN check_violation OR invalid_text_representation THEN RAISE EXCEPTION 'INVALID_REQUEST: billing settings' USING ERRCODE='22023';
 END;
 IF s.enabled AND s.sender_email IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: sender_email required to enable' USING ERRCODE='22023'; END IF;
 RETURN finance_private.billing_settings_json();
END $$;

-- 4. Rotina diária: custos fixos, mensagens do dia e, se configurado no Vault, chama a finance-api para enviar.
CREATE FUNCTION finance_private.daily_routine() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date; v_rec integer; v_bill jsonb; v_url text; v_secret text; v_req bigint;
BEGIN
 v_rec:=finance_private.recurring_sync(NULL);
 v_bill:=finance_private.billing_enqueue(v_today);
 BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name='finance_api_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name='finance_cron_secret';
 EXCEPTION WHEN OTHERS THEN v_url:=NULL;
 END;
 IF v_url IS NOT NULL AND v_secret IS NOT NULL THEN
  SELECT net.http_post(url:=rtrim(v_url,'/')||'/billing/send',body:='{}'::jsonb,
   headers:=jsonb_build_object('Content-Type','application/json','x-finance-cron-secret',v_secret),timeout_milliseconds:=60000) INTO v_req;
 END IF;
 RETURN jsonb_build_object('date',v_today,'recurring_created',v_rec,'billing',v_bill,'dispatch_request',v_req);
END $$;

REVOKE ALL ON FUNCTION finance_private.brl(numeric),finance_private.billing_render(text,jsonb),finance_private.billing_enqueue(date),
 finance_private.billing_claim(jsonb),finance_private.billing_mark(jsonb),finance_private.billing_settings_json(),finance_private.billing_list(jsonb),
 finance_private.billing_settings_save(jsonb),finance_private.daily_routine() FROM PUBLIC,anon,authenticated;

-- Entrada da rotina agendada (chamada pela finance-api com a chave de serviço; nunca por usuário logado).
CREATE FUNCTION public.finance_billing_cron_v1(p_action text, p_payload jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('data',CASE p_action
  WHEN 'claim' THEN finance_private.billing_claim(p_payload)
  WHEN 'mark' THEN finance_private.billing_mark(p_payload)
  ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION public.finance_billing_cron_v1(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finance_billing_cron_v1(text,jsonb) TO service_role;

-- 5. Despachantes: rodar/enviar = sócio e Financeiro; configurar = só sócio; registro fora da Contabilidade.
DO $$
DECLARE def text; a text;
BEGIN
 def:=pg_get_functiondef('finance_private.authorize_command(text,jsonb)'::regprocedure);
 a:='IF action IN (''team.role.save'',''accounting.settings.save'') THEN';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.5: authorize anchor'; END IF;
 def:=replace(def,a,'IF action IN (''team.role.save'',''accounting.settings.save'',''billing.settings.save'') THEN');
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_command_v1(text,jsonb,text)'::regprocedure);
 a:='WHEN ''accounting.package.register'' THEN';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.5: command anchor'; END IF;
 def:=replace(def,a,'WHEN ''billing.settings.save'' THEN v_result:=finance_private.billing_settings_save(p_payload);
   WHEN ''billing.run'' THEN PERFORM finance_private.fields(p_payload,ARRAY[]::text[]);
    v_result:=finance_private.billing_enqueue((now() AT TIME ZONE ''America/Sao_Paulo'')::date)||jsonb_build_object(''recurring_created'',finance_private.recurring_sync(NULL));
   WHEN ''billing.claim'' THEN v_result:=finance_private.billing_claim(p_payload);
   WHEN ''billing.mark'' THEN v_result:=finance_private.billing_mark(p_payload);
   '||a);
 EXECUTE def;

 def:=pg_get_functiondef('public.finance_query_v1(text,jsonb)'::regprocedure);
 a:='''upload.authorize'',''accounting.package_data'')';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.5: query role anchor'; END IF;
 def:=replace(def,a,'''upload.authorize'',''accounting.package_data'',''billing.messages'')');
 a:='WHEN ''accounting.package_data'' THEN';
 IF position(a IN def)=0 THEN RAISE EXCEPTION '8.5: query anchor'; END IF;
 def:=replace(def,a,'WHEN ''billing.messages'' THEN v_result:=finance_private.billing_list(p_payload);
  '||a);
 EXECUTE def;
END $$;

-- 6. Agenda diária às 08:00 de Brasília (11:00 UTC).
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='finance-daily-routine';
  PERFORM cron.schedule('finance-daily-routine','0 11 * * *','SELECT finance_private.daily_routine()');
 END IF;
END $$;

COMMIT;
