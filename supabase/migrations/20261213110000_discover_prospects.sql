-- Decisão #42 (prioridade 4, parte B): Descobrir — lista de prospecção B2B separada dos clientes.
BEGIN;

CREATE TABLE public.discover_prospects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  kind text CHECK (kind IS NULL OR kind IN ('agencia','empresa','facilitador','outro')),
  city text CHECK (city IS NULL OR length(city) <= 120),
  website text CHECK (website IS NULL OR length(website) <= 300),
  instagram text CHECK (instagram IS NULL OR length(instagram) <= 200),
  contact_name text CHECK (contact_name IS NULL OR length(contact_name) <= 200),
  email text CHECK (email IS NULL OR length(email) <= 200),
  phone text CHECK (phone IS NULL OR length(phone) <= 40),
  notes text CHECK (notes IS NULL OR length(notes) <= 4000),
  status text NOT NULL DEFAULT 'mapeado' CHECK (status IN ('mapeado','contatado','respondeu','sem_interesse')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','busca_ia','pipeline_mapeado')),
  converted_prospect_id uuid REFERENCES public.prospects(id) ON DELETE SET NULL,
  converted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.discover_prospects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage discover prospects" ON public.discover_prospects FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.discover_prospects TO authenticated;

-- "Virou lead": cria o cliente no pipeline B2B (etapa "Lead recebido" ou a primeira B2B) e marca o contato.
CREATE OR REPLACE FUNCTION public.discover_to_lead(p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE d public.discover_prospects; stage uuid; pid uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
  SELECT * INTO d FROM public.discover_prospects WHERE id = p_id FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Contato não encontrado.'; END IF;
  IF d.converted_prospect_id IS NOT NULL THEN RETURN d.converted_prospect_id; END IF;
  SELECT id INTO stage FROM public.pipeline_stages WHERE segment = 'b2b' AND name ILIKE 'Lead recebido%' ORDER BY position LIMIT 1;
  IF stage IS NULL THEN SELECT id INTO stage FROM public.pipeline_stages WHERE segment = 'b2b' ORDER BY position LIMIT 1; END IF;
  INSERT INTO public.prospects (name, company_name, segment, type, source, stage_id, website, instagram, email, phone, city, notes, tags)
  VALUES (coalesce(d.contact_name, d.name), d.name, 'b2b', 'b2b', 'manual', stage, d.website, d.instagram, d.email, d.phone, d.city,
          nullif(concat_ws(E'\n', d.notes, 'Veio do Descobrir.'), ''), ARRAY['descobrir'])
  RETURNING id INTO pid;
  UPDATE public.discover_prospects SET converted_prospect_id = pid, converted_at = now(), updated_at = now() WHERE id = d.id;
  RETURN pid;
END $$;

-- Agências do "Mapeado" no pipeline B2B vêm para o Descobrir (botão com confirmação na página).
-- Quem tem proposta, conta ou projeto no financeiro fica no pipeline.
CREATE OR REPLACE FUNCTION public.discover_import_mapeado(p_apply boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE moved int := 0; kept int := 0; r record;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
  FOR r IN SELECT p.* FROM public.prospects p JOIN public.pipeline_stages s ON s.id = p.stage_id
            WHERE s.segment = 'b2b' AND s.name ILIKE 'Mapeado%' LOOP
    IF EXISTS (SELECT 1 FROM public.proposals WHERE prospect_id = r.id)
       OR EXISTS (SELECT 1 FROM public.financial_transactions WHERE prospect_id = r.id)
       OR EXISTS (SELECT 1 FROM public.finance_projects WHERE prospect_id = r.id) THEN
      kept := kept + 1; CONTINUE;
    END IF;
    moved := moved + 1;
    IF p_apply THEN
      INSERT INTO public.discover_prospects (name, kind, city, website, instagram, contact_name, email, phone, notes, source)
      VALUES (coalesce(nullif(btrim(r.company_name), ''), r.name), 'agencia', r.city, r.website, r.instagram,
              CASE WHEN nullif(btrim(r.company_name), '') IS NOT NULL AND r.name <> r.company_name THEN r.name END,
              r.email, r.phone, r.notes, 'pipeline_mapeado');
      DELETE FROM public.prospects WHERE id = r.id;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('to_move', moved, 'kept', kept, 'applied', p_apply);
END $$;

REVOKE ALL ON FUNCTION public.discover_to_lead(uuid), public.discover_import_mapeado(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.discover_to_lead(uuid), public.discover_import_mapeado(boolean) TO authenticated;

COMMIT;
