-- Limpeza do teste de ponta a ponta em produção (decisão #63), ampliada na verificação geral (decisão #65):
-- custo fixo, despesa avulsa, pendência manual, notas e comprovantes, filtro salvo, pacote da contabilidade,
-- contato do Descobrir e os arquivos guardados (notas, extrato e pacote).
-- Antes de rodar: scripts/prod-e2e-preview.sql (só leitura) mostra o que será apagado.
-- Apaga só o que o teste criou: as propostas TESTE, o cliente TESTE, o pedido TESTE, a conta bancária TESTE
-- e tudo o que nasceu delas (projeto, contas, baixas, taxas, pendências, histórico, fichas, card do pipeline,
-- mensagens na fila). A previsão do DAS criada pelo teste sai; a de um mês com outros recebimentos é recalculada.
-- No fim procura os ids em todas as tabelas: se sobrar alguma linha, nada é gravado (erro "SOBROU").
-- Uso: SQL Editor do Supabase (projeto atmos-PRD). Rodar inteiro. Se o número de cadastros não for o esperado, para sem apagar.
begin;

create temp table e2e_ids(kind text not null, id uuid not null) on commit drop;
create temp table e2e_since(ts timestamptz not null) on commit drop;

-- Cadastros do teste, pelo nome e pelo e-mail exatos (".invalid" é um domínio que não existe).
insert into e2e_since values ('2026-12-19 00:00:00-03');
insert into e2e_ids select 'prospect', id from public.prospects
 where name like 'TESTE E2E%' and (email is null or email like '%@atmos.invalid')
   and created_at >= (select ts from e2e_since);
insert into e2e_ids select 'proposal', id from public.proposals where prospect_id in (select id from e2e_ids where kind = 'prospect');
insert into e2e_ids select 'quote', id from public.quote_requests where user_email like '%@atmos.invalid' and created_at >= (select ts from e2e_since);
insert into e2e_ids select 'b2b_form', id from public.imersao_leads where email like '%@atmos.invalid' and created_at >= (select ts from e2e_since);
insert into e2e_ids select 'recurring', id from public.finance_recurring_costs where description like 'TESTE E2E%' and created_at >= (select ts from e2e_since);
insert into e2e_ids select 'discover', id from public.discover_prospects where name like 'TESTE E2E%' and created_at >= (select ts from e2e_since);
insert into e2e_ids select 'filter', id from public.finance_saved_filters where name like 'TESTE%' and created_at >= (select ts from e2e_since);
insert into e2e_ids select 'package', id from public.finance_accounting_packages
 where month = '2026-11-01' and created_at >= (select ts from e2e_since) and created_at < '2026-12-19 23:59:59-03';
insert into e2e_ids select 'bank', id from public.bank_accounts where name = 'TESTE E2E';

-- Trava: o número de cadastros tem de ser o do teste; senão, nada é apagado.
do $$ begin
  if (select count(*) from e2e_ids where kind = 'prospect') not between 1 and 4
     or (select count(*) from e2e_ids where kind = 'proposal') > 3 or (select count(*) from e2e_ids where kind = 'bank') > 1
     or (select count(*) from e2e_ids where kind = 'recurring') > 1 or (select count(*) from e2e_ids where kind = 'package') > 2
     or exists (select 1 from public.proposals where id in (select id from e2e_ids where kind = 'proposal') and title not like 'TESTE E2E%') then
    raise exception 'CADASTROS INESPERADOS: confira antes de apagar';
  end if;
end $$;

do $$
declare
  v_since timestamptz := (select ts from e2e_since);
  n int;
  m date;
  r record;
  v_left text := '';
begin
  -- Projetos das propostas
  insert into e2e_ids select 'project', id from public.finance_projects
   where proposal_id in (select id from e2e_ids where kind='proposal')
      or prospect_id in (select id from e2e_ids where kind='prospect');
  insert into e2e_ids select 'plan', id from public.finance_plans where proposal_id in (select id from e2e_ids where kind='proposal');

  -- Contas avulsas e do custo fixo de teste
  insert into e2e_ids select 'title', t.id from public.financial_transactions t
   where (t.description like 'TESTE E2E%' and t.created_at >= v_since)
      or (t.origin_type = 'recurring' and t.origin_id in (select id::text from e2e_ids where kind='recurring'));

  -- Contas: das propostas, dos projetos, do cliente, as baixadas na conta bancária de teste, e (2 voltas) taxas e reembolsos das baixas
  insert into e2e_ids select distinct 'title', t.id from public.financial_transactions t
   where (t.proposal_id in (select id from e2e_ids where kind='proposal')
      or t.project_id in (select id from e2e_ids where kind='project')
      or t.prospect_id in (select id from e2e_ids where kind='prospect')
      or t.bank_account_id in (select id from e2e_ids where kind='bank')
      or t.id in (select transaction_id from public.finance_settlements where bank_account_id in (select id from e2e_ids where kind='bank')))
     and t.id not in (select id from e2e_ids where kind='title');
  for n in 1..3 loop
    insert into e2e_ids select distinct 'title', x from (
      select s.fee_transaction_id x from public.finance_settlements s where s.transaction_id in (select id from e2e_ids where kind='title')
      union select s.refund_transaction_id from public.finance_settlements s where s.transaction_id in (select id from e2e_ids where kind='title')) q
     where x is not null and x not in (select id from e2e_ids where kind='title');
  end loop;
  insert into e2e_ids select distinct 'settlement', s.id from public.finance_settlements s
   where s.transaction_id in (select id from e2e_ids where kind='title')
      or s.bank_account_id in (select id from e2e_ids where kind='bank')
      or s.fee_transaction_id in (select id from e2e_ids where kind='title')
      or s.refund_transaction_id in (select id from e2e_ids where kind='title')
      or s.client_credit_prospect_id in (select id from e2e_ids where kind='prospect');

  -- Meses de DAS mexidos pelas baixas de teste
  create temp table e2e_das_months on commit drop as
   select distinct date_trunc('month', s.effective_date)::date m from public.finance_settlements s
    join public.financial_transactions t on t.id = s.transaction_id
   where s.id in (select id from e2e_ids where kind='settlement') and t.type in ('receivable','commission_in');

  insert into e2e_ids select 'line', id from public.bank_reconciliation_lines where bank_account_id in (select id from e2e_ids where kind='bank');
  insert into e2e_ids select 'document', l.document_id from public.finance_document_links l
   where l.transaction_id in (select id from e2e_ids where kind='title') or l.settlement_id in (select id from e2e_ids where kind='settlement');
  insert into e2e_ids select 'document', id from public.finance_documents where project_id in (select id from e2e_ids where kind='project');
  insert into e2e_ids select 'document', id from public.finance_documents where file_name like 'TESTE%' and created_at >= v_since;
  insert into e2e_ids select 'pendency', id from public.finance_pendencies where item like 'TESTE E2E%' and created_at >= v_since;
  insert into e2e_ids select 'pendency', id from public.finance_pendencies
   where transaction_id in (select id from e2e_ids where kind='title') or proposal_id in (select id from e2e_ids where kind='proposal')
      or project_id in (select id from e2e_ids where kind='project');

  -- Arquivos guardados (notas, extratos, pacotes): caminhos anotados antes de apagar os registros
  create temp table e2e_files on commit drop as
   select 'finance-documents'::text bucket, storage_path path from public.finance_documents where id in (select id from e2e_ids where kind='document') and storage_path is not null
   union select 'finance-accounting', source_storage_path from public.finance_bank_batches where bank_account_id in (select id from e2e_ids where kind='bank') and source_storage_path is not null
   union select 'finance-accounting', storage_path from public.finance_accounting_packages where id in (select id from e2e_ids where kind='package') and storage_path is not null;

  -- Ligações e dependências
  alter table public.finance_bank_matches disable trigger user;
  delete from public.finance_bank_matches where settlement_id in (select id from e2e_ids where kind='settlement')
     or transaction_id in (select id from e2e_ids where kind='title') or line_id in (select id from e2e_ids where kind='line');
  alter table public.finance_bank_matches enable trigger user;
  delete from public.finance_document_links where transaction_id in (select id from e2e_ids where kind='title')
     or settlement_id in (select id from e2e_ids where kind='settlement') or document_id in (select id from e2e_ids where kind='document');
  delete from public.finance_documents d where d.id in (select id from e2e_ids where kind='document')
     and not exists (select 1 from public.finance_document_links l where l.document_id = d.id);
  delete from public.finance_billing_messages where transaction_id in (select id from e2e_ids where kind='title')
     or settlement_id in (select id from e2e_ids where kind='settlement') or proposal_id in (select id from e2e_ids where kind='proposal')
     or prospect_id in (select id from e2e_ids where kind='prospect');
  delete from public.finance_pendencies where id in (select id from e2e_ids where kind='pendency');
  delete from public.finance_adjustments where transaction_id in (select id from e2e_ids where kind='title');
  delete from public.finance_saved_filters where id in (select id from e2e_ids where kind='filter');
  delete from public.finance_accounting_packages where id in (select id from e2e_ids where kind='package');

  -- Baixas e contas (as guardas do financeiro não deixam apagar histórico; ficam desligadas só nesta transação)
  alter table public.finance_settlements disable trigger user;
  delete from public.finance_settlements where id in (select id from e2e_ids where kind='settlement') and reverses_id is not null;
  delete from public.finance_settlements where id in (select id from e2e_ids where kind='settlement');
  alter table public.finance_settlements enable trigger user;
  alter table public.financial_transactions disable trigger user;
  delete from public.financial_transactions where id in (select id from e2e_ids where kind='title');
  alter table public.financial_transactions enable trigger user;

  -- DAS: a previsão criada pelo teste sai; depois cada mês mexido é recalculado (volta só se houver outros recebimentos)
  insert into e2e_ids select 'title', t.id from public.financial_transactions t
   where t.origin_type = 'das' and t.created_at >= v_since
     and t.source_key in (select 'finance_das:' || to_char(d.m, 'YYYY-MM') from e2e_das_months d)
     and not exists (select 1 from public.finance_settlements s where s.transaction_id = t.id);
  insert into e2e_ids select 'pendency', p.id from public.finance_pendencies p
   where p.transaction_id in (select id from e2e_ids where kind='title') and p.id not in (select id from e2e_ids where kind='pendency');
  delete from public.finance_pendencies where transaction_id in (select id from e2e_ids where kind='title');
  delete from public.finance_adjustments where transaction_id in (select id from e2e_ids where kind='title');
  alter table public.financial_transactions disable trigger user;
  delete from public.financial_transactions where id in (select id from e2e_ids where kind='title');
  alter table public.financial_transactions enable trigger user;
  for m in select d.m from e2e_das_months d loop
    perform finance_private.refresh_das(m);
  end loop;

  -- Custo fixo de teste (as contas dele já saíram)
  delete from public.finance_recurring_costs where id in (select id from e2e_ids where kind='recurring');

  -- Projeto, plano e revisões
  delete from public.finance_client_credits where project_id in (select id from e2e_ids where kind='project')
     or prospect_id in (select id from e2e_ids where kind='prospect');
  delete from public.finance_project_cancellations where project_id in (select id from e2e_ids where kind='project');
  delete from public.finance_project_events where project_id in (select id from e2e_ids where kind='project');
  delete from public.finance_projects where id in (select id from e2e_ids where kind='project');
  delete from public.finance_plans where id in (select id from e2e_ids where kind='plan');
  delete from public.finance_cost_reviews where proposal_id in (select id from e2e_ids where kind='proposal');
  delete from public.finance_accommodation_checks where proposal_id in (select id from e2e_ids where kind='proposal');

  -- Conta bancária de teste
  delete from public.finance_bank_month_events where bank_account_id in (select id from e2e_ids where kind='bank');
  delete from public.finance_bank_months where bank_account_id in (select id from e2e_ids where kind='bank');
  alter table public.bank_reconciliation_lines disable trigger user;
  delete from public.bank_reconciliation_lines where bank_account_id in (select id from e2e_ids where kind='bank');
  alter table public.bank_reconciliation_lines enable trigger user;
  delete from public.finance_bank_batches where bank_account_id in (select id from e2e_ids where kind='bank');
  alter table public.bank_accounts disable trigger user;
  delete from public.bank_accounts where id in (select id from e2e_ids where kind='bank');
  alter table public.bank_accounts enable trigger user;

  -- Histórico do financeiro ligado a qualquer id do teste
  delete from public.finance_audit_events a where a.entity_id in (select id from e2e_ids)
     or exists (select 1 from e2e_ids i where coalesce(a.before_value::text,'') || coalesce(a.after_value::text,'') like '%' || i.id::text || '%');
  delete from public.finance_change_log c where c.row_id in (select id from e2e_ids) or c.transaction_id in (select id from e2e_ids)
     or exists (select 1 from e2e_ids i where coalesce(c.before_value::text,'') || coalesce(c.after_value::text,'') like '%' || i.id::text || '%');

  -- Recibos dos comandos (evitam repetir o mesmo pedido) que citam o teste
  delete from finance_private.receipts rc
   where exists (select 1 from e2e_ids i where coalesce(rc.result::text,'') like '%' || i.id::text || '%');

  -- Comercial: agenda, fila do ManyChat, pedido, propostas (fichas, convites, checklist etc. vão junto) e cliente
  delete from public.calendar_events where proposal_id in (select id from e2e_ids where kind='proposal')
     or prospect_id in (select id from e2e_ids where kind='prospect');
  delete from public.manychat_outbox where prospect_id in (select id from e2e_ids where kind='prospect');
  delete from public.discover_prospects where id in (select id from e2e_ids where kind='discover');
  delete from public.quote_requests where id in (select id from e2e_ids where kind='quote');
  delete from public.imersao_leads where id in (select id from e2e_ids where kind='b2b_form');
  delete from public.proposals where id in (select id from e2e_ids where kind='proposal');
  delete from public.prospects where id in (select id from e2e_ids where kind='prospect');

  -- Favorito de teste de 22/12 (13:28:45) na conta logada: pôs a etiqueta "Wishlist iniciada" num cadastro real e uma linha
  -- na fila do ManyChat (não enviada). Desfaz só isso; o cadastro fica.
  for r in select o.id, o.prospect_id, u.id user_id from public.manychat_outbox o
             join public.prospects p on p.id = o.prospect_id left join auth.users u on lower(u.email) = lower(btrim(p.email))
            where o.name = 'B2C_WISHLIST_INICIADA' and o.status <> 'sent'
              and o.created_at between '2026-12-22 13:28:40-03' and '2026-12-22 13:28:50-03' loop
    update public.prospects set tags = array_remove(tags, 'Wishlist iniciada') where id = r.prospect_id;
    delete from public.wishlist_items where user_id = r.user_id and item_name = 'Água Fria'
       and created_at between '2026-12-22 13:28:40-03' and '2026-12-22 13:28:50-03';
    delete from public.manychat_outbox where id = r.id;
  end loop;

  -- Conferência: nenhum id do teste em nenhuma tabela
  for r in select c.oid::regclass::text tbl from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where c.relkind = 'r' and s.nspname in ('public', 'finance_private') loop
    execute format('select count(*) from %s x where exists (select 1 from e2e_ids i where x::text like ''%%'' || i.id::text || ''%%'')', r.tbl) into n;
    if n > 0 then v_left := v_left || r.tbl || '=' || n || ' '; end if;
  end loop;
  if v_left <> '' then raise exception 'SOBROU: %', v_left; end if;

  -- Arquivos: o Supabase pode recusar apagar pelo SQL; o que ficar aparece na lista do fim (apagar em Storage).
  begin
    delete from storage.objects o using e2e_files f where o.bucket_id = f.bucket and o.name = f.path;
  exception when others then raise notice 'Arquivos não apagados pelo SQL: %', sqlerrm;
  end;
end $$;

select kind, count(*) as apagados from e2e_ids group by kind
union all select 'arquivo restante: ' || f.bucket || '/' || f.path, 1 from e2e_files f
 where exists (select 1 from storage.objects o where o.bucket_id = f.bucket and o.name = f.path)
order by 1;

commit;
