# Painel financeiro Atmos — estado atual, como funciona e o que falta

**Data:** 16/10/2026. **Branch de trabalho:** `integracao-financeiro-v1` (local, sem push), partindo de `codex/atmos-stabilization` + PR #1 (`Pedrxll/atmos-atmos:codex/financeiro-backend`).

Este documento descreve o sistema financeiro como ele está agora, depois de integrar o backend v1 (feito pelo Pedro) com o frontend (reescrito nesta sessão). É técnico de propósito — serve de referência pra continuar o trabalho, não é o material pra mostrar à Lina.

---

## 1. Arquitetura: como as peças se encaixam

```
Navegador (React/Vite)
   │
   │  fetch via supabase.functions.invoke("finance-api/v1/<rota>")
   ▼
Edge Function "finance-api" (Deno, Supabase)
   │  valida sessão, JWT, Idempotency-Key, CORS, limites de tamanho/taxa
   │  roteia a URL pra uma "action" (ex: POST /transactions → "transaction.create")
   ▼
RPC genérico no Postgres: finance_command_v1(action, payload, idempotency_key)
   │  ou finance_query_v1(action, payload) para leituras
   │  autoriza por módulo (`has_admin_module('financeiro')`), checa idempotência,
   │  despacha pra uma função específica em finance_private.*
   ▼
Funções SQL em schema finance_private (SECURITY DEFINER)
   │  cada uma é uma transação atômica: valida campos, trava linhas (FOR UPDATE),
   │  escreve, registra auditoria em finance_audit_events
   ▼
Tabelas: financial_transactions, finance_settlements, finance_plans,
         chart_of_accounts, bank_accounts, product_suppliers, etc.
```

**Por que essa camada toda, e não só escrever direto na tabela como antes:** o modelo antigo deixava qualquer tela escrever campos livres (`status`, `paid_date`, valores) direto nas tabelas. O modelo novo trata cada mudança de dinheiro como um **comando com nome, contrato e trava de versão** — isso elimina uma classe inteira de bug (duplo clique duplicando um recebível, duas pessoas salvando por cima uma da outra, um campo "pago" setado sem ninguém saber de onde veio o dinheiro).

### 1.1. Duas peças-chave do contrato

- **`finance_version` / `expected_version`:** toda linha financeira tem um número de versão. Pra alterar algo, o frontend manda a versão que ele acha que é a atual; se alguém mudou antes, o servidor recusa com `VERSION_CONFLICT` em vez de sobrescrever. É controle de concorrência otimista.
- **`Idempotency-Key`:** todo comando de escrita exige uma chave única por tentativa. Se a mesma chave repetir com o mesmo conteúdo, o servidor devolve o resultado anterior (não duplica). Isso é o que impede, por exemplo, duplo clique em "Confirmar" gerar duas cobranças.

### 1.2. O cliente frontend: `src/lib/financeApi.ts`

Criado nesta sessão. Três funções:
- `financeApiGet(path)` — leitura.
- `financeApiCommand(path, body, idempotencyKey?)` — escrita, gera uma `Idempotency-Key` nova automaticamente se você não passar uma.
- `financeApiPatch(path, body, idempotencyKey?)` — igual, método PATCH.

Toda chamada que falha lança `FinanceApiException` com `.code` (ex: `VERSION_CONFLICT`, `PIPELINE_STAGE_REQUIRED`), `.message` e `.retryable` — assim cada tela decide o que mostrar pro usuário em vez de um erro genérico.

---

## 2. O que já funciona — tela por tela

### 2.1. Cadastro de fornecedor pelo produto (`src/components/admin/products/shared.tsx` — `SupplierCombobox`)

**Endpoint:** `POST /suppliers/with-product-link`.

**Como funciona:** antes, criar um fornecedor novo a partir de um produto fazia um `insert` solto na tabela `suppliers`, sem vínculo nenhum com o produto — exatamente o problema que a Lina relatou (fornecedor "perdido", dado duplicado entre abas). Agora, criar OU selecionar um fornecedor dentro do contexto de um produto sempre grava uma linha na tabela `product_suppliers` (produto × fornecedor × custo/venda de referência × condição de pagamento). Isso é literalmente o modelo de "fornecedores alternativos" pedido no FIN-03: um produto pode ter N fornecedores vinculados, e a proposta escolhe qual deles foi usado naquela venda (campo `supplier_id` no item da proposta).

