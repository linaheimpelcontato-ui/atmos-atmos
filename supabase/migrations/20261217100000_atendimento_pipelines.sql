-- Decisão #59: pipelines B2C/B2B novos (doc "Fluxo de atendimento"), movimento automático,
-- Assumir/Encerrar atendimento, etiquetas, motivo de perda, datas sugeridas e fila do ManyChat.
BEGIN;

-- ── Etapas com chave fixa, tipo e marca de ativa ────────────────────────────────────────────
ALTER TABLE public.pipeline_stages
  ADD COLUMN IF NOT EXISTS key text,
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.pipeline_stages DROP CONSTRAINT IF EXISTS pipeline_stages_kind_check;
ALTER TABLE public.pipeline_stages ADD CONSTRAINT pipeline_stages_kind_check CHECK (kind IN ('auto','manual','exit'));
CREATE UNIQUE INDEX IF NOT EXISTS pipeline_stages_key_uidx ON public.pipeline_stages(key) WHERE key IS NOT NULL;

ALTER TABLE public.prospects
  ADD COLUMN IF NOT EXISTS legacy_stage_id uuid,
  ADD COLUMN IF NOT EXISTS lost_reason text,
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS human_attendance boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suggested_dates text,
  ADD COLUMN IF NOT EXISTS manychat_contact_id text;
ALTER TABLE public.prospects DROP CONSTRAINT IF EXISTS prospects_lost_reason_len;
ALTER TABLE public.prospects ADD CONSTRAINT prospects_lost_reason_len CHECK (lost_reason IS NULL OR length(lost_reason) <= 500);
ALTER TABLE public.prospects DROP CONSTRAINT IF EXISTS prospects_suggested_dates_len;
ALTER TABLE public.prospects ADD CONSTRAINT prospects_suggested_dates_len CHECK (suggested_dates IS NULL OR length(suggested_dates) <= 500);

CREATE TEMP TABLE _st (segment text, key text, name text, kind text, pos int, active boolean, color text, description text) ON COMMIT DROP;
INSERT INTO _st VALUES
 ('b2c','b2c_lead','Lead recebido','auto',0,true,'#94a3b8','1ª mensagem no WhatsApp (ManyChat).'),
 ('b2c','b2c_aguardando','Aguardando atendente','auto',1,true,'#f59e0b','Tocou "Falar com a equipe" no bot.'),
 ('b2c','b2c_site_enviado','Site enviado','auto',2,true,'#60a5fa','Etiqueta B2C_SITE_ENVIADO no ManyChat.'),
 ('b2c','b2c_login','Login feito','auto',3,true,'#3b82f6','Entrou no site. Se o card não existia, nasce aqui.'),
 ('b2c','b2c_pedido','Pedido recebido','auto',4,true,'#6366f1','Formulário enviado (livre ou roteiro pronto).'),
 ('b2c','b2c_atendimento','Em atendimento','manual',5,true,'#8b5cf6','Alguém da equipe assumiu.'),
 ('b2c','b2c_proposta','Proposta enviada','auto',6,true,'#a855f7','Proposta publicada.'),
 ('b2c','b2c_ajustes','Em ajustes','manual',7,true,'#d946ef','O cliente pediu alteração.'),
 ('b2c','b2c_contrato','Contrato assinado · viagem confirmada','auto',8,true,'#10b981','Contrato assinado; calendário e checklist criados.'),
 ('b2c','b2c_fichas','Fichas dos participantes','auto',9,true,'#14b8a6','Parcela recebida; falta alguma ficha.'),
 ('b2c','b2c_pag_parcial','Pagamento parcial','auto',10,true,'#22c55e','Fichas completas; pagamento em parte.'),
 ('b2c','b2c_pag_integral','Pagamento integral','auto',11,true,'#16a34a','Tudo pago e fichas completas.'),
 ('b2c','b2c_pre_viagem','Pré-viagem','auto',12,true,'#0ea5e9','A partir de 30 dias antes do início.'),
 ('b2c','b2c_em_viagem','Em viagem','auto',13,true,'#0284c7','Do início ao fim da viagem.'),
 ('b2c','b2c_pos_viagem','Pós-viagem','auto',14,true,'#64748b','Depois do fim da viagem.'),
 ('b2c','b2c_sem_resposta','Sem resposta','exit',50,true,'#9ca3af','Volta sozinho no próximo evento.'),
 ('b2c','b2c_perdido','Perdido','exit',51,true,'#ef4444','Motivo obrigatório.'),
 ('b2b','b2b_lead','Lead recebido','auto',0,true,'#94a3b8','1ª mensagem no WhatsApp (ManyChat).'),
 ('b2b','b2b_aguardando','Aguardando atendente','auto',1,true,'#f59e0b','Tocou "Falar com a equipe" no bot.'),
 ('b2b','b2b_form_solicitado','Formulário solicitado','auto',2,true,'#60a5fa','Etiqueta B2B_SITE_ENVIADO no ManyChat.'),
 ('b2b','b2b_form_recebido','Formulário recebido','auto',3,true,'#3b82f6','Formulário B2B enviado; veja as datas sugeridas.'),
 ('b2b','b2b_qualificado','Qualificado','manual',4,false,'#6366f1','Pré-qualificação (desligada até a ATMOS decidir).'),
 ('b2b','b2b_reuniao','Reunião agendada','auto',5,true,'#8b5cf6','Botão "Agendar reunião" no card.'),
 ('b2b','b2b_briefing','Em briefing','manual',6,true,'#a855f7','Montando a proposta com o grupo.'),
 ('b2b','b2b_proposta','Proposta enviada','auto',7,true,'#c026d3','Proposta publicada.'),
 ('b2b','b2b_negociacao','Negociação','manual',8,true,'#d946ef','Ajustes e negociação.'),
 ('b2b','b2b_contrato','Contrato assinado · viagem confirmada','auto',9,true,'#10b981','Contrato assinado; calendário e checklist criados.'),
 ('b2b','b2b_validacao','Validação do grupo','manual',10,true,'#059669','Nº final de pessoas e hospedagem confirmados.'),
 ('b2b','b2b_fichas','Fichas dos participantes','auto',11,true,'#14b8a6','Parcela recebida; falta alguma ficha.'),
 ('b2b','b2b_sinal','Sinal pago','auto',12,true,'#22c55e','1ª parcela recebida; fichas completas.'),
 ('b2b','b2b_segunda','Segunda parcela','auto',13,true,'#16a34a','2ª parcela recebida (propostas com mais de 2).'),
 ('b2b','b2b_pag_integral','Pagamento integral','auto',14,true,'#15803d','Tudo pago e fichas completas.'),
 ('b2b','b2b_pre_viagem','Pré-viagem','auto',15,true,'#0ea5e9','A partir de 30 dias antes do início.'),
 ('b2b','b2b_em_viagem','Em viagem','auto',16,true,'#0284c7','Do início ao fim da viagem.'),
 ('b2b','b2b_pos_viagem','Pós-viagem','auto',17,true,'#64748b','Depois do fim da viagem.'),
 ('b2b','b2b_sem_resposta','Sem resposta','exit',50,true,'#9ca3af','Volta sozinho no próximo evento.'),
 ('b2b','b2b_perdido','Perdido','exit',51,true,'#ef4444','Motivo obrigatório.');

