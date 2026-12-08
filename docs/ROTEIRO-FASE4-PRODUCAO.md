# Roteiro da Fase 4 — troca para o financeiro novo em produção

> Decisões #20, #21 e #22 de `docs/SYSTEM-PROMPT-FINANCEIRO.md`.
> Quem roda: **o Gustavo, no próprio terminal**, a partir da pasta do projeto. A senha do banco e o token do Supabase são digitados só ali; não passam pelo assistente.
> Projeto de produção: **atmos-PRD**, ref `ekbsqckzelabjabuodmo`.

## Antes do dia

- [ ] Janela combinada com a Lina e o João: ninguém usando o admin durante a troca (cerca de 1 hora).
- [ ] PR da branch `integracao-financeiro-v1` para a `main` revisado, com o preview da Vercel construído sem erro.
- [x] Site de produção na Vercel em 08/12/2026: deploy de 22/09 "fix: restore admin interactions and stabilize proposal workflows" (commit `d8c57c2`, ponta da branch `codex/atmos-stabilization`, não da `main`). A nossa branch já contém esse commit: o merge não perde nada do que está no ar.
- [ ] Na Vercel, **Settings → Git → Production Branch**: conferir que é `main`. Se for outra, o merge na `main` não publica o site; trazer para a conversa antes do dia.
- [ ] Supabase CLI instalada (`supabase --version`) e sessão aberta:

```bash
supabase login
```

## 1. Anotar o estado atual (para voltar atrás)

- Na Vercel: **Deployments**, o deploy de produção atual é o de 22/09 (`d8c57c2`). É para ele que se volta, se precisar.
- No Supabase: **Database → Backups**, ver se há backup diário recente (depende do plano).

## 2. Backup do banco

Ligar a pasta ao projeto (pede a senha do banco):

```bash
supabase link --project-ref ekbsqckzelabjabuodmo
```

Criar a pasta do backup, **fora do projeto** (tem dados de clientes):

```bash
mkdir -p ~/atmos-backup-prod && chmod 700 ~/atmos-backup-prod
```

```bash
supabase db dump --linked --role-only -f ~/atmos-backup-prod/roles.sql
```

```bash
supabase db dump --linked -f ~/atmos-backup-prod/schema.sql
```

```bash
supabase db dump --linked --data-only --use-copy -f ~/atmos-backup-prod/data.sql
```

Conferir que os três arquivos têm tamanho maior que zero:

```bash
ls -lh ~/atmos-backup-prod
```

O bucket `assets` não muda na troca; não precisa de cópia.

## 3. Migrations do banco

Conferir a lista. Devem aparecer **105 aplicadas** (local e remoto) e **34 só no local**: de `20261013170000` a `20261208100000`.

```bash
supabase migration list --linked
```

Ensaio, sem gravar nada (tem que listar as mesmas 34):

```bash
supabase db push --linked --dry-run
```

Aplicar:

```bash
supabase db push --linked
```

No ensaio local, as 34 levaram menos de 20 segundos. Se alguma falhar, o comando para naquela migration: **não rodar de novo**. Copiar a mensagem e trazer para a conversa.

## 4. Publicar as funções

A `finance-api` sempre:

```bash
supabase functions deploy finance-api --project-ref ekbsqckzelabjabuodmo
```

Depois, as 13 que mudaram na branch desde a `main`. Em 08/12/2026 o painel mostrava todas publicadas "há 3 meses" (setembro), mas a `enrich-prospect` mudou de novo em outubro, e a data aproximada não prova que as outras estão na versão final. Por isso todas são publicadas de novo: se já estiverem iguais, nada muda. Uma por vez:

```bash
for f in approve-proposal calendly-setup clicksign-create-document clicksign-webhook discover-prospects enrich-prospect manage-admin manychat-webhook meeting-reminders r2-storage rename-storage-folders report-insights sitemap; do supabase functions deploy "$f" --project-ref ekbsqckzelabjabuodmo || break; done
```

