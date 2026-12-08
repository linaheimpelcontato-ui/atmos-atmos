-- Etapa 7.2 — correção achada na conferência pela tela (ambiente isolado).
-- O Supabase carrega a extensão safeupdate nas conexões da API (role authenticator): DELETE sem WHERE
-- é recusado ("DELETE requires a WHERE clause"). As funções da DRE gerencial, do fluxo de caixa e do
-- resultado do projeto (migration 20261204110000) limpavam a tabela temporária com DELETE sem WHERE;
-- os testes SQL rodam como postgres, sem a extensão, e não pegaram. Troca por "WHERE true".
BEGIN;

DO $$
DECLARE
  f record;
  def text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('finance_private.dre_v2(jsonb)'::regprocedure, 'DELETE FROM pg_temp.dre_acc;'),
    ('finance_private.cash_projection(jsonb)'::regprocedure, 'DELETE FROM pg_temp.cf_ev;'),
    ('finance_private.project_result_calc(public.finance_projects)'::regprocedure, 'DELETE FROM pg_temp.pr_t;')
  ) v(fn, anchor) LOOP
    def := pg_get_functiondef(f.fn);
    IF position(f.anchor IN def) = 0 THEN
      RAISE EXCEPTION 'safeupdate fix: anchor not found in %', f.fn;
    END IF;
    EXECUTE replace(def, f.anchor, replace(f.anchor, ';', ' WHERE true;'));
  END LOOP;
END $$;

COMMIT;