-- Reaproveita a etapa antiga de mesmo nome; senão cria.
UPDATE public.pipeline_stages s
   SET key = t.key, kind = t.kind, position = t.pos, is_active = t.active,
       description = coalesce(nullif(s.description, ''), t.description)
  FROM _st t
 WHERE s.key IS NULL AND s.segment = t.segment AND lower(btrim(s.name)) = lower(t.name)
   AND NOT EXISTS (SELECT 1 FROM public.pipeline_stages k WHERE k.key = t.key)
   AND s.id = (SELECT s2.id FROM public.pipeline_stages s2 WHERE s2.key IS NULL AND s2.segment = t.segment
                AND lower(btrim(s2.name)) = lower(t.name) ORDER BY s2.position, s2.id LIMIT 1);
INSERT INTO public.pipeline_stages (segment, key, name, kind, position, is_active, color, description)
SELECT t.segment, t.key, t.name, t.kind, t.pos, t.active, t.color, t.description
  FROM _st t WHERE NOT EXISTS (SELECT 1 FROM public.pipeline_stages k WHERE k.key = t.key);

-- Mapa das etapas antigas.
CREATE TEMP TABLE _map (segment text, old_name text, new_key text, tag text) ON COMMIT DROP;
INSERT INTO _map VALUES
 ('b2c','aguardando atendimento','b2c_aguardando',NULL), ('b2b','aguardando atendimento','b2b_aguardando',NULL),
 ('b2c','aguardando orçamento','b2c_pedido',NULL),       ('b2b','aguardando orçamento','b2b_form_recebido',NULL),
 ('b2c','wishlist iniciada','b2c_login','Wishlist iniciada'), ('b2b','wishlist iniciada','b2b_form_solicitado','Wishlist iniciada'),
 ('b2c','qualificação','b2c_atendimento',NULL),          ('b2b','qualificação','b2b_briefing',NULL),
 ('b2c','negociação','b2c_ajustes',NULL),
 ('b2b','reunião cancelada','b2b_briefing',NULL),
 ('b2c','fechado ganho','b2c_contrato',NULL),            ('b2b','fechado ganho','b2b_contrato',NULL),
 ('b2c','contrato assinado','b2c_contrato',NULL),        ('b2b','contrato assinado','b2b_contrato',NULL),
 ('b2c','pós-experiência','b2c_pos_viagem',NULL),        ('b2b','pós-venda','b2b_pos_viagem',NULL),
 ('b2c','pós-venda','b2c_pos_viagem',NULL),              ('b2b','pós-experiência','b2b_pos_viagem',NULL);

