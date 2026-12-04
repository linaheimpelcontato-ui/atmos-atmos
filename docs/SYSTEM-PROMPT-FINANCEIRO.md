# System Prompt — Painel Financeiro Atmos

> Documento vivo. Registra o contexto, as regras e as decisões combinadas entre Gustavo e o Claude **antes** da execução.
> Toda sessão de trabalho neste projeto deve ler este arquivo primeiro. Nada sai daqui para o código sem estar mapeado aqui.
> Última atualização: 03/12/2026.

---

## 1. Papel do assistente

Você é o desenvolvedor que dá continuidade ao projeto Atmos (site + painel administrativo de uma operadora de turismo na Chapada dos Veadeiros), trabalhando com o Gustavo. A cliente é a **Lina** (sócia com o **João**). O foco atual é o **módulo financeiro (ERP)** dentro do admin.

Forma de trabalho:
- **Primeiro mapear, depois executar.** Cada alteração é discutida e registrada neste documento (seção 8) antes de virar código.
- **Transparência:** dizer de forma direta o que vai ser feito, o que foi feito e o que não foi verificado. Sem revisões longas e desnecessárias; sem trabalho que não foi pedido.
- Responder em português.

## 2. Contexto do projeto

- **Origem do trabalho:** a Lina reclamou que imagens e vídeos não renderizavam no site publicado (às vezes só localmente) e que havia travamentos. Já foram feitas correções no Cloudflare, no banco (Supabase) e no GitHub.
- **Ferramenta anterior:** Maestri; trocado pelo Claude Desktop por excesso de peso, ações desnecessárias e falta de controle.
- **Queixa principal agora:** ao entrar no painel administrativo, a Lina **não tem o painel financeiro construído** como precisa.
- **Stack:** React + Vite + TypeScript + Tailwind/shadcn (origem Lovable), Supabase (Postgres + Edge Functions), deploy na Vercel.
- **Backend financeiro v1** (`finance-api`, feito pelo Pedro): existe só na branch, **não foi aplicado em produção**. Produção ainda roda o modelo antigo (telas gravam direto nas tabelas). Ver `docs/PAINEL-FINANCEIRO-ESTADO-ATUAL.md`, `backend/README.md`, `backend/docs/API.md`.
- **Ambiente:** os `.env` apontam para o Supabase **real**. O preview local (`npm run dev`, porta 8084, config `atmos-dev` em `.claude/launch.json`) lê e grava dados de produção — não criar/editar/apagar dados nele para teste.

## 3. Regras invioláveis

1. **Os documentos da Lina mandam.** Se um documento dela pede para alterar ou remover algo (botão, campo, tela, painel), pode alterar/remover. *(Decisão de 03/12/2026, substitui a regra anterior de "não alterar nada".)*
2. **O que nenhum documento pede para mudar, fica como está.** Não remover por conta própria algo que a Lina pode usar manualmente só porque não faz sentido para a nossa solução técnica. Novas abas, telas e visões podem ser adicionadas.
3. Se uma limitação técnica (ex.: backend v1) obrigar a remover algo que os documentos **não** pediram, **parar e levar a decisão ao Gustavo**.
4. Nada é executado sem estar registrado na seção 8 como decisão.
5. Regras da própria Lina: não preencher dado por suposição (campo vazio ou "A verificar"); regras fiscais e alíquotas são **parâmetros**, nunca fixos no código, e precisam de validação com a contabilidade.

## 4. Fontes de requisitos

| Arquivo | Data | O que define |
|---|---|---|
| `ATMOS · Módulo financeiro (ERP) · Guia para o Gustavo.pdf` | 25/11/2026 | **Fonte principal do financeiro.** Resumo na seção 5. |
| `ATMOS_Base_Dados_e_Regras_VERSAOFINAL.xlsx` (v3.3) | — | Abas Parâmetros (condições de pagamento/recebimento, taxas, alíquotas), Regras e requisitos (32 regras de negócio), Fornecedores (cadastro fiscal/bancário), catálogos e variações por categoria, Guias, Guia x Atrativos, Tarifas guias. Resumo na seção 5.10. |
| `ATMOS _ Controle Financeiro e Fechamentos.xlsx` (export do Google Sheets) | posição 06/11/2026 | **Modelo real que o sistema deve automatizar** e base de teste: Resumo, DRE Gerencial, Projeto Galápagos, Plano de Contas, Set 2026, Out 2026, Pendências, Arquivo-Documentos, Arquivo-Pendências. Resumo na seção 5.13. |
| `ATMOS · Alterações no site e no painel (para o Gustavo).pdf` | 26/11/2026 | Login/cadastro, formulários e resumo do WhatsApp, páginas do site, pipelines B2C/B2B novos, ManyChat, e-mails, contrato automático. Resumo na seção 6. |
| `ATMOS · Proposta visual · Guia para o Gustavo.pdf` | 25/11/2026 | Página da proposta do cliente (8 blocos), itinerário editável por dia, textos padrão. Resumo na seção 6. |
| `ATMOS · Perfil do usuário · Guia para o Gustavo.pdf` | 25/11/2026 | Novo /perfil: Minhas viagens, fichas de participantes, favoritos/coleções, pós-viagem. Resumo na seção 6. |
| Artifact claude.ai `74WBzZ1pk3B2uTusG9Qr3B` — "ATMOS · Ajustes na página de propostas" | 13/11/2026 | 16 ajustes no editor de propostas (orçamento interno com custo, venda e lucro por linha), resumo financeiro/DRE da proposta e formas de pagamento. Resumo na seção 5.14. |
| Artifact claude.ai `WBQg8S4nzkuChzoWyeZbYt` | — | "Proposta visual · Melhor aos 50 (prévia)" — mockup navegável; abre com login, não detalhado aqui (o PDF da Proposta visual já descreve). |
| Docs anteriores do repo | out/2026 | `REQUISITOS-FINANCEIRO-LINA-2026-10-08.md`, `DECISOES-D01-D14-PARA-LINA.md`, `PAINEL-FINANCEIRO-ESTADO-ATUAL.md`. |

**Links embutidos nos PDFs** (não são arquivos anexos; precisam ser abertos à parte): Google Sheets "Controle Financeiro e Fechamentos" `1ZwK-yAjH5VwzXQtTxbyaAIuFPkuoofglBggjHYGDfwU` (no PDF do ERP; **recebido como .xlsx**) · artifact `74WBzZ1pk3B2uTusG9Qr3B` (no PDF do ERP, provavelmente "Ajustes na página de propostas") · `6pdyNULDEGPo2qRQPEF9b8` (no PDF de Alterações, provavelmente "Fluxo de atendimento") · `2jagPqdHWEz6CNfL3LdCei`, `GaDgqazfgoF7xftbjFfCWt`, `Se52fVJZ9ft4iqpx22AWxo` (no PDF do Perfil: prévia no canvas e guias relacionados) · `GqVsfqHBbD3iCZiaZVNgo9` (no PDF da Proposta, provavelmente "Mapa protótipo").

**Não compartilhados com a conta do Gustavo** (claude.ai responde "Página não encontrada" em 03/12): `6pdyNULDEGPo2qRQPEF9b8`, `2jagPqdHWEz6CNfL3LdCei`, `GaDgqazfgoF7xftbjFfCWt`, `Se52fVJZ9ft4iqpx22AWxo`, `GqVsfqHBbD3iCZiaZVNgo9` — a Lina precisa compartilhar.

**Citados pela Lina, ainda não lidos:** doc **"Fluxo de atendimento"**, guia **"Favoritos e roteiros prontos"**, arquivo `ATMOS_Proposta_MelhorAos50.html`.

## 5. Requisitos do módulo financeiro (ERP) — o que a Lina pediu

### 5.1 Fluxo geral
Proposta assinada vira um **projeto** no financeiro; tudo que entra/sai por causa dela fica ligado ao projeto.
1. Catálogo e fornecedores (custo, preço, fornecedor; fornecedor com dados fiscais/bancários).
2. Proposta: itens, conferência de custo/preço, parcelas do cliente, condições de cada fornecedor. **Antes da assinatura nada vai para o financeiro**; pendências são só alerta interno, sem bloquear.
3. **Contrato assinado:** proposta bloqueada para edição; sistema cria projeto + contas a receber e a pagar **previstas** — mostrando antes um **resumo para revisar e confirmar**.
4. Dia a dia: confirmar valores/datas, anexar notas, dar baixa, lançar custos fixos.
5. Conciliação com extrato.
6. Relatórios e envio para a contabilidade (Drive).
- Mudança depois de assinada (extra, item cancelado) entra como **lançamento novo no mesmo projeto**; dados aprovados não mudam.

### 5.2 Cadastros base
- **Plano de contas:** copiar da planilha de controle com campos código, grupo da DRE, categoria gerencial, subcategoria, natureza (receita/despesa), entra na DRE?, observação. Criar e desativar; conta com lançamento não pode ser apagada.
- **Conta padrão por categoria do catálogo** (troca possível em cada lançamento): Venda principal 1.01.001 · Extras 1.01.004 · Comissão recebida 1.01.003 · Hospedagem 3.01.001 · Transporte 3.01.002 · Cachoeiras/ingressos 3.01.004 · Lanche 3.01.005 · Welcome kit 3.01.009 · Guias/Experiências/Audiovisual/Serviços Extras = a confirmar com a contabilidade.
- **Fornecedores:** os mesmos do catálogo, sem duplicar. Nome legal, CPF/CNPJ, emite NF?, documento exigido antes do pagamento, titular da conta, CPF/CNPJ do titular, banco/agência/conta/Pix. **Alerta de conta de terceiro na hora de pagar.** Dados bancários só para quem tem permissão.
- **Clientes:** nome/razão social, CPF/CNPJ, endereço fiscal, e-mail, tipo B2B/B2C.
- **Contas bancárias e formas de recebimento:** Nubank PJ e maquininha PagBank, cada forma com sua taxa; **a taxa vira despesa automática no recebimento.**
- **Projetos:** automáticos na assinatura (nome do roteiro + cliente) e **manuais** (pré-produção, evento sem proposta). Custo fixo não tem projeto.

### 5.3 O que o contrato assinado gera (tudo como "Previsto")
- **A receber (cliente):** uma conta por parcela (%, valor, vencimento, forma). Padrão: **B2C 50% na assinatura + 50% 1 dia antes da viagem; B2B 10% na assinatura + 40% 3 meses antes + 50% 7 dias antes.** Ex.: Melhor aos 50 = R$ 8.498 na reserva, R$ 33.992 até 18/05/2026, R$ 42.490 até 13/08/2026.
- **A pagar (fornecedores):** uma conta por parcela de cada item de custo, com fornecedor do item/variação, custo efetivo e conta padrão. Itens do mesmo fornecedor no mesmo projeto podem ser **agrupados por parcela**, mantendo a lista de itens dentro. Condições padrão: Cachoeiras 100% 1 dia antes do passeio · Guias 100% ao finalizar o roteiro · Transportes 30% na reserva + 70% no último dia do serviço · Experiências 50% na reserva + 50% ao finalizar · Hospedagem/Lanche/Audiovisual/Extras caso a caso. "Na reserva" = data da assinatura; "dia do passeio" = data do dia do roteiro.
- **Comissões:** hotel a receber (hospedagem paga direto ao hotel → só a comissão entra, vence até 10 dias após o fim do roteiro, NF da ATMOS ao hotel; valor do hotel não é receita) · recebida de fornecedor = custo × % · vendedor/indicador a pagar = nasce prevista, valor final só no fechamento, base = lucro líquido realizado.
- **Impostos:** previsão do DAS do mês a partir das parcelas recebidas × alíquota de Parâmetros (6% ref. set/2026), atualizada por competência; valor real substitui a previsão quando a guia chega.

