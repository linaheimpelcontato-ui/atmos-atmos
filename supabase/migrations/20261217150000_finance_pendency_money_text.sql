-- Decisão #62 (F9): a pendência "Nota com valor diferente do pago" mostra os valores em reais
-- ("nota R$ 1.950,00 · pago R$ 2.000,00"), não "nota 1950.00 · pago 2000.00".
BEGIN;
-- Sem to_char: o separador do to_char depende da configuração do servidor.
CREATE OR REPLACE FUNCTION finance_private.brl_text(v numeric) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v < 0 THEN '-' ELSE '' END || 'R$ ' ||
    regexp_replace(trunc(abs(round(v, 2)))::bigint::text, '(\d)(?=(\d{3})+$)', '\1.', 'g') || ',' ||
    lpad(((round(abs(v), 2) * 100)::bigint % 100)::text, 2, '0')
$$;

DO $$
DECLARE def text; old text := $o$' · nota '||d.amount::text||' · pago '||(d.amount+diff)::text$o$;
BEGIN
  def := pg_get_functiondef('finance_private.doc_amount_refresh(uuid)'::regprocedure);
  IF position(old IN def) = 0 THEN RAISE NOTICE 'doc_amount_refresh já atualizada'; RETURN; END IF;
  EXECUTE replace(def, old, $n$' · nota '||finance_private.brl_text(d.amount)||' · pago '||finance_private.brl_text(d.amount+diff)$n$);
END $$;

-- Pendências já abertas ganham o texto novo.
UPDATE public.finance_pendencies p
   SET item = regexp_replace(p.item, ' · nota [0-9.]+ · pago [0-9.]+$', '') || ' · nota '
              || finance_private.brl_text((regexp_match(p.item, ' · nota ([0-9.]+) · pago'))[1]::numeric) || ' · pago '
              || finance_private.brl_text((regexp_match(p.item, ' · pago ([0-9.]+)$'))[1]::numeric)
 WHERE p.code = 'DOC_AMOUNT' AND p.item ~ ' · nota [0-9]+\.[0-9]{2} · pago [0-9]+\.[0-9]{2}$';
COMMIT;
