-- Mantém natureza, tipo e "entra na DRE" coerentes também para quem grava direto na tabela
-- (telas legadas em produção, fixtures de teste): sem natureza → derivada do tipo antigo.
BEGIN;
CREATE FUNCTION finance_private.chart_nature_sync() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.type IS DISTINCT FROM OLD.type AND NEW.nature IS NOT DISTINCT FROM OLD.nature AND NEW.type IN ('income','expense') THEN
  NEW.nature:=CASE NEW.type WHEN 'income' THEN 'revenue' ELSE 'expense' END;
 END IF;
 IF NEW.nature IS NULL THEN NEW.nature:=CASE NEW.type WHEN 'income' THEN 'revenue' ELSE 'expense' END;END IF;
 NEW.type:=finance_private.nature_type(NEW.nature);
 NEW.in_dre:=NEW.nature<>'non_dre';
 RETURN NEW;
END $$;
CREATE TRIGGER finance_chart_nature_sync BEFORE INSERT OR UPDATE ON public.chart_of_accounts FOR EACH ROW EXECUTE FUNCTION finance_private.chart_nature_sync();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA finance_private FROM PUBLIC,anon,authenticated;
COMMIT;