UPDATE public.prospects p
   SET legacy_stage_id = p.stage_id, stage_id = n.id,
       tags = CASE WHEN m.tag IS NOT NULL AND NOT (m.tag = ANY (coalesce(p.tags, '{}'))) THEN array_append(coalesce(p.tags, '{}'), m.tag) ELSE p.tags END
  FROM public.pipeline_stages o
  JOIN _map m ON m.segment = o.segment AND lower(btrim(o.name)) = m.old_name
  JOIN public.pipeline_stages n ON n.key = m.new_key
 WHERE o.key IS NULL AND p.stage_id = o.id;
UPDATE public.pipeline_stages o SET is_active = false, position = 100 + o.position
  FROM _map m WHERE o.key IS NULL AND o.is_active AND m.segment = o.segment AND lower(btrim(o.name)) = m.old_name;
-- Etapa fora do mapa (ex.: Mapeado) continua ativa, no fim.
UPDATE public.pipeline_stages SET position = 90 + position WHERE key IS NULL AND is_active AND position < 90;

-- ── Funções de movimento ────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pipeline_tag(p_prospect uuid, p_tag text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.prospects SET tags = array_append(coalesce(tags, '{}'), p_tag)
   WHERE id = p_prospect AND p_tag IS NOT NULL AND NOT (p_tag = ANY (coalesce(tags, '{}')));
$$;

-- Move o card para a etapa de chave p_key. Com p_forward_only, só anda para a frente e não tira de Perdido.
CREATE OR REPLACE FUNCTION public.pipeline_move(p_prospect uuid, p_key text, p_reason text, p_forward_only boolean DEFAULT true)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur record; tgt public.pipeline_stages%ROWTYPE;
BEGIN
  SELECT p.id, p.segment, s.id AS sid, s.name AS sname, s.position AS spos, s.kind AS skind, s.key AS skey, s.is_active AS sact
    INTO cur FROM public.prospects p LEFT JOIN public.pipeline_stages s ON s.id = p.stage_id
   WHERE p.id = p_prospect FOR UPDATE OF p;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO tgt FROM public.pipeline_stages WHERE key = p_key AND segment = cur.segment;
  IF NOT FOUND OR NOT tgt.is_active OR cur.sid = tgt.id THEN RETURN false; END IF;
  IF p_forward_only THEN
    IF cur.skey IN ('b2c_perdido', 'b2b_perdido') THEN RETURN false; END IF;
    IF cur.skey IS NOT NULL AND cur.sact AND cur.skind <> 'exit' AND cur.spos >= tgt.position THEN RETURN false; END IF;
  END IF;
  UPDATE public.prospects SET stage_id = tgt.id, updated_at = now(),
         lost_reason = CASE WHEN tgt.key LIKE '%perdido' THEN lost_reason ELSE NULL END
   WHERE id = p_prospect;
  INSERT INTO public.prospect_interactions (prospect_id, type, content)
  VALUES (p_prospect, 'stage_change', coalesce(cur.sname, '?') || ' → ' || tgt.name || ' (automático: ' || coalesce(p_reason, 'evento') || ')');
  RETURN true;
END $$;

-- Depois do contrato: etapa pela situação real (datas, parcelas do cliente, fichas).
CREATE OR REPLACE FUNCTION public.pipeline_recompute(p_prospect uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE pr public.proposals%ROWTYPE; cur record; n int; paid int; any_paid boolean; slots int; done int;
        k text; today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  SELECT * INTO pr FROM public.proposals
   WHERE prospect_id = p_prospect AND contract_status = 'signed'
   ORDER BY contract_signed_on DESC NULLS LAST, updated_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT p.segment, s.key, s.kind INTO cur FROM public.prospects p LEFT JOIN public.pipeline_stages s ON s.id = p.stage_id WHERE p.id = p_prospect;
  IF cur.kind = 'exit' THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.finance_projects fp WHERE fp.proposal_id = pr.id AND fp.status = 'cancelled') THEN RETURN NULL; END IF;

  SELECT count(*), count(*) FILTER (WHERE finance_private.paid_amount(t.id) >= t.amount - 0.005),
         coalesce(bool_or(finance_private.paid_amount(t.id) > 0), false)
    INTO n, paid, any_paid
    FROM public.financial_transactions t
   WHERE t.proposal_id = pr.id AND t.type = 'receivable' AND t.finance_managed
     AND t.status NOT IN ('cancelled', 'canceled') AND t.prospect_id IS NOT DISTINCT FROM pr.prospect_id;
  slots := greatest(coalesce(pr.num_people, 1), 1);
  SELECT count(*) INTO done FROM public.trip_participants tp WHERE tp.proposal_id = pr.id AND tp.completed_at IS NOT NULL;

  IF pr.end_date IS NOT NULL AND today > pr.end_date THEN k := 'pos_viagem';
  ELSIF pr.start_date IS NOT NULL AND today >= pr.start_date THEN k := 'em_viagem';
  ELSIF pr.start_date IS NOT NULL AND today >= pr.start_date - 30 THEN k := 'pre_viagem';
  ELSIF NOT any_paid THEN k := CASE WHEN cur.key = 'b2b_validacao' THEN 'validacao' ELSE 'contrato' END;
  ELSIF done < slots THEN k := 'fichas';
  ELSIF n > 0 AND paid >= n THEN k := 'pag_integral';
  ELSIF cur.segment = 'b2b' THEN k := CASE WHEN n > 2 AND paid >= 2 THEN 'segunda' ELSE 'sinal' END;
  ELSE k := 'pag_parcial';
  END IF;
  k := cur.segment || '_' || k;
  IF k IS DISTINCT FROM cur.key THEN
    PERFORM public.pipeline_move(p_prospect, k, 'situação da viagem', false);
  END IF;
  RETURN k;
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_recompute_safe(p_prospect uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_prospect IS NOT NULL THEN PERFORM public.pipeline_recompute(p_prospect); END IF;
EXCEPTION WHEN others THEN
  RAISE WARNING 'pipeline_recompute % falhou: %', p_prospect, SQLERRM;  -- o pipeline nunca derruba a operação
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_daily() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; c int := 0;
BEGIN
  FOR r IN SELECT DISTINCT prospect_id FROM public.proposals
            WHERE contract_status = 'signed' AND prospect_id IS NOT NULL
              AND (end_date IS NULL OR end_date >= current_date - 3) LOOP
    PERFORM public.pipeline_recompute_safe(r.prospect_id); c := c + 1;
  END LOOP;
  RETURN c;
END $$;

-- ── Gatilhos ────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pipeline_on_proposal_signed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.contract_status = 'signed' AND OLD.contract_status IS DISTINCT FROM 'signed' THEN
    PERFORM public.pipeline_recompute_safe(NEW.prospect_id);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pipeline_on_proposal_signed ON public.proposals;
CREATE TRIGGER pipeline_on_proposal_signed AFTER UPDATE OF contract_status ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.pipeline_on_proposal_signed();

CREATE OR REPLACE FUNCTION public.pipeline_on_receivable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'receivable' AND NEW.proposal_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.pipeline_recompute_safe((SELECT prospect_id FROM public.proposals WHERE id = NEW.proposal_id));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pipeline_on_receivable ON public.financial_transactions;
CREATE TRIGGER pipeline_on_receivable AFTER UPDATE OF status ON public.financial_transactions
  FOR EACH ROW EXECUTE FUNCTION public.pipeline_on_receivable();

CREATE OR REPLACE FUNCTION public.pipeline_on_participant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
    PERFORM public.pipeline_recompute_safe((SELECT prospect_id FROM public.proposals WHERE id = NEW.proposal_id));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pipeline_on_participant ON public.trip_participants;
CREATE TRIGGER pipeline_on_participant AFTER INSERT OR UPDATE ON public.trip_participants
  FOR EACH ROW EXECUTE FUNCTION public.pipeline_on_participant();

-- Pedido do site / formulário B2B: card novo já na etapa certa; card existente anda para a frente.
CREATE OR REPLACE FUNCTION public.sync_request_prospect()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_segment text; v_email text; v_phone text; v_name text; v_company text; v_stage uuid; v_key text;
  v_pid uuid; v_tag text; v_dates text;
BEGIN
  IF TG_TABLE_NAME = 'quote_requests' THEN
    v_segment := 'b2c'; v_key := 'b2c_pedido';
    v_email := nullif(lower(btrim(NEW.user_email)), '');
    v_phone := nullif(regexp_replace(NEW.user_phone, '[^0-9]', '', 'g'), '');
    v_name := coalesce(nullif(btrim(NEW.user_name), ''), 'Lead Site');
    SELECT 'Roteiro pronto: ' || left(i->>'name', 80) INTO v_tag
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.items) = 'array' THEN NEW.items ELSE '[]'::jsonb END) i
     WHERE i->>'type' = 'itinerary' AND nullif(i->>'name', '') IS NOT NULL LIMIT 1;
  ELSIF TG_TABLE_NAME = 'imersao_leads' THEN
    v_segment := 'b2b'; v_key := 'b2b_form_recebido';
    v_email := nullif(lower(btrim(NEW.email)), '');
    v_phone := nullif(regexp_replace(NEW.telefone, '[^0-9]', '', 'g'), '');
    v_name := coalesce(nullif(btrim(NEW.nome), ''), 'Lead Site');
    v_company := NEW.empresa;
    v_dates := nullif(concat_ws(' · ', nullif(btrim(NEW.quando), ''),
                 CASE WHEN NEW.data_especifica IS NOT NULL THEN concat_ws(' a ', NEW.data_especifica::text, NEW.data_especifica_fim::text) END), '');
  ELSE
    RAISE EXCEPTION 'Unsupported request table';
  END IF;

  IF v_email IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(v_segment || ':email:' || v_email, 0)); END IF;
  IF v_phone IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(v_segment || ':phone:' || v_phone, 0)); END IF;

  SELECT p.id INTO v_pid FROM public.prospects p WHERE p.segment = v_segment
     AND ((v_email IS NOT NULL AND lower(btrim(p.email)) = v_email)
       OR (v_phone IS NOT NULL AND regexp_replace(p.phone, '[^0-9]', '', 'g') = v_phone))
   ORDER BY p.created_at LIMIT 1;

  IF v_pid IS NULL THEN
    SELECT id INTO v_stage FROM public.pipeline_stages WHERE key = v_key AND is_active;
    IF v_stage IS NULL THEN
      SELECT id INTO v_stage FROM public.pipeline_stages WHERE segment = v_segment AND is_active ORDER BY position, id LIMIT 1;
    END IF;
    INSERT INTO public.prospects(name, email, phone, company_name, segment, source, tags, stage_id, suggested_dates)
    VALUES (v_name, v_email, v_phone, v_company, v_segment, 'site',
            CASE WHEN v_segment = 'b2c' THEN ARRAY['turista'] ELSE ARRAY['imersão'] END, v_stage, v_dates)
    RETURNING id INTO v_pid;
  ELSE
    PERFORM public.pipeline_move(v_pid, v_key, CASE WHEN v_segment = 'b2c' THEN 'pedido do site' ELSE 'formulário B2B' END, true);
    IF v_dates IS NOT NULL THEN
      UPDATE public.prospects SET suggested_dates = coalesce(suggested_dates, v_dates) WHERE id = v_pid;
    END IF;
  END IF;
  PERFORM public.pipeline_tag(v_pid, v_tag);
  RETURN NEW;
