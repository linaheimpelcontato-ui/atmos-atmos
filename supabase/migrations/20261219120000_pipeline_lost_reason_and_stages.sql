-- Atendimento (decisão #65), achados da verificação geral:
-- 1. O motivo da perda some quando o card sai de "Perdido", também ao arrastar (antes só no movimento automático).
-- 2. Etapa antiga sem chave e sem card fica inativa de novo (em produção sobrou uma segunda "Reunião Agendada" vazia no B2B).
BEGIN;
CREATE OR REPLACE FUNCTION public.prospects_clear_lost_reason() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.lost_reason IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.pipeline_stages s WHERE s.id = NEW.stage_id AND s.key LIKE '%perdido') THEN
    NEW.lost_reason := NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.prospects_clear_lost_reason() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prospects_clear_lost_reason ON public.prospects;
CREATE TRIGGER prospects_clear_lost_reason BEFORE UPDATE OF stage_id ON public.prospects
  FOR EACH ROW WHEN (NEW.stage_id IS DISTINCT FROM OLD.stage_id) EXECUTE FUNCTION public.prospects_clear_lost_reason();

UPDATE public.prospects p SET lost_reason = NULL
 WHERE p.lost_reason IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.pipeline_stages s WHERE s.id = p.stage_id AND s.key LIKE '%perdido');

UPDATE public.pipeline_stages s SET is_active = false
 WHERE s.key IS NULL AND s.is_active
   AND NOT EXISTS (SELECT 1 FROM public.prospects p WHERE p.stage_id = s.id);
COMMIT;