Se uma falhar, o comando para nela. Copiar a mensagem e trazer para a conversa. A `calendly-webhook` e a `og-meta` não mudaram e ficam como estão.

## 5. Segredos

Gerar o segredo da rotina diária e gravá-lo na função, sem mostrar o valor na tela:

```bash
FIN_CRON="$(openssl rand -hex 32)"
```

```bash
supabase secrets set --project-ref ekbsqckzelabjabuodmo FINANCE_ALLOWED_ORIGINS="https://atmos.tur.br,https://www.atmos.tur.br" FINANCE_CRON_SECRET="$FIN_CRON"
```

Sem o `FINANCE_ALLOWED_ORIGINS`, o navegador recusa todas as telas do financeiro.

Copiar para a área de transferência o SQL que grava os três segredos no Vault: o mesmo segredo da rotina, o endereço da função e a chave pública do site, que já vai no navegador:

```bash
printf "select vault.create_secret('%s','finance_cron_secret');\nselect vault.create_secret('https://ekbsqckzelabjabuodmo.supabase.co/functions/v1/finance-api','finance_api_url');\nselect vault.create_secret('%s','finance_api_anon_key');\n" "$FIN_CRON" "$(grep -E '^VITE_SUPABASE_PUBLISHABLE_KEY=' .env.production | cut -d= -f2- | tr -d '\"')" | pbcopy
```

No Supabase, abrir **SQL Editor → New query**, colar e clicar em **Run**. Depois fechar a consulta sem salvar e apagar a variável:

```bash
unset FIN_CRON
```

Ficam para depois, quando forem usados: `RESEND_API_KEY` (a cobrança nasce desligada) e `GOOGLE_SERVICE_ACCOUNT_JSON` (sem ele, o pacote da contabilidade sai em .zip).

## 6. Site

No GitHub, fazer o **merge** do PR na `main`. Na Vercel, esperar o deploy de produção ficar **Ready**.

## 7. Conferir

No SQL Editor (só leitura):

```sql
select
  (select count(*) from supabase_migrations.schema_migrations) as migrations,           -- 139
  (select count(*) from public.chart_of_accounts) as contas_do_plano,                   -- 28
  (select jsonb_agg(jsonb_build_object(id, public)) from storage.buckets) as buckets,   -- assets público; finance-documents e finance-accounting privados
  (select jobname || ' ' || schedule from cron.job where jobname = 'finance-daily-routine') as rotina,  -- '0 11 * * *'
  (select count(*) from vault.decrypted_secrets where name in ('finance_api_url','finance_cron_secret','finance_api_anon_key')) as segredos;  -- 3
```

No site (`https://atmos.tur.br/admin`, com o login de sócio):

- [ ] **Financeiro** abre no Painel de gestão, sem erro.
- [ ] **Configurações → Plano de contas** com as 28 contas.
- [ ] **Contas a pagar e receber** mostra os 12 lançamentos antigos.
- [ ] Abrir uma proposta em rascunho: os custos operacionais aparecem em **Itens gerais da viagem**.
- [ ] **Configurações → Cobrança e avisos** → **Processar agora**: responde sem erro (com a cobrança desligada, não gera mensagem).

Trazer o resultado para a conversa. A Fase 5 começa daí: contas bancárias com saldo de abertura, perfis de acesso e os 5 lançamentos antigos em aberto.

## Voltar atrás

- **Só o site com problema:** na Vercel, abrir o deploy anotado no passo 1 → **Promote to Production** (ou Instant Rollback). O banco novo continua funcionando com o site antigo, exceto o salvar proposta (o editor antigo usa a função que o financeiro novo fechou).
- **Funções:** publicar de novo a versão da `main` (fazer junto com o assistente, para não misturar versões).
- **Banco:** restaurar o backup do passo 2 **apaga o que foi gravado depois da troca**. Só fazer junto com o assistente: os comandos dependem do que deu errado.
