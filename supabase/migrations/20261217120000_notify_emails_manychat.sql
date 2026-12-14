-- Decisão #60: e-mails automáticos do atendimento e da viagem (mesma base da cobrança) e envio ao ManyChat.
BEGIN;

-- ── Registro de envios: um tipo novo e as ligações com card e proposta ───────────────────────
ALTER TABLE public.finance_billing_messages DROP CONSTRAINT IF EXISTS finance_billing_messages_kind_check;
ALTER TABLE public.finance_billing_messages ADD CONSTRAINT finance_billing_messages_kind_check
  CHECK (kind IN ('lembrete','recibo','atraso','resumo','atendimento'));
ALTER TABLE public.finance_billing_messages
  ADD COLUMN IF NOT EXISTS template_key text,
  ADD COLUMN IF NOT EXISTS prospect_id uuid REFERENCES public.prospects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS proposal_id uuid REFERENCES public.proposals(id) ON DELETE SET NULL;

ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS site_url text NOT NULL DEFAULT 'https://atmos.tur.br';

-- ── Modelos ─────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.notify_templates (
  key text PRIMARY KEY,
  grp text NOT NULL CHECK (grp IN ('antes','depois','participantes','viagem','equipe')),
  audience text NOT NULL CHECK (audience IN ('cliente','participante','equipe')),
  name text NOT NULL,
  trigger_label text NOT NULL,
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 8000),
  enabled boolean NOT NULL DEFAULT false,
  approved boolean NOT NULL DEFAULT false,
  sort int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.notify_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notify_templates_admin ON public.notify_templates;
CREATE POLICY notify_templates_admin ON public.notify_templates FOR ALL TO authenticated
  USING (public.is_full_admin(auth.uid())) WITH CHECK (public.is_full_admin(auth.uid()));
REVOKE ALL ON public.notify_templates FROM anon;

