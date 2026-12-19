-- Decisão #61: contratante pela página da proposta (publicada, sem contrato assinado), CPF/CNPJ conferido.
BEGIN;
INSERT INTO public.prospects (id, name, email, phone, segment, document, fiscal_address)
VALUES ('d4444444-4444-4444-8444-444444444444', 'Ana Contratante', 'ana.contrato@example.invalid', '61 98888-2222', 'b2c', '529.982.247-25', 'Rua A, 1 — Brasília/DF');
INSERT INTO public.proposals (id, title, prospect_id, segment, num_people, status, share_token, published_at)
VALUES ('d5555555-5555-4555-8555-555555555555', 'Teste contrato', 'd4444444-4444-4444-8444-444444444444', 'b2c', 2, 'negotiating', 'e6666666-6666-4666-8666-666666666666', now());
SET LOCAL ROLE anon;
DO $$ DECLARE r jsonb; BEGIN
  r := public.public_contractor_get('e6666666-6666-4666-8666-666666666666');
  IF r->>'document' <> '52998224725' OR (r->>'complete')::boolean OR r->>'address' NOT LIKE 'Rua A%' THEN RAISE EXCEPTION 'ASSERT sugestão: %', r; END IF;
  BEGIN
    PERFORM public.public_contractor_save('e6666666-6666-4666-8666-666666666666', '{"full_name":"Ana","document_type":"cpf","document":"529.982.247-24","address":"Rua A, 1"}');
    RAISE EXCEPTION 'ASSERT CPF inválido aceito';
  EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END;
  PERFORM public.public_contractor_save('e6666666-6666-4666-8666-666666666666', '{"full_name":"Ana Contratante","document_type":"cpf","document":"529.982.247-25","address":"Rua A, 1 — Brasília/DF","email":"ana.contrato@example.invalid"}');
  IF NOT (public.public_contractor_get('e6666666-6666-4666-8666-666666666666')->>'complete')::boolean THEN RAISE EXCEPTION 'ASSERT gravado'; END IF;
  BEGIN PERFORM 1 FROM public.proposal_contractor; RAISE EXCEPTION 'ASSERT leitura direta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.proposals SET contract_status = 'signed' WHERE id = 'd5555555-5555-4555-8555-555555555555';
SET LOCAL ROLE anon;
DO $$ BEGIN
  PERFORM public.public_contractor_save('e6666666-6666-4666-8666-666666666666', '{"full_name":"Outra","document_type":"cnpj","document":"11.222.333/0001-81","address":"Rua B, 2"}');
  RAISE EXCEPTION 'ASSERT mudou depois de assinado';
EXCEPTION WHEN others THEN IF SQLERRM LIKE 'ASSERT%' THEN RAISE; END IF; END $$;
-- Decisão #64: a página pública sabe que o contrato foi assinado.
DO $$ BEGIN
  IF (public.get_public_proposal_extras('e6666666-6666-4666-8666-666666666666')->>'contract_signed') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'ASSERT contract_signed'; END IF;
END $$;
RESET ROLE;
-- Decisão #64: proposta assinada sai da "Receita no forno"; sem assinatura, entra.
DO $$ BEGIN
  IF pg_get_functiondef((SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='finance_private' AND p.proname='management_panel'))
     NOT LIKE '%contract_status IS DISTINCT FROM ''signed''%' THEN RAISE EXCEPTION 'ASSERT receita no forno'; END IF;
END $$;
ROLLBACK;