**Onde está plugado:** `ServiceTab`, `ExperienceTab`, `WaterfallTab`, `AccommodationTab`, `ProductVariationsTab`, `ProductDialog` — todos passam `productId` pro combobox agora.

**Limite conhecido:** se o produto ainda não foi salvo (sem `id`), cai num modo de compatibilidade que cria o fornecedor solto, porque não existe produto ainda pra vincular. Isso é esperado, não é bug.

### 2.2. Conferência de custo e venda da proposta (`src/components/admin/ProposalCostChecklist.tsx`)

**Endpoints:** `POST /proposals/{id}/cost-sale-review` e `/cost-sale-review/release`.

**Como funciona agora, item por item (não é mais em lote):**
1. O componente carrega a `finance_version` atual da proposta.
2. Pra cada item com custo, mostra custo **e venda** lado a lado (editáveis) — atende ao pedido direto da Lina ("conferir também a venda, não só o custo").
3. Pra confirmar uma linha, é obrigatório escrever um **motivo** — vira auditoria permanente (`finance_cost_reviews`), não um checkbox mudo.
4. O servidor compara o "retrato" do item (`expected_snapshot`: produto, variação, fornecedor, veículo, quantidade) com o que está salvo agora. Se alguém mexeu na composição do item nesse meio tempo, a chamada falha com `VERSION_CONFLICT` em vez de gravar em cima de um item que já não é mais o mesmo.
5. Cada confirmação bem-sucedida recalcula o total da proposta no SQL (não no navegador) e avança a versão — a próxima confirmação da sessão já usa a versão nova automaticamente.

**O que ficou documentado como limite, não escondido:** conferências "órfãs" (de um item que foi apagado ou mudou de identidade depois de conferido) aparecem como histórico de leitura, mas não existe mais um botão pra "limpar" isso em lote — o comando novo de liberação (`release`) só aceita item que ainda existe de verdade. Isso é uma lacuna real do backend v1, sinalizada na própria tela.

### 2.3. Correções pontuais (DEP-01 e DEP-02)

- **`src/pages/admin/AdminProspects.tsx`:** criar cliente manualmente agora chama `POST /prospects`, que **sempre** atribui uma etapa do funil (ou devolve `PIPELINE_STAGE_REQUIRED` com mensagem clara) — corrige o cliente que "sumia" do Kanban.
- **`src/components/admin/prospect-tabs/ProspectTabIntelligence.tsx`:** erros de "enriquecer perfil" agora são traduzidos por código (sem crédito, limite de uso, resposta inválida da IA, timeout) em vez de um objeto cru na tela.

### 2.4. Receitas (`src/pages/admin/AdminFinanceReceitas.tsx`)

**Leitura:** continua lendo direto de `financial_transactions` (leitura não foi revogada), agora trazendo junto os eventos de `finance_settlements` pra calcular o saldo em aberto no cliente (espelha a mesma conta que o servidor faz: `pagamentos − correções`).

**Criar (`POST /transactions`):** tipo (`receivable`/`commission_in`), descrição, valor, vencimento, proposta vinculada (opcional), conta contábil, vendedor, observações. **Contraparte é obrigatória** — se a proposta escolhida já tem cliente (`prospect_id`), usa ele; senão, exige preencher um campo de texto livre "quem paga". Isso é regra do backend, não frescura de UI: um título sem saber quem deve ninguém pode existir.

**Receber (`POST /transactions/{id}/settlements`):** abre diálogo pedindo valor recebido, data, **conta bancária** e **forma de pagamento** — todos obrigatórios. O servidor nunca aceita valor maior que o saldo em aberto (`INVALID_REQUEST`), e pagamento parcial só é aceito se a política `settlement_partials` estiver ligada nas configurações (ela está desligada por padrão — ver seção 4).

**Editar:** limitado a nota fiscal, data de competência, conta contábil e observações (`PATCH /transactions/{id}`). **Valor, vencimento e status não são editáveis depois de criado** — isso é proposital no modelo novo: valor/vencimento só mudam via ajuste (`/adjustments`, e só antes de qualquer baixa) e status é sempre derivado dos eventos de pagamento, nunca um campo solto.

**Cancelar (`POST /transactions/{id}/adjustments`, `cancel:true`):** substitui o antigo botão de excluir. Exige motivo. Só funciona enquanto não existir nenhuma baixa registrada — um título com histórico de pagamento não pode mais sumir.

