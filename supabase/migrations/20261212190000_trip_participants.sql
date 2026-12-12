-- Decisão #38 (Perfil do usuário, parte A): vagas e fichas dos participantes de cada viagem confirmada.
-- Viagem = proposta com contrato assinado; vagas = pessoas da proposta; organizador = cliente da proposta (pelo e-mail).
BEGIN;

CREATE TABLE public.trip_invites (
  proposal_id uuid PRIMARY KEY REFERENCES public.proposals(id) ON DELETE CASCADE,
  invite_code text NOT NULL UNIQUE DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 18),
  show_values boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.trip_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  slot integer NOT NULL CHECK (slot BETWEEN 1 AND 200),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  filled_by_organizer boolean NOT NULL DEFAULT false,
  full_name text CHECK (full_name IS NULL OR length(full_name) <= 200),
  document_type text CHECK (document_type IS NULL OR document_type IN ('cpf','passaporte')),
  document text CHECK (document IS NULL OR length(document) <= 40),
  birth_date date,
  phone text CHECK (phone IS NULL OR length(phone) <= 30),
  email text CHECK (email IS NULL OR length(email) <= 200),
  dietary text CHECK (dietary IS NULL OR length(dietary) <= 500),
  emergency_name text CHECK (emergency_name IS NULL OR length(emergency_name) <= 200),
  emergency_phone text CHECK (emergency_phone IS NULL OR length(emergency_phone) <= 30),
  health_notes text CHECK (health_notes IS NULL OR length(health_notes) <= 1000),
  terms_accepted_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  UNIQUE (proposal_id, slot)
);
CREATE UNIQUE INDEX trip_participants_user ON public.trip_participants (proposal_id, user_id) WHERE user_id IS NOT NULL;

-- Edições feitas pela ATMOS ficam registradas (PDF: "a edição fica registrada").
CREATE TABLE public.trip_participant_log (
  id bigserial PRIMARY KEY,
  participant_id uuid NOT NULL REFERENCES public.trip_participants(id) ON DELETE CASCADE,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now(),
  fields text[] NOT NULL
);

-- Prazo das fichas (dias antes da viagem): em branco até a ATMOS definir.
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS participant_form_deadline_days integer CHECK (participant_form_deadline_days IS NULL OR participant_form_deadline_days BETWEEN 0 AND 365);
GRANT UPDATE (participant_form_deadline_days) ON public.site_settings TO authenticated;

ALTER TABLE public.trip_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_participant_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage trip invites" ON public.trip_invites FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins manage trip participants" ON public.trip_participants FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins read participant log" ON public.trip_participant_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_invites, public.trip_participants TO authenticated;
GRANT SELECT ON public.trip_participant_log TO authenticated;

CREATE OR REPLACE FUNCTION public.trip_participant_complete(p public.trip_participants) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(btrim(p.full_name),'') <> '' AND coalesce(btrim(p.document),'') <> '' AND p.document_type IS NOT NULL
     AND p.birth_date IS NOT NULL AND coalesce(btrim(p.dietary),'') <> ''
     AND coalesce(btrim(p.emergency_name),'') <> '' AND coalesce(btrim(p.emergency_phone),'') <> ''
     AND p.terms_accepted_at IS NOT NULL
     AND (p.filled_by_organizer OR (coalesce(btrim(p.phone),'') <> '' AND coalesce(btrim(p.email),'') <> ''));
$$;

-- Status da vaga para a tela: livre, aguardando ficha, incompleta, completa.
CREATE OR REPLACE FUNCTION public.trip_slot_status(p public.trip_participants) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p.id IS NULL OR (p.user_id IS NULL AND NOT p.filled_by_organizer) THEN 'livre'
              WHEN p.completed_at IS NOT NULL THEN 'completa'
              WHEN coalesce(btrim(p.full_name),'') = '' AND p.terms_accepted_at IS NULL THEN 'aguardando'
              ELSE 'incompleta' END;
$$;