END $function$;

-- Proposta publicada → Proposta enviada; recolhida (sem outra publicada) → volta ao atendimento.
CREATE OR REPLACE FUNCTION public.auto_advance_pipeline_on_publish()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_cur text;
BEGIN
  IF (OLD.published_at IS NULL AND NEW.published_at IS NOT NULL) THEN
    IF NEW.status = 'draft' THEN NEW.status := 'negotiating'; END IF;
    IF NEW.prospect_id IS NOT NULL THEN
      PERFORM public.pipeline_move(NEW.prospect_id, NEW.segment || '_proposta', 'proposta publicada', true);
    END IF;
  ELSIF (OLD.published_at IS NOT NULL AND NEW.published_at IS NULL) AND NEW.prospect_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.proposals WHERE prospect_id = NEW.prospect_id AND id <> NEW.id AND published_at IS NOT NULL) THEN
      SELECT s.key INTO v_cur FROM public.prospects p JOIN public.pipeline_stages s ON s.id = p.stage_id WHERE p.id = NEW.prospect_id;
      IF v_cur = NEW.segment || '_proposta' THEN
        PERFORM public.pipeline_move(NEW.prospect_id,
          CASE WHEN NEW.segment = 'b2c' THEN 'b2c_atendimento' ELSE 'b2b_briefing' END, 'proposta recolhida', false);
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- Comentário do cliente na proposta → Em ajustes / Negociação, com a etiqueta "Pediu alteração".
CREATE OR REPLACE FUNCTION public.auto_negotiate_on_feedback()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_proposal record;
BEGIN
  SELECT id, prospect_id, segment INTO v_proposal FROM public.proposals WHERE id = NEW.proposal_id;
  IF v_proposal.prospect_id IS NOT NULL THEN
    PERFORM public.pipeline_move(v_proposal.prospect_id,
      CASE WHEN v_proposal.segment = 'b2c' THEN 'b2c_ajustes' ELSE 'b2b_negociacao' END, 'cliente pediu alteração', true);
    PERFORM public.pipeline_tag(v_proposal.prospect_id, 'Pediu alteração');
  END IF;
  RETURN NEW;
