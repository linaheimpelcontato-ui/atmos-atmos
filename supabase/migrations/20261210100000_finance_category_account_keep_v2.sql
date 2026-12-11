-- Decisão #25 (3): salvar só a condição de pagamento (ou só a observação) de uma categoria não apaga mais a conta do plano.
-- Antes, registry_save gravava account_id=(p->>'account_id') mesmo quando a chave não vinha no pedido.
DO $$
DECLARE def text;
BEGIN
 def:=pg_get_functiondef('finance_private.registry_save(jsonb,text)'::regprocedure);
 IF position('SET account_id=CASE WHEN p ? ''account_id''' IN def)>0 THEN RETURN; END IF; -- já corrigida
 IF position('UPDATE public.finance_category_accounts SET account_id=(p->>''account_id'')::uuid,' IN def)=0 THEN
  RAISE EXCEPTION 'Âncora de patch não encontrada em registry_save';
 END IF;
 def:=replace(def,'UPDATE public.finance_category_accounts SET account_id=(p->>''account_id'')::uuid,',
  'UPDATE public.finance_category_accounts SET account_id=CASE WHEN p ? ''account_id'' THEN (p->>''account_id'')::uuid ELSE account_id END,');
 EXECUTE def;
END $$;

-- Decisão #25 (4): eventos do mês conciliado gravados na mesma transação ficavam com o mesmo horário (now()) e o histórico
-- saía em ordem ao acaso. O horário passa a ser o do relógio, distinto a cada evento.
ALTER TABLE public.finance_bank_month_events ALTER COLUMN created_at SET DEFAULT clock_timestamp();
