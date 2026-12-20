-- Histórico do financeiro (decisão #65): junto dos ids que mudaram vai o nome de cada um
-- (conta do plano, projeto, fornecedor, cliente, conta bancária), para a tela não mostrar códigos internos.
CREATE OR REPLACE FUNCTION finance_private.change_names(v jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_object_agg(x.id,x.name) FILTER (WHERE x.id IS NOT NULL AND x.name IS NOT NULL),'{}') FROM (
  SELECT a.id::text,concat_ws(' ',a.code,a.name) AS name FROM public.chart_of_accounts a WHERE a.id::text=v->>'account_id'
  UNION ALL SELECT p.id::text,p.name FROM public.finance_projects p WHERE p.id::text=v->>'project_id'
  UNION ALL SELECT s.id::text,s.name FROM public.suppliers s WHERE s.id::text=v->>'supplier_id'
  UNION ALL SELECT c.id::text,c.name FROM public.prospects c WHERE c.id::text=v->>'prospect_id'
  UNION ALL SELECT b.id::text,b.name FROM public.bank_accounts b WHERE b.id::text=v->>'bank_account_id') x;
$$;
REVOKE ALL ON FUNCTION finance_private.change_names(jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION finance_private.change_json(c public.finance_change_log) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('id',c.id,'table',c.table_name,'row_id',c.row_id,'transaction_id',c.transaction_id,'op',c.op,
  'actor_id',c.actor_id,'actor_name',finance_private.actor_name(c.actor_id),'action',c.action,'reason',c.reason,
  'before',c.before_value,'after',c.after_value,
  'names',finance_private.change_names(c.before_value)||finance_private.change_names(c.after_value),'created_at',c.created_at);
$$;
REVOKE ALL ON FUNCTION finance_private.change_json(public.finance_change_log) FROM PUBLIC,anon,authenticated;
