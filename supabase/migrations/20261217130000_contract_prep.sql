-- Decisão #61: dados do contratante por proposta (antes do contrato) e modelo do contrato (B2C/B2B).
BEGIN;

CREATE TABLE IF NOT EXISTS public.proposal_contractor (
  proposal_id uuid PRIMARY KEY REFERENCES public.proposals(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 200),
  document_type text NOT NULL CHECK (document_type IN ('cpf', 'cnpj')),
  document text NOT NULL CHECK (document ~ '^[0-9]{11}$|^[0-9]{14}$'),
  address text NOT NULL CHECK (length(btrim(address)) BETWEEN 5 AND 500),
  email text CHECK (email IS NULL OR length(email) <= 255),
  phone text CHECK (phone IS NULL OR length(phone) <= 40),
  filled_by text NOT NULL DEFAULT 'cliente' CHECK (filled_by IN ('cliente', 'equipe')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((document_type = 'cpf' AND length(document) = 11) OR (document_type = 'cnpj' AND length(document) = 14))
);
ALTER TABLE public.proposal_contractor ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS proposal_contractor_admin ON public.proposal_contractor;
CREATE POLICY proposal_contractor_admin ON public.proposal_contractor FOR ALL TO authenticated
  USING (public.has_admin_segment((SELECT segment FROM public.proposals WHERE id = proposal_id)))
  WITH CHECK (public.has_admin_segment((SELECT segment FROM public.proposals WHERE id = proposal_id)));
REVOKE ALL ON public.proposal_contractor FROM anon;

-- Dígitos verificadores de CPF/CNPJ.
CREATE OR REPLACE FUNCTION public.br_document_valid(p_type text, p_doc text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE d int[]; s int; r int; i int; w int[];
BEGIN
  IF p_doc IS NULL OR p_doc !~ '^[0-9]+$' THEN RETURN false; END IF;
  d := ARRAY(SELECT substr(p_doc, g, 1)::int FROM generate_series(1, length(p_doc)) g);
  IF p_type = 'cpf' THEN
    IF length(p_doc) <> 11 OR p_doc ~ '^(.)\1{10}$' THEN RETURN false; END IF;
    FOR k IN 9..10 LOOP
      s := 0; FOR i IN 1..k LOOP s := s + d[i] * (k + 2 - i); END LOOP;
      r := (s * 10) % 11; IF r = 10 THEN r := 0; END IF;
      IF r <> d[k + 1] THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
  ELSIF p_type = 'cnpj' THEN
    IF length(p_doc) <> 14 OR p_doc ~ '^(.)\1{13}$' THEN RETURN false; END IF;
    w := ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2];
    FOR k IN 12..13 LOOP
      s := 0; FOR i IN 1..k LOOP s := s + d[i] * w[i + 13 - k]; END LOOP;
      r := s % 11; r := CASE WHEN r < 2 THEN 0 ELSE 11 - r END;
      IF r <> d[k + 1] THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
  END IF;
  RETURN false;
END $$;

-- Página da proposta: ler e gravar o contratante pelo link (publicada e sem contrato assinado).
CREATE OR REPLACE FUNCTION public.public_contractor_get(p_token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE pr record; c public.proposal_contractor%ROWTYPE;
BEGIN
  SELECT p.id, p.prospect_id INTO pr FROM public.proposals p
   WHERE (p.share_token::text = p_token OR p.slug = p_token) AND p.published_at IS NOT NULL LIMIT 1;
  IF pr.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.proposal_contractor WHERE proposal_id = pr.id;
  IF c.proposal_id IS NOT NULL THEN
    RETURN jsonb_build_object('full_name', c.full_name, 'document_type', c.document_type, 'document', c.document,
      'address', c.address, 'email', c.email, 'phone', c.phone, 'complete', true);
  END IF;
  -- Sugestão a partir do cadastro (o cliente confere antes de gravar).
  RETURN (SELECT jsonb_build_object('full_name', x.name, 'document_type', CASE WHEN length(regexp_replace(coalesce(x.document,''), '\D', '', 'g')) = 14 THEN 'cnpj' ELSE 'cpf' END,
      'document', nullif(regexp_replace(coalesce(x.document, ''), '\D', '', 'g'), ''), 'address', x.fiscal_address,
      'email', x.email, 'phone', x.phone, 'complete', false)
    FROM public.prospects x WHERE x.id = pr.prospect_id);
END $$;

CREATE OR REPLACE FUNCTION public.public_contractor_save(p_token text, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid; v_type text := lower(p->>'document_type'); v_doc text := regexp_replace(coalesce(p->>'document', ''), '\D', '', 'g');
BEGIN
  SELECT id INTO pid FROM public.proposals
   WHERE (share_token::text = p_token OR slug = p_token) AND published_at IS NOT NULL
     AND contract_status IS DISTINCT FROM 'signed' LIMIT 1;
  IF pid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND: proposta' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.br_document_valid(v_type, v_doc) THEN RAISE EXCEPTION 'INVALID_REQUEST: documento' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.proposal_contractor (proposal_id, full_name, document_type, document, address, email, phone, filled_by, updated_at)
  VALUES (pid, btrim(p->>'full_name'), v_type, v_doc, btrim(p->>'address'), nullif(btrim(p->>'email'), ''), nullif(btrim(p->>'phone'), ''), 'cliente', now())
  ON CONFLICT (proposal_id) DO UPDATE SET full_name = EXCLUDED.full_name, document_type = EXCLUDED.document_type, document = EXCLUDED.document,
    address = EXCLUDED.address, email = EXCLUDED.email, phone = EXCLUDED.phone, filled_by = 'cliente', updated_at = now();
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.public_contractor_get(text), public.public_contractor_save(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_contractor_get(text), public.public_contractor_save(text, jsonb) TO anon, authenticated;

-- Modelo do contrato (texto provisório até o advogado).
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS contract_template_b2c text,
  ADD COLUMN IF NOT EXISTS contract_template_b2b text;
UPDATE public.site_settings SET
  contract_template_b2c = coalesce(contract_template_b2c, $t$MODELO PROVISÓRIO — substituir pelo do advogado

CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE TURISMO

CONTRATANTE: {contratante}, {tipo_documento} {documento}, com endereço em {endereco}, e-mail {email}, telefone {telefone}.
CONTRATADA: ATMOS.

1. OBJETO. Organização da viagem "{roteiro}", de {inicio} a {fim} ({noites_dias}), para {participantes} participante(s).

2. HOSPEDAGEM. {hospedagem}

3. ROTEIRO DIA A DIA.
{dias}

4. INCLUSO.
{incluso}

5. NÃO INCLUSO.
{nao_incluso}

6. VALOR. Total de {total} ({por_pagante} por pagante).

7. PAGAMENTO.
{parcelas}

8. VALIDADE DA PROPOSTA. {validade}.

[Cláusulas fixas: cancelamento, responsabilidades, seguro e foro — a definir pelo advogado.]
$t$),
  contract_template_b2b = coalesce(contract_template_b2b, $t$MODELO PROVISÓRIO — substituir pelo do advogado

CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE TURISMO CORPORATIVO

CONTRATANTE: {contratante}, {tipo_documento} {documento}, com sede em {endereco}, e-mail {email}, telefone {telefone}.
CONTRATADA: ATMOS.

1. OBJETO. Organização do programa "{roteiro}", de {inicio} a {fim} ({noites_dias}), para {participantes} participante(s).

2. HOSPEDAGEM E DISTRIBUIÇÃO. {hospedagem}

3. PROGRAMAÇÃO.
{dias}

4. INCLUSO.
{incluso}

5. NÃO INCLUSO.
{nao_incluso}

6. VALOR. Total de {total} ({por_pagante} por pagante).

7. PAGAMENTO.
{parcelas}

8. VALIDADE DA PROPOSTA. {validade}.

[Cláusulas fixas: cancelamento, substituição de participantes, responsabilidades, seguro e foro — a definir pelo advogado.]
$t$);

COMMIT;