CREATE OR REPLACE FUNCTION public.trip_participant_touch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE changed text[];
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  NEW.completed_at := CASE WHEN public.trip_participant_complete(NEW) THEN coalesce(OLD.completed_at, now()) ELSE NULL END;
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'::app_role) THEN
    SELECT array_agg(k) INTO changed FROM jsonb_each(to_jsonb(NEW)) n(k, v)
     WHERE k NOT IN ('updated_at','updated_by','completed_at') AND v IS DISTINCT FROM (to_jsonb(OLD)->k);
    IF changed IS NOT NULL THEN INSERT INTO public.trip_participant_log (participant_id, changed_by, fields) VALUES (NEW.id, auth.uid(), changed); END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trip_participant_touch BEFORE INSERT OR UPDATE ON public.trip_participants
  FOR EACH ROW EXECUTE FUNCTION public.trip_participant_touch();

-- Viagens do usuário logado: como organizador (cliente da proposta assinada) ou como participante.
CREATE OR REPLACE FUNCTION public.my_trips() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE uid uuid := auth.uid(); mail text := lower(coalesce(auth.jwt()->>'email','')); out jsonb;
BEGIN
  IF uid IS NULL THEN RETURN '[]'::jsonb; END IF;
  -- Organizador entra sozinho na vaga 1 e ganha o link de convite.
  INSERT INTO public.trip_invites (proposal_id)
    SELECT p.id FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id
     WHERE p.contract_status = 'signed' AND mail <> '' AND lower(c.email) = mail
  ON CONFLICT DO NOTHING;
  INSERT INTO public.trip_participants (proposal_id, slot, user_id)
    SELECT p.id, 1, uid FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id
     WHERE p.contract_status = 'signed' AND mail <> '' AND lower(c.email) = mail
       AND NOT EXISTS (SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = p.id AND (x.slot = 1 OR x.user_id = uid))
  ON CONFLICT DO NOTHING;
  SELECT coalesce(jsonb_agg(t ORDER BY t->>'start_date'), '[]'::jsonb) INTO out FROM (
    SELECT jsonb_build_object(
      'proposal_id', p.id, 'title', p.title, 'start_date', p.start_date, 'end_date', p.end_date,
      'slots', greatest(coalesce(p.num_people, 1), 1),
      'is_organizer', (lower(c.email) = mail),
      'invite_code', CASE WHEN lower(c.email) = mail THEN i.invite_code END,
      'show_values', i.show_values,
      'share_link', coalesce(p.slug, p.share_token::text),
      'my_slot', (SELECT x.slot FROM public.trip_participants x WHERE x.proposal_id = p.id AND x.user_id = uid),
      'my_status', (SELECT public.trip_slot_status(x) FROM public.trip_participants x WHERE x.proposal_id = p.id AND x.user_id = uid),
      'group', CASE WHEN lower(c.email) = mail THEN (
        SELECT jsonb_agg(jsonb_build_object('slot', s.n, 'status', coalesce(public.trip_slot_status(x), 'livre'),
                 'name', CASE WHEN x.user_id = uid OR x.filled_by_organizer THEN x.full_name END,
                 'filled_by_organizer', coalesce(x.filled_by_organizer, false)) ORDER BY s.n)
          FROM generate_series(1, greatest(coalesce(p.num_people, 1), 1)) s(n)
          LEFT JOIN public.trip_participants x ON x.proposal_id = p.id AND x.slot = s.n) END
    ) AS t
    FROM public.proposals p
    JOIN public.prospects c ON c.id = p.prospect_id
    LEFT JOIN public.trip_invites i ON i.proposal_id = p.id
    WHERE p.contract_status = 'signed'
      AND ((mail <> '' AND lower(c.email) = mail) OR EXISTS (SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = p.id AND x.user_id = uid))
  ) q(t);
  RETURN out;
END $$;

