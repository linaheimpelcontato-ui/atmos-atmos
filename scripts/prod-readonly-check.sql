-- Ida para produção — Fase 0 (decisão #20). SÓ LEITURA: cole no SQL Editor do Supabase (projeto atmos-PRD) e clique em Run.
-- Devolve uma linha só, com números (sem nomes nem dados de clientes). Copie o resultado e mande de volta.
select jsonb_pretty(jsonb_build_object(
 'migrations_em_producao', CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN to_jsonb('sem tabela de migrations'::text)
   ELSE (SELECT jsonb_agg(x::text) FROM unnest(xpath('//version/text()', query_to_xml('select version from supabase_migrations.schema_migrations order by 1', false, false, ''))) x) END,
 'contas_do_plano', (select count(*) from public.chart_of_accounts),
 'contas_bancarias', (select count(*) from public.bank_accounts),
 'fornecedores', (select count(*) from public.suppliers),
 'fornecedores_com_pix_ou_banco', (select count(*) from public.suppliers s where coalesce(to_jsonb(s)->>'pix_key','')<>'' or coalesce(to_jsonb(s)->>'bank_name','')<>''),
 'clientes', (select count(*) from public.prospects),
 'propostas_por_status', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.proposals group by 1) x),
 'propostas_contrato_assinado', (select count(*) from public.proposals p where to_jsonb(p)->>'contract_status'='signed'),
 'custos_operacionais', (select count(*) from public.proposal_costs),
 'lancamentos_por_tipo_status', (select jsonb_object_agg(k, n) from (select type||'/'||status k, count(*) n from public.financial_transactions group by 1) x),
 'lancamentos_recorrentes', (select count(*) from public.financial_transactions t where to_jsonb(t)->>'is_recurring'='true'),
 'lancamentos_por_ano', (select jsonb_object_agg(y, n) from (select extract(year from due_date)::int y, count(*) n from public.financial_transactions group by 1) x),
 'linhas_de_extrato', (select count(*) from public.bank_reconciliation_lines),
 'financeiro_novo_ja_existe', (select coalesce(jsonb_agg(t), '[]') from unnest(array['finance_settlements','finance_projects','finance_audit_events','finance_payment_methods']) t where to_regclass('public.'||t) is not null),
 'extensoes', (select jsonb_object_agg(extname, extversion) from pg_extension where extname in ('pg_cron','pg_net','supabase_vault')),
 'buckets', (select jsonb_object_agg(id, public) from storage.buckets)
)) as resultado;