INSERT INTO public.notify_templates (key, grp, audience, name, trigger_label, subject, body, sort) VALUES
 ('boas_vindas','antes','cliente','Bem-vindo à ATMOS','Cadastro feito no site',
  'Bem-vindo à ATMOS',
  E'Olá, {nome}!\n\nQue bom ter você por aqui. No seu perfil você salva os lugares que mais te inspiram e acompanha seus pedidos e viagens: {link_perfil}\n\nEquipe ATMOS', 10),
 ('pedido_recebido','antes','cliente','Recebemos seu pedido (B2C)','Formulário enviado no site',
  'Recebemos seu pedido {numero_pedido}',
  E'Olá, {nome}!\n\nRecebemos seu pedido {numero_pedido}. Nossa curadoria já está olhando suas respostas e seus favoritos, e logo falamos com você pelo WhatsApp.\n\nEquipe ATMOS', 20),
 ('b2b_recebido','antes','cliente','Recebemos as informações do seu projeto (B2B)','Formulário B2B enviado',
  'Recebemos as informações do seu projeto',
  E'Olá, {nome}!\n\nRecebemos as informações do projeto da {empresa}. Para a nossa conversa inicial, responda este e-mail com 3 opções de data e horário que funcionem para você.\n\nEquipe ATMOS', 30),
 ('reuniao_confirmada','antes','cliente','Reunião confirmada','Reunião agendada ou reagendada no card',
  'Reunião confirmada: {data_reuniao}',
  E'Olá, {nome}!\n\nNossa reunião está confirmada para {data_reuniao}.\nLink da chamada: {link_reuniao}\n\nAté lá!\nEquipe ATMOS', 40),
 ('proposta_pronta','antes','cliente','Sua proposta está pronta','Proposta publicada',
  'Sua proposta ATMOS está pronta',
  E'Olá, {nome}!\n\nSua proposta está pronta: {link_proposta}\nEla vale até {validade}. Qualquer ajuste, é só comentar na própria página.\n\nEquipe ATMOS', 50),
 ('proposta_esperando','antes','cliente','Sua proposta está esperando por você','3 dias depois de publicada, se não foi aberta',
  'Sua proposta está esperando por você',
  E'Olá, {nome}!\n\nPreparamos sua proposta com carinho e ela ainda não foi aberta: {link_proposta}\n\nEquipe ATMOS', 60),
 ('proposta_atualizada','antes','cliente','Proposta atualizada','Republicada pela equipe (sem gatilho até a lista ser aprovada)',
  'Sua proposta foi atualizada',
  E'Olá, {nome}!\n\nAtualizamos sua proposta: {link_proposta}\n\nO que mudou: {o_que_mudou}\n\nEquipe ATMOS', 70),
 ('proposta_vence','antes','cliente','Sua proposta vence em 2 dias','2 dias antes da validade, se não assinou',
  'Sua proposta vence em 2 dias',
  E'Olá, {nome}!\n\nSua proposta vale até {validade}. Se quiser seguir, é só aprovar pela própria página: {link_proposta}\n\nEquipe ATMOS', 80),
 ('contrato_assinado','depois','cliente','Contrato assinado','Contrato assinado',
  'Sua viagem está confirmada',
  E'Olá, {nome}!\n\nContrato assinado: a viagem {roteiro} ({inicio} a {fim}) está confirmada. As parcelas e as fichas dos participantes ficam no seu perfil: {link_perfil}\n\nEquipe ATMOS', 90),
 ('boas_vindas_viagem','depois','cliente','Bem-vindo à sua viagem','1ª parcela recebida',
  'Bem-vindo à sua viagem',
  E'Olá, {nome}!\n\nRecebemos o primeiro pagamento da viagem {roteiro}. No seu perfil estão as próximas parcelas, as fichas e o material de preparação: {link_perfil}\n\nEquipe ATMOS', 100),
 ('complete_ficha','participantes','participante','Complete sua ficha','Convidado entrou pelo link do grupo',
  'Complete sua ficha para a viagem',
  E'Olá, {nome}!\n\nPara a viagem {roteiro}, precisamos da sua ficha (seguro e operação): {link_ficha}\n\nEquipe ATMOS', 110),
 ('faltam_fichas','participantes','cliente','Faltam fichas para a sua viagem','7 dias antes do prazo das fichas, se falta alguma',
  'Faltam fichas para a sua viagem',
  E'Olá, {nome}!\n\nAinda faltam {faltam} ficha(s) do grupo da viagem {roteiro}. Veja quem falta no seu perfil: {link_perfil}\n\nEquipe ATMOS', 120),
 ('falta_1_mes','viagem','cliente','Falta 1 mês','30 dias antes do início',
  'Falta 1 mês para a sua viagem',
  E'Olá, {nome}!\n\nFalta 1 mês para {roteiro} ({inicio}). No seu perfil está tudo o que você precisa saber: {link_perfil}\n\nEquipe ATMOS', 130),
 ('faltam_7_dias','viagem','cliente','Faltam 7 dias','7 dias antes do início',
  'Faltam 7 dias para a sua viagem',
  E'Olá, {nome}!\n\nFaltam 7 dias para {roteiro}. Confira a mala e o roteiro no seu perfil: {link_perfil}\n\nEquipe ATMOS', 140),
 ('amanha','viagem','cliente','Amanhã é o grande dia','1 dia antes do início',
  'Amanhã é o grande dia',
  E'Olá, {nome}!\n\nAmanhã começa {roteiro}. Qualquer coisa, fale com a gente pelo WhatsApp.\n\nEquipe ATMOS', 150),
 ('como_foi','viagem','cliente','Como foi a sua experiência?','2 dias depois do fim',
  'Como foi a sua experiência?',
  E'Olá, {nome}!\n\nConta pra gente como foi {roteiro}? Sua avaliação e as fotos da viagem ficam no seu perfil: {link_perfil}\n\nEquipe ATMOS', 160),
 ('equipe_novo_pedido','equipe','equipe','Novo pedido recebido (interno)','Pedido do site ou formulário B2B',
  'Novo pedido {numero_pedido} — {nome}',
  E'Novo pedido ({segmento}): {nome} {numero_pedido}. Veja no pipeline.', 170),
 ('equipe_contrato','equipe','equipe','Contrato assinado (interno)','Contrato assinado',
  'Contrato assinado — {nome}',
  E'Contrato assinado: {nome} · {roteiro} ({inicio} a {fim}). Revise os lançamentos em Financeiro → Projetos.', 180)
ON CONFLICT (key) DO NOTHING;

