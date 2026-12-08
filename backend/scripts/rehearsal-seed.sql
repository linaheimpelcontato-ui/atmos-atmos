-- Ensaio da ida para produção (decisão #21): dados FICTÍCIOS no formato e na quantidade que a produção tinha
-- na Fase 0 (07/12/2026). Roda só no banco local, depois das 105 migrations que a produção já tem e antes das 32
-- do financeiro. Nada aqui é dado real: nomes "ENSAIO …", e-mails example.invalid.
BEGIN;
-- 39 clientes (prospects), B2B e B2C
INSERT INTO public.prospects (id, segment, name, email, source, document_type, document, city)
SELECT ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
       CASE WHEN g % 3 = 0 THEN 'b2b' ELSE 'b2c' END,
       'ENSAIO Cliente ' || g, 'cliente' || g || '@example.invalid', 'manual',
       CASE WHEN g % 3 = 0 THEN 'cnpj' ELSE NULL END, NULL, 'Alto Paraíso de Goiás'
FROM generate_series(1, 39) g;

-- 3 fornecedores, sem Pix nem banco (como em produção)
INSERT INTO public.suppliers (id, name, cnpj, is_active) VALUES
  ('00000000-0000-4000-8001-000000000001', 'ENSAIO Pousada', NULL, true),
  ('00000000-0000-4000-8001-000000000002', 'ENSAIO Transporte', NULL, true),
  ('00000000-0000-4000-8001-000000000003', 'ENSAIO Guia', NULL, true);

-- 9 propostas em rascunho, com dias e itens; algumas com desconto, imposto e parcelas no formato antigo
INSERT INTO public.proposals (id, prospect_id, title, status, segment, discount_percent, tax_percent, num_people, num_days,
                              start_date, end_date, atmos_service, payment_terms, subtotal, total)
SELECT ('00000000-0000-4000-8002-' || lpad(g::text, 12, '0'))::uuid,
       ('00000000-0000-4000-8000-' || lpad((g * 3)::text, 12, '0'))::uuid,
       'ENSAIO Proposta ' || g, 'draft', CASE WHEN g % 3 = 0 THEN 'b2b' ELSE 'b2c' END,
       CASE WHEN g % 2 = 0 THEN 5 ELSE 0 END, CASE WHEN g % 4 = 0 THEN 11 ELSE 0 END,
       2 + g, 3,
       CASE WHEN g <= 6 THEN date '2027-03-01' + g * 7 END, CASE WHEN g <= 6 THEN date '2027-03-03' + g * 7 END,
       jsonb_build_object('price_per_person_day', 150, 'description', 'Serviço ATMOS', 'internal_costs', '[]'::jsonb),
       CASE WHEN g % 2 = 1 THEN jsonb_build_object('installments', jsonb_build_array(
         jsonb_build_object('description', 'Na reserva', 'percent', 50, 'due', 'signature'),
         jsonb_build_object('description', 'Antes da viagem', 'percent', 50, 'due', '5_days_before'))) END,
       0, 0
FROM generate_series(1, 9) g;
INSERT INTO public.proposal_days (proposal_id, day_number, description)
SELECT p.id, d, 'Dia ' || d FROM public.proposals p CROSS JOIN generate_series(1, 3) d WHERE p.title LIKE 'ENSAIO %';
-- itens do dia (tabela do editor), com veículo "4x4Atmos" em parte deles, que a v2 converte para "4x4Guia"
INSERT INTO public.proposal_day_items (proposal_id, day_number, day_label, category, item_name, item_index, value, quantity, cost_price, vehicle_type)
SELECT p.id, d, 'Dia ' || d, CASE WHEN i = 1 THEN 'Cachoeiras' ELSE 'Experiências' END, 'ENSAIO item ' || d || '.' || i, i - 1,
       100 * i, 2, 60 * i, CASE WHEN i = 1 AND d = 2 THEN '4x4Atmos' END
FROM public.proposals p CROSS JOIN generate_series(1, 3) d CROSS JOIN generate_series(1, 2) i WHERE p.title LIKE 'ENSAIO %';

-- 10 custos operacionais em 4 propostas, parte com fornecedor
INSERT INTO public.proposal_costs (proposal_id, description, amount, supplier_id)
SELECT ('00000000-0000-4000-8002-' || lpad((1 + (g % 4))::text, 12, '0'))::uuid, 'ENSAIO custo ' || g, 50 * g,
       CASE WHEN g % 2 = 0 THEN ('00000000-0000-4000-8001-' || lpad((1 + g % 3)::text, 12, '0'))::uuid END
FROM generate_series(1, 10) g;

-- 12 lançamentos antigos: a pagar pagos 4, a receber pagos 3, a receber pendentes 5; 2025: 7, 2026: 5; sem conta do plano
INSERT INTO public.financial_transactions (type, status, description, amount, due_date, paid_date, supplier_id, prospect_id, proposal_id)
VALUES
  ('payable', 'paid', 'ENSAIO pagamento pousada', 1200, '2025-08-10', '2025-08-10', '00000000-0000-4000-8001-000000000001', NULL, NULL),
  ('payable', 'paid', 'ENSAIO pagamento transporte', 800, '2025-09-15', '2025-09-14', '00000000-0000-4000-8001-000000000002', NULL, NULL),
  ('payable', 'paid', 'ENSAIO pagamento guia', 450, '2025-10-20', '2025-10-21', '00000000-0000-4000-8001-000000000003', NULL, NULL),
  ('payable', 'paid', 'ENSAIO sistema', 99.9, '2026-01-05', '2026-01-05', NULL, NULL, NULL),
  ('receivable', 'paid', 'ENSAIO sinal cliente 3', 1500, '2025-07-01', '2025-07-01', NULL, '00000000-0000-4000-8000-000000000003', NULL),
  ('receivable', 'paid', 'ENSAIO saldo cliente 3', 3500, '2025-08-01', '2025-08-02', NULL, '00000000-0000-4000-8000-000000000003', NULL),
  ('receivable', 'paid', 'ENSAIO cliente 6', 2000, '2025-11-01', '2025-11-01', NULL, '00000000-0000-4000-8000-000000000006', NULL),
  ('receivable', 'pending', 'ENSAIO parcela cliente 9', 1000, '2025-12-15', NULL, NULL, '00000000-0000-4000-8000-000000000009', NULL),
  ('receivable', 'pending', 'ENSAIO parcela 1 proposta 1', 750, '2026-02-01', NULL, NULL, '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8002-000000000001'),
  ('receivable', 'pending', 'ENSAIO parcela 2 proposta 1', 750, '2026-03-01', NULL, NULL, '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8002-000000000001'),
  ('receivable', 'pending', 'ENSAIO parcela proposta 2', 1300, '2026-04-01', NULL, NULL, '00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8002-000000000002'),
  ('receivable', 'pending', 'ENSAIO comissão hotel', 200, '2026-05-01', NULL, NULL, NULL, NULL);
COMMIT;

-- Conferência: tem de dar as mesmas contagens da Fase 0
SELECT 'clientes', count(*) FROM public.prospects
UNION ALL SELECT 'fornecedores', count(*) FROM public.suppliers
UNION ALL SELECT 'propostas', count(*) FROM public.proposals
UNION ALL SELECT 'custos_operacionais', count(*) FROM public.proposal_costs
UNION ALL SELECT 'lancamentos', count(*) FROM public.financial_transactions
UNION ALL SELECT 'plano_de_contas', count(*) FROM public.chart_of_accounts
UNION ALL SELECT 'contas_bancarias', count(*) FROM public.bank_accounts;
