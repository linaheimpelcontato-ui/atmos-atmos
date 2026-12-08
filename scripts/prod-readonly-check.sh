#!/usr/bin/env bash
# Ida para produção — Fase 0 (decisão #20): SÓ LEITURA do Supabase real.
# Pede a senha do banco sem mostrar na tela, abre a sessão em modo somente leitura
# (default_transaction_read_only) e mostra:
#   1. migrations da branch que ainda não estão em produção (e as de produção que a branch não tem);
#   2. contagens das tabelas que as migrations vão mexer.
# Usa o psql do contêiner do ambiente isolado (não precisa instalar nada). Nada é gravado.
set -euo pipefail
cd "$(dirname "$0")/.."

REF="$(cat supabase/.temp/project-ref)"
URL="$(cat supabase/.temp/pooler-url)"
[[ "$URL" == *"$REF"* ]] || { echo "pooler-url não é do projeto $REF"; exit 1; }
CONTAINER=supabase_db_atmos_finance_backend
docker inspect "$CONTAINER" >/dev/null 2>&1 || { echo "Suba o ambiente isolado antes (bash scripts/start-isolated-env.sh)."; exit 1; }

read -r -s -p "Senha do banco de produção ($REF): " PGPASSWORD; echo
export PGPASSWORD
q() {
  docker exec -i -e PGPASSWORD -e PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=30000" \
    "$CONTAINER" psql "$URL?sslmode=require" -X -At -v ON_ERROR_STOP=1 "$@"
}

echo "== Conexão"
q -c "select current_database(), current_setting('default_transaction_read_only') as somente_leitura, now()"

echo
echo "== Migrations"
REMOTE="$(q -c "select version from supabase_migrations.schema_migrations order by 1")"
LOCAL="$(ls supabase/migrations | sed -E 's/^([0-9]+)_.*/\1/' | sort)"
echo "Em produção: $(echo "$REMOTE" | grep -c . || true) · na branch: $(echo "$LOCAL" | grep -c .)"
echo "-- Na branch e ainda NÃO aplicadas em produção:"
comm -13 <(echo "$REMOTE" | sort) <(echo "$LOCAL") | while read -r v; do ls supabase/migrations | grep "^${v}_"; done
echo "-- Em produção e NÃO existem na branch:"
comm -23 <(echo "$REMOTE" | sort) <(echo "$LOCAL")

echo
echo "== Contagens (só números, sem dados pessoais)"
q -v ON_ERROR_STOP=0 <<'SQL'
select 'tabela|linhas';
select 'chart_of_accounts|'||count(*) from public.chart_of_accounts;
select 'bank_accounts|'||count(*) from public.bank_accounts;
select 'suppliers|'||count(*) from public.suppliers;
select 'prospects|'||count(*) from public.prospects;
select 'proposals|'||count(*) from public.proposals;
select 'proposals por status|'||coalesce(string_agg(status||'='||n, ', ' order by status),'-') from (select status, count(*) n from public.proposals group by 1) x;
select 'proposals com contrato assinado|'||count(*) from public.proposals where contract_status='signed';
select 'proposal_costs|'||count(*) from public.proposal_costs;
select 'financial_transactions|'||count(*) from public.financial_transactions;
select 'transações por tipo/status|'||coalesce(string_agg(type||'/'||status||'='||n, ', ' order by type,status),'-') from (select type, status, count(*) n from public.financial_transactions group by 1,2) x;
select 'transações recorrentes|'||count(*) from public.financial_transactions where is_recurring;
select 'transações por ano de vencimento|'||coalesce(string_agg(y||'='||n, ', ' order by y),'-') from (select extract(year from due_date)::int y, count(*) n from public.financial_transactions group by 1) x;
select 'bank_reconciliation_lines|'||count(*) from public.bank_reconciliation_lines;
select 'fornecedores com dados bancários|'||count(*) from public.suppliers where coalesce(pix_key,'')<>'' or coalesce(bank_name,'')<>'';
select 'tabelas do financeiro novo já existentes|'||coalesce(string_agg(t, ', '),'nenhuma') from unnest(array['finance_settlements','finance_projects','finance_audit_events','finance_payment_methods','finance_category_accounts']) t where to_regclass('public.'||t) is not null;
select 'schema finance_private|'||(select count(*) from pg_namespace where nspname='finance_private');
select 'extensões pg_cron/pg_net/vault|'||coalesce(string_agg(extname||' '||extversion, ', '),'nenhuma') from pg_extension where extname in ('pg_cron','pg_net','supabase_vault');
select 'buckets de storage|'||coalesce(string_agg(id||(case when public then ' (público)' else '' end), ', '),'-') from storage.buckets;
SQL
unset PGPASSWORD
echo
echo "Fim. Nada foi gravado (sessão somente leitura)."