-- ── Montar e enfileirar ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_render(p_text text, p_vars jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; v text; out text := p_text;
BEGIN
  FOR k, v IN SELECT key, value FROM jsonb_each_text(coalesce(p_vars, '{}'::jsonb)) LOOP
    out := replace(out, '{' || k || '}', coalesce(v, ''));
  END LOOP;
  RETURN regexp_replace(out, '\{[a-z_]+\}', '', 'g');
END $$;

CREATE OR REPLACE FUNCTION public.notify_enqueue(p_key text, p_to text, p_vars jsonb, p_dedupe text,
  p_prospect uuid DEFAULT NULL, p_proposal uuid DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE t public.notify_templates%ROWTYPE; v_to text;
BEGIN
  SELECT * INTO t FROM public.notify_templates WHERE key = p_key;
  IF NOT FOUND OR NOT t.enabled THEN RETURN false; END IF;
  IF t.audience = 'equipe' THEN
    SELECT array_to_string(team_emails, ',') INTO v_to FROM public.finance_billing_settings WHERE singleton;
  ELSE
    v_to := nullif(lower(btrim(p_to)), '');
  END IF;
  IF v_to IS NULL OR v_to = '' THEN RETURN false; END IF;
  INSERT INTO public.finance_billing_messages (kind, template_key, run_date, recipient, subject, body, dedupe_key, status, prospect_id, proposal_id)
  VALUES ('atendimento', p_key, (now() AT TIME ZONE 'America/Sao_Paulo')::date, v_to,
          left(public.notify_render(t.subject, p_vars), 300), public.notify_render(t.body, p_vars),
          'atd:' || p_key || ':' || p_dedupe, 'pendente', p_prospect, p_proposal)
  ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN FOUND;
EXCEPTION WHEN others THEN
  RAISE WARNING 'notify_enqueue % falhou: %', p_key, SQLERRM;  -- e-mail nunca derruba a operação
  RETURN false;
END $$;

CREATE OR REPLACE FUNCTION public.notify_date(d date) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT to_char(d, 'DD/MM/YYYY') $$;
CREATE OR REPLACE FUNCTION public.notify_site() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT rtrim(coalesce((SELECT site_url FROM public.site_settings LIMIT 1), 'https://atmos.tur.br'), '/') $$;

-- Variáveis de uma proposta (cliente, links, datas).
CREATE OR REPLACE FUNCTION public.notify_proposal_vars(p_proposal uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'nome', split_part(coalesce(nullif(btrim(c.name), ''), 'cliente'), ' ', 1),
    'email', lower(c.email),
    'roteiro', coalesce(nullif(p.title, ''), 'sua viagem'),
    'inicio', public.notify_date(p.start_date), 'fim', public.notify_date(p.end_date),
    'validade', coalesce(public.notify_date(p.valid_until), 'a data combinada'),
    'link_proposta', public.notify_site() || '/proposta/' || coalesce(nullif(p.slug, ''), p.share_token::text),
    'link_perfil', public.notify_site() || '/perfil',
    'link_ficha', public.notify_site() || '/perfil')
  FROM public.proposals p LEFT JOIN public.prospects c ON c.id = p.prospect_id WHERE p.id = p_proposal $$;

-- ── ManyChat: enfileirar uma vez por card ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.manychat_enqueue_once(p_prospect uuid, p_action text, p_name text, p_value text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_prospect IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.prospects WHERE id = p_prospect AND (manychat_contact_id IS NOT NULL OR nullif(phone, '') IS NOT NULL)) THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.manychat_outbox WHERE prospect_id = p_prospect AND action = p_action AND name = p_name
              AND value IS NOT DISTINCT FROM p_value AND status <> 'failed') THEN RETURN; END IF;
  PERFORM public.manychat_enqueue(p_prospect, p_action, p_name, p_value, p_reason);
EXCEPTION WHEN others THEN RAISE WARNING 'manychat_enqueue_once: %', SQLERRM;
END $$;

-- ── Gatilhos dos e-mails e do ManyChat ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_on_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mail text;
BEGIN
  SELECT lower(email) INTO mail FROM auth.users WHERE id = NEW.id;
  PERFORM public.notify_enqueue('boas_vindas', mail,
    jsonb_build_object('nome', split_part(coalesce(nullif(btrim(NEW.full_name), ''), 'viajante'), ' ', 1), 'link_perfil', public.notify_site() || '/perfil'),
    NEW.id::text);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_on_profile ON public.profiles;
CREATE TRIGGER notify_on_profile AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.notify_on_profile();

CREATE OR REPLACE FUNCTION public.notify_on_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF TG_TABLE_NAME = 'quote_requests' THEN
    v := jsonb_build_object('nome', split_part(coalesce(nullif(btrim(NEW.user_name), ''), 'viajante'), ' ', 1),
                            'numero_pedido', NEW.order_code, 'segmento', 'B2C');
    PERFORM public.notify_enqueue('pedido_recebido', NEW.user_email, v, NEW.id::text);
  ELSE
    v := jsonb_build_object('nome', split_part(coalesce(nullif(btrim(NEW.nome), ''), 'tudo bem'), ' ', 1),
                            'empresa', coalesce(nullif(btrim(NEW.empresa), ''), 'sua empresa'), 'numero_pedido', '', 'segmento', 'B2B');
    PERFORM public.notify_enqueue('b2b_recebido', NEW.email, v, NEW.id::text);
  END IF;
  PERFORM public.notify_enqueue('equipe_novo_pedido', NULL, v, NEW.id::text);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_on_quote ON public.quote_requests;
CREATE TRIGGER notify_on_quote AFTER INSERT ON public.quote_requests FOR EACH ROW EXECUTE FUNCTION public.notify_on_request();
DROP TRIGGER IF EXISTS notify_on_imersao ON public.imersao_leads;
CREATE TRIGGER notify_on_imersao AFTER INSERT ON public.imersao_leads FOR EACH ROW EXECUTE FUNCTION public.notify_on_request();

CREATE OR REPLACE FUNCTION public.notify_on_meeting() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record;
BEGIN
  IF NEW.event_type <> 'meeting' OR NEW.prospect_id IS NULL THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.event_date IS NOT DISTINCT FROM OLD.event_date AND NEW.meeting_url IS NOT DISTINCT FROM OLD.meeting_url THEN RETURN NULL; END IF;
  SELECT name, email INTO c FROM public.prospects WHERE id = NEW.prospect_id;
  PERFORM public.notify_enqueue('reuniao_confirmada', c.email,
    jsonb_build_object('nome', split_part(coalesce(nullif(btrim(c.name), ''), 'tudo bem'), ' ', 1),
      'data_reuniao', to_char(NEW.event_date AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI'),
      'link_reuniao', coalesce(NEW.meeting_url, 'enviaremos pelo WhatsApp')),
    NEW.id::text || ':' || extract(epoch FROM NEW.event_date)::bigint::text, NEW.prospect_id);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_on_meeting ON public.calendar_events;
CREATE TRIGGER notify_on_meeting AFTER INSERT OR UPDATE ON public.calendar_events FOR EACH ROW EXECUTE FUNCTION public.notify_on_meeting();

CREATE OR REPLACE FUNCTION public.notify_on_proposal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL THEN
    v := public.notify_proposal_vars(NEW.id);
    PERFORM public.notify_enqueue('proposta_pronta', v->>'email', v, NEW.id::text || ':' || extract(epoch FROM NEW.published_at)::bigint::text, NEW.prospect_id, NEW.id);
    PERFORM public.manychat_enqueue_once(NEW.prospect_id, 'set_field', 'link_proposta', v->>'link_proposta', 'Proposta publicada');
    PERFORM public.manychat_enqueue_once(NEW.prospect_id, 'add_tag', upper(NEW.segment) || '_PROPOSTA_ENVIADA', NULL, 'Proposta publicada');
  END IF;
  IF NEW.contract_status = 'signed' AND OLD.contract_status IS DISTINCT FROM 'signed' THEN
    v := public.notify_proposal_vars(NEW.id);
    PERFORM public.notify_enqueue('contrato_assinado', v->>'email', v, NEW.id::text, NEW.prospect_id, NEW.id);
    PERFORM public.notify_enqueue('equipe_contrato', NULL, v, NEW.id::text, NEW.prospect_id, NEW.id);
    PERFORM public.manychat_enqueue_once(NEW.prospect_id, 'add_tag', upper(NEW.segment) || '_CONTRATO_ASSINADO', NULL, 'Contrato assinado');
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_on_proposal ON public.proposals;
CREATE TRIGGER notify_on_proposal AFTER UPDATE OF published_at, contract_status ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_proposal();

-- Parcela do cliente: 1ª recebida → Bem-vindo à sua viagem + PAGAMENTO_PARCIAL; tudo pago → PAGAMENTO_INTEGRAL.
CREATE OR REPLACE FUNCTION public.notify_on_receivable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE pr record; n int; paid int; v jsonb;
BEGIN
  IF NEW.type <> 'receivable' OR NEW.proposal_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
  SELECT id, prospect_id, segment INTO pr FROM public.proposals WHERE id = NEW.proposal_id AND contract_status = 'signed';
  IF pr.id IS NULL OR NEW.prospect_id IS DISTINCT FROM pr.prospect_id THEN RETURN NULL; END IF;
  SELECT count(*), count(*) FILTER (WHERE finance_private.paid_amount(t.id) >= t.amount - 0.005) INTO n, paid
    FROM public.financial_transactions t
   WHERE t.proposal_id = pr.id AND t.type = 'receivable' AND t.finance_managed AND t.status NOT IN ('cancelled','canceled')
     AND t.prospect_id IS NOT DISTINCT FROM pr.prospect_id;
  IF NEW.status IN ('paid', 'partial') THEN
    v := public.notify_proposal_vars(pr.id);
    PERFORM public.notify_enqueue('boas_vindas_viagem', v->>'email', v, pr.id::text, pr.prospect_id, pr.id);
    PERFORM public.manychat_enqueue_once(pr.prospect_id, 'add_tag', upper(pr.segment) || '_PAGAMENTO_PARCIAL', NULL, 'Parcela recebida');
  END IF;
  IF n > 0 AND paid >= n THEN
    PERFORM public.manychat_enqueue_once(pr.prospect_id, 'add_tag', upper(pr.segment) || '_PAGAMENTO_INTEGRAL', NULL, 'Tudo pago');
  END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN RAISE WARNING 'notify_on_receivable: %', SQLERRM; RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_on_receivable ON public.financial_transactions;
CREATE TRIGGER notify_on_receivable AFTER UPDATE OF status ON public.financial_transactions
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_receivable();

-- Convidado entrou pelo link → Complete sua ficha.
CREATE OR REPLACE FUNCTION public.notify_on_participant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mail text; v jsonb;
BEGIN
  IF NEW.user_id IS NULL OR NEW.completed_at IS NOT NULL THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id JOIN auth.users u ON u.id = NEW.user_id
              WHERE p.id = NEW.proposal_id AND lower(c.email) = lower(u.email)) THEN RETURN NULL; END IF;  -- o organizador não
  SELECT lower(email) INTO mail FROM auth.users WHERE id = NEW.user_id;
  v := public.notify_proposal_vars(NEW.proposal_id) || jsonb_build_object('nome',
         split_part(coalesce(nullif(btrim((SELECT full_name FROM public.profiles WHERE id = NEW.user_id)), ''), 'viajante'), ' ', 1));
  PERFORM public.notify_enqueue('complete_ficha', mail, v, NEW.proposal_id::text || ':' || NEW.user_id::text, NULL, NEW.proposal_id);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_on_participant ON public.trip_participants;
CREATE TRIGGER notify_on_participant AFTER INSERT OR UPDATE OF user_id ON public.trip_participants
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_participant();

-- Login e 1º favorito → ManyChat (as funções da decisão #59 ganham o envio).
CREATE OR REPLACE FUNCTION public.pipeline_on_wishlist() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mail text; pid uuid;
BEGIN
  SELECT lower(email) INTO mail FROM auth.users WHERE id = NEW.user_id;
  IF mail IS NULL THEN RETURN NULL; END IF;
  SELECT id INTO pid FROM public.prospects WHERE segment = 'b2c' AND lower(btrim(email)) = mail ORDER BY created_at LIMIT 1;
  PERFORM public.pipeline_tag(pid, 'Wishlist iniciada');
  PERFORM public.manychat_enqueue_once(pid, 'add_tag', 'B2C_WISHLIST_INICIADA', NULL, '1º favorito');
  RETURN NULL;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_on_login_tag() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'stage_change' AND NEW.content LIKE '%→ Login feito%' THEN
    PERFORM public.manychat_enqueue_once(NEW.prospect_id, 'add_tag', 'B2C_LOGIN_FEITO', NULL, 'Login no site');
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pipeline_on_login_tag ON public.prospect_interactions;
CREATE TRIGGER pipeline_on_login_tag AFTER INSERT ON public.prospect_interactions FOR EACH ROW EXECUTE FUNCTION public.pipeline_on_login_tag();

-- ── Rotina diária dos e-mails ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_daily() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; r record; v jsonb; c int := 0; deadline int; missing int;
BEGIN
  SELECT participant_form_deadline_days INTO deadline FROM public.site_settings LIMIT 1;
  -- Proposta esperando (3 dias, não aberta) e vencendo (2 dias, não assinada)
  FOR r IN SELECT p.id, p.prospect_id, p.published_at, p.valid_until FROM public.proposals p
            WHERE p.published_at IS NOT NULL AND p.contract_status IS DISTINCT FROM 'signed' LOOP
    v := public.notify_proposal_vars(r.id);
    IF (r.published_at AT TIME ZONE 'America/Sao_Paulo')::date = today - 3
       AND NOT EXISTS (SELECT 1 FROM public.proposal_opens o WHERE o.proposal_id = r.id) THEN
      IF public.notify_enqueue('proposta_esperando', v->>'email', v, r.id::text, r.prospect_id, r.id) THEN c := c + 1; END IF;
    END IF;
    IF r.valid_until = today + 2 THEN
      IF public.notify_enqueue('proposta_vence', v->>'email', v, r.id::text || ':' || r.valid_until, r.prospect_id, r.id) THEN c := c + 1; END IF;
    END IF;
  END LOOP;
  -- Viagens confirmadas
  FOR r IN SELECT p.id, p.prospect_id, p.start_date, p.end_date, greatest(coalesce(p.num_people, 1), 1) AS slots FROM public.proposals p
            WHERE p.contract_status = 'signed' AND p.start_date IS NOT NULL AND p.start_date >= today - 40 LOOP
    v := public.notify_proposal_vars(r.id);
    IF r.start_date - 30 = today AND public.notify_enqueue('falta_1_mes', v->>'email', v, r.id::text, r.prospect_id, r.id) THEN c := c + 1; END IF;
    IF r.start_date - 7 = today AND public.notify_enqueue('faltam_7_dias', v->>'email', v, r.id::text, r.prospect_id, r.id) THEN c := c + 1; END IF;
    IF r.start_date - 1 = today AND public.notify_enqueue('amanha', v->>'email', v, r.id::text, r.prospect_id, r.id) THEN c := c + 1; END IF;
    IF r.end_date IS NOT NULL AND r.end_date + 2 = today AND public.notify_enqueue('como_foi', v->>'email', v, r.id::text, r.prospect_id, r.id) THEN c := c + 1; END IF;
    IF deadline IS NOT NULL AND r.start_date - deadline - 7 = today THEN
      SELECT r.slots - count(*) INTO missing FROM public.trip_participants tp WHERE tp.proposal_id = r.id AND tp.completed_at IS NOT NULL;
      IF missing > 0 AND public.notify_enqueue('faltam_fichas', v->>'email', v || jsonb_build_object('faltam', missing), r.id::text, r.prospect_id, r.id) THEN c := c + 1; END IF;
    END IF;
  END LOOP;
  RETURN c;
END $$;

-- Envio a cada 10 minutos: chama a mesma rota da cobrança, só se houver algo na fila.
CREATE OR REPLACE FUNCTION public.notify_dispatch() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_url text; v_secret text; v_key text; v_headers jsonb; v_req bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.finance_billing_messages WHERE status = 'pendente' OR (status = 'falhou' AND attempts < 3))
     AND NOT EXISTS (SELECT 1 FROM public.manychat_outbox WHERE status = 'queued' OR (status = 'failed' AND attempts < 3)) THEN
    RETURN NULL;
  END IF;
  BEGIN
    SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'finance_api_url';
    SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'finance_cron_secret';
    SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'finance_api_anon_key';
  EXCEPTION WHEN OTHERS THEN v_url := NULL;
  END;
  IF v_url IS NULL OR v_secret IS NULL THEN RETURN NULL; END IF;
  v_headers := jsonb_build_object('Content-Type', 'application/json', 'x-finance-cron-secret', v_secret);
  IF nullif(btrim(v_key), '') IS NOT NULL THEN
    v_headers := v_headers || jsonb_build_object('Authorization', 'Bearer ' || btrim(v_key), 'apikey', btrim(v_key));
  END IF;
  SELECT net.http_post(url := rtrim(v_url, '/') || '/billing/send', body := '{}'::jsonb, headers := v_headers,
                       timeout_milliseconds := 60000) INTO v_req;
  RETURN v_req;
END $$;

-- ── ManyChat: reservar e marcar (usados pela finance-api com a chave de serviço) ────────────
ALTER TABLE public.manychat_outbox ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE public.manychat_outbox DROP CONSTRAINT IF EXISTS manychat_outbox_status_check;
ALTER TABLE public.manychat_outbox ADD CONSTRAINT manychat_outbox_status_check
  CHECK (status IN ('queued','sending','sent','simulated','failed','skipped'));
CREATE OR REPLACE FUNCTION finance_private.manychat_claim(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_limit int := least(greatest(coalesce((p->>'limit')::int, 50), 1), 100); r jsonb;
BEGIN
  WITH c AS (
    SELECT id FROM public.manychat_outbox
     WHERE status = 'queued' OR (status = 'failed' AND attempts < 3) OR (status = 'sending' AND claimed_at < now() - interval '15 minutes')
     ORDER BY created_at LIMIT v_limit FOR UPDATE SKIP LOCKED
  ), u AS (
    UPDATE public.manychat_outbox m SET attempts = m.attempts + 1, status = 'sending', claimed_at = now() FROM c WHERE m.id = c.id RETURNING m.*
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'contact_id', u.contact_id, 'phone', u.phone, 'action', u.action,
           'name', u.name, 'value', u.value) ORDER BY u.created_at), '[]') INTO r FROM u;
  RETURN jsonb_build_object('items', r);
