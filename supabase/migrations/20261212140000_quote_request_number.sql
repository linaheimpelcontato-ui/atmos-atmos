-- Decisão #33 (site, prioridade 1): todo pedido do site ganha número sequencial ATM-0001…,
-- que vai no resumo do WhatsApp ("Pedido nº ATM-0042") e aparece no painel.
BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.quote_request_number_seq;
ALTER TABLE public.quote_requests ADD COLUMN IF NOT EXISTS order_number bigint;
-- Pedidos que já existem recebem número pela ordem em que chegaram.
UPDATE public.quote_requests q SET order_number = n.rn
  FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn FROM public.quote_requests) n
 WHERE q.id = n.id AND q.order_number IS NULL;
SELECT setval('public.quote_request_number_seq', greatest((SELECT coalesce(max(order_number), 0) FROM public.quote_requests), 1), (SELECT count(*) > 0 FROM public.quote_requests));
ALTER TABLE public.quote_requests ALTER COLUMN order_number SET DEFAULT nextval('public.quote_request_number_seq');
ALTER TABLE public.quote_requests ALTER COLUMN order_number SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS quote_requests_order_number_key ON public.quote_requests (order_number);
ALTER TABLE public.quote_requests ADD COLUMN IF NOT EXISTS order_code text GENERATED ALWAYS AS ('ATM-' || lpad(order_number::text, 4, '0')) STORED;
GRANT USAGE ON SEQUENCE public.quote_request_number_seq TO anon, authenticated;

-- Quem acabou de enviar o pedido (inclusive sem login) lê só o número dele, pelo id que ele mesmo gerou.
CREATE OR REPLACE FUNCTION public.quote_request_code(p_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT order_code FROM public.quote_requests WHERE id = p_id AND created_at > now() - interval '1 hour';
$$;
REVOKE ALL ON FUNCTION public.quote_request_code(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.quote_request_code(uuid) TO anon, authenticated;

COMMIT;
