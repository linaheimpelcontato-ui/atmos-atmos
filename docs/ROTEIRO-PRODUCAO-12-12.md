# Roteiro de produção — bloco de 12/12/2026

Decisões #30 a #33: guias, regras de cadastro, melhorias do financeiro e site prioridade 1.
Você roda tudo no seu terminal, na pasta do projeto (`cd ~/Projects/atmos`). Senhas e tokens não passam pelo assistente.

**A ordem importa.** O banco vai antes do site. O site novo lê colunas que só existem depois das migrations: se o site for publicado antes, a tela de Guias e o editor de propostas dão erro.

## 0. Pegar a branch com tudo

```bash
git fetch && git checkout feat/perfil-pagamentos-dados && git pull
```

Esta é a última branch da fila e contém as anteriores: `feat/carga-cadastro`, `feat/site-prioridade-1`, `feat/site-prioridade-2`, `feat/proposta-visual-a` e `feat/perfil-fichas`. Por isso o passo 1 aplica as 11 migrations de uma vez: as 6 abaixo, as 2 da prioridade 2 (passo 5b), a da proposta visual (5c), a das fichas (5d) e a dos pagamentos e Meus dados (5e).

## 1. Banco: 6 migrations novas

Primeiro o ensaio, que não grava nada:

```bash
supabase db push --dry-run
```

Tem que listar só estas 11 (as 5 últimas estão nos passos 5b a 5e):

- `20261212100000_guides_supplier_link`: guia ligado ao fornecedor.
- `20261212110000_public_catalog_price_on_request`: "Sob consulta" chega ao site.
- `20261212120000_finance_title_supplier_v2`: ligar fornecedor a uma conta já criada.
- `20261212130000_finance_error_detail_v2`: o erro diz qual campo revisar.
- `20261212140000_quote_request_number`: número do pedido ATM-0001…
- `20261212150000_profiles_manychat_contact`: código do ManyChat no cadastro.

Se a lista bater, aplique:

```bash
supabase db push
```

## 2. Função `finance-api` (rota nova e mensagens de erro)

```bash
supabase functions deploy finance-api --use-api
```

## 3. Carga do cadastro, Partes 3 e 4: guias e regras

O mesmo script das Partes 1 e 2. Ele pede o e-mail e a senha, e a senha aparece como `*`.

Ensaio:

```bash
node backend/scripts/catalog-load.mjs "$HOME/Downloads/ATMOS_Base_Dados_e_Regras_VERSAOFINAL.xlsx" --target=prod
```

O que esperar no ensaio:

- **Guias:** os 29 da planilha. Os que já existem em produção aparecem como "completados".
- **Ligações guia × cachoeira:** até 1.596.
- **Produtos:** cerca de 132 "atualizados", porque recebem os campos de regra (comissão, modalidade, lanche, grupo mínimo dos wraps, Socorrista sob consulta).

Me mande o resumo antes de seguir.

Carga de verdade:

```bash
node backend/scripts/catalog-load.mjs "$HOME/Downloads/ATMOS_Base_Dados_e_Regras_VERSAOFINAL.xlsx" --target=prod --apply
```

Conferência: rode o ensaio de novo. Tem que dar 0 novos, 0 atualizados e 0 ligações novas.

## 4. Login com Google voltando para a página certa

No painel do Supabase (projeto atmos-PRD), abra **Authentication → URL Configuration → Redirect URLs** e inclua:

- `https://atmos.tur.br/**`
- `https://www.atmos.tur.br/**`

Sem isso, o login com Google continua voltando para a home, mas nada quebra.

## 5. Site

Os dois PRs entram na `main` nesta ordem, cada um pelo botão Merge do GitHub. A Vercel publica sozinha.

1. **`feat/carga-cadastro` → `main`.** Cadastro, guias, regras e melhorias do financeiro.
2. **`feat/site-prioridade-1` → `main`.** Site, prioridade 1. Abra este PR com base `feat/carga-cadastro`. Depois do merge do primeiro, o GitHub muda a base para `main` sozinho.

## 5b. Site, prioridade 2 (branch `feat/site-prioridade-2`, empilhada na prioridade 1)

São mais 2 migrations: `20261212160000_site_priority2` e `20261212170000_public_catalog_itinerary_audience`. Se a prioridade 2 já estiver nesta branch quando você rodar o passo 1, o `db push` aplica as 8 de uma vez.

Depois do merge da prioridade 1, faça o merge do PR `feat/site-prioridade-2` → `main`.

## 5c. Proposta visual, parte A (branch `feat/proposta-visual-a`, empilhada na prioridade 2)

Mais 1 migration: `20261212180000_proposal_itinerary_texts`, com o itinerário do dia e os textos padrão. Depois do merge da prioridade 2, faça o merge do PR `feat/proposta-visual-a` → `main`.

**Conferir:**
- em Configurações aparecem os "Textos padrão da proposta";
- no editor, cada dia mostra o "Itinerário do dia".

## 5d. Perfil, fichas dos participantes (branch `feat/perfil-fichas`, empilhada na proposta visual)

Mais 1 migration: `20261212190000_trip_participants`. Depois do merge da proposta visual, faça o merge do PR `feat/perfil-fichas` → `main`.

**Conferir:**
- o cliente de uma proposta assinada, logado com o mesmo e-mail do cadastro, vê "Minhas viagens" no perfil;
- no editor dessa proposta aparece "Quem vai · fichas".

## 5e. Perfil, pagamentos e Meus dados (branch `feat/perfil-pagamentos-dados`, empilhada nas fichas)

Mais 1 migration: `20261212200000_profile_payments_details`. Depois do merge das fichas, faça o merge do PR `feat/perfil-pagamentos-dados` → `main`.

**Conferir:**
- o organizador vê as parcelas da viagem no perfil;
- o botão Pagar mostra a chave Pix cadastrada em Financeiro → Configurações → Cobrança.

## 6. Conferir, só olhando

- **Site:**
  - nenhum "sinal de R$ 1.500" nos Termos nem no formulário;
  - um roteiro com "Dia 1" aparecendo uma vez por dia.
- **Pedido de teste com o seu WhatsApp:**
  - o resumo termina com "Pedido nº ATM-…";
  - o pedido aparece em Pedidos no painel com o número.
- **Painel → Guias:** abrir um guia e ver o campo "Fornecedor (dados fiscais e bancários)" preenchido.
- **Painel → Contas a pagar:**
  - conta "A verificar" com o botão de caminhão "Ligar fornecedor";
  - ao ligar, a pendência fecha.

## Volta atrás

- **Site:** na Vercel, promover o deploy anterior.
- **Banco:** as 6 migrations só acrescentam colunas e funções. Nada é apagado e os dados antigos continuam iguais, então o site anterior funciona com elas no banco.