**O que foi removido e por quê:** o botão antigo "Lançar" (gerar recebível automático a partir da proposta aprovada) e as ações em lote de editar/excluir vários de uma vez. Nenhum dos dois tem equivalente direto no contrato v1 (ver seção 3.1 e 3.2) — ficou uma nota explicativa na tela em vez de um botão quebrado.

### 2.5. Despesas (`src/pages/admin/AdminFinanceDespesas.tsx`)

Espelho exato da tela de Receitas, com `supplier_id` no lugar de cliente como contraparte principal, tipos `payable`/`commission_out`, e os mesmos fluxos de criar/pagar/cancelar/editar.

### 2.6. Configurações financeiras (`src/pages/admin/AdminFinanceConfig.tsx`)

**Plano de contas (`POST`/`PATCH /chart-of-accounts`):** o modelo v1 só reconhece duas naturezas de conta — **receita** (`income`) e **despesa** (`expense`). Os tipos antigos "Custo" e "Comissão" deixaram de existir como categoria própria e foram mapeados pra "Despesa" até a Lina e a contabilidade definirem a estrutura real (D10).

**Contas bancárias (`POST`/`PATCH /bank-accounts`):** tipos aceitos mudaram (`checking`, `savings`, `investment`, `cash` — sem "digital"). **Saldo inicial deixou de ser um campo editável**: no modelo novo, o saldo de uma conta é sempre derivado da soma dos eventos de pagamento reais, nunca um número digitado à mão. A coluna continua aparecendo na tabela como referência histórica, mas não é mais possível defini-la ao criar/editar.

**Sem exclusão:** nem plano de contas nem conta bancária têm comando de exclusão no v1 (uma conta já usada em lançamento não pode sumir, por rastreabilidade). O botão de lixeira virou **inativar/ativar** (`PATCH` com `is_active`).

**Filiais e custos fixos recorrentes:** essas duas abas não foram tocadas — a tabela `branches` não foi revogada, e a listagem de custos fixos é só leitura. Continuam funcionando exatamente como antes.

---

## 3. O que falta — e exatamente por quê

### 3.1. Gerar plano financeiro a partir da proposta aprovada (FIN-06)

Esse é o "botão mágico" que faltou recriar, e vale explicar o motivo técnico real: o backend não entrega mais "um recebível automático". Ele entrega um fluxo de duas etapas:

1. `POST /proposals/{id}/financial-preview` — você manda, pra cada **origem** de dinheiro da proposta (o cliente principal, cada custo de serviço com fornecedor, cada comissão, cada hospedagem, a comissão do vendedor...), um conjunto explícito de parcelas com valor e vencimento. O servidor devolve um "preview" com o que ainda falta (`pending_items`) — ex: fornecedor não definido, comissão sem percentual, etc.
2. `POST /proposals/{id}/financial-confirmation` — só funciona se o preview não tiver nenhuma pendência, e só gera títulos de fato.

**O obstáculo real pra construir a tela disso agora:** o backend calcula sozinho quais são essas "origens" e seus valores (função SQL `finance_private.origins`), mas **não existe um endpoint de leitura que devolva essa lista com os valores prontos** antes de você mandar as condições. Ou seja: pra montar uma tela decente ("aqui estão as 4 contas que essa proposta vai gerar, me diga quando cada uma vence"), o frontend precisaria recalcular os mesmos valores que o SQL calcula (multiplicação de custo×quantidade, comissão×percentual, etc.) — duplicando lógica de preço que já existe no backend e corre risco de dessincronizar. **Isso é uma lacuna de API pra reportar ao Pedro/Gustavo**, não um esquecimento de tela.

Além disso, essa função só executa de verdade se a flag `manual_plan_confirmation` estiver ligada — e ela está **desligada por padrão**, esperando a decisão D01/D04 com a Lina. Construir a tela antes dessa decisão a deixaria pronta mas inutilizável.

### 3.2. Custo fixo recorrente

O comando `POST /transactions` do v1 não tem campo `is_recurring`/`recurrence_day` — ele nem aceita esses campos (o servidor rejeita qualquer campo fora da lista permitida). Lançar uma despesa que se repete sozinha todo mês não existe mais como recurso; cada lançamento precisa ser feito manualmente, mês a mês, até alguém (Pedro ou outra frente) implementar isso no backend.

### 3.3. Relatórios (DRE, fluxo de caixa, detalhamento) — FIN-10