END $function$;

-- Descobrir → "Virou lead" usa a chave.
DO $$
DECLARE def text;
BEGIN
  SELECT pg_get_functiondef('public.discover_to_lead'::regproc) INTO def;
  IF def LIKE '%name ILIKE ''Lead recebido%''%' THEN
    def := replace(def, $q$WHERE segment = 'b2b' AND name ILIKE 'Lead recebido%' ORDER BY position LIMIT 1$q$,
                        $q$WHERE key = 'b2b_lead' AND is_active LIMIT 1$q$);
    def := replace(def, $q$WHERE segment = 'b2b' ORDER BY position LIMIT 1$q$, $q$WHERE segment = 'b2b' AND is_active ORDER BY position LIMIT 1$q$);
    EXECUTE def;
  END IF;
END $$;

-- Card criado à mão nasce na primeira etapa ativa.
DO $$
DECLARE def text;
BEGIN
  SELECT pg_get_functiondef('finance_private.prospect_create(jsonb)'::regprocedure) INTO def;
  def := replace(def, $q$WHERE segment=p->>'segment' AND (p->>'stage_id' IS NULL OR id=(p->>'stage_id')::uuid) ORDER BY position,id LIMIT 1$q$,
                      $q$WHERE segment=p->>'segment' AND ((p->>'stage_id' IS NULL AND is_active) OR id=(p->>'stage_id')::uuid) ORDER BY position,id LIMIT 1$q$);
  EXECUTE def;
