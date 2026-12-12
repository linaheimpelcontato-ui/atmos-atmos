-- Decisão #33 (site, prioridade 1): o código do contato do ManyChat (?mc= nos links do bot)
-- fica no cadastro da pessoa, mesmo que ela só entre depois de navegar.
BEGIN;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS manychat_contact_id text
  CHECK (manychat_contact_id IS NULL OR manychat_contact_id ~ '^[A-Za-z0-9_-]{1,64}$');
COMMIT;