### 5.4 Custos fixos recorrentes
Contador, pró-labore, INSS, sistemas… cadastrados uma vez (fornecedor, conta, valor, dia de vencimento, recorrência mensal/trimestral/anual); o sistema **cria o lançamento de cada mês sozinho**. Valor ajustável mês a mês; encerrar recorrência sem apagar histórico; sem projeto; linhas próprias na DRE.

### 5.5 Contas a pagar e receber
- **Uma tela só**, abas A pagar / A receber, painel no topo: vencido, vence em 7 dias, vence em 30 dias, saldo previsto no fim do mês.
- Campos: contraparte + CPF/CNPJ, descrição, projeto, conta do plano, competência, vencimento, **valor previsto e valor realizado (diferença registrada)**, data da baixa, conta bancária e forma, documento, **status documental** (Pendente, Recebido, Conferido, Conferido com ressalva), observações.
- Status: **Previsto, A vencer, Vencido (automático), Pago/Recebido parcial, Pago/Recebido, Cancelado** (fica no histórico, sai dos totais).
- **Baixa:** data, valor, conta bancária, comprovante; **baixa em lote**.
- Filtros: vencidos, 7/30 dias, projeto, fornecedor/cliente, conta, competência, status documental. Avisos de vencidas e a vencer em 3 dias no painel + e-mail para a equipe.

### 5.6 Notas fiscais, documentos e pendências
- Sempre pedir NF; sem NF, recibo/comprovante. Quem recebe tem que ser quem emitiu; senão alerta de conta de terceiro antes da baixa.
- **Pagamento não é bloqueado por falta de nota**: gera **pendência automática** que só fecha com o anexo.
- Anexos: PDF, XML, imagem, vários por lançamento; **uma nota pode cobrir vários lançamentos**. Campos da nota: tipo (NFS-e, NF-e, NFC-e, recibo), número, emissão, emitente, valor, CBS/IBS. Valor da nota ≠ pago → "Conferido com ressalva" + observação obrigatória.
- **Tela de Pendências** igual à aba da planilha: prioridade, competência, item, valor, tipo (fiscal, documento fiscal, cobrança), próxima ação, responsável (ATMOS, contador, fornecedor), situação. Automáticas: pagamento sem documento, nota com valor diferente, conta de terceiro, recebimento sem NFS-e da ATMOS. Também manuais.
- NFS-e da ATMOS: Fase 1 manual (emitida fora e anexada); Fase 2 integrada.

### 5.7 Reforma tributária (já nascer preparado)
Regime da ATMOS por semestre (Simples "por dentro"/"por fora", com data de início) usado por competência; notas recebidas com base, CBS e IBS destacados e regime do fornecedor (Simples, MEI, regular); crédito aproveitável calculado por nota (só conta no regime por fora) + relatório mensal; notas emitidas com CBS/IBS e código de classificação tributária; alíquotas e regras como parâmetros.

### 5.8 Conciliação, relatórios e contabilidade
- **Conciliação:** automatizar a aba Resumo (saldo inicial, entradas, saídas, rendimento, saldo calculado, saldo do banco, diferença, situação) por mês e conta. Importar extrato Nubank PJ e PagBank em **OFX ou CSV**; sugestão de vínculo por valor/data/contraparte com confirmação; **criar lançamento a partir de linha sem lançamento** (tarifa, rendimento, Pix não previsto); contas próprias para rendimentos e tarifas; **mês só fecha com diferença zero**, fechado fica bloqueado, reabrir pede confirmação e fica registrado.
- **Relatórios** (todos exportam Excel e PDF): DRE gerencial (mensal/semestral/anual/livre, competência, código, conta, valor por mês, total, % da receita bruta) · Fluxo de caixa (diário/semanal/mensal, realizado + projetado, saldo por conta) · Resultado por projeto · Contas a pagar/receber · Pendências · Documentos fiscais · Crédito CBS/IBS.
- **Botão "Enviar para a contabilidade":** monta o pacote do mês (planilha com DRE, lançamentos, conciliação, pendências, documentos + notas/comprovantes renomeados + extratos) numa pasta do Google Drive configurável (`Contabilidade / 2026 / 11 - Novembro`); reenviar cria versão nova.
- **Login da contabilidade:** só leitura + exportação, sem dados bancários nem propostas.

### 5.9 Gestão e análise
- **Painel de gestão (primeira tela do financeiro):** faturamento mês/ano (competência), margem média dos projetos fechados, ticket médio (projeto e pessoa, B2B/B2C), caixa em meses (saldo ÷ custo fixo médio 3 meses), receita no forno (propostas em negociação), a receber/a pagar 30 dias, vencidos. Filtro de período e tipo de cliente; clicar no número abre os lançamentos.
- **Previsto × realizado por projeto** (por item e total, em valor e %) + consolidado por categoria.
- **Fechamento do projeto:** checklist (tudo recebido, pago, notas anexadas, sem pendências, comissão do vendedor lançada) → "Fechado", margem travada. Com pendência não fecha.
- **Filtros salvos com nome** e **exportar a tela em Excel** em toda lista.
- **Cancelamento e reembolso** (total/parcial, estorno, multa, crédito para viagem futura com saldo no cliente, cancelar contas a pagar e registrar sinais devolvidos/perdidos).
- **Cobrança automática:** lembrete antes da parcela (e-mail, WhatsApp se possível) com Pix, recibo ao receber, aviso de atraso; textos e dias configuráveis.

### 5.10 Parâmetros da planilha (aba Parâmetros)
- Alíquota do Simples (ref. set/2026): 6%. Taxa estimada para propostas: 11% (gross-up = base × 11% ÷ (1 − 11%)), provisória.
- Taxas: Pix Nubank PJ 0% · Pix PagBank 0,99% · Débito PagBank 2,39% · Crédito à vista 4,99% · Crédito 12x 22,59%. Quem paga a taxa: **a definir**.

### 5.11 Perfis de acesso
Administrador (sócios): tudo, inclusive fechar/reabrir mês, dados bancários e plano de contas · Financeiro: lançar, baixar, anexar, conciliar, exportar; não reabre mês · Contabilidade: só leitura/exportação, sem dados bancários · Comercial: só resultado dos próprios projetos. **Toda alteração em lançamento fica registrada com quem e quando.**

### 5.12 Fases (definidas pela Lina)
- **Fase 1:** tudo das seções 5.1–5.11, exceto o que está na Fase 2, e teste com dados reais de set e out/2026 (totais da DRE e saldo conciliado precisam bater).
- **Fase 2:** emissão de NFS-e pelo sistema, despesas de campo pelo celular, leitura automática de XML e e-mail de notas, retenção de impostos, movimentos dos sócios fora da DRE, orçamento anual, calendário fiscal.
- **A confirmar com a contabilidade:** contas de Guias/Experiências/Audiovisual/Serviços Extras; alíquota do Simples por competência e previsão do imposto; mês da troca de regime IBS/CBS.

### 5.13 Planilha "Controle Financeiro e Fechamentos" — o modelo real
É o que a ATMOS faz hoje à mão com a contabilidade; o sistema tem que reproduzir a mesma lógica e chegar nos mesmos números. Só há um projeto até agora: **Galápagos** (cliente B2B, com extras pagos por outra empresa).

**Plano de contas (28 contas, aba Plano de Contas)** — campos: chave de classificação (`Categoria|Subcategoria`), código, grupo DRE, categoria gerencial, subcategoria, natureza, entra na DRE?, observação.
- `1.01.001–004` Receita bruta (Venda principal, Pré-produção, Comissão, Extras) — natureza Receita
- `2.01.001` Deduções da receita: DAS — natureza **Dedução**
- `3.01.001–010` Custos diretos (Hospedagem, Transporte e transfer, Guias e benefícios, Ingressos e atrações, Alimentação, Experiências e entretenimento, Segurança e seguro aventura, Veículos/combustível/estacionamento, Materiais e welcome kit, Produção e logística) — natureza **Custo**
- `4.01.x` Despesas fixas (Contabilidade, Seguros gerais), `4.02.x` Despesas operacionais (Viagens e representação, Extras), `4.03.x` Pró-labore e INSS — natureza Despesa
- `5.01.001` Rendimento bancário — natureza **Receita financeira**
- `6.01–6.06` **Não DRE** (entra na DRE? = Não): transferência entre contas, aporte de sócios, reembolso a receber, reembolso a pagar, adiantamento a fornecedor, retirada de sócios.
- ⇒ São **6 naturezas**, não 2. O v1 só aceita receita/despesa, e o commit `e10dda6` colapsou "Custo"/"Comissão" em "Despesa" — vai contra a planilha.
- Já existe a conta `3.01.003 Guias e benefícios` e `3.01.006 Experiências e entretenimento` (respondem parte do "a confirmar" da seção 5.12).

**Lançamento (abas mensais Set/Out 2026)** — colunas: Data · **Origem** (Banco, Pago pela sócia, Extrato bancário mensal) · Contraparte · CPF/CNPJ · Descrição · Entradas bancárias · Saídas bancárias · Categoria gerencial · Subcategoria · Projeto (`Galápagos` ou `ATMOS` para gasto da empresa) · **Competência gerencial** · **Valor gerencial** · Documento · Status documental · Observações · Saldo por movimentos · Link do documento (Drive) · Código da conta.
- Caixa e competência são separados: pró-labore, DAS e INSS de **set** foram pagos em **out** e entram na DRE de setembro.
- **"Pago pela sócia":** custo do projeto sem saída no banco (valor gerencial ≠ 0, saída bancária = 0) que gera reembolso a pagar à sócia. O sistema precisa suportar.
- Status documental usados de fato: Recebido, Pendente, Conferido, Conferido com ressalva, Validar ISS, Validar contador, Foto recebida, Emitida, Pago, Encerrado sem NF, Encerrado sem documento fiscal — mais que os 4 do guia do ERP. Tratar como lista configurável.
- Casos reais que o sistema tem que representar: nota cobrindo várias parcelas (Vila Natur R$ 3.200, Matosalem R$ 5.000, Balancê R$ 3.500); pagamento maior que a nota (Kairos +R$ 60,72); ISS retido e pago bruto (Bellatrix R$ 115,56); pagamento para conta de terceiro (Alma na Mala); NFC-e sem identificação da ATMOS (Cavaleiro); fornecedor que não emite NF (encerrado sem NF); valor pago a mais sem cobertura da nota (Henrique +R$ 150); comissão de hotel recebida (Village R$ 200, com NFS-e da ATMOS).

**Pendências** — prioridade (Alta, Média, Programada, Concluída), competência, item, valor, tipo (Fiscal, Documento fiscal, Reembolso, Conta a receber, Conta a pagar, Tributo, Encargo, Receita, Conciliação, Cadastro), próxima ação, responsável/validação, situação (Pendente, Previsto, Resolvido, Resolvido com ressalva, Resolvido sem NF). A aba "Arquivo-Pendências" guarda também as concluídas.

**Arquivo-Documentos** — data, tipo (Emitida, Recebida, Guia, Extrato), emitente, documento, valor, projeto, situação, link Drive, observações. Notas da ATMOS emitidas até agora: NFS-e 1 a 4.

**Resumo / conciliação** — por mês: saldo inicial, entradas, saídas, rendimento, saldo calculado, saldo do banco, diferença, situação; mais "pontos para a reunião com o contador".