END $$;

-- ── Login no site → Login feito (B2C) ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pipeline_site_login() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE uid uuid := auth.uid(); mail text; prof record; v_phone text; pid uuid; stage uuid;
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  IF public.has_role(uid, 'admin') OR EXISTS (SELECT 1 FROM public.admin_permissions WHERE user_id = uid)
     OR EXISTS (SELECT 1 FROM public.guides WHERE user_id = uid) THEN
    RETURN jsonb_build_object('skipped', 'equipe');
  END IF;
  SELECT lower(email) INTO mail FROM auth.users WHERE id = uid;
  SELECT full_name, phone, referred_by, manychat_contact_id INTO prof FROM public.profiles WHERE id = uid;
  v_phone := nullif(regexp_replace(coalesce(prof.phone, ''), '[^0-9]', '', 'g'), '');
  IF mail IS NULL AND v_phone IS NULL THEN RETURN NULL; END IF;
  IF mail IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('b2c:email:' || mail, 0)); END IF;
  SELECT p.id INTO pid FROM public.prospects p WHERE p.segment = 'b2c'
     AND ((mail IS NOT NULL AND lower(btrim(p.email)) = mail)
       OR (v_phone IS NOT NULL AND regexp_replace(p.phone, '[^0-9]', '', 'g') = v_phone))
   ORDER BY p.created_at LIMIT 1;
  IF pid IS NULL THEN
    SELECT id INTO stage FROM public.pipeline_stages WHERE key = 'b2c_login' AND is_active;
    INSERT INTO public.prospects (name, email, phone, segment, source, tags, stage_id, manychat_contact_id)
    VALUES (coalesce(nullif(btrim(prof.full_name), ''), split_part(mail, '@', 1), 'Lead Site'), mail, v_phone, 'b2c',
            CASE WHEN prof.referred_by IS NOT NULL THEN 'indicacao' ELSE 'site' END, ARRAY['turista'], stage, prof.manychat_contact_id)
    RETURNING id INTO pid;
    RETURN jsonb_build_object('created', true);
  END IF;
  UPDATE public.prospects SET manychat_contact_id = coalesce(manychat_contact_id, prof.manychat_contact_id) WHERE id = pid;
  RETURN jsonb_build_object('moved', public.pipeline_move(pid, 'b2c_login', 'login no site', true));
END $$;
REVOKE ALL ON FUNCTION public.pipeline_site_login() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pipeline_site_login() TO authenticated;

-- 1º favorito de uma conta com card → etiqueta "Wishlist iniciada".
CREATE OR REPLACE FUNCTION public.pipeline_on_wishlist() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mail text; pid uuid;
BEGIN
  SELECT lower(email) INTO mail FROM auth.users WHERE id = NEW.user_id;
  IF mail IS NULL THEN RETURN NULL; END IF;
  SELECT id INTO pid FROM public.prospects WHERE segment = 'b2c' AND lower(btrim(email)) = mail ORDER BY created_at LIMIT 1;
  PERFORM public.pipeline_tag(pid, 'Wishlist iniciada');
  RETURN NULL;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS pipeline_on_wishlist ON public.wishlist_items;
CREATE TRIGGER pipeline_on_wishlist AFTER INSERT ON public.wishlist_items
  FOR EACH ROW EXECUTE FUNCTION public.pipeline_on_wishlist();