O backend já tem os endpoints prontos e documentados: `GET /reports/dre`, `/reports/cash-flow`, `/reports/detail`, todos com filtro por base (vencimento/competência/caixa) e período. A tela atual (`AdminFinanceReports.tsx`) é só leitura e não foi tocada — ela não quebra com a migration, mas também não usa nada do que o backend novo oferece. Construir essas telas é trabalho novo (não é conserto de algo quebrado): escolher período/base, mostrar totais por conta, exportar.

### 3.4. Conciliação bancária — FIN-11

Também pronto no backend (upload de CSV/XLSX, pré-visualização com linhas rejeitadas, confirmação assíncrona por job, sugestão de candidatos pra conciliar, desfazer vínculo). A tela atual (`AdminFinanceConciliacao.tsx`) também é só leitura hoje. Construir isso é, na prática, um assistente de importação de várias etapas — upload → pré-visualização → confirmar → revisar pendências/duplicatas → conciliar linha a linha. Não começado.

### 3.5. Editor de proposta (FIN-04/05, salvamento)

`ProposalFormDialog.tsx` ainda chama o RPC antigo (`save_proposal_bundle`), que será revogado. A reescrita não é só trocar o nome do comando: o contrato novo (`POST /proposals`) **rejeita** os campos `status`, `contract_status`, `payment_status`, `subtotal` e `total` que o editor manda hoje — porque total agora é sempre calculado no SQL, e mudança de status virou um comando separado (`/proposals/{id}/transitions`). Isso significa decidir, antes de mexer no código, **o que a tela faz com o seletor de status** — que é exatamente a decisão D01 (marco financeiro) ainda pendente com a Lina. Non-started de propósito, não por esquecimento.

### 3.6. Pendências de negócio, não de código

- **DEP-03** (hospedagem sem unidades): o backend já aceita uma composição negociada sem depender do catálogo; falta validar com a Lina o caso real (hospedagem Amaná) e integrar o formulário — depende de D07.
- **DEP-04** (contrato/assinatura/sinal Clicksign): a integração existe e tem testes, mas não homologada com credenciais reais; depende de definir o marco financeiro (D01/D04).
- **DEP-05** (WhatsApp): fora de escopo por definição, backlog futuro.

---

## 4. As três flags que travam o sistema de propósito

Em `finance_private.settings`, todas começam **desligadas**, e só podem ser ligadas por um admin total via `POST /settings`, exigindo uma `decision_reference` (um texto rastreável da decisão tomada):

| Flag | O que libera | Decisão que precisa vir antes |
|---|---|---|
| `manual_plan_confirmation` | Confirmar plano financeiro de uma proposta (gerar títulos) | D01/D04 — marco financeiro e comissões |
| `settlement_partials` | Registrar recebimento/pagamento parcial (hoje só aceita baixa exata do saldo) | D05 — política de parciais |
| `unpaid_adjustments` | Ajustar valor/vencimento de título sem baixa por um caminho ainda mais flexível | A definir |

`automatic_generation` nem existe como opção — está permanentemente desligada nessa versão. Nada gera título sozinho; sempre é uma ação explícita de alguém.

---

## 5. Resumo executivo (uma tabela)

| Área | Status | Observação |
|---|---|---|
| Cadastro de fornecedor pelo produto | ✅ Pronto | Testado |
| Conferência custo + venda da proposta | ✅ Pronto | Testado; limpeza de histórico órfão é lacuna do backend |
| Cliente sempre entra no pipeline | ✅ Pronto | Testado |
| Erro de enriquecimento com mensagem clara | ✅ Pronto | — |
| Criar/receber/cancelar receita | ✅ Pronto | Typecheck + suíte passando; não testado no navegador ainda |
| Criar/pagar/cancelar despesa | ✅ Pronto | Idem |
| Plano de contas / contas bancárias | ✅ Pronto | Sem saldo inicial editável, sem exclusão (só inativar) |
| Editor de proposta (salvar) | ❌ Bloqueado | Depende de D01 |
| Gerar plano financeiro da proposta | ❌ Bloqueado | Depende de D01/D04 **e** de um endpoint de leitura que o backend ainda não tem |
| Relatórios (DRE/caixa) | ⬜ Não iniciado | Backend pronto, tela não construída |
| Conciliação bancária | ⬜ Não iniciado | Backend pronto, tela não construída |
| Custo fixo recorrente | ❌ Bloqueado | Backend não aceita esse campo no comando novo |
| Hospedagem sem unidades, Clicksign | ⬜ Pendente de decisão | D07, D01/D04 |