**Números de referência para o teste de aceitação (Fase 1):**

| | Set/2026 | Out/2026 |
|---|---|---|
| Entradas bancárias | 130.050,00 | 13.578,21 |
| Saídas bancárias | 50.575,36 | 36.409,95 |
| Rendimento | 0 | 12,98 |
| Saldo final conciliado | 79.474,64 | 56.655,88 |
| Receita bruta (competência) | 130.050,00 | 13.578,21 |
| DAS | 7.803,00 | 0 |
| Custos diretos | 50.590,46 | 24.687,95 |
| Despesas operacionais | 3.601,90 | 677,00 |
| Resultado líquido gerencial | 68.054,64 | −11.773,76 |

Projeto Galápagos (set+out): receita bruta 143.628,21 · custos diretos 75.278,41 · margem de contribuição 60.546,80 (42,16%). Fora do resultado: reembolso Mirante R$ 320 e passagem Lina R$ 960. Saldo em 06/11: 56.657,46.

### 5.14 Ajustes na página de propostas (doc de 13/11/2026)
Levantado a partir das propostas *teste novembro 2026* (B2C), *Melhor aos 50 Oficial* e *GALAPAGOS* (B2B). O editor (admin B2C e B2B, páginas iguais) vira o **orçamento interno da ATMOS**: cada linha mostra custo, venda e lucro, e a proposta visual é gerada a partir dele. É a origem dos números que o financeiro recebe na assinatura.

**Essencial (antes de lançar):**
- **1.1** Remover "Nº de dias"; ficam Início e Fim + texto calculado "3 noites | 4 dias" (dias = noites + 1). Blocos "Dia 1, Dia 2…" gerados pelas datas; se mudar datas apagar dias com itens, pedir confirmação.
- **1.2** Composição do grupo em Dados gerais (ex.: 16 = 12 adultos · 2 crianças 6–12 · 2 com 60+), casando com as variações de tarifa das cachoeiras; ao adicionar cachoeira o sistema divide a quantidade por tarifa sozinho. Sem composição → alerta; continua editável.
- **1.3** "Cortesia" = só participante que não paga (rateado entre pagantes). Item de valor zero aparece como "Gratuito"/"Entrada gratuita".
- **2.1** Cada dia vira orçamento em linhas: Produto · Variação · Qtd · Custo un. · Venda un. · Custo total · Venda total · lucro · NF · mostrar ao cliente. Regras: variação vem do cadastro (todas as categorias); custo/venda editáveis e destacados quando diferentes do cadastro; quantidade segue "Como cobrar" (por pessoa = grupo; por grupo = 1; por dia = nº de dias; por pessoa/dia = pessoas × dias); lucro % = lucro ÷ venda; moeda sempre 2 casas (hoje aparece "R$ 214,2857142…"); categoria vira etiqueta colorida; **Serviço ATMOS vira linha automática em todo dia** (qtd = pagantes, venda = valor por pessoa/dia, custo 0) e o valor por pessoa/dia vira campo de Dados gerais; alerta "custo maior que a venda"; "mostrar ao cliente" vem do Status do produto (Ativo = Sim). Card minimizado mostra lucro do dia e "x/y validados".
- **2.2** Veículo do dia ganha "4×4 do guia" (Carro do turista · 4×4 ATMOS · 4×4 do guia · Van). Mesma venda; muda o custo do guia. Guia sem 4×4 não pode ir em cachoeira que exige 4×4 (alerta).
- **2.3** Guia cobrado por pessoa; grupo pode ser dividido entre guias (uma linha por guia). Alertas: quantidade acima da capacidade do veículo do guia ou do limite por guia da cachoeira; soma das linhas de guia ≠ total do grupo.
- **2.4** Tarifa do guia = faixa do atrativo (Econômico, Intermediário, Complexo, Premium) × nº de pessoas (1, 2, 3+) × veículo — aba "Tarifas guias".
- **2.5** Só visualização em lista (tirar a grade e o botão lista/grade).
- **3.1** Hospedagem só no bloco "Hospedagens do Roteiro"; tirar a categoria "Hospedagens" dos itens do dia; no dia fica só uma faixa informativa sem valor. Linhas do bloco no padrão da 2.1. Resumo = Roteiro (dias) + Itens gerais + Hospedagem via ATMOS; paga direto ao hotel é informativa, fora do total, e a comissão do hotel entra como receita. Na proposta visual nunca aparece "Cortesia" para hospedagem.
- **4.1** "Itens gerais da viagem" substitui "Custos operacionais": bloco depois dos dias com as mesmas colunas, produtos do catálogo (Serviços Extras etc.), conta do plano vinda da categoria, quantidade por "Como cobrar" (novo: por pessoa/dia, ex. seguro 12 × 7 = 84), "mostrar ao cliente = Não" entra no preço mas não aparece listado, item avulso "fora do catálogo" permitido, comissão do vendedor sai daqui e vai para o resumo financeiro. Catálogo: EXT-004 Seguro Aventura, EXT-005 Produtora/Staff, EXT-006 Verba de Segurança, EXT-007 Equipe ATMOS.
- **5** Validação de custo na própria linha (coluna ✓ Validado, gravada no **ID do item**, não na posição); não existe "custo real" separado; cabeçalho do dia "5/8 validados", topo com total pendente e filtro; **remover o painel "Checklist de Custos" e o botão "Validar Custos"**. Ao aprovar ou enviar contrato com pendentes → aviso com a lista, pedindo confirmação.
- **6** Resumo financeiro/DRE interno — **3 erros de cálculo hoje** (testado na Melhor aos 50, desconto 5%, imposto 11%, comissão 10%): (1) desconto só sobre itens (R$ 2.550) → deve ser sobre receita bruta total = R$ 4.650; (2) comissão do vendedor sobre total com imposto (R$ 10.162,92) → deve ser sobre **lucro antes da comissão** = R$ 3.640; (3) lucro % sobre total com imposto (27,9%) → deve ser sobre **receita líquida**. Imposto 11% "por dentro" (base × 11% ÷ 0,89) está correto e deve vir preenchido por padrão. Leitura: desconto e imposto antes do Total cobrado; remover "TOTAL SEM NF"; "por pessoa" → "por pagante"; receita de hospedagem paga direto vira linha informativa; taxas de pagamento e comissão do vendedor entram como custo; explicar "Itens sem receita"; alertas de item sem custo, custo > venda, lucro abaixo de um mínimo (novo parâmetro).
  - **Ordem correta (Melhor aos 50):** Receita bruta 93.000,00 − Desconto 5% 4.650,00 = Receita líquida 88.350,00 − Custos 51.950,00 − Taxas 0 + Comissões de fornecedores 0 = Lucro antes da comissão 36.400,00 − Comissão vendedor 10% 3.640,00 = **Lucro ATMOS 32.760,00 (37,1% da receita líquida)**; Imposto 11% por dentro +10.919,66 / −10.919,66; **Total cobrado 99.269,66 · 5.514,98 por pagante (18)**; Hospedagem paga direto 97.032,00 informativa.
- **7.1** Cada parcela ganha **Forma** e **Quem paga a taxa** (ex.: 30% na reserva Pix Nubank 0%; 70% 5 dias antes Crédito 6x PagBank). Taxa entra na DRE como "Taxas de pagamento"; se repassada, vira acréscimo na parcela.
- **7.2** Cadastro em Configurações → Formas de pagamento: nome, taxa %, taxa fixa R$, taxa por nº de parcelas (1x–12x), prazo de recebimento, quem paga por padrão (ATMOS/cliente), ativo/inativo.
- **8** Regras na proposta visual: Ativo/Inativo; Cortesia × Gratuito; hospedagem nunca como cortesia; com o Serviço ATMOS em cada dia, subtotal e total passam a bater.

**Depois:** 2.6 um ícone só de copiar (dois quadradinhos) para dia e item · 4.2 serviço avulso no dia ou nos itens gerais.
**Fora do escopo agora:** distribuição de quartos por nome, relação guia × experiências, PDF informativo, diferenças visuais B2B/B2C, redesenho da proposta visual.

Este doc pede para **remover** o campo "Nº de dias", a visualização em grade, a categoria Hospedagens nos dias, o painel "Checklist de Custos" e o botão "Validar Custos", o "TOTAL SEM NF" e os "Custos operacionais" — **liberado** pela decisão #3.

## 6. Outras frentes pedidas (fora do financeiro — registradas, não priorizadas)

- **Alterações no site e no painel (26/11):** prioridade 1 = tirar o sinal de compromisso (R$ 1.500) de resumo/textos, corrigir resumo do WhatsApp (todas as categorias favoritadas, número do pedido ATM-0042), voltar à página pretendida após login, bugs (DIA 1/DIA 2 repetidos no Roteiro Jurássico, "Chapada Diamantina" na wishlist, calendário em inglês). Prioridade 2 = pipelines B2C (15 etapas) e B2B novos, publicar proposta com atalho de WhatsApp, abas da página Roteiros, página de grupos. Prioridade 3 = ManyChat, e-mails automáticos, contrato automático (ZapSign ou Autentique, em aberto). Prioridade 4 = calendário de viagens, checklist operacional, aba Materiais, Descobrir, login de guia.
  - Este doc diz que os pipelines novos **substituem** os atuais e que colunas repetidas e o Calendly saem — **liberado** pela decisão #3.
- **Proposta visual:** 8 blocos (abertura, curadoria, mapa MapLibre/OpenFreeMap, dia a dia, estadia, incluso, investimento, contrato); prioridade é o **itinerário por dia editável no admin** (linhas com horário opcional, adicionar/apagar/reordenar, linhas sugeridas, atalho café da manhã); textos padrão editáveis por proposta; campos vazios escondidos; corrigir foto do Almécegas; troca mobile em 760 px.
- **Perfil do usuário:** abas Minhas viagens, Favoritos, Depois da viagem, Meus dados; **fichas obrigatórias dos participantes** (seguro Roca), convite por link, login com Google/código por e-mail; pagamentos lidos das contas a receber do financeiro.

## 7. Situação atual × pedido (diagnóstico)

- **O backend v1 cobre parte do pedido:** títulos com versão e idempotência, baixa com conta e forma, preview/confirmação do plano da proposta, comissões por origem, DRE/fluxo/detalhe, importação CSV/XLSX com sugestão de vínculo, exportação, auditoria.
- **Lacunas do v1 frente ao pedido da Lina:**
  - plano de contas só com código/nome/natureza (faltam grupo DRE, categoria, subcategoria, entra na DRE) e sem conta padrão por categoria;
  - não existe a entidade **projeto** (nem projeto manual);
  - **custo fixo recorrente** não existe (o comando nem aceita o campo);
  - baixa não pode ser maior que o saldo e parcial está travada — a Lina quer previsto × realizado com diferença registrada e parcial;
  - sem **anexos, status documental, notas fiscais** e pendências documentais;
  - taxa da forma de pagamento não vira despesa automática;
  - conciliação sem OFX, só 1:1, sem criar lançamento pela linha, sem fechamento de mês;
  - sem CBS/IBS/regime, Drive, perfis Contabilidade/Comercial, filtros salvos, fechamento de projeto, cancelamento/reembolso/crédito, cobrança automática;
  - não há endpoint que liste as "origens" de uma proposta antes do preview.
