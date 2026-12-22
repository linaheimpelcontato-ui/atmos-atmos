-- Só leitura. Mostra o que scripts/prod-e2e-cleanup.sql vai apagar (cadastros TESTE desde 19/12/2026, decisão #65).
-- Uso: SQL Editor do Supabase (projeto atmos-PRD). Não grava nada.
with since as (select timestamptz '2026-12-19 00:00:00-03' ts),
pr as (select id, name, email, segment, created_at from public.prospects, since
        where name like 'TESTE E2E%' and (email is null or email like '%@atmos.invalid') and created_at >= since.ts)
select 'cliente' tipo, name || ' (' || segment || ')' nome, created_at from pr
union all select 'proposta', coalesce(code, '') || ' ' || title, created_at from public.proposals where prospect_id in (select id from pr)
union all select 'pedido', coalesce(order_code, '') || ' ' || user_email, q.created_at from public.quote_requests q, since where user_email like '%@atmos.invalid' and q.created_at >= since.ts
union all select 'formulário B2B', l.email, l.created_at from public.imersao_leads l, since where l.email like '%@atmos.invalid' and l.created_at >= since.ts
union all select 'conta bancária', name, created_at from public.bank_accounts where name = 'TESTE E2E'
union all select 'custo fixo', description, r.created_at from public.finance_recurring_costs r, since where description like 'TESTE E2E%' and r.created_at >= since.ts
union all select 'conta avulsa', description || ' · ' || status, t.created_at from public.financial_transactions t, since where description like 'TESTE E2E%' and t.created_at >= since.ts
union all select 'documento', file_name, d.created_at from public.finance_documents d, since where file_name like 'TESTE%' and d.created_at >= since.ts
union all select 'pendência manual', item, p.created_at from public.finance_pendencies p, since where item like 'TESTE E2E%' and p.created_at >= since.ts
union all select 'filtro salvo', screen || ' · ' || name, f.created_at from public.finance_saved_filters f, since where name like 'TESTE%' and f.created_at >= since.ts
union all select 'pacote da contabilidade', to_char(month, 'MM/YYYY') || ' v' || version, a.created_at from public.finance_accounting_packages a, since where a.created_at >= since.ts
union all select 'Descobrir', name, x.created_at from public.discover_prospects x, since where name like 'TESTE E2E%' and x.created_at >= since.ts
order by 1, 3;
