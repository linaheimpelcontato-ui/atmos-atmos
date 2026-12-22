-- Decisão #66: contrato assinado trava o conteúdo da proposta por qualquer caminho; andamento e fotos continuam livres.
BEGIN;
CREATE FUNCTION pg_temp.refused(q text, reason text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  BEGIN EXECUTE q; EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM LIKE '%' || reason || '%' THEN RETURN; END IF; RAISE EXCEPTION 'ASSERT motivo errado em %: %', q, SQLERRM; END;
  RAISE EXCEPTION 'ASSERT passou: %', q; END $$;
INSERT INTO auth.users (id, email, aud, role) VALUES ('e1111111-1111-4111-8111-111111111111','trava@example.invalid','authenticated','authenticated');
INSERT INTO public.user_roles (user_id, role) VALUES ('e1111111-1111-4111-8111-111111111111','admin');
INSERT INTO public.prospects (id, name, email, segment) VALUES ('e2222222-2222-4222-8222-222222222222','Trava Teste','cliente.trava@example.invalid','b2c');
INSERT INTO public.proposals (id, title, prospect_id, segment, num_people, num_days, status, atmos_service) VALUES
 ('e3333333-3333-4333-8333-333333333333','Trava','e2222222-2222-4222-8222-222222222222','b2c',2,2,'negotiating','{"price_per_person_day":0,"internal_costs":[]}'),
 ('e4444444-4444-4444-8444-444444444444','Livre','e2222222-2222-4222-8222-222222222222','b2c',2,2,'negotiating','{"price_per_person_day":0,"internal_costs":[]}');
INSERT INTO public.proposal_day_items (proposal_id, day_number, item_index, category, item_name, value, quantity) VALUES ('e3333333-3333-4333-8333-333333333333',1,0,'Experiências','Passeio',100,2);
INSERT INTO public.proposal_itinerary_lines (proposal_id, day_number, position, text) VALUES ('e3333333-3333-4333-8333-333333333333',1,0,'Café');
GRANT EXECUTE ON FUNCTION pg_temp.refused(text,text) TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"e1111111-1111-4111-8111-111111111111","email":"trava@example.invalid","role":"authenticated"}',true), set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
UPDATE public.proposals SET title = 'Trava 2' WHERE id = 'e3333333-3333-4333-8333-333333333333';
UPDATE public.proposals SET contract_status = 'signed', status = 'approved' WHERE id = 'e3333333-3333-4333-8333-333333333333';
SELECT pg_temp.refused($q$UPDATE public.proposals SET title = 'x' WHERE id = 'e3333333-3333-4333-8333-333333333333'$q$, 'não muda mais');
SELECT pg_temp.refused($q$UPDATE public.proposals SET total = 1, status = 'negotiating' WHERE id = 'e3333333-3333-4333-8333-333333333333'$q$, 'não muda mais');
SELECT pg_temp.refused($q$DELETE FROM public.proposals WHERE id = 'e3333333-3333-4333-8333-333333333333'$q$, 'não pode ser apagada');
-- os itens nem o admin grava direto; aqui a trava é testada pelo dono do banco (o caminho do salvamento)
RESET ROLE;
SELECT pg_temp.refused($q$UPDATE public.proposal_day_items SET quantity = 3 WHERE proposal_id = 'e3333333-3333-4333-8333-333333333333'$q$, 'não muda mais');
SELECT pg_temp.refused($q$DELETE FROM public.proposal_day_items WHERE proposal_id = 'e3333333-3333-4333-8333-333333333333'$q$, 'não muda mais');
SELECT pg_temp.refused($q$DELETE FROM public.proposal_itinerary_lines WHERE proposal_id = 'e3333333-3333-4333-8333-333333333333'$q$, 'não muda mais');
SELECT pg_temp.refused($q$INSERT INTO public.proposal_itinerary_days (proposal_id, day_number) VALUES ('e3333333-3333-4333-8333-333333333333', 1)$q$, 'não muda mais');
SET LOCAL ROLE authenticated;
-- pagamento, publicação e guia escalado continuam; "Assinado" por engano volta enquanto não há projeto
UPDATE public.proposals SET payment_status = 'partial', published_at = now(), show_price_breakdown = true WHERE id = 'e3333333-3333-4333-8333-333333333333';
UPDATE public.proposals SET contract_status = NULL WHERE id = 'e3333333-3333-4333-8333-333333333333';
UPDATE public.proposals SET title = 'Trava 3' WHERE id = 'e3333333-3333-4333-8333-333333333333';
UPDATE public.proposals SET contract_status = 'signed' WHERE id = 'e3333333-3333-4333-8333-333333333333';
RESET ROLE;
INSERT INTO public.finance_projects (kind, name, proposal_id, prospect_id, segment) VALUES ('proposal','Trava','e3333333-3333-4333-8333-333333333333','e2222222-2222-4222-8222-222222222222','b2c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.refused($q$UPDATE public.proposals SET contract_status = NULL WHERE id = 'e3333333-3333-4333-8333-333333333333'$q$, 'Cancelar projeto');
-- a outra proposta segue livre, inclusive para apagar
UPDATE public.proposals SET title = 'Livre 2' WHERE id = 'e4444444-4444-4444-8444-444444444444';
DELETE FROM public.proposals WHERE id = 'e4444444-4444-4444-8444-444444444444';
RESET ROLE;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.proposals WHERE id = 'e4444444-4444-4444-8444-444444444444') THEN RAISE EXCEPTION 'ASSERT rascunho não apagou'; END IF; END $$;
ROLLBACK;
