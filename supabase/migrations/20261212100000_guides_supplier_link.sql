-- Decisão #30 (Carga do cadastro, Parte 3): o guia fica ligado ao seu cadastro de fornecedor
-- (dados fiscais e bancários só em Fornecedores) e guarda o código da planilha Base de Dados.
BEGIN;

ALTER TABLE public.guides
  ADD COLUMN IF NOT EXISTS supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS catalog_code text;

CREATE UNIQUE INDEX IF NOT EXISTS guides_supplier_id_key ON public.guides (supplier_id) WHERE supplier_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS guides_catalog_code_key ON public.guides (catalog_code) WHERE catalog_code IS NOT NULL;

COMMENT ON COLUMN public.guides.supplier_id IS 'Cadastro do guia em Fornecedores (mesmo ID da planilha); a conta a pagar do guia usa este fornecedor.';
COMMENT ON COLUMN public.guides.catalog_code IS 'ID do guia na planilha Base de Dados (PAR-GUI-xxx).';

COMMIT;