END $$;

CREATE OR REPLACE FUNCTION finance_private.manychat_mark(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE x jsonb; n int := 0;
BEGIN
  IF jsonb_typeof(p->'results') <> 'array' OR jsonb_array_length(p->'results') > 100 THEN RAISE EXCEPTION 'INVALID_REQUEST: results' USING ERRCODE = '22023'; END IF;
  FOR x IN SELECT * FROM jsonb_array_elements(p->'results') LOOP
    IF x->>'status' NOT IN ('sent', 'simulated', 'failed', 'skipped') THEN RAISE EXCEPTION 'INVALID_REQUEST: status' USING ERRCODE = '22023'; END IF;
    UPDATE public.manychat_outbox SET status = x->>'status', error = left(x->>'error', 500),
           contact_id = coalesce(contact_id, nullif(x->>'contact_id', '')),
           sent_at = CASE WHEN x->>'status' IN ('sent', 'simulated') THEN now() END
     WHERE id = (x->>'id')::uuid AND status = 'sending';
    IF FOUND THEN n := n + 1; END IF;
    IF x->>'status' = 'sent' AND nullif(x->>'contact_id', '') IS NOT NULL THEN
      UPDATE public.prospects SET manychat_contact_id = coalesce(manychat_contact_id, x->>'contact_id')
       WHERE id = (SELECT prospect_id FROM public.manychat_outbox WHERE id = (x->>'id')::uuid);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('updated', n);
END $$;

CREATE OR REPLACE FUNCTION public.finance_billing_cron_v1(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('data',CASE p_action
  WHEN 'claim' THEN finance_private.billing_claim(p_payload)
  WHEN 'mark' THEN finance_private.billing_mark(p_payload)
  WHEN 'mc_claim' THEN finance_private.manychat_claim(p_payload)
  WHEN 'mc_mark' THEN finance_private.manychat_mark(p_payload)
  ELSE NULL END);
END $function$;

-- ── Leitura para as telas (só sócio) ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_notify_log(p_limit int DEFAULT 200) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_full_admin(auth.uid()) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(x ORDER BY x.created_at DESC) FROM (
    SELECT m.id, m.template_key, m.recipient, m.subject, m.status, m.reason, m.attempts, m.created_at, m.sent_at
      FROM public.finance_billing_messages m WHERE m.kind = 'atendimento'
     ORDER BY m.created_at DESC LIMIT least(greatest(p_limit, 1), 500)) x), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.notify_enqueue(text, text, jsonb, text, uuid, uuid), public.notify_proposal_vars(uuid),
  public.manychat_enqueue_once(uuid, text, text, text, text), public.notify_daily(), public.notify_dispatch(),
  public.notify_site() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION finance_private.manychat_claim(jsonb), finance_private.manychat_mark(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_notify_log(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_notify_log(int) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('notify-daily', 'notify-dispatch');
    PERFORM cron.schedule('notify-daily', '50 10 * * *', 'SELECT public.notify_daily()');
    PERFORM cron.schedule('notify-dispatch', '*/10 * * * *', 'SELECT public.notify_dispatch()');
  END IF;
END $$;

COMMIT;
