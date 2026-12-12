-- Decisão #34 (site, prioridade 2).
BEGIN;

-- (1) Publicar a proposta muda o status de rascunho para "Em negociação" (regra 19 da planilha), não mais "Enviada".
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('public.auto_advance_pipeline_on_publish()'::regprocedure);
 IF position('NEW.status := ''sent'';' IN def)=0 THEN RAISE EXCEPTION '#34: anchor publish status'; END IF;
 def:=replace(def,'NEW.status := ''sent'';','NEW.status := ''negotiating'';');
 EXECUTE def;
END $$;

-- (3) Quando o cliente abriu a proposta (base do lembrete de 3 dias sem abrir). Tabela à parte para não mexer
-- na versão da proposta (o editor usa a versão para não sobrescrever ninguém).
CREATE TABLE IF NOT EXISTS public.proposal_opens (
  proposal_id uuid PRIMARY KEY REFERENCES public.proposals(id) ON DELETE CASCADE,
  first_opened_at timestamptz NOT NULL DEFAULT now(),
  last_opened_at timestamptz NOT NULL DEFAULT now(),
  open_count integer NOT NULL DEFAULT 1
);
ALTER TABLE public.proposal_opens ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read proposal opens" ON public.proposal_opens FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE OR REPLACE FUNCTION public.mark_proposal_opened(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE pid uuid;
BEGIN
  -- A equipe abrindo a proposta não conta.
  IF auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'::app_role) THEN RETURN; END IF;
  SELECT id INTO pid FROM public.proposals
   WHERE (share_token::text = p_token OR slug = p_token) AND published_at IS NOT NULL LIMIT 1;
  IF pid IS NULL THEN RETURN; END IF;
  INSERT INTO public.proposal_opens AS o (proposal_id) VALUES (pid)
  ON CONFLICT (proposal_id) DO UPDATE SET last_opened_at = now(), open_count = o.open_count + 1;
END $$;
REVOKE ALL ON FUNCTION public.mark_proposal_opened(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_proposal_opened(text) TO anon, authenticated;

-- (4) Mostrar ou esconder preço dos roteiros no site inteiro (cada roteiro também pode escolher).
CREATE TABLE IF NOT EXISTS public.site_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  show_itinerary_prices boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.site_settings (singleton) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads site settings" ON public.site_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins update site settings" ON public.site_settings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT UPDATE (show_itinerary_prices, updated_at) ON public.site_settings TO authenticated;

COMMIT;