-- Quem abre o link do convite vê a viagem (sem dados de ninguém) e quantas vagas restam.
CREATE OR REPLACE FUNCTION public.trip_invite_info(p_code text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object('proposal_id', p.id, 'title', p.title, 'start_date', p.start_date, 'end_date', p.end_date,
    'slots', greatest(coalesce(p.num_people, 1), 1),
    'taken', (SELECT count(*) FROM public.trip_participants x WHERE x.proposal_id = p.id AND (x.user_id IS NOT NULL OR x.filled_by_organizer)),
    'share_link', coalesce(p.slug, p.share_token::text), 'show_values', i.show_values,
    'already_in', EXISTS (SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = p.id AND x.user_id = auth.uid()))
  FROM public.trip_invites i JOIN public.proposals p ON p.id = i.proposal_id
  WHERE i.invite_code = p_code AND p.contract_status = 'signed';
$$;

-- Entrar na viagem pelo link: ocupa a primeira vaga livre; vagas esgotadas = recusa.
CREATE OR REPLACE FUNCTION public.trip_join(p_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE uid uuid := auth.uid(); pid uuid; total int; free_slot int; mine int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Entre para participar da viagem.'; END IF;
  SELECT p.id, greatest(coalesce(p.num_people, 1), 1) INTO pid, total FROM public.trip_invites i JOIN public.proposals p ON p.id = i.proposal_id
   WHERE i.invite_code = p_code AND p.contract_status = 'signed' FOR UPDATE OF i;
  IF pid IS NULL THEN RAISE EXCEPTION 'Convite inválido ou viagem ainda não confirmada.'; END IF;
  SELECT slot INTO mine FROM public.trip_participants WHERE proposal_id = pid AND user_id = uid;
  IF mine IS NOT NULL THEN RETURN jsonb_build_object('proposal_id', pid, 'slot', mine); END IF;
  SELECT s.n INTO free_slot FROM generate_series(1, total) s(n)
   WHERE NOT EXISTS (SELECT 1 FROM public.trip_participants x WHERE x.proposal_id = pid AND x.slot = s.n AND (x.user_id IS NOT NULL OR x.filled_by_organizer))
   ORDER BY s.n LIMIT 1;
  IF free_slot IS NULL THEN RAISE EXCEPTION 'As vagas desta viagem já foram preenchidas. Para aumentar o grupo, fale com a ATMOS.'; END IF;
  INSERT INTO public.trip_participants (proposal_id, slot, user_id, email) VALUES (pid, free_slot, uid, auth.jwt()->>'email')
  ON CONFLICT (proposal_id, slot) DO UPDATE SET user_id = EXCLUDED.user_id, email = coalesce(public.trip_participants.email, EXCLUDED.email);
  RETURN jsonb_build_object('proposal_id', pid, 'slot', free_slot);
END $$;

-- Ler a ficha: a própria, ou a que o organizador preencheu por outra pessoa.
CREATE OR REPLACE FUNCTION public.trip_form_get(p_proposal uuid, p_slot integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE uid uuid := auth.uid(); mail text := lower(coalesce(auth.jwt()->>'email','')); x public.trip_participants; organizer boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id WHERE p.id = p_proposal AND mail <> '' AND lower(c.email) = mail) INTO organizer;
  SELECT * INTO x FROM public.trip_participants WHERE proposal_id = p_proposal AND slot = p_slot;
  IF x.id IS NOT NULL AND x.user_id = uid THEN NULL;
  ELSIF organizer AND (x.id IS NULL OR (x.user_id IS NULL)) THEN NULL;
  ELSE RAISE EXCEPTION 'Você não tem acesso a esta ficha.'; END IF;
  RETURN CASE WHEN x.id IS NULL THEN jsonb_build_object('slot', p_slot) ELSE
    jsonb_build_object('slot', x.slot, 'full_name', x.full_name, 'document_type', x.document_type, 'document', x.document, 'birth_date', x.birth_date,
      'phone', x.phone, 'email', x.email, 'dietary', x.dietary, 'emergency_name', x.emergency_name, 'emergency_phone', x.emergency_phone,
      'health_notes', x.health_notes, 'terms_accepted', x.terms_accepted_at IS NOT NULL, 'filled_by_organizer', x.filled_by_organizer,
      'status', public.trip_slot_status(x)) END;
END $$;

-- Gravar a ficha: o próprio participante, ou o organizador numa vaga sem conta (fica "preenchida pelo organizador").
CREATE OR REPLACE FUNCTION public.trip_form_save(p_proposal uuid, p_slot integer, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE uid uuid := auth.uid(); mail text := lower(coalesce(auth.jwt()->>'email','')); x public.trip_participants; organizer boolean; by_org boolean; total int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Entre para preencher a ficha.'; END IF;
  SELECT greatest(coalesce(p2.num_people, 1), 1) INTO total FROM public.proposals p2 WHERE p2.id = p_proposal AND p2.contract_status = 'signed';
  IF total IS NULL OR p_slot < 1 OR p_slot > total THEN RAISE EXCEPTION 'Vaga inválida.'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.proposals p2 JOIN public.prospects c ON c.id = p2.prospect_id WHERE p2.id = p_proposal AND mail <> '' AND lower(c.email) = mail) INTO organizer;
  SELECT * INTO x FROM public.trip_participants WHERE proposal_id = p_proposal AND slot = p_slot FOR UPDATE;
  IF x.id IS NOT NULL AND x.user_id = uid THEN by_org := false;
  ELSIF organizer AND (x.id IS NULL OR x.user_id IS NULL) THEN by_org := true;
  ELSE RAISE EXCEPTION 'Você não pode editar esta ficha.'; END IF;
  IF nullif(p->>'document_type','') IS NOT NULL AND p->>'document_type' NOT IN ('cpf','passaporte') THEN RAISE EXCEPTION 'Tipo de documento inválido.'; END IF;
  INSERT INTO public.trip_participants AS t (proposal_id, slot, user_id, filled_by_organizer, full_name, document_type, document, birth_date, phone, email,
      dietary, emergency_name, emergency_phone, health_notes, terms_accepted_at)
  VALUES (p_proposal, p_slot, CASE WHEN by_org THEN NULL ELSE uid END, by_org, nullif(btrim(p->>'full_name'),''), nullif(p->>'document_type',''),
      nullif(btrim(p->>'document'),''), nullif(p->>'birth_date','')::date, nullif(btrim(p->>'phone'),''), nullif(btrim(p->>'email'),''),
      nullif(btrim(p->>'dietary'),''), nullif(btrim(p->>'emergency_name'),''), nullif(btrim(p->>'emergency_phone'),''), nullif(btrim(p->>'health_notes'),''),
      CASE WHEN (p->>'terms_accepted')::boolean THEN now() END)
  ON CONFLICT (proposal_id, slot) DO UPDATE SET filled_by_organizer = EXCLUDED.filled_by_organizer, full_name = EXCLUDED.full_name,
      document_type = EXCLUDED.document_type, document = EXCLUDED.document, birth_date = EXCLUDED.birth_date, phone = EXCLUDED.phone,
      email = EXCLUDED.email, dietary = EXCLUDED.dietary, emergency_name = EXCLUDED.emergency_name, emergency_phone = EXCLUDED.emergency_phone,
      health_notes = EXCLUDED.health_notes, terms_accepted_at = CASE WHEN EXCLUDED.terms_accepted_at IS NULL THEN NULL ELSE coalesce(t.terms_accepted_at, EXCLUDED.terms_accepted_at) END
  RETURNING * INTO x;
  RETURN jsonb_build_object('slot', x.slot, 'status', public.trip_slot_status(x));
END $$;

REVOKE ALL ON FUNCTION public.my_trips(), public.trip_invite_info(text), public.trip_join(text), public.trip_form_get(uuid, integer), public.trip_form_save(uuid, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_trips(), public.trip_join(text), public.trip_form_get(uuid, integer), public.trip_form_save(uuid, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.trip_invite_info(text) TO anon, authenticated;

COMMIT;
