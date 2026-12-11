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
| 15 | 03/12/2026 | **Desenho da Etapa 5 aprovado** (documentos e pendências, §5.6/5.13). (1) **Arquivo privado** de documentos (bucket fechado, download por link temporário); PDF, XML e imagem (JPG, PNG, WEBP, HEIC), até 20 MB; XML só guardado (leitura automática na Fase 2). (2) **Documento** = um arquivo + dados à mão: tipo (NFS-e, NF-e, NFC-e, Recibo, Comprovante, Guia, Extrato, Outro), recebido/emitido pela ATMOS, número, emissão, emitente + CPF/CNPJ, valor, base, CBS, IBS (crédito CBS/IBS na Etapa 8). Vários documentos por lançamento e **uma nota para vários lançamentos** (ligação N:N). (3) **Comprovante na baixa**: anexo ligado à baixa e ao lançamento. (4) **Status documental configurável**: os 11 da planilha, cada um com "conclui a pendência" (Conferido, Conferido com ressalva, Emitida, Encerrado sem NF, Encerrado sem documento fiscal); sem documento = Pendente; nota anexada = Recebido; conferir escolhe o status; soma das notas ≠ pago → só "Conferido com ressalva" com observação obrigatória. (5) **Pendências automáticas** que nascem e fecham sozinhas: pagamento sem documento (na baixa de conta a pagar; fora taxa da maquininha e reembolso à sócia; fornecedor que não emite NF pede recibo e pode encerrar "sem NF"), nota com valor diferente do pago, conta de terceiro (com alerta na baixa), recebimento sem NFS-e da ATMOS (por recebimento), DAS pago sem guia. (6) **Tela de Pendências** igual à aba (prioridade, competência, item, valor, tipo, próxima ação, responsável, situação), filtros, manual, resolver (resolvido / com ressalva / sem NF), aba Arquivo com as concluídas, link para o lançamento. (7) **Tela de Documentos** igual à Arquivo-Documentos, com envio direto. (8) Contas a pagar e receber ganham filtro e coluna de status documental e botão de anexar. (9) **Lançamentos antigos** não geram pendência para trás; status documental vazio até alguém conferir. (10) Fora: leitura de XML e e-mail de notas (Fase 2), crédito CBS/IBS, login da contabilidade e Drive (Etapa 8). (11) Partes com commit próprio: **5.1** servidor; **5.2** telas. | Migration (bucket privado, documentos e ligações, status documental, pendências automáticas), comandos e rotas na `finance-api`, telas Documentos e Pendências, ajustes na tela de contas. |
| 16 | 04/12/2026 | **Desenho da Etapa 6 aprovado** (conciliação, §5.8/§5.13). (1) **Importar extrato** em OFX, CSV ou XLSX escolhendo a conta; no OFX o identificador (FITID) evita linha repetida e o saldo final preenche o "saldo do banco" do mês; formatos conferidos com extratos de exemplo de cada banco quando chegarem (só no ambiente isolado). (2) **Sugestão de vínculo com confirmação** por valor, data (até 5 dias) e contraparte na descrição; botão para confirmar todas as sugestões exatas e únicas; **uma linha pode cobrir várias baixas** (soma tem que fechar; libera o bloqueio da D12); conta ainda não baixada → "Baixar e vincular" pela data e valor da linha com as regras da Etapa 4; desfazer vínculo pede motivo. (3) **Criar lançamento pela linha** (conta já baixada e vinculada): Rendimento (5.01.001), Tarifa bancária (categoria nova em Contas por categoria, "A verificar"), Transferência entre contas (6.01.001, Não DRE: saída numa conta e entrada na outra) e Outro (contraparte, conta, projeto, descrição). (4) **Resumo mensal por conta** igual à aba Resumo: saldo inicial (abertura da Etapa 1 ou fechamento anterior), entradas, saídas e rendimento pelas baixas do sistema, saldo calculado, saldo do banco (OFX ou digitado), diferença, situação, linhas sem vínculo e baixas sem linha. (5) **Fechar o mês só com diferença zero** (linhas sem vínculo só alertam); mês fechado trava baixa, estorno, vínculo e importação com data nele naquela conta; competência/DRE seguem editáveis; reabrir pede motivo, fica registrado e só sócio reabre. (6) Linhas antigas da tela atual ficam como "anteriores", fora do resumo até serem vinculadas. (7) Tela de Conciliação refeita (importar, revisar, vincular, resumo, fechar/reabrir). (8) Fora: leitura por e-mail/integração bancária e pendências automáticas de conciliação. Partes: **6.1** servidor; **6.2** telas. Teste de aceitação no fim da Fase 1. | Migration (vínculo N:1, criação pela linha, saldo do banco e fechamento por mês e conta, trava), parser OFX na `finance-api`, rotas novas, tela nova e testes. |
| 17 | 04/12/2026 | **Desenho da Etapa 7 aprovado** (relatórios e gestão, §5.8/§5.9). (1) **DRE gerencial** pelo grupo DRE e código do plano (receita bruta, deduções, receita líquida, custos diretos, margem de contribuição, despesas, receita financeira, resultado líquido; Não DRE fora), colunas por mês + total + % da receita bruta, período mensal/semestral/anual/livre, competência por padrão e caixa opcional, valor clicável abre os lançamentos; teste com os números de set/out da §5.13. (2) **Fluxo de caixa** diário/semanal/mensal, realizado (baixas) + projetado (contas abertas pelo vencimento), saldo por conta. (3) **Resultado por projeto:** previsto (valor da conta ao nascer) × realizado por item e total, em valor e %, consolidado por categoria. (4) **Painel de gestão** (primeira tela do financeiro, topo do menu): faturamento mês/ano (competência), margem média dos projetos fechados, ticket médio por projeto e por pessoa (B2B/B2C), caixa em meses (saldo dos bancos ÷ média das despesas fixas pagas nos últimos 3 meses), receita no forno (propostas enviadas/negociando), a receber/a pagar 30 dias, vencidos; filtro de período e tipo de cliente; números abrem os lançamentos. (5) **Fechamento do projeto:** checklist (tudo recebido, pago, documentos conferidos, sem pendência aberta, comissão do vendedor acertada); "Acertar comissão" leva a estimada ao valor final; com pendência não fecha; fechado trava a margem e recusa lançamento novo; reabrir com motivo, só sócio. (6) **DAS do projeto** = DAS do mês × recebido do projeto no mês ÷ recebido no mês; **comissão final do vendedor** = % da proposta × (recebido − pago − taxas − DAS do projeto, sem a própria comissão) — **a confirmar com a Lina/contabilidade** (o guia diz só "lucro líquido realizado"). (7) **Filtros salvos** por usuário e tela, com nome; **Excel e PDF** em todos os relatórios (biblioteca `jspdf` com tabelas); "Exportar a tela em Excel" nas listas que ainda não têm (Projetos, Conciliação, Custos fixos). (8) **Telas atuais ficam** (Dashboard, Lucro & Margem, Fluxo de Caixa, abas atuais de Relatórios); as novas são acrescentadas. (9) Fora: crédito CBS/IBS, login da contabilidade, cobrança (Etapa 8). Partes: **7.1** servidor; **7.2** telas; **7.3** exportação e filtros salvos. | Migration (fechamento e trava do projeto, filtros salvos, consultas de DRE/fluxo/projeto/painel), rotas novas na `finance-api`, telas novas, `jspdf`, testes. |
| 18 | 04/12/2026 | **Desenho da Etapa 8 aprovado** (acesso, contabilidade e automações, §5.7/§5.8/§5.9/§5.11). (1) **Perfis** (8.1): campo `finance_role` por pessoa da equipe (Configurações → Equipe): Administrador = sócio (tudo); Financeiro (lança, baixa, anexa, concilia, exporta; não reabre mês nem projeto, não edita plano de contas, não vê dados bancários de fornecedor); Contabilidade (só leitura e exportação, sem dados bancários nem propostas); Comercial (só o resultado dos projetos em que é o vendedor). Quem já tem o módulo financeiro vira Financeiro. Regras no servidor. **Histórico** por lançamento e tela geral para o sócio, lendo `finance_audit_events`. (2) **Cancelamento** (8.2), total ou parcial, com resumo para confirmar: contas a receber abertas canceladas; o já recebido do cliente vira, por valor, reembolso a pagar, multa retida (receita) ou crédito para viagem futura; contas a pagar abertas canceladas; sinal pago a fornecedor "devolvido" (conta a receber do fornecedor) ou "perdido" (fica como custo); projeto "Cancelado". **Crédito do cliente** = saldo no cadastro, usado como forma "Crédito do cliente" na baixa, sem banco. Valores de multa e crédito digitados por quem cancela (política D09 só em linhas gerais). (3) **CBS/IBS** (8.3): regime da ATMOS por período (Simples por dentro/por fora, data de início) pela competência; regime do fornecedor (Simples, MEI, regular) no cadastro e na nota; crédito aproveitável por nota só no regime por fora e conforme regra por regime do fornecedor (parâmetro "A verificar"); notas emitidas com código de classificação tributária; alíquotas como parâmetro; relatório mensal "Crédito CBS/IBS" com Excel e PDF. (4) **Pacote da contabilidade** (8.4): botão "Enviar para a contabilidade" por mês com planilha (DRE, lançamentos, conciliação, pendências, documentos), notas e comprovantes renomeados e extratos (a importação passa a guardar o arquivo); destino pasta do Drive configurável `Contabilidade / AAAA / MM - Mês`, reenvio cria versão nova, histórico de envios; **sem Drive configurado, sai .zip para baixar**; acesso ao Drive por conta de serviço do Google (precisa do projeto no Google Cloud). Login da contabilidade = perfil Contabilidade. (5) **Cobrança e avisos** (8.5): lembrete antes da parcela com chave Pix da ATMOS, recibo ao receber, aviso de atraso, resumo diário à equipe (vencidas e a vencer em 3 dias); textos, dias e chave Pix configuráveis; registro de envios; rotina diária (`pg_cron`) que também gera os custos fixos; **provedor de e-mail Resend** (precisa verificar o domínio); no ambiente local nada é enviado (registro "simulado"); **WhatsApp depois** (ManyChat, quando houver fluxo). (6) Fora: NFS-e pelo sistema, leitura de XML e e-mail de notas, retenção de impostos (Fase 2). Partes 8.1–8.5, as maiores em servidor e telas. | Migrations (perfis, cancelamento e crédito, regime e CBS/IBS, envios à contabilidade, cobrança), rotas novas na `finance-api`, telas e testes. |
| 19 | 05/12/2026 | **Desenho do teste de aceitação da Fase 1 aprovado.** (1) **Carga pelo caminho real:** script local lê o .xlsx "Controle Financeiro e Fechamentos" e grava pela `finance-api` no ambiente isolado; nenhum dado da planilha entra no repositório (só o script). (2) **Cadastros:** conta Nubank PJ com saldo de abertura 0 em 01/09/2026; projeto Galápagos (B2B, manual); clientes R.BRANDS, LED ID e Pousada Cristal da Terra; fornecedores com o CNPJ quando houver ("CPF parcial" fica vazio). (3) **Cada linha das abas Set/Out vira conta a pagar ou a receber** com a conta do plano, o projeto (Galápagos; "ATMOS" = sem projeto) e a competência da planilha, baixada pelo valor bancário; pró-labore, DAS e INSS de setembro pagos em outubro com competência setembro; lanche pago pela Lina (375,00) baixado como "pago pela sócia"; rendimento (12,98) criado pela linha do extrato. (4) **Datas:** sem extratos reais, cada movimento leva o último dia do mês da aba (só no ambiente isolado, marcado como data de teste); o extrato de cada mês é montado a partir das próprias linhas e a conciliação confere o saldo (79.474,64 e 56.655,88) e fecha os dois meses com diferença zero. (5) **DAS de outubro:** a previsão do sistema (6% sobre os recebimentos de outubro) fica e aparece no relatório como a única diferença esperada em outubro e no Galápagos. (6) **Conferência:** DRE gerencial (set/out), saldo conciliado e resultado do Galápagos (receita 143.628,21, custos 75.278,41, margem 60.546,80) contra a planilha, com relatório. (7) Fora: arquivos de notas, status documental e pendências. | Script `backend/scripts/acceptance-fase1.mjs` (lê o .xlsx por argumento), correções que o teste apontar. |
| 20 | 05/12/2026 | **Plano de ida para produção aprovado** (seção 9, item 2). **Fase 0 — leitura:** listar as migrations já aplicadas no Supabase real e contar contas, lançamentos, propostas e fornecedores; só leitura, senha do banco digitada pelo Gustavo no próprio terminal (não passa pelo assistente). **Fase 1 — ensaio:** cópia do banco real (estrutura + dados) restaurada só no ambiente local, migrations da branch aplicadas, conferência dos pontos "Ida para produção (anotar)" da seção 11 e das telas; a cópia tem dados pessoais, fica fora do repositório e é apagada no fim. **Fase 2 — lançamentos existentes:** pelo resultado do ensaio; proposta: revisar pelo `/legacy-review` só os abertos, o resto fica como anterior. **Fase 3 — preparo:** PR da branch para a `main` com preview da Vercel, `bun.lock`/`bun.lockb` com `jspdf`, segredos da `finance-api` (`FINANCE_CRON_SECRET`; `RESEND_API_KEY` e `GOOGLE_SERVICE_ACCOUNT_JSON` só se forem usados agora). **Fase 4 — janela de troca** combinada com a Lina, sem uso do admin: backup → migrations → funções → merge na `main` (Vercel) → segredos do Vault → conferir buckets privados e o job diário; volta atrás = restaurar o backup e o deploy anterior da Vercel. Banco e telas vão juntos (o v1 tira a gravação antiga das propostas). **Fase 5 — depois:** conferência só de leitura, perfis de acesso, custos fixos "a revisar" e os "a verificar" com a Lina/contabilidade. | Nenhuma gravação em produção antes da Fase 4; cada fase com aprovação do Gustavo antes da seguinte. |
| 21 | 07/12/2026 | **Ensaio da ida para produção sem cópia do banco real** (muda a Fase 1 da decisão #20). Como produção tem poucos dados (Fase 0), o ensaio é feito no ambiente local: banco no estado de produção (as 105 migrations que produção já tem), dados fictícios no mesmo formato e quantidade (12 lançamentos, 9 propostas em rascunho com 10 custos operacionais, 3 fornecedores, clientes), depois as 32 migrations do financeiro e conferência das telas. Para pegar mudanças feitas pelo painel sem migration, uma consulta só de leitura de estrutura (tabelas, colunas, funções, políticas, gatilhos) é rodada pelo Gustavo no SQL Editor e comparada com o banco local. Nenhum dado de cliente sai de produção; sem senha do banco. Os dados locais do aceite são guardados antes e devolvidos depois. | Script de ensaio local e consulta de estrutura em `scripts/`. |
| 22 | 08/12/2026 | **Plano da Fase 3 (preparo da ida para produção) aprovado.** (1) O Gustavo confere, só lendo, a data de publicação de cada Edge Function no Supabase e de qual commit/branch sai o site de produção na Vercel — 13 funções mudaram em setembro (segurança/privacidade) além da `finance-api`. (2) `bun.lock` atualizado com `jspdf` por `npx bun install`; build de produção conferido. (3) Todos os testes (SQL, Deno, Vitest) no estado final. (4) Roteiro escrito da Fase 4 que o Gustavo roda no próprio terminal (senha e token não passam pelo assistente): backup, as migrations do financeiro, publicar `finance-api` e as funções de setembro que faltarem, segredos `FINANCE_ALLOWED_ORIGINS` (`https://atmos.tur.br`, `https://www.atmos.tur.br`; sem ele o financeiro falha no navegador), `FINANCE_CRON_SECRET` e os dois do Vault, merge na `main`, conferência de buckets e da rotina diária, volta atrás. `RESEND_API_KEY` e `GOOGLE_SERVICE_ACCOUNT_JSON` ficam para depois (cobrança nasce desligada; sem Drive sai .zip). (5) Subir a branch e abrir o PR para a `main`, sem merge; o preview da Vercel aponta para o Supabase real, então nele só se confere o build e o site público, sem usar o admin. (6) Os 5 lançamentos antigos a receber em aberto ficam como "anteriores" na troca e são revisados na Fase 5, com a competência dada pela Lina, pela API. | `bun.lock`, roteiro em `docs/`, PR. Nada gravado em produção. |
| 23 | 08/12/2026 | **Corrigir o aviso de cookies bloqueado pela janela de login** (pedido do Gustavo na verificação de produção). Com a janela de login aberta, os botões do aviso não respondiam (defeito anterior, de maio): a janela modal tira os cliques do resto da página. O aviso volta a aceitar cliques, e clicar nele não fecha nenhuma janela. | `CookieConsent` com `pointer-events-auto` e marcador `data-cookie-consent`; `DialogContent` ignora o aviso como clique de fora; teste Vitest. |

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
- Desenho na decisão #18. Partes: **8.1** perfis e histórico; **8.2** cancelamento, reembolso e crédito; **8.3** CBS/IBS e regime; **8.4** pacote da contabilidade (Drive ou .zip); **8.5** cobrança automática e avisos por e-mail (Resend; WhatsApp depois).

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
  - **Ida para produção (anotar):** agendar a sincronização diária (`pg_cron`, já disponível no Supabase) — sem isso, os lançamentos só são criados quando alguém salva um custo fixo ou abre a aba; revisar e ativar os cadastros "a revisar" vindos dos recorrentes antigos. (A tela antiga de Contas a Pagar que filtrava por `is_recurring` saiu na 4.3.)

- **03/12/2026 — Etapa 4.3 (tela única de contas a pagar e receber, decisão #14):** sem migration (usa as leituras e comandos da 4.1).
  - **Tela** `AdminFinanceContas`: abas A pagar / A receber; os links "Contas a Pagar" e "Contas a Receber" do menu abrem a mesma tela, cada um na sua aba. As telas antigas `AdminFinanceContasPagar` e `AdminFinanceContasReceber` foram apagadas (o filtro por `is_recurring` saiu junto).
  - **Painel:** avisos de vencidas e a vencer em 3 dias (com o número da outra aba), cartões Vencido / Vence em 7 dias / Vence em 30 dias (clicar filtra a lista) e saldo previsto no fim do mês (bancos hoje + a receber − a pagar).
  - **Lista:** status Previsto, A vencer, Vencido, Pago/Recebido parcial, Pago/Recebido, Cancelado; previsto × realizado com a diferença e o motivo; filtros de status, projeto, fornecedor/cliente, conta do plano, competência e busca; exportar Excel.
  - **Baixa** (`SettleDialog`): valor real; se diferente do saldo, escolhe parcial ou "quitar com diferença" (motivo obrigatório); conta bancária (pré-escolhida quando só há uma) ou "Pago pela sócia" (só A pagar); forma do cadastro com nº de parcelas no cartão, ou texto livre; no recebimento, taxa da forma calculada e editável.
  - **Lote:** baixar, conferir valores (Previsto → A vencer) e editar competência, conta e observação das selecionadas. **Ações por linha:** conferir valores, valor real do DAS, cancelar com motivo (só sem baixa).
  - Testes: Vitest 637/637 (novo `AdminFinanceContas.test.tsx`), `tsc` limpo. SQL e Deno não rodados (servidor não mudou).
  - **Conferido no navegador, ambiente isolado:** pagar 1.050,00 numa conta de 1.000,00 com motivo → Pago com "Diferença R$ 50,00"; guia vencido pago pela sócia Lina → reembolso de 300,00 na 6.04.001, banco sem saída; recebimento de 2.000,00 no crédito à vista → taxa 99,80 lançada e paga, banco +1.900,20, previsão do DAS de dezembro criada (6% sobre os recebimentos do mês); valor real do DAS 198,35; edição em lote de observação; conferir valores em lote; baixa em lote de 2 contas (498,35). Saldos do painel bateram a cada passo. Cancelar foi coberto só pelo teste Vitest. Dados de teste removidos.

- **03/12/2026 — Etapa 5.1 (servidor: documentos e pendências, decisão #15):** migration `20261203200000_finance_documents_pendencies_v2`.
  - **Arquivo privado** `finance-documents` (20 MB; PDF, XML, imagem), lido e enviado só por quem tem o módulo financeiro; arquivo registrado não pode ser apagado do bucket.
  - **Documentos** (`finance_documents`) com tipo, recebido/emitido, número, emissão, emitente e CPF/CNPJ, valor, base, CBS, IBS, projeto e observação; **ligação N:N** com os lançamentos (`finance_document_links`), opcionalmente a uma baixa (comprovante ou NFS-e daquele recebimento).
  - **Status documental** configurável com os 11 da planilha; "Pendente" é calculado (não gravado), "Recebido"/"Emitida" automáticos ao anexar; conferir exige documento; nota ≠ pago só aceita "Conferido com ressalva" com observação.
  - **Pendências automáticas:** pagamento sem documento, nota com valor diferente do pago, conta de terceiro, recebimento sem NFS-e (uma por recebimento) e DAS pago sem guia; fecham sozinhas pelo status ou quando a condição some. Manuais: criar, editar, resolver (com ressalva / sem NF pedem observação), reabrir, excluir. Lista com filtros e contadores.
  - Tela de contas: filtro e campos de status documental, nº de documentos, pendências abertas e conta de terceiro na linha.
  - **Achado no teste e corrigido:** gravar "Pendente" na baixa aumentava a versão da conta uma vez a mais e quebrava a repetição idempotente do v1 (`finance_v1_core`, `finance_v1_safety`); por isso o "Pendente" passou a ser calculado.
  - **Diferença da decisão #15:** a pendência de documento não reabre sozinha se o documento for excluído depois de fechada (o status volta a "Pendente" e a tela mostra; reabrir é manual).
  - Testes: SQL — financeiras 13/13 (nova `finance_v2_documents`) e de contrato preservado 8/9 (`approve_proposal_atomic` com o problema de fuso já conhecido, rodado às 23h). Deno 29/29 (rotas novas). Frontend não mudou. Sem conferência no navegador (telas na 5.2).
  - **Ida para produção (anotar):** o bucket e as políticas de Storage entram pela migration; conferir no painel do Supabase que o bucket ficou privado. Só baixas feitas depois de aplicar geram pendência de documento.

- **03/12/2026 — Etapa 5.2 (telas de documentos e pendências, decisão #15):** sem migration (usa o servidor da 5.1).
  - **Contas a pagar e receber:** coluna e filtro de **status documental** (inclui "Sem status"), nº de arquivos e pendências abertas na linha, aviso de conta de terceiro; o Excel leva o status documental. Clicar na coluna abre **Documentos do lançamento**: lista, abrir (link temporário de 5 minutos), editar, excluir, **anexar** e **conferir** (escolhe o status; "Conferido com ressalva" pede observação; nota ≠ pago recusa "Conferido" e pede a ressalva).
  - **Baixa:** alerta de **conta de terceiro** antes de pagar; arquivo opcional (comprovante ou nota; no recebimento, comprovante ou NFS-e emitida) anexado à própria baixa. Se o anexo falhar, a baixa vale e o aviso manda anexar pela coluna.
  - **Documento:** envio para o arquivo privado (PDF, XML, imagem até 20 MB, caminho `AAAA/MM/<id>/<nome>`), dados da nota (tipo, recebido/emitido, número, emissão, emitente e CPF/CNPJ, valor, base, CBS, IBS, projeto, observação) e **lançamentos cobertos** (busca e inclui vários: uma nota para várias parcelas). Excluir apaga o registro e depois o arquivo.
  - **Pendências** (menu novo): igual à aba da planilha (prioridade, competência, item, valor, tipo, próxima ação, responsável, situação), contadores, abas **Abertas / Arquivo**, filtros (prioridade, tipo, responsável, origem, projeto, competência, busca), nova pendência manual, editar (automática só muda prioridade, próxima ação, responsável e observação), **resolver** (com ressalva / sem NF pedem observação), reabrir, excluir manual, link "ver lançamento" e Excel.
  - **Documentos** (menu novo): igual à Arquivo-Documentos (data, documento, emitente, valor, projeto, lançamentos e situação), filtros, envio direto, abrir, editar, excluir e Excel.
  - **Configurações → Status Documental:** lista com "conclui a pendência" e "em uso", novo status, editar; os do sistema só mudam nome e ordem.
  - **Corrigido junto:** a rota Projetos (Etapa 3.2) não estava na lista de acesso por módulo; usuário com módulos restritos não abria a tela. Entraram Projetos, Pendências e Documentos.
  - **Ambiente isolado:** `backend/scripts/start-local.py` passou a subir o **Storage** (antes excluído), necessário para enviar arquivos no teste local.
  - Testes: Vitest 648/648 (novos: documentos na tela de contas, anexo na baixa, Pendências, Documentos e Status documental), `tsc` limpo. SQL e Deno não rodados (servidor não mudou).
  - **Conferido no navegador, ambiente isolado:** fornecedor com conta de terceiro e 2 parcelas de 1.000; pagar a 2/2 com comprovante → alerta na baixa, arquivo ligado à baixa, pendências de documento e de terceiro abertas; NFS-e de 1.950 cobrindo as duas → status "Recebido" e pendência de valor diferente (50,00); "Conferido" recusado com a mensagem; "Conferido com ressalva" com observação fechou as pendências da 1/2; pendência manual criada, resolvida sem NF (pediu observação), reaberta pelo Arquivo e excluída; link temporário abre o PDF e o endereço público é recusado; arquivo registrado não sai do bucket direto, e excluir o documento pela tela apaga o arquivo; status de teste criado e regra travada nos do sistema. Dados e arquivos de teste removidos.
  - **Observado, sem mudar:** a pendência "pagamento sem documento" fecha ao **conferir** (regra da 5.1), não ao anexar; o texto da pendência de valor mostra os números do servidor sem formato ("nota 1950.00 · pago 2000.00").

- **04/12/2026 — Etapa 6.1 (servidor: conciliação, decisão #16):** migration `20261204100000_finance_reconciliation_v2`.
  - **Extrato:** OFX 1.x/2.x na mesma rota de arquivo do CSV/XLSX; FITID evita linha repetida; o saldo final (LEDGERBAL) vira o saldo do banco do mês quando é do último dia do mês e ninguém digitou outro. Linha com data em mês fechado é pulada na importação (a prévia avisa).
  - **Vínculo:** uma linha cobre uma ou várias baixas da mesma conta (soma com sinal fecha com a linha); conta ainda não baixada é **baixada e vinculada** pela data e valor da linha (regras da Etapa 4); se a baixa gera taxa da forma e o extrato vem líquido, a taxa entra no vínculo. Lote de vínculos tudo ou nada. Desfazer leva todos os vínculos da linha, com motivo; as baixas ficam.
  - **Sugestão:** baixas da conta até 10 dias e contas em aberto do mesmo sentido; "exata" = mesmo valor e sentido, até 5 dias; nome da contraparte na descrição soma pontos; "exata e única" quando só ela casa com a linha e só a linha casa com ela.
  - **Lançamento pela linha:** rendimento (5.01.001, categoria nova "Rendimento bancário"), tarifa (categoria nova "Tarifas bancárias", **conta a verificar**), transferência entre contas (6.01.001, cria a outra perna baixada na outra conta) e outro (contraparte obrigatória, conta e projeto opcionais). Rendimento, tarifa e transferência não pedem documento.
  - **Resumo do mês por conta:** abertura (saldo de abertura + baixas anteriores), entradas, saídas, rendimento (contas de natureza Receita financeira), calculado, saldo do banco, diferença, situação, linhas sem vínculo, linhas anteriores e baixas sem linha.
  - **Fechar:** só com saldo do banco e diferença zero; mês fechado recusa baixa, estorno, vínculo, desfazer e saldo com data nele naquela conta. **Reabrir:** motivo obrigatório, só sócio (administrador sem módulos restritos). Histórico de saldo, fechamento e reabertura com quem e quando.
  - O vínculo antigo do v1 (só 1:1) foi substituído; o formato antigo (`settlement_id` + `amount`) continua aceito.
  - Testes: SQL 23/23 (nova `finance_v2_reconciliation`; `finance_v2_suppliers_payments` passa a contar 15 categorias), Deno 32/32 (OFX e rotas novas). Frontend não mudou (tela na 6.2).
  - **Em aberto:** formatos reais do Nubank PJ e PagBank — o parser segue o padrão OFX e cabeçalhos comuns de CSV; conferir com extratos de exemplo. Conta da tarifa bancária a confirmar com a contabilidade.
  - **Ida para produção (anotar):** linhas gravadas pela tela antiga ficam como "anteriores" (fora do resumo até serem vinculadas de novo).

- **04/12/2026 — Etapa 6.2 (tela de conciliação, decisão #16):** sem migration (usa o servidor da 6.1).
  - **Tela refeita** `AdminFinanceConciliacao` (mesmo menu "Conciliação Bancária"): escolhe a conta; aba **Resumo por mês** igual à aba Resumo da planilha (saldo inicial, entradas, saídas, rendimento, saldo calculado, saldo do banco, diferença, situação, linhas e baixas sem vínculo), só meses desde o saldo de abertura; clicar no mês abre o extrato dele.
  - **Extrato do mês:** cartões do resumo; saldo do banco (vem do OFX ou digitado) com salvar; **Fechar mês** só com situação "Conferido" (diferença zero), avisando se ainda há linha ou baixa sem vínculo; mês fechado esconde as ações das linhas e mostra **Reabrir mês** (motivo obrigatório; o servidor só aceita sócio); histórico do mês (saldo, fechamento, reabertura, com quem e quando).
  - **Linhas:** filtros Sem vínculo / Vinculadas / Todas; sugestão na linha ("Exata", "Nome"; sugestão não exata aparece como "Possível"); **Confirmar** uma sugestão exata ou **Confirmar sugestões exatas (N)** de uma vez (só as exatas e únicas); **Vincular** escolhe uma ou várias baixas ou contas a baixar, com valor da baixa, "quitar com diferença" com motivo, forma e parcelas, e mostra se a soma fecha com a linha; **Criar lançamento** pela linha (rendimento, tarifa, transferência, outro); **Desfazer** com motivo. Lista "Baixas sem linha do extrato".
  - **Importar extrato:** OFX, CSV ou XLSX na conta escolhida; prévia com nº de linhas, meses, saldo final do OFX e linhas em mês fechado; depois de importar abre o mês do extrato.
  - O parser de extrato do navegador (`finance/bankReconciliation.ts` e teste) saiu: a leitura é do servidor (6.1), e a tela antiga gravava direto nas linhas, o que o v1 bloqueia.
  - Testes: Vitest 655/655 (novo `AdminFinanceConciliacao.test.tsx`), `tsc` limpo. SQL e Deno não rodados (servidor não mudou).
  - **Conferido no navegador, ambiente isolado:** conta com abertura de 1.000,00 em 01/11, conta a pagar 300 já paga e conta a receber 2.000 em aberto; OFX com 4 linhas e saldo final 2.699,50 → prévia certa, saldo do banco do mês preenchido; "Confirmar sugestões exatas (2)" vinculou o pagamento e **baixou e vinculou** o recebimento; tarifa 2,00 e rendimento 1,50 criados pela linha → diferença 0,00; fechar → ações somem; reabrir com motivo → histórico com saldo, fechamento e reabertura; desfazer vínculo e vincular de novo pela escolha manual ("Fecha com a linha"). Dados de teste removidos (incluindo a previsão de DAS gerada pelo recebimento).
  - **Etapa 6 concluída.** Próxima: Etapa 7 (relatórios e gestão).

- **04/12/2026 — Etapa 7.1 (servidor: relatórios e gestão, decisão #17):** migration `20261204110000_finance_reports_management_v2`.
  - **DRE gerencial** (`/reports/management-dre`): seções pela natureza do plano (rótulo pelo grupo DRE), linhas por conta, colunas por mês, total e % da receita bruta; subtotais receita líquida, margem de contribuição, resultado operacional e resultado líquido; Não DRE fora; competência (valor da conta, realizado se fechou com diferença) ou caixa (baixas); filtros de projeto e segmento; detalhe de cada célula. Conta sem classificação aparece numa seção própria e entra no resultado.
  - **Fluxo de caixa** (`/reports/cash-projection`): diário/semanal/mensal; realizado pelas baixas em conta bancária (pago pela sócia fica fora); projetado pelas contas em aberto a partir de hoje (vencidas entram hoje); saldo de abertura conta o saldo inicial de cada conta na data dele; saldo por conta.
  - **Resultado do projeto** (`/projects/{id}/result`): previsto = valor da conta quando nasceu (antes do primeiro ajuste), realizado = baixas; por item e consolidado por conta do plano; DAS rateado pelo recebido no mês; contas Não DRE "fora do resultado"; receita em conta de outra natureza abate custo.
  - **Comissão final do vendedor:** % da proposta × (recebido − pago − DAS rateado), nunca negativa (a confirmar com a Lina). "Acertar comissão" ajusta a conta estimada (com registro do ajuste), cria se não existia ou cancela se zero; recusa se já foi paga com outro valor.
  - **Fechamento:** checklist (tudo recebido, tudo pago, documentos com status que conclui, sem pendência aberta, comissão acertada); fechar guarda o retrato do resultado e trava contas e baixas do projeto (nada novo, nenhuma mudança de valor/estado/competência/conta, nenhuma baixa ou estorno); nome e observação seguem editáveis; reabrir com motivo, só sócio; histórico de acertos, fechamento e reabertura.
  - **Painel de gestão** (`/management-panel`): faturamento do mês, do ano e do período (competência, contas de natureza Receita), margem média dos projetos fechados, ticket por projeto e por pessoa (nº de pessoas da proposta) por segmento, caixa em meses (saldo dos bancos ÷ média das despesas de natureza Despesa pagas nos 3 meses fechados), receita no forno (propostas enviadas/negociando), a receber e a pagar em 30 dias, vencidos.
  - **Filtros salvos** por usuário e tela.
  - Testes: SQL 24/24 (nova `finance_v2_reports` com os números de set/2026 da planilha: receita 130.050,00, DAS 7.803,00, custos 50.590,46, despesas 3.601,90 → **resultado 68.054,64**), Deno 33/33. Frontend não mudou (telas na 7.2).
  - **Em aberto:** base da comissão final e rateio do DAS a confirmar com a Lina/contabilidade; "despesas fixas" do caixa em meses usa todas as contas de natureza Despesa (o plano não separa fixa de operacional no grupo DRE).

- **04/12/2026 — Etapa 7.2 (telas de relatórios e gestão, decisão #17):** migration `20261204120000_finance_reports_safeupdate_v2` (correção).
  - **Painel de gestão** (`AdminFinancePainel`, menu "Painel de gestão", primeiro item do Financeiro; `/admin/financeiro` abre nele): vencidos a receber e a pagar, faturamento do mês, do ano e do período (competência), margem média dos projetos fechados, receita no forno, ticket médio por projeto e por pessoa (B2B/B2C), caixa em meses (com a conta explicada), a receber e a pagar em 30 dias; filtro de período e de tipo de cliente. Cada número abre a tela dos lançamentos: DRE, Resultado por projeto, Fluxo de caixa ou Contas já filtrada (`?window=overdue|30`, que a tela de Contas passou a ler).
  - **Relatórios** (`AdminFinanceRelatorios`): abas novas **DRE gerencial** (período mês/semestre/ano/livre, competência ou caixa, cliente, projeto; seções, contas e subtotais por mês com total e % da receita bruta; clicar no valor abre os lançamentos), **Fluxo de caixa** (diário/semanal/mensal, por conta; realizado, previsto, saldo e saldo por conta) e **Resultado por projeto** (previsto × realizado de cada projeto e consolidado por conta do plano). A tela antiga "Relatórios Consolidados" ficou como está, na aba **Consolidados**.
  - **Resultado do projeto** (`ProjectResultPanel`, no detalhe do projeto e no Resultado por projeto): previsto × realizado (receita, DAS rateado, custos, margem, comissão, lucro), por conta e por item; checklist de fechamento; **Acertar comissão**, **Fechar projeto** (só com o checklist completo) e **Reabrir** (motivo; o servidor só aceita sócio); histórico.
  - **Bug real achado e corrigido:** o Supabase carrega a extensão *safeupdate* nas conexões da API, que recusa `DELETE` sem `WHERE`. A DRE gerencial, o fluxo de caixa e o resultado do projeto da 7.1 limpavam a tabela temporária assim e falhavam pela tela ("DEPENDENCY_UNAVAILABLE"). Os testes SQL rodam como `postgres`, sem a extensão, e não pegaram. Corrigido com `WHERE true`; a suíte `finance_v2_reports` ganhou uma verificação que recusa `DELETE` sem `WHERE` em qualquer função do financeiro.
  - Fluxo de caixa: a nota de vencidos saiu da coluna de saídas (o servidor soma vencidos a receber e a pagar) e foi para o período ("previstos incluem X vencidos (a receber + a pagar)").
  - Testes: SQL 24/24, Vitest 665/665 (novo `ManagementReports.test.tsx`; teste novo do link `?window` em Contas), `tsc` limpo. Deno não rodado (handler não mudou).
  - **Conferido no navegador, ambiente isolado:** `/admin/financeiro` abre o painel; projeto manual de teste com receita 1.000 recebida e custo de 400 pago a 380 com diferença → DRE com receita 1.000, DAS 60 (6%), custo 380; detalhe da célula com o lançamento; resultado do projeto com margem prevista 540 (54%) e realizada 560 (56%); checklist bloqueou o fechamento com documentos e pendências abertas; depois de encerrá-las, fechou, recusou conta nova no projeto fechado ("INVALID_TRANSITION"), reabriu com motivo e mostrou o histórico; fluxo mensal e semanal; link do painel abriu Contas filtrada em Vencido. Os documentos foram encerrados direto no banco local, só para chegar ao fechamento (essa regra tem teste SQL). Dados de teste removidos.

- **04/12/2026 — Etapa 7.3 (exportação e filtros salvos, decisão #17):** sem migration.
  - **Excel e PDF** nos três relatórios novos (DRE gerencial, Fluxo de caixa, Resultado por projeto), com o que está na tela; PDF com título, período, tabela e rodapé com data e página (bibliotecas `jspdf` e `jspdf-autotable`, carregadas só ao gerar).
  - **Filtros salvos com nome** (`SavedFilters`), por usuário e tela: nos três relatórios e nas listas Contas a pagar/receber (uma lista para cada aba), Pendências e Documentos. Escolher aplica, salvar com o mesmo nome substitui, a lixeira apaga, Enter salva.
  - **"Exportar Excel"** nas listas que ainda não tinham: Projetos, Conciliação (resumo por mês ou extrato do mês com as baixas sem linha) e Custos fixos.
  - Testes: Vitest 665/665 (filtros salvos e exportação no `ManagementReports.test.tsx`), `tsc` limpo.
  - **Conferido no navegador, ambiente isolado:** PDF da DRE gerado (application/pdf); Excel da DRE, de Projetos e da Conciliação gerados; filtro "semanal" salvo no Fluxo de caixa, aplicado depois de recarregar (Mensal → Semanal) e apagado. Custos fixos: botão presente, mas sem cadastro local para exportar (coberto só pelo código).
  - **Ida para produção (anotar):** `bun.lock` e `bun.lockb` não foram atualizados com `jspdf`/`jspdf-autotable` (só `package-lock.json`; o Bun não está instalado nesta máquina). Se o build da Vercel usar Bun, rodar `bun install` e versionar os dois antes do deploy.
  - **Etapa 7 concluída.** Próxima: Etapa 8 (acesso, contabilidade e automações).

- **04/12/2026 — Etapa 8.1 (perfis de acesso e histórico, decisão #18):** migration `20261204130000_finance_roles_history_v2`.
  - **Perfis:**
    - `admin_permissions` ganha `finance_role` (financeiro, contabilidade ou comercial) e `seller_id`.
    - Perfil efetivo pela função `public.finance_role()`:
      - sócio (acesso total) = Administrador;
      - módulo financeiro = Financeiro, ou Contabilidade se marcado;
      - Comercial = sem o módulo financeiro e com vendedor ligado.
    - Quem já tinha o módulo continua Financeiro.
  - **Regras no servidor:**
    - **Financeiro:** não edita o plano de contas. Reabrir mês e projeto e ver dados bancários de fornecedor já eram só do sócio.
    - **Contabilidade:** só salva filtros e exporta. Não vê resultado de proposta nem contratos assinados. Não lê propostas pelo banco (salvo se tiver o segmento comercial). Não envia nem apaga arquivos do arquivo privado.
    - **Comercial:** só a lista de projetos (filtrada pelos dele) e o resultado de cada um, mais filtros salvos.
  - **Gestão dos perfis:** em **Financeiro → Configurações → Perfis de acesso**, só para sócio.
    - **Diferença da decisão #18:** a decisão dizia Configurações → Equipe. Essa tela lista a equipe pela função `manage-admin`, que não roda no ambiente local, então os perfis ficaram nas configurações do financeiro.
    - Financeiro e Contabilidade recebem o módulo financeiro; Comercial e "Sem acesso" tiram esse módulo.
    - Se a pessoa ficaria sem nenhum módulo, a gravação é recusada (lista vazia = acesso total).
  - **Histórico:** tabela `finance_change_log`, preenchida por gatilho em lançamentos e baixas.
    - Guarda quem, quando, ação, motivo e só os campos que mudaram (antes → depois).
    - Cada lançamento em Contas ganha o botão **Histórico**; comandos anteriores ao registro aparecem resumidos.
    - Aba **Histórico** geral (só sócio): filtro por data, pessoa e ação, as mudanças de cada comando e Excel.
  - **Telas:**
    - menu **Meus projetos** para o Comercial (resultado previsto × realizado, sem botões);
    - aviso "somente leitura" para a Contabilidade;
    - em Contas e no resultado do projeto, a Contabilidade não vê botões de baixa, conferência, cancelamento, fechamento ou reabertura.
  - **Testes:**
    - SQL 25/25 (suíte nova `finance_v2_roles`);
    - Deno 34/34 (rotas novas);
    - Vitest 670/670 (novo `FinanceRoles.test.tsx`);
    - `tsc` limpo.
  - **Conferido no navegador, ambiente isolado:**
    - abas Perfis de acesso e Histórico visíveis para o sócio;
    - pessoa de teste com módulos financeiro e B2B passada a Comercial com vendedora → gravou o perfil, tirou o módulo financeiro e manteve o B2B;
    - lançamento de teste criado e editado → Histórico mostrou a criação e "Nota — → NF-123", com quem e quando;
    - histórico geral listou o comando com a mudança.
    - Dados de teste removidos.
  - **Não conferido no navegador:** a visão logada como Contabilidade e como Comercial (há um só login de teste local). Essas regras estão cobertas pelo teste SQL.
  - **Ida para produção (anotar):** depois de aplicar, o sócio marca em Perfis de acesso quem é Contabilidade ou Comercial; até lá todos com o módulo seguem Financeiro.

- **04/12/2026 — Etapa 8.2 (cancelamento, reembolso e crédito do cliente, decisão #18 item 2):** migration `20261204140000_finance_cancellation_credit_v2`.
  - **Servidor:**
    - Comando `project.cancel` (`POST /projects/{id}/cancel`), total ou parcial, e resumo `GET /projects/{id}/cancel-draft`.
    - **Total:** cancela as contas abertas sem baixa (ficam no histórico) e encerra o saldo das que têm baixa parcial; o projeto fica "Cancelado" e não aceita lançamento novo. Exige destinar todo o recebido do cliente.
    - **Parcial:** cancela só as contas escolhidas; conta com baixa não se cancela.
    - O recebido do cliente vai, por valor, para **reembolso** (conta a pagar ao cliente, categoria nova "Reembolso ao cliente", conta a verificar), **multa retida** (só registrada no cancelamento) e **crédito para viagem futura** (saldo no cadastro do cliente). Destinar mais que o recebido é recusado.
    - Sinal pago a fornecedor: **devolvido** (conta a receber do fornecedor, categoria nova "Devolução de fornecedor", conta a verificar) ou **perdido** (continua como custo).
    - **Crédito do cliente:** tabela `finance_client_credits`; saldo = créditos − baixas com crédito (estorno devolve o saldo); leitura `GET /client-credits`. Baixa de conta a receber do cliente com `client_credit: true`, sem banco, sem taxa, forma "Crédito do cliente"; não passa do saldo. A regra "banco ou sócia" da baixa passou a aceitar o crédito como terceira opção.
  - **Telas:**
    - Detalhe do projeto ganha **Cancelar projeto** (só sócio e Financeiro, projeto aberto): tipo, motivo, contas que saem, destino do recebido (reembolso com vencimento, multa, crédito) com "falta destinar", sinais de fornecedor, cancelamentos anteriores; **Revisar** mostra o resumo e **Confirmar cancelamento** grava.
    - Baixa de conta a receber mostra **"Crédito do cliente (saldo R$ X)"** quando o cliente tem saldo.
  - **Testes:**
    - SQL 26/26 (suíte nova `finance_v2_cancellation`; `finance_v2_suppliers_payments` passa a contar 17 categorias);
    - Deno 35/35 (rotas novas);
    - Vitest 672/673 na suíte cheia (falha = estouro de tempo conhecido do editor de propostas, que passa isolado 12/12; numa primeira execução, com o navegador aberto, foram 7 falhas de tempo em 3 arquivos); teste novo `ProjectCancelDialog.test.tsx` 3/3;
    - `tsc` limpo.
  - **Conferido no navegador, ambiente isolado:**
    - projeto com 400 recebidos de 1.000, parcela 2 de 600 em aberto e hotel com sinal de 200 de 500;
    - cancelamento total com reembolso 100, multa 50, crédito 250 e hotel devolvendo 150: o resumo listou tudo; depois de confirmar, a parcela 2 foi cancelada, a parcela 1 e o hotel tiveram o saldo encerrado, nasceram o reembolso a pagar (100) e a devolução a receber (150), e o projeto ficou Cancelado;
    - em outro projeto do mesmo cliente, a baixa mostrou "Crédito do cliente (saldo R$ 250,00)"; o recebimento de 250 ficou parcial (falta 50), sem banco, e o saldo de crédito foi a 0.
    - Dados de teste removidos (incluindo a previsão de DAS gerada pelo recebimento de teste).
  - **Em aberto (a confirmar com a Lina/contabilidade):**
    - contas do reembolso ao cliente e da devolução de fornecedor (estão "a verificar");
    - a multa só fica registrada no cancelamento — se deve virar receita na DRE;
    - o recebimento com crédito gera a pendência "Recebimento sem NFS-e", embora o dinheiro tenha entrado antes, no projeto cancelado;
    - o "Previsto" do resultado do projeto cancelado continua com o valor das contas canceladas.

- **04/12/2026 — Etapa 8.3 (CBS/IBS e regime, decisão #18 item 3, §5.7):** migration `20261204150000_finance_cbs_ibs_v2`.
  - **Servidor:**
    - **Regime da ATMOS por período** (`finance_tax_regimes`): Simples com CBS/IBS por dentro (no DAS) ou por fora, a partir de um mês, valendo até o próximo cadastro. **Nenhum regime foi cadastrado** (o mês da troca é ponto a confirmar com a contabilidade).
    - **Regime do fornecedor** (Simples, MEI, regular) no cadastro (`suppliers.tax_regime`) e na nota (`finance_documents.supplier_regime`). Na nota vazia vale o do fornecedor das contas ligadas ou, se não houver, o do fornecedor com o mesmo CPF/CNPJ.
    - **Regra de crédito por regime do fornecedor** (`finance_cbs_ibs_credit_rules`): % do CBS/IBS destacado que vira crédito. As três começam vazias ("a verificar").
    - **Crédito por nota recebida (NFS-e, NF-e, NFC-e)**, pela data de emissão:
      - sem regime da ATMOS no mês → a verificar;
      - por dentro → não aproveitável;
      - por fora → (CBS + IBS) × % da regra; sem regime do fornecedor, sem regra ou sem CBS/IBS na nota → a verificar.
    - **Notas emitidas** ganham o código de classificação tributária (`tax_classification_code`).
    - **Alíquotas CBS e IBS de referência** em `finance_tax_settings` (vazias).
    - **Relatório mensal** `GET /reports/cbs-ibs?month=AAAA-MM-01`: notas recebidas com crédito e motivo, notas emitidas com CBS/IBS e classificação, totais (crédito aproveitável, notas a verificar, emitidas sem código).
    - Rotas `GET /tax-config`, `POST /tax-regimes`, `PATCH /tax-regimes/{id}`, `POST /tax-regimes/{id}/delete`, `PATCH /cbs-ibs-rules/{regime}`, `PATCH /cbs-ibs-rates`. A Contabilidade lê o relatório e não muda parâmetros (regra da 8.1).
  - **Telas:**
    - **Configurações → Impostos** (aba nova): regime da ATMOS (lista com o vigente, cadastrar por mês, excluir), crédito por regime do fornecedor, alíquotas CBS/IBS e também a alíquota e o dia de vencimento do DAS, que até agora só existiam no servidor (Etapa 4.1).
    - **Fornecedores:** campo "Regime tributário (CBS/IBS)".
    - **Documento:** nas recebidas, "Regime do emitente" (padrão = o do cadastro) e a linha "Crédito CBS/IBS" calculada; nas emitidas, "Código de classificação tributária".
    - **Relatórios → Crédito CBS/IBS** (aba nova), com escolha do mês, Excel e PDF.
  - **Testes:**
    - SQL 27/27 (suíte nova `finance_v2_cbs_ibs`);
    - Deno 36/36 (rotas novas);
    - Vitest 677/679 na suíte cheia (as 2 falhas são o estouro de tempo conhecido do editor de propostas); teste novo `CbsIbs.test.tsx` 6/6;
    - `tsc` limpo.
  - **Conferido no navegador, ambiente isolado:**
    - fornecedor de teste com CNPJ, nota recebida de 1.000 (CBS 9, IBS 1) e nota emitida de 5.000 (CBS 45, IBS 5) em dezembro;
    - sem regime, o relatório mostrou a nota "a verificar" com o motivo "Regime da ATMOS não cadastrado para 12/2026";
    - pela tela: regime "por fora" desde 12/2026 (marcado vigente), regra do regime regular em 100% e fornecedor marcado "Regime regular";
    - resultado: crédito de R$ 10,00, com o regime achado pelo CNPJ do emitente; o documento mostrou "Aproveitável · R$ 10,00";
    - código 000001 gravado na emitida (o aviso "sem classificação" sumiu); PDF e Excel gerados.
    - Dados de teste removidos e parâmetros devolvidos ao estado inicial.
  - **Em aberto (a confirmar com a contabilidade):** o regime da ATMOS e o mês da troca; o % de crédito de cada regime de fornecedor; as alíquotas CBS/IBS; os códigos de classificação. O crédito usa a data de emissão como competência da nota.

- **04/12/2026 — Etapa 8.4 (pacote da contabilidade, decisão #18 item 4, §5.8):** migration `20261204160000_finance_accounting_package_v2`.
  - **Onde fica:** Relatórios → aba **Contabilidade**. Escolhe o mês e clica em **Enviar para a contabilidade** (sócio e Financeiro). A Contabilidade vê o histórico e baixa os pacotes, sem montar nem configurar.
  - **O que vai no pacote:**
    - planilha `ATMOS Contabilidade AAAA-MM vN.xlsx` com as abas Resumo, DRE (competência, com subtotais), Lançamentos (competência no mês: previsto, realizado, situação, status documental e notas ligadas), Movimentos (baixas com data no mês, por conta ou "pago pela sócia"/crédito do cliente), Conciliação (resumo do mês por conta), Pendências (abertas + as do mês) e Documentos (com o nome do arquivo no pacote);
    - pasta **Notas e comprovantes** com os arquivos renomeados (`AAAA-MM-DD Tipo Nº Emitente R$ valor.ext`; nome repetido ganha "(2)");
    - pasta **Extratos** com os arquivos dos extratos que têm linhas no mês.
    - Arquivo que não está no arquivo privado não trava o envio: fica listado como "não encontrado" no histórico.
  - **Extrato guardado:** a importação passou a guardar o arquivo original (arquivo privado novo `finance-accounting`, caminho `extratos/<hash>/<nome>`). Extratos importados antes da 8.4 não têm arquivo; o Resumo conta quantos.
  - **Destino:**
    - **Sem pasta do Drive** (estado atual): sai um `.zip`, guardado no arquivo privado e baixado pelo histórico (link temporário de 5 minutos).
    - **Com pasta do Drive** (o sócio cola o link ou o ID na mesma aba): `<pasta>/AAAA/MM - Mês/Envio N - dd-mm-aaaa HHhMM/` com a planilha e as subpastas. Acesso por **conta de serviço do Google** (segredo `GOOGLE_SERVICE_ACCOUNT_JSON` na função `finance-api`). Pasta configurada sem a conta instalada → o envio é recusado com aviso.
  - **Versões:** cada envio do mês é uma versão nova (1, 2, …), com quem, quando, destino, tamanho e lista de arquivos; nada é apagado nem substituído.
  - **Corrigido junto:** o gateway local (`scripts/start-isolated-frontend.sh`) não subia com a planilha carregada na partida (o `exceljs` pede `--allow-sys=umask`); a biblioteca passou a ser carregada só ao montar o pacote e o script ganhou a permissão (também resolve a leitura de extrato XLSX no ambiente isolado).
  - **Testes:**
    - SQL 28/28 (suíte nova `finance_v2_accounting`: dados do mês, nomes repetidos, versão única, histórico, pasta só do sócio, perfis, caminhos aceitos no arquivo privado, caminho do extrato na prévia);
    - Deno 41/41 (novo `accounting.test.ts`: .zip com planilha e arquivos, recusa sem conta de serviço, envio ao Drive com assinatura do token e estrutura de pastas simulada, extrato guardado na importação, rotas);
    - Vitest 682/682 (novo `AccountingPackage.test.tsx`); `tsc` limpo.
  - **Conferido no ambiente isolado, pelo gateway local** (chamadas reais à `finance-api`, ao banco e ao Storage):
    - nota de teste anexada a um lançamento de novembro e extrato CSV importado e confirmado → o lote gravou o caminho do arquivo;
    - dois envios de novembro → versões 1 e 2 no histórico; o `.zip` da v2 tem a planilha com as 7 abas, a nota renomeada (idêntica ao original) e o extrato.
    - Dados e arquivos de teste removidos.
  - **Não conferido no navegador:** a aba Contabilidade na tela (a sessão de teste do navegador tinha expirado; coberta pelo teste Vitest) e o envio real ao Google Drive (sem conta de serviço; coberto pelo teste Deno com o Google simulado).
  - **Ida para produção (anotar):**
    - para usar o Drive: criar projeto no Google Cloud, ativar a Drive API, criar a conta de serviço, gravar o JSON da chave no segredo `GOOGLE_SERVICE_ACCOUNT_JSON` da função; a pasta tem de estar num **Drive compartilhado** (conta de serviço não tem espaço próprio) e compartilhada com o e-mail da conta de serviço como editor;
    - conferir no painel do Supabase que o bucket `finance-accounting` ficou privado.

- **04/12/2026 — Etapa 8.5 (cobrança e avisos, decisão #18 item 5, §5.5/§5.9):** migration `20261204170000_finance_billing_notices_v2`.
  - **Onde fica:** Financeiro → Configurações → aba **Cobrança e avisos**. Só o sócio altera; o Financeiro vê o registro e usa "Processar agora"; a Contabilidade não vê.
  - **Mensagens:**
    - **lembrete** antes do vencimento da parcela do cliente, com a chave Pix da ATMOS;
    - **aviso de atraso** depois do vencimento;
    - **recibo** de cada recebimento do cliente;
    - **resumo diário à equipe** com as contas vencidas e as que vencem em até 3 dias (a pagar e a receber).
  - **Configurável:** ligar/desligar, nome e e-mail do remetente, "responder para", chave Pix e tipo, e-mails da equipe, dias antes e depois, recibo e resumo ligados ou não, e os textos (assunto e corpo) com campos `{cliente}` `{valor}` `{vencimento}` `{descricao}` `{projeto}` `{pix}` `{dias}` `{data_pagamento}` `{data}`.
  - **Tudo nasce desligado.** Ativar exige e-mail de envio. Sem chave Pix, lembretes e atrasos ficam "Não enviado" com o motivo; cliente sem e-mail também.
  - **Registro de envios** (`finance_billing_messages`): tipo, destinatário, assunto, texto, lançamento, situação (na fila, enviado, simulado, falhou, não enviado) e motivo; filtros por tipo e situação. Uma chave por mensagem impede repetir o mesmo aviso; falha é tentada de novo até 3 vezes.
  - **Rotina diária** (`pg_cron`, todo dia às 8h de Brasília): gera os custos fixos (Etapa 4.2) e as mensagens do dia e chama a `finance-api` (`POST /billing/send`, protegida por segredo) para enviar. "Processar agora" faz o mesmo na hora.
  - **Envio** pelo **Resend**. Sem a chave do provedor (ambiente local), a mensagem é marcada "simulado" e nada sai.
  - **Testes:**
    - SQL: suíte nova `finance_v2_billing` PASS; financeiras todas PASS; de contrato preservado 8/9 (`approve_proposal_atomic` com o problema de fuso já conhecido, rodado às 22h);
    - Deno 45/45 (novo `billing.test.ts`: simulado sem provedor, envio pelo Resend com sucesso e falha, segredo da rotina, rotas);
    - Vitest 686/686 numa segunda execução (a primeira teve 1 estouro de tempo); novo `BillingTab.test.tsx` 4/4;
    - `tsc` limpo.
  - **Conferido no navegador, ambiente isolado:**
    - aba aberta com o padrão (desligada);
    - ativada pela tela com e-mail de envio, chave Pix e e-mail da equipe de teste;
    - cliente de teste com parcela de 1.000,00 vencendo em 3 dias e outra de 250,50 vencida ontem;
    - "Processar agora" gerou lembrete, atraso e resumo, todos "Simulado (sem provedor)", com valores, datas, projeto e chave Pix nos textos;
    - processar de novo não duplicou.
    - Dados de teste removidos e configuração devolvida ao padrão (desligada).
  - **Não conferido:** recibo pela tela (coberto pelo teste SQL) e envio real pelo Resend (coberto pelo teste Deno com o provedor simulado).
  - **A confirmar com a Lina:** dias padrão (lembrete 3 dias antes; atraso 1 e 7 dias depois), textos padrão, chave Pix e e-mail de envio. WhatsApp fica para depois (ManyChat).
  - **Ida para produção (anotar):**
    - Resend: criar a conta, verificar o domínio do e-mail de envio e gravar `RESEND_API_KEY` na função `finance-api`;
    - gravar `FINANCE_CRON_SECRET` na função e, no Vault do Supabase, os segredos `finance_api_url` (endereço da função) e `finance_cron_secret` (o mesmo valor); sem eles a rotina só gera as mensagens e os custos fixos, e o envio fica para "Processar agora";
    - `SUPABASE_SERVICE_ROLE_KEY` já vem na função;
    - conferir que a extensão `pg_cron` ficou com o job `finance-daily-routine` (resolve também a sincronização diária dos custos fixos anotada na 4.2).
  - **Fase 1 (Etapas 0–8) concluída.** Próximo: teste de aceitação com setembro e outubro de 2026 da planilha.

- **05/12/2026 — Teste de aceitação da Fase 1 (decisão #19): passou.** Script `backend/scripts/acceptance-fase1.mjs`.
  - **Como roda:** `node backend/scripts/acceptance-fase1.mjs "<planilha .xlsx>" [--report=arquivo.json]`, só no ambiente isolado (recusa se o Supabase não for o local). Lê a planilha pelo caminho dado (nada dela vai para o repositório), entra com o admin de teste local e grava tudo pela `finance-api` (164 chamadas). `--cleanup` apaga os dados "ACEITE" do banco local. A API aceita 60 comandos por minuto; o script espera o minuto seguinte quando chega no limite.
  - **O que foi lançado:** 69 linhas das abas Set 2026 (37) e Out 2026 (32): 67 contas baixadas pelo banco, o lanche pago pela Lina (375,00) baixado como "pago pela sócia" e o rendimento (12,98) criado pela linha do extrato. A previsão do DAS de setembro, gerada sozinha pelos recebimentos (6% de 130.050,00), recebeu a guia real (7.803,00) e foi paga em outubro com competência setembro. Extrato de cada mês importado em CSV (30 de 36 e 29 de 32 linhas com sugestão "exata e única"; as outras repetem valor no mesmo dia, por causa da data de teste), linhas vinculadas às baixas, saldo do banco digitado e os dois meses fechados.
  - **Resultado: 74 conferências bateram ao centavo** contra as abas DRE Gerencial, Resumo e Projeto Galápagos:
    - DRE por conta e mês (22 contas × 2 meses) e os totais: setembro com receita 130.050,00, DAS 7.803,00, custos 50.590,46, despesas 3.601,90 e **resultado 68.054,64**;
    - conciliação: saldo inicial, entradas, saídas, rendimento, saldo calculado, diferença zero e mês fechado em setembro (**79.474,64**) e outubro (**56.655,88**);
    - Galápagos: receita 143.628,21 e custos 75.278,41.
  - **Única diferença, a esperada (decisão #19):** a previsão do DAS de outubro, **814,69** (6% de 13.578,21). Com ela, o resultado de outubro fica −12.588,45 (planilha −11.773,76, sem a guia) e a margem do Galápagos 59.732,11 (planilha 60.546,80).
  - A DRE da tela (Relatórios → DRE gerencial, 01/09 a 31/10) mostra os mesmos números.
  - **Observado, sem mudar:**
    - o projeto fica com 59 pendências abertas (pagamentos sem documento; documentos ficaram fora do teste);
    - "Tudo pago" fica pendente por causa do reembolso de 375,00 à Lina, ainda em aberto (na planilha, "reembolso permanece a confirmar");
    - o reembolso aparece no resultado do projeto como "fora do resultado", como na planilha.
  - **Dados no ambiente isolado:** a carga "ACEITE" ficou no banco local para consulta pelas telas (projeto "ACEITE Galápagos", conta "ACEITE Nubank PJ"); apagar com `--cleanup`.
  - **Fase 1 aceita nos números.** Ficam para a Lina/contabilidade os pontos "a confirmar" já anotados nas etapas.

- **07/12/2026 — Ida para produção, Fase 0 (leitura, decisão #20):** consulta só de leitura `scripts/prod-readonly-check.sql` rodada pelo Gustavo no SQL Editor do Supabase (projeto atmos-PRD), sem senha do banco. O caminho por terminal (`scripts/prod-readonly-check.sh`) ficou guardado, mas não foi usado.
  - **Migrations:** produção tem 105, todas existentes na branch: as 81 da `main` **mais 24 de setembro** (`20260911120000`–`20260922160000`, privacidade da proposta, segurança e pipeline) que estão só na branch — foram aplicadas direto no banco sem passar pela `main`. Faltam as **32 do financeiro**: 12 do v1 (`20261013170000`–`20261013181000`) e 20 da v2 (`20261203100000`–`20261204170000`). A `20260410000000_force_insert` tem texto diferente na branch (cria e revoga o acesso na mesma transação); em produção já está aplicada e não roda de novo.
  - **Dados (só contagens):**
    - plano de contas **0**, contas bancárias **0**, linhas de extrato **0**;
    - fornecedores 3, nenhum com Pix ou banco;
    - clientes 39;
    - propostas: 9, todas em rascunho, nenhuma com contrato assinado; custos operacionais 10;
    - lançamentos 12 (2025: 7 · 2026: 5): a pagar pagos 4, a receber pagos 3, a receber pendentes 5; nenhum recorrente.
  - **Já existe:** `pg_cron`, `pg_net` e Vault. Do financeiro novo, nenhuma tabela. Bucket só `assets` (público).
  - **O que isso muda nos pontos "Ida para produção (anotar)":**
    - plano de contas vazio: as 28 contas da planilha entram sem conflito;
    - sem dados bancários de fornecedor: a mudança para a tabela restrita não move nada;
    - sem recorrentes: nenhum cadastro "a revisar";
    - as 9 propostas são rascunhos: passam à regra v2 no próximo salvamento, e os 10 custos operacionais viram itens gerais (resultado igual);
    - nenhuma assinada: "Contratos assinados a lançar" nasce vazio;
    - lançamentos antigos a revisar: só os 5 a receber pendentes; os 7 pagos ficam como anteriores;
    - contas bancárias (Nubank PJ, PagBank) precisam ser cadastradas depois da troca, com o saldo de abertura.
  - **Não verificado:** mudanças de estrutura feitas pelo painel sem migration (a lista de migrations bate, mas não prova a ausência delas).
  - **Consequência:** a `main` está atrás do banco de produção; o merge da branch na `main` (Fase 4) leva também o código de setembro que acompanha essas 24 migrations.

- **07/12/2026 — Ida para produção, ensaio local (decisão #21):** scripts `backend/scripts/rehearsal-prod.sh` (`prepare` / `upgrade` / `restore`), `backend/scripts/rehearsal-seed.sql` (dados fictícios) e `backend/scripts/rehearsal-check.mjs` (conferência pela `finance-api`).
  - **Como foi:**
    - o banco local do aceite foi guardado;
    - subiu um banco vazio com só as 105 migrations que produção tem;
    - entraram dados fictícios com as contagens da Fase 0 (39 clientes, 3 fornecedores, 9 rascunhos com itens no dia e veículo "4×4 ATMOS", 10 custos operacionais, 12 lançamentos antigos sem conta do plano);
    - depois, as migrations do financeiro, como na Fase 4.
  - **Bug achado e corrigido** (migration nova `20261207100000_finance_null_contract_status_fix_v2`): em rascunho o `contract_status` fica vazio (NULL), e a condição "não travada" das migrations da 2.2 e da 2.4 dava NULL. Por isso os custos operacionais não viravam itens gerais e o "4×4 ATMOS" não virava "4×4 do guia". Em produção, os 10 custos teriam sumido do editor (o bloco antigo só aparece em proposta travada). Os testes anteriores não pegaram porque as propostas de teste tinham o campo preenchido.
  - **Resultado depois da correção:** as 33 migrations aplicaram sem erro, em 17 s. **18/18 conferências OK:**
    - 28 contas no plano e nenhuma conta bancária;
    - painel de gestão e resumo das contas abrem;
    - os 12 lançamentos antigos aparecem nas contas (a receber: 3 pagos e 5 vencidos; a pagar: 4 pagos), fora do financeiro novo;
    - a revisão de um antigo pendente (`/legacy-review`) funcionou;
    - as 9 propostas seguem rascunho na regra v1 até o próximo salvamento, e o resultado já conta os custos movidos;
    - 10 itens gerais ocultos do cliente, custo 2.750 igual ao dos custos antigos;
    - 9 veículos convertidos;
    - buckets novos privados e job diário `finance-daily-routine` criado.
  - **Achado, sem mudar:** não existe tela para revisar lançamento antigo. A revisão é só pela API e pede vencimento, competência e "obrigação independente". Para os 5 pendentes de produção: fazer pela API na Fase 4 ou criar uma tela pequena (a decidir).
  - **Não conferido:**
    - telas no navegador: o login de teste não pôde ser lido nesta sessão (as conferências foram pela API, com o mesmo código das telas no servidor);
    - salvar uma proposta antiga pela tela;
  - **Estado do ambiente isolado:** ficou com o banco do ensaio. `bash backend/scripts/rehearsal-prod.sh restore` devolve o banco do aceite.

- **08/12/2026 — Estrutura de produção conferida (decisão #21):** o Gustavo rodou `scripts/prod-structure-check.sql` no SQL Editor (só leitura: nomes e códigos md5, sem dados) e o resultado foi comparado com o banco do ensaio (as 105 migrations).
  - **Iguais:** as 42 tabelas e suas colunas; as 42 funções (texto e permissões de execução); gatilhos; políticas de acesso (inclusive as do Storage); permissões de anon, authenticated e service_role; RLS ligado nas mesmas tabelas; bucket `assets` público.
  - **Única diferença:** a tabela `atmos_local_migration_checksums`, que só existe no ambiente local (controle do `apply-local.py`).
  - **Conclusão:** ninguém mudou a estrutura de produção pelo painel fora das migrations. O ensaio vale para produção.

- **08/12/2026 — Ida para produção, Fase 3 (preparo, decisão #22), parte local:**
  - **Lockfiles:** o `bun.lock` estava muito atrás do `package.json` (Vite 5, React Router 6, sem `jspdf`). Foi gerado de novo a partir do `package-lock.json` (`npx bun@1 install --lockfile-only`, mesmas versões; instalação com `--frozen-lockfile` conferida). O `bun.lockb` antigo (binário, também desatualizado) saiu. Build de produção (`vite build`) passou.
  - **Testes no estado final:** SQL 29/29, Deno 45/45, Vitest 686/686, `tsc` limpo.
  - **Bug achado e corrigido** (migration `20261208100000_finance_daily_routine_auth_fix_v2`): a `finance-api` é publicada com `verify_jwt = true`, e a rotina diária chamava `/billing/send` sem `Authorization`; em produção o gateway do Supabase recusaria a chamada antes da função. A rotina passa a mandar a chave pública anon guardada no Vault (`finance_api_anon_key`). A suíte `finance_v2_billing` confere a URL e os cabeçalhos. São agora **34 migrations** a aplicar em produção.
  - **Achado:** além da `finance-api`, 13 funções mudaram em setembro (segurança/privacidade). Falta saber se já estão publicadas em produção (passo 1, com o Gustavo).
  - **Funções em produção (print do painel, 08/12):** 15 publicadas; as 13 que mudaram na branch aparecem "há 3 meses" (setembro), `calendly-webhook` e `og-meta` "há 8 meses" (não mudaram); `finance-api` não existe. Como a `enrich-prospect` mudou de novo em outubro e a data é aproximada, o roteiro publica de novo as 13 junto com a `finance-api`.
  - **PR:** `linaheimpelcontato-ui/atmos-atmos#2` aberto ("Financeiro novo (Fase 1)"), sem merge; preview da Vercel construído sem erro, protegido por login da Vercel.
  - **Preview conferido (site público, sem admin):** início, Roteiros, Cachoeiras e Experiências abrem; o catálogo carrega do Supabase real (Cachoeiras com 462 imagens, nenhuma quebrada); sem erro no console além de um endereço não resolvido de um carregamento anterior (tela de login da Vercel). 
  - **Site em produção (Vercel, 08/12):** deploy de 22/09 do commit `d8c57c2` ("fix: restore admin interactions and stabilize proposal workflows"), ponta da branch `codex/atmos-stabilization` — não da `main` (parada em maio, `7d1f989`). A nossa branch contém esse commit e tem 34 commits depois dele (o financeiro); o merge não perde nada do que está no ar. Production Branch da Vercel conferida: `main` (o merge publica o site).
  - **Fase 3 concluída.**
  - **Roteiro da Fase 4:** `docs/ROTEIRO-FASE4-PRODUCAO.md` (backup, migrations com ensaio `--dry-run`, funções, segredos `FINANCE_ALLOWED_ORIGINS` e `FINANCE_CRON_SECRET` e os três do Vault sem mostrar valores, merge, conferências e volta atrás).
  - **Observado, sem mudar:** o pacote principal do site tem 8,7 MB (2,3 MB comprimido); não conferido se já era assim na `main`.

- **08/12/2026 — Ida para produção, Fase 4 (troca) feita:**
  - Login da CLI e ligação ao projeto pelo Gustavo; backup em `~/atmos-backup-prod` (estrutura, dados e papéis; contagens iguais às da Fase 0), fora do repositório.
  - **34 migrations aplicadas** (`supabase db push`), sem erro; antes, ensaio `--dry-run` com as mesmas 34.
  - **Funções publicadas** com `--use-api` (sem Docker, por falta de espaço em disco): `finance-api` e as 13 alteradas na branch.
  - **Segredos:** `FINANCE_ALLOWED_ORIGINS` e `FINANCE_CRON_SECRET` na função; os três do Vault pelo SQL Editor (valores nunca exibidos).
  - **Merge do PR #2 na `main`**; Vercel publicou o site novo. Conferido: a `finance-api` aceita `https://atmos.tur.br` (CORS) e recusa chamada sem login.
  - **Achado e corrigido (decisão #23):** aviso de cookies sem clique com a janela de login aberta. Vitest 687/687 (com limite de 30 s por teste; com 5 s houve estouros de tempo por carga da máquina), `tsc` limpo, conferido no navegador no ambiente isolado.
  - **Observado:** o disco do Mac está quase cheio (cerca de 2–3 GB livres).

