-- Decisão #66 (3) e (4): ManyChat com os nomes do doc de Alterações (seção 5) e lembrete da ficha para cada convidado.
BEGIN;

ALTER TABLE public.prospects ADD COLUMN IF NOT EXISTS change_request text CHECK (change_request IS NULL OR length(change_request) <= 1000);

-- Troca de trecho em função já publicada; se o trecho mudou, para em vez de seguir sem trocar.
CREATE FUNCTION pg_temp.patch(p_fn regprocedure, p_old text, p_new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d text := pg_get_functiondef(p_fn); BEGIN
  IF position(p_old IN d) = 0 THEN RAISE EXCEPTION 'trecho não encontrado em %: %', p_fn, left(p_old, 60); END IF;
  EXECUTE replace(d, p_old, p_new);
END $$;

-- Assumir tira a etiqueta com zero, como está no ManyChat ("usar exatamente assim").
SELECT pg_temp.patch('public.pipeline_assume(uuid)', $$'_AGUARDANDO_ATENDIMENTO'$$, $$'_AGUARDAND0_ATENDIMENTO'$$);

-- Reunião: os três campos que os fluxos de lembrete já usam, antes da etiqueta.
CREATE FUNCTION public.manychat_meeting_fields(p_prospect uuid, p_when timestamptz, p_url text, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.manychat_enqueue(p_prospect, 'set_field', 'b2b_reuniao_data', to_char(p_when AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'), p_reason);
  PERFORM public.manychat_enqueue(p_prospect, 'set_field', 'b2b_reuniao_hora', to_char(p_when AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI'), p_reason);
  IF nullif(btrim(p_url), '') IS NOT NULL THEN
    PERFORM public.manychat_enqueue(p_prospect, 'set_field', 'b2b_reuniao_link', btrim(p_url), p_reason);
  END IF;
END $$;
SELECT pg_temp.patch('public.pipeline_schedule_meeting(uuid,timestamptz,text,uuid)',
  $$PERFORM public.manychat_enqueue(pr.id, 'set_field', 'data_reuniao', label, 'Agendar reunião')$$, $$PERFORM public.manychat_meeting_fields(pr.id, p_when, p_url, 'Agendar reunião')$$);
SELECT pg_temp.patch('public.pipeline_schedule_meeting(uuid,timestamptz,text,uuid)',
  $$PERFORM public.manychat_enqueue(pr.id, 'set_field', 'data_reuniao', label, 'Reagendar reunião')$$, $$PERFORM public.manychat_meeting_fields(pr.id, p_when, p_url, 'Reagendar reunião')$$);

-- Pedido do site: número e roteiro escolhido (depois que o card existe).
SELECT pg_temp.patch('public.sync_request_prospect()', $$  PERFORM public.pipeline_tag(v_pid, v_tag);
$$, $$  PERFORM public.pipeline_tag(v_pid, v_tag);
  IF TG_TABLE_NAME = 'quote_requests' THEN
    PERFORM public.manychat_enqueue_once(v_pid, 'set_field', 'pedido_numero', to_jsonb(NEW)->>'order_code', 'Pedido do site');
    IF v_tag IS NOT NULL THEN
      PERFORM public.manychat_enqueue_once(v_pid, 'set_field', 'roteiro_escolhido', replace(v_tag, 'Roteiro pronto: ', ''), 'Pedido do site');
    END IF;
  END IF;
$$);

-- Login: a etiqueta sai também para quem acabou de ganhar o card; contato de empresa fica no B2B, sem card novo no B2C.
SELECT pg_temp.patch('public.pipeline_site_login()', 'pid uuid; stage uuid;', 'pid uuid; b2b uuid; stage uuid;');
SELECT pg_temp.patch('public.pipeline_site_login()', $$  IF pid IS NULL THEN
    SELECT id INTO stage$$, $$  SELECT p.id INTO b2b FROM public.prospects p WHERE p.segment = 'b2b'
     AND ((mail IS NOT NULL AND lower(btrim(p.email)) = mail)
       OR (v_phone IS NOT NULL AND regexp_replace(p.phone, '[^0-9]', '', 'g') = v_phone))
   ORDER BY p.created_at LIMIT 1;
  IF b2b IS NOT NULL THEN
    UPDATE public.prospects SET manychat_contact_id = coalesce(manychat_contact_id, prof.manychat_contact_id) WHERE id = b2b;
    PERFORM public.manychat_enqueue_once(b2b, 'add_tag', 'B2B_LOGIN_FEITO', NULL, 'Login no site');
    IF pid IS NULL THEN RETURN jsonb_build_object('b2b', true); END IF;
  END IF;
  IF pid IS NULL THEN
    SELECT id INTO stage$$);
SELECT pg_temp.patch('public.pipeline_site_login()', $$    RETURN jsonb_build_object('created', true);$$,
$$    PERFORM public.manychat_enqueue_once(pid, 'add_tag', 'B2C_LOGIN_FEITO', NULL, 'Login no site');
    RETURN jsonb_build_object('created', true);$$);

-- Entrada: valem as duas grafias de "aguardando", TIPO_B2B, pedido de alteração (com o texto) e roteiro escolhido.
SELECT pg_temp.patch('public.manychat_inbound(jsonb)', $$  v_pid uuid; v_stage uuid;$$, $$  v_change text := nullif(btrim(left(coalesce(p->>'alteracao_pedido', ''), 1000)), '');
  v_ready text := nullif(btrim(left(coalesce(p->>'roteiro_escolhido', ''), 80)), '');
  v_pid uuid; v_stage uuid;$$);
SELECT pg_temp.patch('public.manychat_inbound(jsonb)', $$t LIKE 'b2b\_%'$$, $$t LIKE 'b2b\_%' OR t = 'tipo_b2b'$$);
SELECT pg_temp.patch('public.manychat_inbound(jsonb)', $$      WHEN EXISTS (SELECT 1 FROM unnest(v_tags) t WHERE t LIKE '%\_pedido\_recebido'$$,
$$      WHEN v_change IS NOT NULL OR EXISTS (SELECT 1 FROM unnest(v_tags) t WHERE t LIKE '%pediu\_alteracao') THEN 'alteracao'
      WHEN EXISTS (SELECT 1 FROM unnest(v_tags) t WHERE t LIKE '%\_pedido\_recebido'$$);
SELECT pg_temp.patch('public.manychat_inbound(jsonb)', $$t LIKE '%\_aguardando\_atendimento'$$, $$t ~ '_aguardand[o0]_atendimento$' OR t LIKE '%\_atendimento\_humano'$$);
SELECT pg_temp.patch('public.manychat_inbound(jsonb)', $$    WHEN 'sem_resposta' THEN 'sem_resposta'
$$, $$    WHEN 'sem_resposta' THEN 'sem_resposta'
    WHEN 'alteracao' THEN CASE WHEN v_seg = 'b2b' THEN 'negociacao' ELSE 'ajustes' END
$$);

SELECT pg_temp.patch('public.manychat_inbound(jsonb)', $$  RETURN jsonb_build_object('ok', true, 'action'$$, $$  IF v_event = 'alteracao' THEN
    PERFORM public.pipeline_tag(v_pid, 'Pediu alteração');
    UPDATE public.prospects SET change_request = coalesce(v_change, change_request) WHERE id = v_pid;
  END IF;
  IF v_ready IS NOT NULL THEN PERFORM public.pipeline_tag(v_pid, 'Roteiro pronto: ' || v_ready); END IF;
  RETURN jsonb_build_object('ok', true, 'action'$$);

-- Comentário na página da proposta: o texto também vai para o card.
SELECT pg_temp.patch('public.auto_negotiate_on_feedback()', $$    PERFORM public.pipeline_tag(v_proposal.prospect_id, 'Pediu alteração');$$,
$$    PERFORM public.pipeline_tag(v_proposal.prospect_id, 'Pediu alteração');
    UPDATE public.prospects SET change_request = left(btrim(NEW.content), 1000) WHERE id = v_proposal.prospect_id AND btrim(NEW.content) <> '';$$);

-- ── Fichas ──────────────────────────────────────────────────────────────────────────────────
INSERT INTO public.notify_templates (key, grp, audience, name, trigger_label, subject, body, sort) VALUES
 ('falta_sua_ficha','participantes','participante','Falta a sua ficha','7 dias antes do prazo das fichas, para cada convidado com ficha pendente',
  'Falta a sua ficha para a viagem',
  E'Olá, {nome}!\n\nA sua ficha para a viagem {roteiro} ainda está incompleta. Ela é necessária para o seguro e a operação, e o prazo é {prazo}: {link_ficha}\n\nEquipe ATMOS', 115)
ON CONFLICT (key) DO NOTHING;

-- O que um convidado pode receber num e-mail: o link da proposta vira o do convite (sem valores).
CREATE FUNCTION public.notify_guest_vars(p_proposal uuid, p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.notify_proposal_vars(p_proposal) || jsonb_build_object(
    'nome', split_part(coalesce(nullif(btrim((SELECT full_name FROM public.profiles WHERE id = p_user)), ''), 'viajante'), ' ', 1),
    'link_proposta', coalesce((SELECT public.notify_site() || '/viagem/' || invite_code FROM public.trip_invites WHERE proposal_id = p_proposal), public.notify_site() || '/perfil')) $$;
SELECT pg_temp.patch('public.notify_on_participant()', $$public.notify_proposal_vars(NEW.proposal_id) || jsonb_build_object('nome',
         split_part(coalesce(nullif(btrim((SELECT full_name FROM public.profiles WHERE id = NEW.user_id)), ''), 'viajante'), ' ', 1))$$,
  $$public.notify_guest_vars(NEW.proposal_id, NEW.user_id)$$);
SELECT pg_temp.patch('public.notify_daily()', 'DECLARE today date', 'DECLARE g record; today date');
SELECT pg_temp.patch('public.notify_daily()', $$      SELECT r.slots - count(*) INTO missing$$, $$      FOR g IN SELECT tp.user_id, lower(u.email) AS mail FROM public.trip_participants tp JOIN auth.users u ON u.id = tp.user_id
                WHERE tp.proposal_id = r.id AND tp.completed_at IS NULL AND lower(u.email) IS DISTINCT FROM (v->>'email') LOOP
        IF public.notify_enqueue('falta_sua_ficha', g.mail, public.notify_guest_vars(r.id, g.user_id) || jsonb_build_object('prazo', public.notify_date(r.start_date - deadline)),
             r.id::text || ':' || g.user_id::text, NULL, r.id) THEN c := c + 1; END IF;
      END LOOP;
      SELECT r.slots - count(*) INTO missing$$);

-- Card: fichas faltando depois do prazo (viagem ainda não começou).
SELECT pg_temp.patch('public.admin_pipeline_card_extras(text)', $$      'next_meeting',$$, $$      'forms_late', (SELECT nullif(sum(greatest(coalesce(t.num_people, 1), 1) - (SELECT count(*) FROM public.trip_participants tp WHERE tp.proposal_id = t.id AND tp.completed_at IS NOT NULL)), 0)
                       FROM public.proposals t CROSS JOIN (SELECT participant_form_deadline_days AS d FROM public.site_settings LIMIT 1) s
                      WHERE t.prospect_id = p.id AND t.contract_status = 'signed' AND s.d IS NOT NULL
                        AND t.start_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date AND t.start_date - s.d < (now() AT TIME ZONE 'America/Sao_Paulo')::date),
      'next_meeting',$$);

REVOKE ALL ON FUNCTION public.manychat_meeting_fields(uuid, timestamptz, text, text), public.notify_guest_vars(uuid, uuid) FROM PUBLIC, anon, authenticated;

COMMIT;