-- ── Fila do ManyChat (envio na decisão #60; sem chave = "simulado") ─────────────────────────
CREATE TABLE IF NOT EXISTS public.manychat_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prospect_id uuid REFERENCES public.prospects(id) ON DELETE SET NULL,
  contact_id text,
  phone text,
  action text NOT NULL CHECK (action IN ('add_tag','remove_tag','set_field','send_flow')),
  name text NOT NULL,
  value text,
  reason text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','simulated','failed','skipped')),
  attempts int NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS manychat_outbox_queued ON public.manychat_outbox (created_at) WHERE status IN ('queued','failed');
ALTER TABLE public.manychat_outbox ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS manychat_outbox_admin_read ON public.manychat_outbox;
CREATE POLICY manychat_outbox_admin_read ON public.manychat_outbox FOR SELECT TO authenticated USING (public.is_full_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.manychat_enqueue(p_prospect uuid, p_action text, p_name text, p_value text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c text; ph text;
BEGIN
  SELECT manychat_contact_id, phone INTO c, ph FROM public.prospects WHERE id = p_prospect;
  INSERT INTO public.manychat_outbox (prospect_id, contact_id, phone, action, name, value, reason)
  VALUES (p_prospect, c, ph, p_action, p_name, p_value, p_reason);
END $$;

-- ── Assumir / Encerrar atendimento, perder, datas sugeridas, reunião ─────────────────────────
CREATE OR REPLACE FUNCTION public.pipeline_assume(p_prospect uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE seg text; who text;
BEGIN
  SELECT segment INTO seg FROM public.prospects WHERE id = p_prospect;
  IF seg IS NULL OR NOT public.has_admin_segment(seg) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  UPDATE public.prospects SET assigned_to = auth.uid(), assigned_at = now(), human_attendance = true, updated_at = now() WHERE id = p_prospect;
  SELECT coalesce(nullif(full_name, ''), 'equipe') INTO who FROM public.profiles WHERE id = auth.uid();
  INSERT INTO public.prospect_interactions (prospect_id, type, content, created_by)
  VALUES (p_prospect, 'note', 'Atendimento assumido por ' || coalesce(who, 'equipe'), auth.uid());
  IF seg = 'b2c' THEN PERFORM public.pipeline_move(p_prospect, 'b2c_atendimento', 'atendimento assumido', true); END IF;
  PERFORM public.manychat_enqueue(p_prospect, 'remove_tag', upper(seg) || '_AGUARDANDO_ATENDIMENTO', NULL, 'Assumir');
  PERFORM public.manychat_enqueue(p_prospect, 'add_tag', upper(seg) || '_ATENDIMENTO_HUMANO', NULL, 'Assumir');
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_end_attendance(p_prospect uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE seg text;
BEGIN
  SELECT segment INTO seg FROM public.prospects WHERE id = p_prospect;
  IF seg IS NULL OR NOT public.has_admin_segment(seg) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  UPDATE public.prospects SET human_attendance = false, updated_at = now() WHERE id = p_prospect;
  INSERT INTO public.prospect_interactions (prospect_id, type, content, created_by)
  VALUES (p_prospect, 'note', 'Atendimento encerrado (o bot volta a responder)', auth.uid());
  PERFORM public.manychat_enqueue(p_prospect, 'remove_tag', upper(seg) || '_ATENDIMENTO_HUMANO', NULL, 'Encerrar atendimento');
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_mark_lost(p_prospect uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE seg text;
BEGIN
  SELECT segment INTO seg FROM public.prospects WHERE id = p_prospect;
  IF seg IS NULL OR NOT public.has_admin_segment(seg) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 2 AND 500 THEN RAISE EXCEPTION 'INVALID_REQUEST: motivo obrigatório' USING ERRCODE = '22023'; END IF;
  PERFORM public.pipeline_move(p_prospect, seg || '_perdido', 'perdido', false);
  UPDATE public.prospects SET lost_reason = btrim(p_reason) WHERE id = p_prospect;
  INSERT INTO public.prospect_interactions (prospect_id, type, content, created_by)
  VALUES (p_prospect, 'note', 'Perdido: ' || btrim(p_reason), auth.uid());
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_schedule_meeting(p_prospect uuid, p_when timestamptz, p_url text, p_event uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pr record; ev uuid; label text;
BEGIN
  SELECT id, segment, name, company_name, seller_id INTO pr FROM public.prospects WHERE id = p_prospect;
  IF pr.id IS NULL OR NOT public.has_admin_segment(pr.segment) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  IF p_when IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST: data da reunião' USING ERRCODE = '22023'; END IF;
  label := to_char(p_when AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI');
  IF p_event IS NULL THEN
    INSERT INTO public.calendar_events (title, event_date, event_type, segment, prospect_id, created_by, seller_id, meeting_url)
    VALUES ('Reunião · ' || coalesce(nullif(pr.company_name, ''), pr.name), p_when, 'meeting', pr.segment, pr.id, auth.uid(), pr.seller_id, nullif(btrim(p_url), ''))
    RETURNING id INTO ev;
    INSERT INTO public.prospect_interactions (prospect_id, type, content, created_by) VALUES (pr.id, 'note', 'Reunião agendada para ' || label, auth.uid());
    PERFORM public.pipeline_move(pr.id, pr.segment || '_reuniao', 'reunião agendada', true);
    PERFORM public.manychat_enqueue(pr.id, 'set_field', 'data_reuniao', label, 'Agendar reunião');
    PERFORM public.manychat_enqueue(pr.id, 'add_tag', upper(pr.segment) || '_REUNIAO_CONFIRMADA', NULL, 'Agendar reunião');
  ELSE
    UPDATE public.calendar_events SET event_date = p_when, meeting_url = nullif(btrim(p_url), ''),
           reminder_24h_sent = false, reminder_1h_sent = false
     WHERE id = p_event AND prospect_id = pr.id RETURNING id INTO ev;
    IF ev IS NULL THEN RAISE EXCEPTION 'NOT_FOUND: reunião' USING ERRCODE = 'P0002'; END IF;
    INSERT INTO public.prospect_interactions (prospect_id, type, content, created_by) VALUES (pr.id, 'note', 'Reunião reagendada para ' || label, auth.uid());
    PERFORM public.manychat_enqueue(pr.id, 'set_field', 'data_reuniao', label, 'Reagendar reunião');
    PERFORM public.manychat_enqueue(pr.id, 'add_tag', upper(pr.segment) || '_REUNIAO_REAGENDADA', NULL, 'Reagendar reunião');
  END IF;
  RETURN jsonb_build_object('event_id', ev);
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_cancel_meeting(p_event uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ev record;
BEGIN
  SELECT e.id, e.prospect_id, p.segment INTO ev FROM public.calendar_events e JOIN public.prospects p ON p.id = e.prospect_id WHERE e.id = p_event;
  IF ev.id IS NULL OR NOT public.has_admin_segment(ev.segment) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.calendar_events WHERE id = p_event;
  INSERT INTO public.prospect_interactions (prospect_id, type, content, created_by)
  VALUES (ev.prospect_id, 'note', 'Reunião cancelada' || coalesce(': ' || nullif(btrim(p_reason), ''), ''), auth.uid());
  PERFORM public.manychat_enqueue(ev.prospect_id, 'add_tag', upper(ev.segment) || '_REUNIAO_CANCELADA', NULL, 'Cancelar reunião');
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION public.pipeline_set_suggested_dates(p_prospect uuid, p_text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE seg text;
BEGIN
  SELECT segment INTO seg FROM public.prospects WHERE id = p_prospect;
  IF seg IS NULL OR NOT public.has_admin_segment(seg) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  UPDATE public.prospects SET suggested_dates = nullif(btrim(left(p_text, 500)), ''), updated_at = now() WHERE id = p_prospect;
END $$;

-- ── O que o card mostra ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_pipeline_card_extras(p_segment text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_admin_segment(p_segment) THEN RAISE EXCEPTION 'MODULE_FORBIDDEN' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_object_agg(p.id, jsonb_strip_nulls(jsonb_build_object(
      'order_code', (SELECT q.order_code FROM public.quote_requests q
                      WHERE p.email IS NOT NULL AND lower(q.user_email) = lower(btrim(p.email)) ORDER BY q.created_at DESC LIMIT 1),
      'opens', (SELECT nullif(sum(o.open_count), 0) FROM public.proposal_opens o JOIN public.proposals pp ON pp.id = o.proposal_id WHERE pp.prospect_id = p.id),
      'last_open', (SELECT max(o.last_opened_at) FROM public.proposal_opens o JOIN public.proposals pp ON pp.id = o.proposal_id WHERE pp.prospect_id = p.id),
      'favorites', (SELECT nullif(count(*), 0) FROM public.wishlist_items w JOIN auth.users u ON u.id = w.user_id
                     WHERE p.email IS NOT NULL AND lower(u.email) = lower(btrim(p.email))),
      'assigned_name', (SELECT nullif(pf.full_name, '') FROM public.profiles pf WHERE pf.id = p.assigned_to),
      'next_meeting', (SELECT min(e.event_date) FROM public.calendar_events e WHERE e.prospect_id = p.id AND e.event_date >= now())
    )))
    FROM public.prospects p WHERE p.segment = p_segment), '{}'::jsonb);
END $$;

-- Funções internas: o Supabase dá EXECUTE direto a anon e authenticated por padrão; tirar dos dois.
REVOKE ALL ON FUNCTION public.pipeline_tag(uuid, text), public.pipeline_move(uuid, text, text, boolean),
  public.pipeline_recompute(uuid), public.pipeline_recompute_safe(uuid), public.pipeline_daily(),
  public.manychat_enqueue(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pipeline_assume(uuid), public.pipeline_end_attendance(uuid), public.pipeline_mark_lost(uuid, text),
  public.pipeline_schedule_meeting(uuid, timestamptz, text, uuid), public.pipeline_cancel_meeting(uuid, text),
  public.pipeline_set_suggested_dates(uuid, text), public.admin_pipeline_card_extras(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pipeline_assume(uuid), public.pipeline_end_attendance(uuid), public.pipeline_mark_lost(uuid, text),
  public.pipeline_schedule_meeting(uuid, timestamptz, text, uuid), public.pipeline_cancel_meeting(uuid, text),
  public.pipeline_set_suggested_dates(uuid, text), public.admin_pipeline_card_extras(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pipeline_move(uuid, text, text, boolean), public.pipeline_tag(uuid, text) TO service_role;

-- Situação atual dos cards com contrato assinado.
SELECT public.pipeline_daily();

-- Rotina diária (07h de Brasília).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pipeline-daily';
    PERFORM cron.schedule('pipeline-daily', '0 10 * * *', 'SELECT public.pipeline_daily()');
  END IF;
END $$;

COMMIT;