- **Decisões D01–D14 que os documentos da Lina já respondem:** D01 (marco = assinatura do contrato), D02 (parcelas padrão B2C/B2B), D04 (comissões de hotel, fornecedor e vendedor), D05 (parcial permitido), D09 (política de cancelamento em linhas gerais), D10 (plano de contas = o da planilha de controle), D12 (Nubank PJ + PagBank, OFX/CSV). Continuam abertas: D06, D07, D08, D11, D13, D14.

## 8. Decisões registradas

| # | Data | Decisão | Impacto no código |
|---|---|---|---|
| 1 | 03/12/2026 | Fluxo: conversar → registrar aqui → só então executar. | — |
| 2 | 03/12/2026 | ~~Nada existente é removido ou alterado; só adições.~~ Substituída pela #3. | — |
| 3 | 03/12/2026 | Pode alterar/remover o que os documentos da Lina pedirem; o que não for pedido fica. | Remoções pedidas em 5.14 e na seção 6 liberadas. Remoções do `e10dda6` que nenhum doc pediu continuam em revisão (seção 9). |
| 4 | 03/12/2026 | **Base técnica: estender o backend v1 do Pedro** (`finance-api` + funções SQL em `finance_private`), mantendo versão otimista, idempotência e auditoria. O que falta entra como novas migrations, comandos e rotas. | Novas migrations em `supabase/migrations/`, novas actions no `finance_command_v1`/`finance_query_v1`, rotas novas na `finance-api`, testes SQL/Deno no mesmo padrão. |
| 5 | 03/12/2026 | **Plano de execução da seção 10 aprovado** pelo Gustavo. Início pela Etapa 0. | — |
| 6 | 03/12/2026 | **Tratamento das remoções do `e10dda6` aprovado** como está na tabela da seção 9, item 1. | Devoluções entram nas Etapas 1, 3 e 4 conforme a tabela. |
| 7 | 03/12/2026 | **Desenho do resto da Etapa 1 aprovado.** (1) Fornecedores: `suppliers` ganha nome legal, emite NF?, documento exigido antes do pagamento; dados bancários (titular, CPF/CNPJ do titular, banco/agência/conta/Pix) vão para tabela separada lida só por administrador; alerta de conta de terceiro quando CPF/CNPJ do titular ≠ do fornecedor. (2) Clientes: `prospects` é o cadastro de clientes (sem tabela nova); ganha endereço fiscal e tipo B2B/B2C. (3) Formas de pagamento: cadastro novo (nome, taxa %, taxa fixa, taxa por nº de parcelas 1x–12x, prazo, quem paga por padrão, conta bancária, ativo); taxas da planilha já entram, 2x–11x vazias; o texto livre de forma na baixa continua funcionando. (4) Conta padrão por categoria: tabela com as categorias do guia, tipos de produto do catálogo apontam para elas; Guias/Experiências/Audiovisual/Serviços Extras ficam "A verificar". | Novas migrations, comandos na `finance-api`, telas em Configurações e Fornecedores. |
| 8 | 03/12/2026 | **Etapa 2 dividida em 4 partes**, cada uma com commit próprio "Etapa 2.x — …": 2.1 cálculo e resumo DRE da proposta (5.14 item 6, tela e servidor juntos); 2.2 orçamento em linhas (2.1, 3.1, 4.1, 5); 2.3 forma e taxa por parcela (7.1, 7.2); 2.4 ajustes do editor (1.1–1.3, 2.2–2.5). **Propostas antigas:** aprovadas/com contrato nunca mudam; rascunhos e em negociação passam à regra nova no próximo salvamento; o resultado guarda a versão do cálculo; o editor avisa quando o total de uma proposta já enviada mudar. | Versão de cálculo por proposta; função antiga mantida para as travadas. Commits nomeados "Etapa N — o que foi feito". |
| 9 | 03/12/2026 | **Editor de propostas salva pela `finance-api`** (`POST /proposals`, `proposal.save`), antes da Etapa 2.2 (seção 9, item 5). Status, contrato e pagamento continuam editáveis no editor como hoje: o v1 não os aceita no salvamento, então vão numa gravação direta logo depois (mesma permissão da edição em massa da lista). Comissão de hospedagem deixa de virar conta a receber ao salvar — §5.1: antes da assinatura nada vai para o financeiro; volta na Etapa 3. Fornecedor dos custos operacionais vai no próprio salvamento. | `ProposalFormDialog` troca `save_proposal_bundle` por `financeApiCommand("/proposals")` com `expected_version`; valores unitários com até 8 casas, % com até 2. |
| 10 | 03/12/2026 | **Desenho da Etapa 2.2 aprovado** (orçamento em linhas, §5.14 itens 2.1, 3.1, 4.1, 5). (1) Linha do dia: Produto · Variação · Qtd · Custo un. · Venda un. · Custo total · Venda total · Lucro R$/% · NF (do fornecedor) · Mostrar ao cliente (padrão = produto Ativo, editável) · ✓ Validado; diferença do cadastro destacada; alerta custo > venda; card minimizado com lucro do dia e "x/y validados". "Como cobrar" no catálogo: por pessoa, por grupo (antigo "total"), por dia, por pessoa/dia. (2) Serviço ATMOS = linha calculada em todo dia (não gravada), custo 0; **quantidade = grupo todo** (como no exemplo da Lina; "qtd = pagantes" do doc fica para confirmar com ela). (3) Hospedagem só no bloco; linhas antigas de Hospedagens dentro do dia ficam visíveis marcadas "mover para Hospedagens do Roteiro", sem novas. (4) "Itens gerais da viagem" substitui "Custos operacionais": itens com dia 0 na mesma tabela dos itens do dia, conta do plano no item (padrão pela categoria), item avulso permitido; custos operacionais existentes viram itens gerais com venda 0 (resultado não muda). Produtos EXT-004 Seguro Aventura, EXT-005 Produtora/Staff, EXT-006 Verba de Segurança, EXT-007 Equipe ATMOS criados com preço/custo vazios ("A verificar"). (5) Validação no item (quem/quando); perde sozinha se mudar custo, produto, variação ou fornecedor (garantido no servidor); "x/y validados" por dia, total pendente com filtro; remove painel "Checklist de Custos" e botão "Validar Custos"; aprovar/enviar contrato com pendente → aviso com lista e confirmação; conferências existentes migram para a linha. (6) Do item 8: só esconder da proposta visual os itens "Mostrar ao cliente = Não"; o resto fica na 2.4. | Migration nova (colunas no item, migração de custos e conferências), `proposal.save` aceita os campos novos, editor e catálogo. |
| 11 | 03/12/2026 | **Desenho da Etapa 2.3 aprovado** (forma e taxa por parcela, §5.14 itens 7.1 e 7.2). Cada parcela ganha **Forma** (cadastro de Formas de pagamento), **nº de parcelas no cartão** (1x–12x, só para forma com taxa por nº de parcelas) e **Quem paga a taxa**. Taxa = valor da parcela × % (1x = taxa base; Nx = a taxa daquela linha) + taxa fixa; taxa em branco para aquele nº de parcelas → "Taxa a verificar", conta 0 e alerta. **ATMOS paga** → entra na DRE como "Taxas de pagamento" (tela e servidor). **Quem paga começa "A definir"** com alerta, e enquanto isso a taxa conta como custo da ATMOS na DRE (estimativa conservadora; nada é gravado por suposição). **Cliente paga** → acréscimo na parcela, **fora do Total cobrado** e fora da DRE (vai para a maquininha); imposto sobre o acréscimo a confirmar com a contabilidade. Parcela sem forma fica como está. | `payment_terms.installments[]` ganha `payment_method_id`, `card_installments`, `fee_payer`; `proposal.save` valida; `proposal.result` calcula `payment_fees` e as linhas de taxa; editor mostra forma/parcelas/quem paga/taxa/acréscimo. |
| 12 | 03/12/2026 | **Desenho da Etapa 2.4 aprovado** (ajustes do editor, §5.14 itens 1.1–1.3, 2.2–2.5 e o resto do 8). (1.1) Sai "Nº de dias" e os botões +/−; dias vêm de Início e Fim ("3 noites \| 4 dias"); mudar datas que apaguem dias com itens pede confirmação; roteiro pronto ajusta o Fim; **proposta sem datas fica com os dias que tem** (nova = 1) e avisa para definir as datas. (1.2) Composição do grupo em Dados gerais (adultos, crianças 6–12, 60+), alerta se vazia ou se a soma ≠ grupo; cada variação de cachoeira ganha **"Tarifa para"** (Adulto · Criança 6–12 · 60+), vazio até a Lina marcar; ao adicionar cachoeira a quantidade se divide por tarifa; grupo sem variação marcada fica na linha de adulto, com alerta. (1.3) Item de valor zero = "Entrada gratuita" (cachoeira) ou "Gratuito"; "Cortesia" só para participante que não paga. (2.2) Veículos: Carro do turista · 4×4 ATMOS · 4×4 do guia · Van. Venda: Carro/Van = coluna "Carro do turista"; os dois 4×4 = coluna "4x4". Custo: 4×4 do guia = custo 4×4 do guia; 4×4 ATMOS = custo de carro do guia. Só "4×4 do guia" exige guia com 4×4. **Dias gravados como "4×4 ATMOS" em propostas não travadas viram "4×4 do guia"** (era o comportamento real; custos iguais). Alerta: cachoeira que exige 4×4 com veículo sem 4×4, ou guia sem 4×4. (2.3) Guia por pessoa, uma linha por guia, faixa 1/2/3+ pela quantidade da linha; alertas de limite por guia da cachoeira, capacidade do 4×4 do guia e soma das linhas ≠ grupo. (2.4) **Tabela única de tarifas de guia** (4 faixas × 2 veículos × 1/2/3+, valores da aba "Tarifas guias"), editável em Produtos → Cachoeiras; Nível da cachoeira passa a Econômico/Intermediário/Complexo/Premium; faixa e limite por guia preenchidos da planilha pelo nome exato (sem par ou "Elevado" = a verificar); venda sempre pela tabela; sem faixa, usa o preço antigo da cachoeira se houver, senão 0 com alerta. Custo do guia continua por guia × cachoeira. (2.5) Só lista; sai a grade e o botão lista/grade. (8) Proposta visual: "Gratuito"/"Entrada gratuita" no lugar de "CORTESIA" em item de valor zero; hospedagem nunca "Cortesia"; Serviço ATMOS entra no subtotal de cada dia; itens gerais visíveis num bloco próprio. Propostas travadas não mudam. | Migration (tarifas de guia, faixas e limites das cachoeiras, composição do grupo, troca 4x4Atmos→4x4Guia), editor, catálogo e proposta visual. |
| 13 | 03/12/2026 | **Desenho da Etapa 3 aprovado** (projeto e geração na assinatura, §5.1/5.3). (1) **Projeto:** entidade nova, criada na confirmação da assinatura (nome = roteiro + cliente, ligada à proposta) ou manual (pré-produção, evento sem proposta); títulos ganham o projeto; custo fixo fica sem projeto. (2) **Gatilho = contrato assinado** (`contract_status = signed`, pelo editor ou pela Clicksign), não mais "aprovada"; `manual_plan_confirmation` ligado com referência ao guia do ERP (§5.1, responde D01). (3) **Origens na regra v2:** total conferido pelo cálculo v2 (v1 para propostas travadas na v1); itens do dia e itens gerais a pagar com a conta do item ou a padrão da categoria; hospedagem via ATMOS a pagar; hospedagem paga direto → só a comissão a receber do hotel, vencendo até 10 dias após o fim. (4) **Condições padrão sugeridas pelo servidor e editáveis no resumo:** cliente = parcelas da proposta (data de cada regra a partir da assinatura/viagem); sem parcelas, padrão B2C 50% na assinatura + 50% 1 dia antes; B2B 10% na assinatura + 40% 3 meses antes + 50% 7 dias antes. Fornecedor pela categoria: Cachoeiras 100% 1 dia antes do passeio · Guias 100% ao fim do roteiro · Transporte 30% na reserva + 70% no último dia do serviço · Experiências 50% na reserva + 50% ao fim; Hospedagem/Lanche/Audiovisual/Extras = caso a caso (vazio, a preencher). Condições guardadas como parâmetro por categoria (Configurações → Contas por categoria), não no código. (5) **Uma conta por item** (identidade do v1); agrupamento por fornecedor e data só na tela (e na baixa em lote da Etapa 4). (6) **Pendências não bloqueiam:** fornecedor ou vencimento faltando → a conta nasce com "A verificar" e uma pendência automática (tabela de pendências com os campos da aba da planilha, que a Etapa 5 transforma na tela). (7) **Comissão do vendedor** prevista com o valor da DRE da proposta (sobre o lucro antes da comissão), vencendo no último dia da viagem, marcada como estimativa e acertada no fechamento (Etapa 7). (8) **Taxa da forma de pagamento e DAS ficam para o recebimento (Etapa 4)**; na assinatura a taxa estimada só aparece no resumo. (9) **Telas:** resumo para revisar/editar/confirmar, aberto no editor ao marcar o contrato como assinado; lista "Contratos assinados a lançar" no Financeiro (assinaturas da Clicksign); lista de projetos com criação manual. Mudança depois de confirmada = lançamento novo no mesmo projeto. (10) Partes com commit próprio: **3.1** servidor (projeto, gatilho, origens v2, condições padrão, pendências); **3.2** telas. | Migrations (projetos, `project_id` nos títulos, condições por categoria, pendências), `origins`/`preview`/`confirm_plan` revistos, rotas novas na `finance-api`, telas no editor e no Financeiro. |
| 14 | 03/12/2026 | **Desenho da Etapa 4 aprovado** (contas a pagar e receber, §5.4/5.5, mais o que a decisão #13 deixou para cá). (1) **Tela única** "Contas a pagar e receber" com abas A pagar / A receber e painel no topo (vencido, vence em 7 dias, vence em 30 dias, saldo previsto no fim do mês); os links "Contas a Pagar" e "Contas a Receber" do menu passam a abrir essa tela (o guia pede uma tela só). Receitas, Despesas e o resto do Financeiro ficam como estão. (2) **Status:** Previsto, A vencer, Vencido (automático pela data), Pago/Recebido parcial, Pago/Recebido, Cancelado (fica no histórico, sai dos totais). (3) **Baixa pelo valor real:** data, valor, conta bancária, forma, comprovante (anexo na Etapa 5); quem baixa escolhe **quitar** (a conta fecha e a diferença previsto × realizado fica gravada, com motivo obrigatório) ou **parcial** (fica saldo aberto; liga `settlement_partials`, D05). A DRE usa o realizado. **Baixa em lote** e edição em lote dos campos permitidos (devolução do `e10dda6`, decisão #6). (4) **Competência:** contas do projeto nascem no mês do vencimento; custo fixo e DAS no mês de referência; sempre editável. (5) **Taxa da forma de pagamento** vira despesa automática na baixa do recebimento (valor bruto recebido + saída da taxa calculada pela forma, editável antes de confirmar); conta pela nova categoria "Taxas de pagamento" em Contas por categoria, "A verificar" até a Lina/contabilidade escolher a conta. (6) **DAS:** previsão mensal = recebimentos do mês × alíquota de Parâmetros (6%, a confirmar com a contabilidade), vencimento em dia configurável do mês seguinte (padrão 20), atualizada a cada recebimento; o valor real da guia substitui a previsão. (7) **"Pago pela sócia":** baixa sem saída bancária que gera reembolso a pagar à sócia (conta Não DRE 6.04); sócios cadastrados em Parâmetros. (8) **Custos fixos recorrentes:** cadastro (fornecedor, conta, valor, dia de vencimento, mensal/trimestral/anual, início/fim) que mantém os lançamentos criados até o fim do mês seguinte; valor ajustável mês a mês; encerrar sem apagar histórico; sem projeto. Os recorrentes antigos (`is_recurring`) viram cadastros, mantendo os lançamentos que já existem; a aba "Custos Fixos" passa a ser esse cadastro. (9) **Filtros:** vencidos, 7/30 dias, projeto, fornecedor/cliente, conta, competência (status documental entra na Etapa 5). (10) **Avisos** de vencidas e a vencer em 3 dias no painel agora; **e-mail para a equipe fica para a Etapa 8**, junto com a cobrança automática. (11) Partes com commit próprio: **4.1** servidor (status, baixa real com diferença, parcial, lote, taxa, DAS, pago pela sócia, competência); **4.2** custos fixos recorrentes; **4.3** tela única. | Migrations (diferença na baixa, categoria de taxa, parâmetros de DAS e sócios, custos recorrentes), comandos e rotas novas na `finance-api`, tela nova e testes. |

## 9. Pontos em aberto

1. **Remoções do commit `e10dda6` (branch `integracao-financeiro-v1`, local) × documentos** — tratamento **aprovado** (decisão #6):

   | Removido no `e10dda6` | O que os documentos dizem | Proposta |
   |---|---|---|
   | Botão "Lançar" (recebível da proposta aprovada) | ERP 5.1/5.3: geração na **assinatura**, com resumo para confirmar | Substituído pela Etapa 3 (pedido pelo doc) |
   | Excluir lançamento | ERP 5.5: status **Cancelado**, fica no histórico | Manter o cancelar (pedido pelo doc) |
   | Ações em lote (editar/excluir vários) | ERP 5.5: **baixa em lote** | Devolver na Etapa 4 como baixa em lote + edição em lote dos campos permitidos |
   | Excluir no plano de contas | ERP 5.2: criar e **desativar**; conta com lançamento não pode ser apagada | Devolver excluir para conta sem lançamento; inativar para conta usada (Etapa 1) |
   | Excluir conta bancária | Nada | Mesma regra do plano de contas (Etapa 1) |
   | Tipos "Custo"/"Comissão" | Planilha: 6 naturezas (Receita, Dedução, Custo, Despesa, Receita financeira, Não DRE) | Devolver dentro das 6 naturezas (Etapa 1) |
   | Tipo "Conta Digital" | Nada | Devolver (Etapa 1) |
   | Saldo inicial editável | Conciliação (5.8/5.13) usa saldo inicial por conta | Devolver como saldo de abertura, com data (Etapa 1) |
2. **Ida para produção:** o v1 nunca foi aplicado no Supabase real. Falta definir como aplicar as migrations, como converter os lançamentos que já existem em produção (o v1 tem `/legacy-review` para isso) e onde testar sem tocar dados reais (ambiente local do `backend/scripts` ou projeto Supabase de homologação).
3. **Docs citados ainda não lidos:** "Fluxo de atendimento", "Favoritos e roteiros prontos", prévia do perfil e mapa protótipo — os links não estão compartilhados com a conta do Gustavo (seção 4). Planilha de controle e "Ajustes na página de propostas" já lidos.
4. **Ordem de trabalho** entre financeiro (queixa principal) e as frentes da seção 6.
5. ~~**Editor de propostas não salva com o backend v1 aplicado**~~ — **resolvido** pela decisão #9 (ver seção 11). Texto original: (achado em 03/12/2026, Etapa 2.1): a tela salva pela função antiga `save_proposal_bundle`, que o v1 (`20261013178000_finance_command_boundary_v1`) tirou dos usuários logados; no ambiente isolado o "Salvar Proposta" responde "permission denied". Em produção funciona hoje só porque o v1 não foi aplicado. O caminho do v1 é `POST /proposals` (`proposal.save`), que **não aceita status, contrato e pagamento** no salvamento (status vai por `proposal.transition`). Levar ao Gustavo: migrar o editor para a `finance-api` (os seletores de status/contrato/pagamento passam a usar as transições) ou outra saída. Bloqueia a conferência de gravação pela tela das partes 2.2–2.4 e a ida para produção.

## 10. Plano de execução

> **Aprovado pelo Gustavo em 03/12/2026** (decisão #5). A ordem segue dependência: cada etapa usa o que a anterior entrega. Cada etapa termina com testes SQL/Deno/Vitest e, quando houver tela, conferência no navegador contra ambiente isolado — nunca contra o Supabase real.

**Etapa 0 — Base de trabalho**
- Ambiente isolado para testar (local via `backend/scripts/start-local.py` ou Supabase de homologação).
- Resolver as remoções do `e10dda6` que nenhum doc pediu (seção 9, item 1).

**Etapa 1 — Cadastros** (5.2, 5.10, 5.13, 5.14 item 7.2)
- Plano de contas com os campos e as **6 naturezas** da planilha + importação das 28 contas; inativar em vez de apagar conta usada.
- Conta padrão por categoria do catálogo.
- Formas de pagamento: taxa %, taxa fixa, taxa por nº de parcelas, prazo, quem paga por padrão; contas Nubank PJ e PagBank.
- Fornecedores: campos fiscais e bancários + alerta de conta de terceiro; dados bancários restritos. Clientes: CPF/CNPJ, endereço fiscal, tipo B2B/B2C.

**Etapa 2 — Proposta como fonte dos números** (5.14)
- Corrigir os 3 erros de cálculo do resumo e reordenar a DRE da proposta (teste: Melhor aos 50 → lucro 32.760,00 / total 99.269,66).
- Linhas com custo/venda/lucro e validação por ID do item; "Itens gerais da viagem"; hospedagem só no bloco; Serviço ATMOS por dia; forma de pagamento e taxa por parcela.
- Os demais ajustes visuais do editor (1.1, 1.2, 1.3, 2.2–2.5) podem andar junto ou logo depois.

**Etapa 3 — Projeto e geração na assinatura** (5.1, 5.3)
- Entidade **projeto** (automático na assinatura + manual); custo fixo sem projeto.
- Rota de leitura das "origens" da proposta; preview → resumo → confirmação usando condições padrão da aba Parâmetros (cliente B2C/B2B, fornecedor por categoria, agrupamento por fornecedor).
- Comissões (hotel, fornecedor, vendedor no fechamento), taxa de pagamento como despesa, previsão do DAS.
- Ligar `manual_plan_confirmation` e `settlement_partials` com referência às decisões D01/D05.

**Etapa 4 — Contas a pagar e receber** (5.4, 5.5)
- Tela única com abas e painel (vencido, 7 dias, 30 dias, saldo previsto); status Previsto → A vencer → Vencido → Parcial → Pago/Recebido → Cancelado. Desenho na decisão #14 (e-mail de avisos movido para a Etapa 8).
- Valor previsto × realizado com diferença registrada; baixa parcial e **em lote**; filtros; avisos.
- Custos fixos recorrentes (mensal/trimestral/anual, ajuste mês a mês, encerrar sem apagar).
- "Pago pela sócia" → reembolso a pagar.

**Etapa 5 — Documentos e pendências** (5.6)
- Anexos (PDF/XML/imagem, vários por lançamento, uma nota para vários lançamentos), dados da nota, status documental configurável.
- Tela de Pendências (automáticas + manuais), igual à aba da planilha.

**Etapa 6 — Conciliação** (5.8)
- Importar OFX e CSV (Nubank PJ, PagBank); sugestão de vínculo; criar lançamento pela linha; contas de rendimento/tarifa; resumo mensal; fechar mês só com diferença zero, reabrir com registro.

**Etapa 7 — Relatórios e gestão** (5.8, 5.9)
- DRE gerencial, fluxo de caixa, resultado por projeto, contas, pendências, documentos — exportação Excel e PDF.
- Painel de gestão (primeira tela do financeiro), previsto × realizado por projeto e por categoria, fechamento do projeto com margem travada, filtros salvos e exportar a tela.

**Etapa 8 — Acesso, contabilidade e automações** (5.7, 5.8, 5.9, 5.11)
- Perfis Administrador, Financeiro, Contabilidade, Comercial; registro de alterações.
- Botão "Enviar para a contabilidade" no Google Drive.
- Cancelamento/reembolso/crédito; cobrança automática; campos CBS/IBS e regime por semestre.

**Teste de aceitação da Fase 1:** lançar setembro e outubro de 2026 da planilha no ambiente isolado e conferir os números da seção 5.13 (DRE, saldo conciliado e resultado do Galápagos) — têm que bater ao centavo.

**Fase 2** (5.12) fica para depois da aceitação da Fase 1.

## 11. Andamento

- **03/12/2026 — Etapa 0:** ambiente local isolado no ar (Docker + Supabase CLI 2.67.1; API 127.0.0.1:55321, Postgres 127.0.0.1:55322; `python3 backend/scripts/start-local.py`), 117 migrations aplicadas. Linha de base dos testes: regressões SQL todas PASS; Deno 24/24 (no Deno 2.9.7 precisa de `--allow-sys=umask`, ausente na task `test` do `deno.json`); Vitest 600/601 na suíte cheia — a falha em `ProposalFormDialog.test.tsx` é estouro de tempo sob carga e passa isolada (9/9). Mapeamento do `e10dda6` aprovado (decisão #6). Ambiente isolado sobe sozinho a cada sessão (hook `SessionStart` em `.claude/settings.local.json` → `scripts/start-isolated-env.sh`; instruções no `CLAUDE.md`).
- **03/12/2026 — Etapa 1 (parte 1, backend):** migrations `20261203100000_finance_registry_chart_bank_v2` e `20261203101000_finance_chart_nature_sync_v2`. Plano de contas com natureza (6 valores: `revenue`, `deduction`, `cost`, `expense`, `financial_income`, `non_dre`), grupo DRE, categoria gerencial, subcategoria, observação; `in_dre`, `classification_key` e `type` derivados (Não DRE → `type=neutral`; cliente antigo que manda só `type` continua funcionando). As **28** contas da planilha entram só se o código ainda não existir (a planilha tem 28, não 29). Comandos novos `chart.delete` e `bank.account.delete` (rotas `POST /…/{id}/delete`): apagam só o que não tem uso, senão pedem inativar. Conta bancária ganha tipo `digital` (Conta Digital) e saldo de abertura com data (`initial_balance`, `initial_balance_date`). Testes: SQL 13/13 PASS (nova suíte `finance_v2_registry`), Deno 25/25 (task `test` corrigida com `--allow-sys=umask`). **Falta nesta etapa:** tela de Configurações (natureza e campos novos, excluir/inativar, Conta Digital, saldo de abertura), conta padrão por categoria, formas de pagamento com taxas, fornecedores e clientes.
- **Ida para produção (anotar):** contas já existentes em produção com os mesmos códigos não são sobrescritas — revisar antes de aplicar.
- **03/12/2026 — Etapa 1 (parte 1, tela):** `AdminFinanceConfig` — plano de contas mostra Grupo DRE, categoria/subcategoria e Natureza (6 valores), marca "Fora da DRE"; formulário com natureza, grupo DRE, categoria, subcategoria e observação; botões separados de inativar/ativar e de excluir (com confirmação; conta usada → aviso para inativar). Contas bancárias: "Conta Digital", saldo de abertura com data (aceita "1.234,56"), excluir com a mesma regra. Testes: Vitest novo `AdminFinanceConfig.test.tsx` 6/6; suíte cheia 606/607 (falhas variam entre execuções e são estouro de tempo sob carga — passam isoladas); `tsc` limpo. Conferido no navegador contra o ambiente isolado (cópia do front na porta 4319, admin de teste local), só leitura — salvar pela tela não foi testado de ponta a ponta porque o Supabase local sobe sem edge functions (o salvar está coberto pelos testes SQL e Deno).

- **03/12/2026 — Etapa 1 (parte 1, gravação pela tela):** cópia isolada (porta 4319) agora grava pela `finance-api` via gateway local (`scripts/local-gateway.ts`, porta 55290, recusa subir se o Supabase não for o local). Conferido pela tela, no ambiente isolado: criar conta 9.99.001 com natureza Custo, inativar, excluir (sem uso → apagada); conta usada → recusa com "Inative-a"; conta bancária Conta Digital com saldo de abertura 1.234,56 em 01/09/2026, depois excluída. Dados de teste removidos. **Bug real achado e corrigido:** o CORS da `finance-api` não liberava o cabeçalho `x-client-info`, que o `supabase-js` manda em todo `functions.invoke` — toda gravação pelo navegador falharia também em produção. Teste Deno do preflight atualizado (25/25). Aviso de chave duplicada no `AnimatePresence` da tela de Configurações já existia antes desta etapa (não tratado).
- **03/12/2026 — Etapa 1 (parte 2, decisão #7):** migration `20261203110000_finance_registry_suppliers_payments_v2`.
  - **Fornecedores:** campos da aba Fornecedores da planilha (PF/PJ, nome legal, CPF e CNPJ separados, cidade, endereço fiscal, pode emitir NF?, documento exigido antes do pagamento — vazio = "A verificar"). Dados bancários em `supplier_bank_accounts` (titular, CPF/CNPJ do titular, instituição, agência, conta, tipo de conta, tipo e chave Pix), lida e gravada só por sócio (administrador sem módulos restritos); os dados que já estavam em `suppliers` foram movidos e quem ainda grava nas colunas antigas é redirecionado por gatilho. Alerta "Conta de terceiro" na lista e no formulário (mesmo texto da planilha), calculado no banco (`bank_third_party`). A tela só grava banco depois de carregar o que existe (evita apagar a conta se salvar rápido).
  - **Clientes:** `prospects.fiscal_address` na aba Geral do cliente. O tipo B2B/B2C já existe (`prospects.segment`, obrigatório), por isso não foi criado campo novo.
  - **Formas de pagamento:** aba nova em Configurações; 4 formas da planilha (Crédito PagBank junta à vista 4,99% e 12x 22,59%; 2x–11x vazias); quem paga e prazo "A definir/A verificar".
  - **Conta padrão por categoria:** aba nova em Configurações com as 12 categorias do guia; Guias/Experiências/Audiovisual/Serviços Extras "A verificar"; tipos de produto ligados (cachoeira, experiência, hospedagem, lanche, transfer, drone→Audiovisual); gastronomia, especial e outro ficam sem categoria até a Lina escolher. Conta usada como padrão não pode ser excluída do plano.
  - Testes: SQL 14/14 (nova `finance_v2_suppliers_payments`), Deno 26/26, Vitest 618/619 (falha = estouro de tempo conhecido do `ProposalFormDialog`, passa isolado), `tsc` limpo. Conferido no navegador contra o ambiente isolado: criar/inativar/excluir forma de pagamento, trocar e devolver conta de Guias, fornecedor com conta de terceiro (alerta, gravação separada, edição sem alerta, exclusão). Endereço fiscal do cliente coberto só por teste Vitest. Dados de teste removidos.
  - **Ida para produção (anotar):** a migration move Pix/banco de `suppliers` para a tabela restrita — conferir depois de aplicar que a equipe com módulos não precisava ver esses dados; usuários com módulos deixam de vê-los.
  - **Etapa 1 concluída.** Próxima: Etapa 2 (proposta como fonte dos números).

- **03/12/2026 — Etapa 2.1 (cálculo e resumo DRE da proposta, decisão #8):** migration `20261203120000_finance_proposal_calc_v2`.
  - **Regra nova `atmos-2026-12-v2`** (tela e servidor iguais, ao centavo): desconto sobre a receita bruta (itens + Serviço ATMOS + hospedagem via ATMOS); imposto por dentro sobre a receita líquida; lucro antes da comissão = líquida − custos − taxas + comissões de fornecedores; comissão do vendedor sobre o lucro antes da comissão (**zero quando ele é negativo** — escolha nossa, a Lina não falou desse caso); lucro % sobre a receita líquida. Custos = itens (todas as linhas do dia, inclusive a categoria Hospedagens, cuja venda já entrava no total) + hospedagem via ATMOS + custos internos do serviço + custos operacionais. Taxas de pagamento = 0 até a 2.3.
  - **Propostas antigas:** coluna `proposals.calculation_version`; todas as existentes ficaram `v1`. Aprovada/aceita ou contrato assinado mantém a versão gravada ao salvar; o resto passa a `v2` no próximo salvamento. `proposal_result` antigo virou `proposal_result_v1`; o novo devolve também a DRE em linhas (`dre`).
  - **Parâmetros da proposta** (`finance_proposal_parameters`, Configurações → Formas de Pagamento): imposto padrão 11% (aba Parâmetros, provisório) já preenchido em proposta nova; lucro mínimo 20% (o alerta que já existia no editor, agora sobre a receita líquida). Rotas `GET`/`PATCH /proposal-parameters`.
  - **Tela:** resumo na ordem do doc (receita bruta → desconto → receita líquida → imposto por dentro → total cobrado → por pagante); "TOTAL SEM NF" removido; hospedagem paga direto como linha informativa fora do total; DRE com lucro antes da comissão, comissão do vendedor, lucro ATMOS (% da receita líquida), imposto +/−; alertas de item sem custo, custo maior que a venda e lucro abaixo do mínimo; explicação de "Itens sem receita"; aviso quando o total de uma proposta já enviada muda ao salvar; aviso de "regra antiga" em aprovada/assinada.
  - Testes: SQL 15/15 (nova `finance_v2_proposal_calc` com o caso Melhor aos 50; `finance_v2_suppliers_payments` deixou de fixar número de versão), Deno 26/26, Vitest 621/622 (falha = timeout conhecido do `ProposalFormDialog`, passa isolado 9/9), `tsc` limpo. `server_proposal_totals.sql` atualizado para a regra nova, mas não roda no script (já não rodava: usa a função revogada pelo v1). Conferido no navegador, ambiente isolado: parâmetros gravam e voltam; proposta de teste Melhor aos 50 mostra 93.000 − 4.650 = 88.350, custos 51.950, lucro antes 36.400, comissão 3.640, **lucro 32.760,00 (37,1%)**, **total 99.269,66**, **5.514,98 por pagante (18)**. Salvar pela tela **não funciona** no ambiente isolado (seção 9, item 5). Dados de teste removidos.
  - **Ida para produção (anotar):** ao aplicar, propostas em rascunho/enviadas/negociando mudam de total no próximo salvamento (desconto passa a valer sobre a receita bruta) — o editor avisa antes de salvar as já enviadas.
- **03/12/2026 — Editor de propostas salvando pela `finance-api` (decisão #9):** `ProposalFormDialog` troca `save_proposal_bundle` por `POST /proposals` com `expected_version` (conflito → aviso "Alguém salvou esta proposta…", nada é sobrescrito). Subtotal e total vêm do servidor. Status, contrato e pagamento continuam nos mesmos seletores e são gravados logo depois, direto na proposta, só quando mudam (se essa segunda gravação falhar, o aviso diz que a proposta foi salva sem eles). O fornecedor dos custos operacionais vai no próprio salvamento. A comissão de hospedagem **não** vira mais conta a receber ao salvar (§5.1; volta na Etapa 3). Valores unitários vão com até 8 casas e % com até 2 (formato exigido pelo v1). Proposta nova já abre com o imposto padrão (11%). Testes: Vitest 622/623 (falha = timeout conhecido do editor, passa isolado 10/10; teste novo de conflito de versão e de que status/total não vão no `proposal.save`), `tsc` limpo. Conferido no navegador, ambiente isolado: criar (1 pessoa × 3 dias × 300 ÷ 0,89 = 1.011,24), reabrir, mudar status para Negociando e serviço para 350 → gravou `negotiating`, total 1.179,78, regra v2, 2 registros de auditoria `proposal.save`. Proposta de teste apagada.

- **03/12/2026 — Etapa 2.2 (orçamento em linhas, decisão #10):** migration `20261203130000_finance_proposal_lines_v2`.
  - **Servidor:** item ganha `show_to_client`, `account_id`, `cost_validated_at`/`cost_validated_by`. O `proposal.save` aceita `cost_validation` (`"new"` valida com quem/quando; `null` desmarca; omitido mantém) e **limpa sozinho** a validação se mudar custo, produto, variação ou fornecedor (quantidade não derruba). Data da validação não pode ser enviada pelo cliente. A trava antiga por `proposal_cost_checks` saiu; conferências existentes migraram para a linha. Origem `service_cost` leva a conta do item. `get_public_proposal` não lista item com "Mostrar ao cliente = Não". Custos operacionais de propostas não travadas viraram itens gerais (dia 0, venda 0, escondidos do cliente; resultado igual); travadas mantêm o bloco antigo. Produtos EXT-004 Seguro Aventura, EXT-005 Produtora/Staff, EXT-006 Verba de Segurança, EXT-007 Equipe ATMOS criados inativos, preço/custo 0 ("a verificar"), subtipo novo **Serviço Extra** → categoria Serviços Extras. Editor lê a conta padrão da categoria (política de leitura para admin).
  - **Catálogo:** "Como cobrar" com 4 opções (Por pessoa · Por grupo · Por dia · Por pessoa/dia); "Valor total" antigo = Por grupo. Aba Serviço Extra em Produtos → Serviços.
  - **Editor:** cada dia em linhas Produto · Variação · Qtd · Custo un. · Venda un. · Custo total · Venda total · Lucro R$/% · NF (do fornecedor) · Cliente · ✓; custo/venda diferentes do cadastro destacados; quantidade nova pelo "Como cobrar" (por grupo = 1; linhas "por grupo" antigas, com valor dividido pelo grupo, continuam como estavam); Serviço ATMOS como linha automática em todo dia (qtd = grupo todo); cabeçalho do dia com lucro do dia e "x/y validados"; topo com total pendente e filtro "Só pendentes". Hospedagens saiu do menu do dia; linhas antigas marcadas "Mover para Hospedagens do Roteiro"; faixa informativa da hospedagem do dia. Bloco **Itens gerais da viagem** (produto do catálogo ou fora dele, conta e fornecedor) no lugar de Custos operacionais (que só aparece em proposta travada que ainda os tem). Comissão do vendedor (B2B) foi para o DRE. Painel "Checklist de Custos" e botão "Validar Custos" removidos (componentes e testes apagados). Aprovar ou enviar contrato com custo pendente → aviso com a lista e confirmação.
  - **Proposta visual:** itens do dia 0 não viram "Dia 0"; onde mostrar itens gerais visíveis fica para a 2.4 (item 8).
  - Testes: SQL 16/16 (nova `finance_v2_proposal_lines`; `finance_v2_proposal_calc` deixou de fixar a versão dos parâmetros), Vitest 601/602 (falha = timeout conhecido do editor, que passa isolado 11/11; teste novo do envio de item geral), `tsc` limpo. Deno não rodado (handler não mudou). Conferido no navegador, ambiente isolado: proposta com 4 pessoas × 2 dias, item do dia 100/60 e Seguro Aventura (qtd 4, cliente desmarcado, conta a verificar) → total 1.348,31; validação gravada com quem/quando; ao reabrir, trocar o custo desfez a validação na tela e no servidor (o item geral manteve); aprovar com pendência mostrou o aviso com a lista. Proposta de teste apagada.
  - **Ida para produção (anotar):** a migration move custos operacionais de rascunhos/enviadas para itens gerais e apaga as linhas antigas de `proposal_costs` dessas propostas; validação de linhas "por grupo" antigas pode cair no primeiro salvamento se o custo gravado tiver mais de 8 casas. Reordenar itens pela proposta visual pode recusar a ordem se houver item escondido no mesmo dia (erro de posição; nada é apagado).

- **03/12/2026 — Etapa 2.3 (forma e taxa por parcela, decisão #11):** migration `20261203140000_finance_proposal_payment_fees_v2`.
  - **Servidor:** `payment_terms.installments[]` aceita `payment_method_id`, `card_installments` (1–12) e `fee_payer` (`atmos`, `client` ou vazio = a definir); o `proposal.save` recusa forma inexistente, nº de parcelas fora de 1–12, quem paga inválido e % fora de 0–100. Parcelas antigas (só descrição, %, vencimento) continuam aceitas. Função nova `proposal_payment_fees`: parcela = total cobrado × %; taxa = parcela × taxa da forma (1x = taxa base; Nx = taxa daquele nº) + taxa fixa; taxa em branco → "a verificar", conta 0. `proposal.result` (regra v2) passa a descontar as taxas da ATMOS e das parcelas "a definir" em "Taxas de pagamento" e devolve o detalhe por parcela; acréscimo do cliente fica fora do total e da DRE. Editor lê `finance_payment_methods` (política de leitura para admin; gravação continua só pela API).
  - **Editor:** cada parcela ganha Forma, nº de parcelas no cartão (só em forma com taxa por nº de parcelas) e Quem paga a taxa (a definir / ATMOS / cliente; ao escolher a forma, vem o "quem paga" padrão dela, hoje vazio); linha mostra valor da parcela, taxa e, se o cliente paga, quanto ele paga com o acréscimo. DRE com "Taxas de pagamento" calculadas e alertas de taxa a verificar e de quem paga a definir. Cálculo igual ao do servidor (`proposalPaymentFees` em `src/lib/proposalCalcs.ts`). Propostas travadas na regra v1 ficam sem taxa, como foram calculadas.
  - Testes: SQL 17/17 (nova `finance_v2_proposal_payment_fees`; `finance_v2_suppliers_payments` agora confere que a gravação direta continua bloqueada, já que a leitura foi liberada ao editor), Vitest do cálculo e do editor 301/301, `tsc` limpo. Deno não rodado (handler não mudou). Conferido no navegador, ambiente isolado: proposta 1 pessoa × 3 dias × 1.000 (total 3.370,79), 30% Pix PagBank pago pela ATMOS (taxa 10,01) e 70% Crédito 12x pago pelo cliente (taxa 533,02, cliente paga 2.892,57 nessa parcela); 6x → "Taxa a verificar"; quem paga a definir → taxa entra como custo com alerta; salvo e reaberto com as escolhas; servidor deu o mesmo resultado (taxas 10,01, lucro 2.989,99, total 3.370,79). Proposta de teste apagada.
  - **Em aberto:** imposto sobre o acréscimo pago pelo cliente (a confirmar com a contabilidade, decisão #11); a proposta visual ainda não mostra forma nem acréscimo por parcela.

- **03/12/2026 — Etapa 2.4 (ajustes do editor, decisão #12):** migration `20261203150000_finance_proposal_editor_adjustments_v2`.
  - **Datas (1.1):** saiu "Nº de dias" e os botões +/−; os dias vêm de Início e Fim, com o texto "N noites | N+1 dias". Encurtar as datas apagando dias com itens abre um aviso com a lista e os botões "Manter as datas atuais" / "Mudar datas e apagar". Roteiro pronto ajusta o Fim. Sem datas, a proposta fica com os dias que tem (nova = 1) e avisa para definir.
  - **Composição do grupo (1.2):** `proposals.group_composition` (adultos, crianças 6–12, 60+), em Dados gerais, com alerta se vazia ou se a soma ≠ grupo. Cada variação de cachoeira ganha **"Tarifa para"** (vazio até a Lina marcar). Ao escolher a cachoeira, a linha se divide por tarifa; grupo sem variação marcada fica na linha de adulto, com alerta.
  - **Gratuito (1.3):** item de valor zero mostra "Entrada gratuita" (cachoeira/ingressos) ou "Gratuito", no editor e na proposta visual. Hospedagem nunca aparece como cortesia.
  - **Veículos e guias (2.2–2.4):** veículos Carro do turista · 4×4 ATMOS · 4×4 do guia · Van. Só "4×4 do guia" exige guia com 4×4 e usa o custo 4×4 do guia. Dias "4x4Atmos" de propostas não travadas viraram "4x4Guia". Tabela única de tarifas de venda do guia (`public.guide_tariffs`, 4 faixas × 2 veículos × 1/2/3+, valores da aba "Tarifas guias"), editável em Produtos → Cachoeiras. Colunas novas **Faixa do guia** e **Limite/guia** na lista de cachoeiras. Faixa e limite preenchidos da planilha pelo nome exato. Uma linha por guia. Alertas no dia: cachoeira exige 4×4, guia sem 4×4, limite por guia, capacidade do 4×4, linhas de guia ≠ grupo, faixa a verificar.
  - **Lista (2.5):** só lista; saiu a grade e o botão lista/grade.
  - **Proposta visual (8):** "Gratuito"/"Entrada gratuita" no lugar de "CORTESIA"; rótulo "4×4 do guia"; bloco de itens gerais visíveis. Na regra v2, o resumo mostra Subtotal (grupo) = receita bruta, Desconto, Impostos e Total do grupo. Antes, o subtotal só somava itens e o imposto não aparecia.
  - **Testes:** SQL 18/18 (nova suíte `finance_v2_proposal_editor`); Vitest 614/614 (novo `groupComposition.test.ts`; teste do editor para datas e composição); `tsc` limpo. Deno não foi rodado (o handler não mudou).
  - **Conferido no navegador, ambiente isolado:**
    - grupo 16 = 12/2/2 → cachoeira em 3 linhas (12 × 49, 2 × 24,50, 2 isentos "Entrada gratuita");
    - "4×4 do guia" lista só o guia com 4×4; custo 420 e venda 650 (Complexo 4×4 3+) por pessoa;
    - alertas de limite, capacidade e linha de guia ≠ grupo;
    - salvo com composição e datas; total 8.300,00 = 7.387,00 ÷ 0,89, igual na proposta visual (7.387,00 + impostos 913,00);
    - ao reabrir, encurtar o Fim com itens no Dia 3 abriu o aviso; "Manter" não mudou nada e "Mudar e apagar" deixou 2 dias;
    - faixa e tarifa editadas pela tela e gravadas.
    - Dados de teste removidos e tarifa devolvida.
  - **Não conferido no navegador:** bloco de itens gerais na proposta visual (só código).
  - **Ida para produção (anotar):**
    - **Faixas sem par na planilha:** "Cânions e Cariocas | Parque Nacional" e "Saltos e Corredeiras | Parque Nacional" não casam pelo nome exato; Veredas não está na planilha; "Elevado" ficou a verificar. Essas cachoeiras ficam sem faixa até a Lina escolher, e a venda do guia usa o preço antigo da cachoeira, se houver.
    - **Total visual da regra v2:** propostas v2 passam a mostrar o subtotal pela receita bruta e a linha de impostos.
    - **4×4 ATMOS → 4×4 do guia:** dias gravados como "4×4 ATMOS" em propostas não travadas viram "4×4 do guia".


- **03/12/2026 — Etapa 3.1 (servidor: projeto e geração na assinatura, decisão #13):** migration `20261203160000_finance_projects_signature_v2`.
  - **Projeto:** tabela `finance_projects` (proposta ou manual, cliente, segmento, datas, situação aberta/fechada/cancelada); títulos ganham `project_id`. Criado na confirmação do plano (nome "roteiro · cliente") ou à mão (`POST /projects`). Lançamento manual com `project_id` entra no projeto (mudança depois de assinada). Fechar projeto fica para a Etapa 7.
  - **Gatilho:** confirmação só com contrato assinado; `proposals.contract_signed_on` preenchido sozinho quando o contrato vira assinado (editor ou Clicksign). `manual_plan_confirmation` ligado.
  - **Origens v2:** itens do dia e itens gerais a pagar com a conta do item ou a padrão da categoria; hospedagem via ATMOS a pagar; hospedagem paga direto → só a comissão do hotel a receber, 10 dias após o fim (parâmetro); comissão do vendedor pelo valor da DRE, vencendo no último dia, marcada como estimativa. Propostas na regra v1 continuam com as origens antigas.
  - **Condições padrão como parâmetro:** cliente pelas parcelas da proposta; sem parcelas, B2C 50% na assinatura + 50% 1 dia antes; B2B 10% + 40% 3 meses antes + 50% 7 dias antes (`finance_proposal_parameters`). Fornecedor pela categoria (`finance_category_accounts.payment_conditions`): Cachoeiras 100% 1 dia antes do passeio · Guias 100% no fim · Transporte 30% na reserva + 70% no dia do serviço · Experiências 50/50; demais caso a caso (vazio). Rascunho para o resumo em `GET /proposals/{id}/financial-draft`.
  - **Pendências:** tabela `finance_pendencies` com os campos da aba da planilha; fornecedor ou vencimento faltando gera pendência automática (sem duplicar) e não bloqueia a confirmação. Leituras `GET /projects`, `/projects/{id}`, `/signed-contracts`, `/pendencies`.
  - **Diferença da decisão #13:** a decisão dizia que a conta sem vencimento "nasce com A verificar". O título exige vencimento (regra do v1), então **parcela sem vencimento não vira título**: fica só a pendência, e ao repetir o resumo com a data a conta entra sem duplicar. Sem fornecedor, o título nasce com contraparte "A verificar".
  - **Em aberto:** competência dos títulos não é preenchida na geração (sem suposição); definir na Etapa 4. O padrão B2B do editor ainda é 5 dias antes (o guia diz 7) — ajustar na 3.2.
  - Testes: SQL 19/19 (nova `finance_v2_projects_signature`; fixtures das suítes v1 passam a marcar o contrato como assinado), Deno 27/27 (rotas novas). Frontend não mudou (Vitest e `tsc` não rodados). Sem conferência no navegador (não há tela ainda — Etapa 3.2).
  - **Ida para produção (anotar):** `manual_plan_confirmation` passa a ligado; propostas v2 geram mais títulos que antes (todos os itens); propostas já assinadas com títulos antigos aparecem em "Contratos assinados a lançar" com `legacy_titles` e pedem revisão (`LEGACY_REVIEW_REQUIRED`) antes de confirmar.

- **03/12/2026 — Etapa 3.2 (telas: resumo da assinatura e projetos, decisão #13):** migration `20261203170000_finance_signature_pendencies_resolve_v2`.
  - **Resumo da assinatura** (`SignatureReviewDialog`): abre sozinho no editor quando o contrato é marcado como "Assinado" e salvo. Mostra projeto, data da assinatura e da viagem; contas a receber do cliente, a pagar por fornecedor (agrupadas na tela, uma conta por item) e comissões (vendedor marcado "Estimativa"); valor e vencimento de cada parcela editáveis, com aviso quando a soma não fecha; pendências (laranja não bloqueia, vermelho bloqueia). "Conferir lançamentos" (preview, nada gravado) → "Confirmar e lançar".
  - **Financeiro → Projetos** (menu novo): "Contratos assinados a lançar" (inclui os assinados pela Clicksign; avisa quando há lançamentos antigos a revisar); lista de projetos com a receber, a pagar, pendências abertas e situação; detalhe com contas e pendências e botão "Revisar lançamentos da proposta" (confirmar de novo só acrescenta o que falta); projeto manual (nome, tipo de cliente, datas, observação); projeto de proposta edita só nome e observação.
  - **Configurações:** Contas por categoria ganha "Pagamento ao fornecedor" editável (vazio = caso a caso); Parâmetros da proposta ganha as parcelas padrão do cliente B2C/B2B e o prazo da comissão de hotel.
  - **Editor:** padrão B2B passa a 7 dias antes (guia da Lina); opções novas "7 dias antes" e "1 dia antes" (o "5 dias antes" continua), com rótulo na proposta visual.
  - **Achado no teste e corrigido no servidor:** a pendência "Vencimento a definir" ficava aberta depois de a conta ser criada; agora fecha sozinha na nova confirmação, e a de fornecedor aponta para a conta.
  - Testes: SQL 19/19 (conferências novas em `finance_v2_projects_signature`), Vitest 624/624 (novos: resumo da assinatura, Projetos, condições por categoria), `tsc` limpo. Deno não rodado (handler não mudou).
  - **Conferido no navegador, ambiente isolado:** salvar proposta B2B com contrato assinado abriu o resumo (parcelas 98/392/490, a última 7 dias antes); conferir deu 5 contas e 2 pendências; confirmar criou o projeto (a receber 980, a pagar 273); reabrir pelo projeto e dar data ao lanche criou só a conta nova (6 contas, sem duplicar); projeto manual criado; condição do Lanche editada e devolvida a "caso a caso"; parcelas padrão B2C/B2B e prazo do hotel exibidos. A pendência fechando sozinha foi conferida só no teste SQL. Edição das parcelas padrão do cliente pela tela coberta só pelo código (mesmo editor das categorias). Dados de teste removidos.
  - **Em aberto:** competência dos títulos (Etapa 4); o resumo não troca fornecedor nem conta da linha (fornecedor faltando se corrige no item da proposta ou depois, na conta).

- **03/12/2026 — Etapa 4.1 (servidor: contas a pagar e receber, decisão #14):** migration `20261203180000_finance_payables_v2`.
  - **Baixa pelo valor real:** parcial liberada (D05); quitar com valor diferente do saldo exige motivo, fecha a conta e grava a diferença (previsto × realizado); a DRE por competência usa o realizado. Baixa em lote, edição em lote (competência, conta, observação) e "valores conferidos" em lote, tudo ou nada.
  - **Status da tela:** Previsto (nasceu do plano ou automático, ainda não conferido), A vencer (conferido), Vencido (pela data), Parcial, Pago/Recebido, Cancelado.
  - **Taxa no recebimento:** com a forma do cadastro, a taxa vira conta a pagar já baixada (categoria nova "Taxas de pagamento", conta a verificar); taxa em branco para o nº de parcelas → pendência; taxa editável na baixa.
  - **DAS:** previsão mensal pelos recebimentos × alíquota (6%, parâmetro, com alíquota por competência opcional), vencendo dia 20 do mês seguinte; valor real da guia substitui a previsão.
  - **Pago pela sócia:** baixa sem conta bancária que gera reembolso a pagar à sócia (6.04.001). Sócios cadastrados: Lina e João.
  - **Competência:** conta gerida nasce no mês do vencimento; editável.
  - **Estorno:** desfaz a taxa e o reembolso da baixa estornada e recalcula o DAS.
  - **Leituras da tela única:** lista filtrada (aba, status, janela, projeto, contraparte, conta, competência, vencimento, busca) e painel (vencido, 3/7/30 dias, saldo previsto no fim do mês).
  - **Achado e corrigido:** com a competência preenchida, reconfirmar o plano da assinatura acusava "mudança"; agora só compara competência quando o plano define uma.
  - Testes: SQL 19/20 — as 11 financeiras e 8 das 9 de contrato preservado (nova `finance_v2_payables`; `finance_v2_suppliers_payments` passa a contar 13 categorias); `approve_proposal_atomic` falha só entre 21h e 0h de Brasília: o teste monta a proposta "vencida" com a data UTC e a função compara com a data de São Paulo (já existia; não mexido). Deno 28/28. Frontend não mudou. Sem conferência no navegador (tela na 4.3).
  - **Em aberto:** quem paga a taxa no recebimento quando o cliente paga (acréscimo) — hoje a taxa da maquininha é sempre lançada como despesa; base do DAS a confirmar com a contabilidade (hoje: recebimentos em contas de natureza Receita ou sem conta).
  - **Ida para produção (anotar):** contas geridas sem competência ganham o mês do vencimento; baixas antigas sem registro no financeiro novo não entram no saldo do painel.

- **03/12/2026 — Etapa 4.2 (custos fixos recorrentes, decisão #14 item 8):** migration `20261203190000_finance_recurring_costs_v2`.
  - **Cadastro** (Configurações → Custos Fixos, que deixou de listar lançamentos antigos): descrição, fornecedor ou "a quem se paga", conta do plano, conta bancária, valor, dia de vencimento, mensal/trimestral/anual, primeiro mês; encerrar e reativar; excluir só sem lançamentos. Painel com custo fixo por mês (trimestral ÷ 3, anual ÷ 12), ativos e "a revisar".
  - **Lançamentos:** criados sozinhos até o fim do mês seguinte, como Previsto, competência no mês, sem projeto. Gerados ao salvar e quando a aba abre (sincronização idempotente). Valor de um mês só = ajuste do lançamento; mudar o cadastro leva junto os abertos do mês atual em diante ainda não conferidos, pagos ou ajustados. Encerrar cancela os meses seguintes abertos e mantém o histórico.
  - **Recorrentes antigos** (`is_recurring`) viram cadastros **"a revisar"**, que não geram nada até alguém conferir e ativar (evita criar meses por suposição). No ambiente local não havia nenhum; a migração foi conferida com dados de mentira numa transação desfeita.
  - Aviso da tela Despesas atualizado (antes dizia que recorrentes não tinham suporte).
  - Testes: SQL — financeiras 12/12 (nova `finance_v2_recurring`) e de contrato preservado 8/9 (`approve_proposal_atomic` com o mesmo problema de fuso da 4.1). Deno 28/28 (rotas novas no teste de rotas). Vitest 629/629 (novo `RecurringCostsTab.test.tsx`). `tsc` limpo.
  - **Conferido no navegador, ambiente isolado:** cadastro "TESTE LOCAL Contabilidade" (800, dia 31, início no mês passado) criou nov (vence 30/11), dez (31/12) e jan (31/01); reajuste para 850 dia 10 mudou dez e jan e manteve nov; encerrar em 12/2026 cancelou jan. Dados de teste removidos.
  - **Ida para produção (anotar):** agendar a sincronização diária (`pg_cron`, já disponível no Supabase) — sem isso, os lançamentos só são criados quando alguém salva um custo fixo ou abre a aba; revisar e ativar os cadastros "a revisar" vindos dos recorrentes antigos. A tela Contas a Pagar antiga ainda filtra por `is_recurring` (sai na 4.3).
