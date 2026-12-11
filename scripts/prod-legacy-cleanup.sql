-- Limpeza dos 5 lançamentos antigos a receber em aberto (de antes do financeiro novo).
-- Cada um é adotado pelo financeiro novo e depois cancelado, os dois com motivo e com o seu usuário no histórico.
-- Ficam no histórico como "Cancelado" e saem dos totais. Tudo ou nada: se um passo falhar, nada é gravado.
-- Uso: SQL Editor do Supabase (projeto atmos-PRD). Troque SEU_EMAIL_DE_ADMIN pelo e-mail com que você entra no painel.
begin;

select set_config('request.jwt.claim.sub', coalesce((select id::text from auth.users where email = 'SEU_EMAIL_DE_ADMIN'), ''), true);
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('request.jwt.claim.sub', true), 'role', 'authenticated')::text, true);

do $$
begin
  if current_setting('request.jwt.claim.sub', true) = '' then
    raise exception 'E-mail de admin não encontrado: troque SEU_EMAIL_DE_ADMIN no começo do roteiro.';
  end if;
end $$;

-- O 5º (teste novembro 2026) tem uma origem antiga da hospedagem do rascunho; sem tirá-la, o sistema não deixa adotar.
-- A origem fica guardada na observação.
update public.financial_transactions
   set notes = concat_ws(' | ', nullif(notes, ''), 'Origem antiga: ' || source_key), source_key = null
 where id = '7e061e79-07bf-495f-996f-e299192b23fa' and not finance_managed
   and source_key = 'accommodation:91222b5a-e6a8-4352-8bfd-9fd6118a7d1b';

set local role authenticated;

do $$
declare
  r record; v jsonb; n int := 0;
  motivo_adocao text := 'Limpeza dos lançamentos antigos na ida para produção: comissão gerada por proposta em rascunho (ou teste), antes da regra de que nada vai para o financeiro antes da assinatura (decisão #9).';
  motivo_cancelamento text := 'Não é um valor a receber: comissão de hospedagem de proposta não assinada, ou lançamento de teste.';
begin
  for r in
    select id, description, due_date, finance_version
      from public.financial_transactions
     where id in ('3e6cf278-f3dd-4eb4-881e-dd996ddfe85c', '5e138cd8-3038-4ecd-b79f-c8880f89cce7', '1b169c01-5149-424f-b54c-12ab315420ad',
                  'f7322c1b-6a25-45bc-b4c6-4118516198e9', '7e061e79-07bf-495f-996f-e299192b23fa')
       and not finance_managed and status in ('pending', 'overdue')
  loop
    v := public.finance_command_v1('legacy.adopt', jsonb_build_object(
      'transaction_id', r.id, 'expected_version', r.finance_version, 'independent_obligation', true,
      'counterparty_label', case when r.description like '[TESTE]%' then 'ViajeJá (teste)' else 'Amaná Hotel' end,
      'due_date', r.due_date, 'competence_date', date_trunc('month', r.due_date)::date, 'reason', motivo_adocao),
      'limpeza-legado-adocao-' || r.id);
    if v ? 'error' then raise exception 'Adoção recusada para %: %', r.description, v->'error'; end if;
    v := public.finance_command_v1('transaction.adjust', jsonb_build_object(
      'transaction_id', r.id, 'expected_version', (v->'data'->>'version')::bigint, 'cancel', true, 'reason', motivo_cancelamento),
      'limpeza-legado-cancelamento-' || r.id);
    if v ? 'error' then raise exception 'Cancelamento recusado para %: %', r.description, v->'error'; end if;
    n := n + 1;
  end loop;
  if n <> 5 then raise exception 'Esperava 5 lançamentos em aberto, achei %. Nada foi gravado.', n; end if;
end $$;

reset role;

select id, description, amount, status, finance_managed
  from public.financial_transactions
 where id in ('3e6cf278-f3dd-4eb4-881e-dd996ddfe85c', '5e138cd8-3038-4ecd-b79f-c8880f89cce7', '1b169c01-5149-424f-b54c-12ab315420ad',
              'f7322c1b-6a25-45bc-b4c6-4118516198e9', '7e061e79-07bf-495f-996f-e299192b23fa')
 order by created_at;

commit;
