-- Decisão #41 (prioridade 4, parte A): checklist operacional da viagem com lista padrão editável,
-- item "não se aplica" e criação automática na assinatura do contrato.
BEGIN;

CREATE TABLE IF NOT EXISTS public.checklist_default_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 200),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.checklist_default_items (label, sort_order) VALUES
 ('Confirmar guia indicado', 1),
 ('Encomendar lanche de trilha', 2),
 ('Plaquinha do aeroporto', 3),
 ('Confirmar hospedagem', 4),
 ('Reservar experiências', 5),
 ('Confirmar transfer', 6);
ALTER TABLE public.checklist_default_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage checklist defaults" ON public.checklist_default_items FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checklist_default_items TO authenticated;

ALTER TABLE public.itinerary_checklist ADD COLUMN IF NOT EXISTS not_applicable boolean NOT NULL DEFAULT false;

-- Contrato assinado: a viagem ganha a lista padrão, se ainda não tiver checklist.
CREATE OR REPLACE FUNCTION public.seed_trip_checklist() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.contract_status = 'signed' AND OLD.contract_status IS DISTINCT FROM 'signed'
     AND NOT EXISTS (SELECT 1 FROM public.itinerary_checklist WHERE proposal_id = NEW.id) THEN
    INSERT INTO public.itinerary_checklist (proposal_id, task_label)
      SELECT NEW.id, label FROM public.checklist_default_items WHERE is_active ORDER BY sort_order, created_at;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS seed_trip_checklist ON public.proposals;
CREATE TRIGGER seed_trip_checklist AFTER UPDATE OF contract_status ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.seed_trip_checklist();

COMMIT;
