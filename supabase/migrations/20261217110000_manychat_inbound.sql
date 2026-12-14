-- Decisão #59: "Solicitação externa" do ManyChat cria ou move o card pelas etapas novas (chave fixa),
-- só para a frente; guarda o código do contato e as datas sugeridas. Chamada só pelo servidor.
BEGIN;

-- Telefone só com dígitos; número brasileiro sem o 55 (10 ou 11 dígitos) ganha o código do país.
CREATE OR REPLACE FUNCTION public.phone_norm(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN length(d) IN (10, 11) THEN '55' || d ELSE nullif(d, '') END
    FROM (SELECT regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') AS d) x
$$;

CREATE OR REPLACE FUNCTION public.manychat_inbound(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE
  v_name text := left(btrim(coalesce(p->>'name', '')), 200);
  v_phone text := coalesce(public.phone_norm(p->>'phone'), '');
  v_email text := nullif(lower(btrim(coalesce(p->>'email', ''))), '');
  v_contact text := nullif(btrim(coalesce(p->>'contact_id', '')), '');
  v_dates text := nullif(btrim(left(coalesce(p->>'datas_sugeridas', ''), 500)), '');
  v_tags text[] := ARRAY(SELECT lower(btrim(t)) FROM jsonb_array_elements_text(
                     CASE WHEN jsonb_typeof(p->'tags') = 'array' THEN p->'tags' ELSE '[]'::jsonb END) t WHERE btrim(t) <> '');
  v_seg text; v_event text := lower(nullif(btrim(coalesce(p->>'event', '')), '')); v_key text;
  v_pid uuid; v_stage uuid; v_action text;
BEGIN
  IF v_name = '' THEN RAISE EXCEPTION 'INVALID_REQUEST: name' USING ERRCODE = '22023'; END IF;
  IF length(v_phone) < 8 THEN RAISE EXCEPTION 'INVALID_REQUEST: phone' USING ERRCODE = '22023'; END IF;

  v_seg := CASE WHEN lower(coalesce(p->>'segment', '')) IN ('b2b', 'b2c') THEN lower(p->>'segment')
                WHEN 'imersao' = ANY (v_tags) OR 'imersão' = ANY (v_tags) OR EXISTS (SELECT 1 FROM unnest(v_tags) t WHERE t LIKE 'b2b\_%') THEN 'b2b'
                ELSE 'b2c' END;
  IF v_event IS NULL THEN
    v_event := CASE
      WHEN EXISTS (SELECT 1 FROM unnest(v_tags) t WHERE t LIKE '%\_pedido\_recebido' OR t LIKE '%\_wishlist\_completa' OR t = 'wishlist') THEN 'pedido'
      WHEN EXISTS (SELECT 1 FROM unnest(v_tags) t WHERE t LIKE '%\_site\_enviado') THEN 'site_enviado'
      WHEN EXISTS (SELECT 1 FROM unnest(v_tags) t WHERE t LIKE '%\_aguardando\_atendimento') THEN 'aguardando'
      ELSE 'lead' END;
  END IF;
  v_key := v_seg || '_' || CASE v_event
    WHEN 'lead' THEN 'lead'
    WHEN 'aguardando' THEN 'aguardando'
    WHEN 'site_enviado' THEN CASE WHEN v_seg = 'b2b' THEN 'form_solicitado' ELSE 'site_enviado' END
    WHEN 'form_solicitado' THEN CASE WHEN v_seg = 'b2b' THEN 'form_solicitado' ELSE 'site_enviado' END
    WHEN 'pedido' THEN CASE WHEN v_seg = 'b2b' THEN 'form_recebido' ELSE 'pedido' END
    WHEN 'form_recebido' THEN CASE WHEN v_seg = 'b2b' THEN 'form_recebido' ELSE 'pedido' END
    WHEN 'sem_resposta' THEN 'sem_resposta'
    ELSE 'lead' END;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_seg || ':phone:' || v_phone, 0));
  SELECT id INTO v_pid FROM public.prospects
   WHERE segment = v_seg AND ((v_contact IS NOT NULL AND manychat_contact_id = v_contact)
                           OR public.phone_norm(phone) = v_phone)
   ORDER BY created_at LIMIT 1;

  IF v_pid IS NULL THEN
    SELECT id INTO v_stage FROM public.pipeline_stages WHERE key = v_key AND is_active;
    INSERT INTO public.prospects (name, phone, email, segment, source, tags, stage_id, manychat_contact_id,
                                  suggested_dates, first_contact, last_interaction)
    VALUES (v_name, '+' || v_phone, v_email, v_seg, 'whatsapp', ARRAY['manychat'] || v_tags, v_stage, v_contact,
            v_dates, now(), now())
    RETURNING id INTO v_pid;
    v_action := 'created';
  ELSE
    UPDATE public.prospects
       SET tags = ARRAY(SELECT DISTINCT x FROM unnest(coalesce(tags, '{}') || ARRAY['manychat'] || v_tags) x),
           manychat_contact_id = coalesce(manychat_contact_id, v_contact),
           email = coalesce(email, v_email),
           suggested_dates = coalesce(v_dates, suggested_dates),
           last_interaction = now(), updated_at = now()
     WHERE id = v_pid;
    PERFORM public.pipeline_move(v_pid, v_key, 'ManyChat', v_event <> 'sem_resposta');
    v_action := 'updated';
  END IF;
  RETURN jsonb_build_object('ok', true, 'action', v_action, 'id', v_pid, 'stage', v_key);
END $$;
REVOKE ALL ON FUNCTION public.manychat_inbound(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manychat_inbound(jsonb) TO service_role;

COMMIT;
