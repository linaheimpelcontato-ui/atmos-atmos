-- Decisão #39 (Perfil do usuário, parte B): pagamentos da viagem no perfil e "Meus dados" ampliado.
BEGIN;

-- Pagamentos: vêm das contas a receber do financeiro (sem cadastro duplicado). Só o organizador vê.
CREATE OR REPLACE FUNCTION public.my_trip_payments(p_proposal uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE mail text := lower(coalesce(auth.jwt()->>'email','')); ok boolean; pix jsonb;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.proposals p JOIN public.prospects c ON c.id = p.prospect_id
                  WHERE p.id = p_proposal AND p.contract_status = 'signed' AND mail <> '' AND lower(c.email) = mail) INTO ok;
  IF NOT ok THEN RETURN NULL; END IF;
  SELECT CASE WHEN nullif(btrim(pix_key),'') IS NOT NULL THEN jsonb_build_object('key', pix_key, 'type', pix_key_type) END INTO pix
    FROM public.finance_billing_settings LIMIT 1;
  RETURN jsonb_build_object(
    'pix', pix,
    'installments', coalesce((
      SELECT jsonb_agg(jsonb_build_object('description', t.description, 'due_date', t.due_date, 'amount', t.amount::text,
               'paid', finance_private.paid_amount(t.id)::text, 'status', t.status) ORDER BY t.due_date, t.installment_number)
        FROM public.financial_transactions t
       WHERE t.proposal_id = p_proposal AND t.type = 'receivable' AND t.finance_managed AND t.status NOT IN ('cancelled','canceled')
         AND t.prospect_id IS NOT DISTINCT FROM (SELECT prospect_id FROM public.proposals WHERE id = p_proposal)), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.my_trip_payments(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_trip_payments(uuid) TO authenticated;

-- Meus dados: restrições alimentares, contato de emergência e como prefere ser avisado (preenchem a ficha da viagem).
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS dietary text CHECK (dietary IS NULL OR length(dietary) <= 500),
  ADD COLUMN IF NOT EXISTS emergency_name text CHECK (emergency_name IS NULL OR length(emergency_name) <= 200),
  ADD COLUMN IF NOT EXISTS emergency_phone text CHECK (emergency_phone IS NULL OR length(emergency_phone) <= 30),
  ADD COLUMN IF NOT EXISTS notify_by text CHECK (notify_by IS NULL OR notify_by IN ('whatsapp','email')),
  ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz;

COMMIT;
