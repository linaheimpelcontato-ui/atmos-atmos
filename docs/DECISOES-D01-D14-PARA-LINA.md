# Decisões D01–D14 — para alinhar com Lina e a contabilidade

**Data:** 16/10/2026. Consolidado a partir de `backend/docs/COBERTURA-FIN-DEP.md`, `REGRAS-FINANCEIRAS.md` e `REQUISITOS-FINANCEIRO-LINA-2026-10-08.md`.

O backend já implementa o modo manual exato e bloqueios tipados pra cada um destes pontos — nada aqui foi inventado pra contornar a ausência de decisão. Enquanto não respondidas, o sistema continua operável no modo restrito (3 flags desligadas por padrão: `manual_plan_confirmation`, `settlement_partials`, `unpaid_adjustments`; geração automática sempre desligada).

| ID | Pergunta objetiva pra Lina/contabilidade | O que essa decisão libera |
|---|---|---|
| D01 | O que marca o início da obrigação financeira: aprovação da proposta, assinatura do contrato, pagamento do sinal, ou uma combinação? | Quando o sistema pode gerar título a receber/pagar |
| D02 | Como definir o cronograma de parcelas (nº de parcelas, % de entrada, datas de vencimento)? | Preenchimento automático do plano de pagamento |
| D03 | Quais campos são obrigatórios no cadastro de fornecedor (CNPJ, dados bancários, Pix)? Pode haver duplicidade proposital? | Validação obrigatória no cadastro |
| D04 | Comissão de fornecedor: é recebida separada ou abatida de algum repasse? Quando nasce a obrigação? | Lançamento automático de comissão |
| D05 | Pagamento parcial: é permitido? Como tratar excedente, juros, multa, desconto na baixa? | Liberar a flag `settlement_partials` |
| D06 | O valor do Serviço Atmos pode variar por dia (ex: 1º e último dia diferentes)? Com que critério? | Tarifa diferenciada por dia |
| D07 | Hospedagem sem unidades cadastradas no catálogo: qual é o caso real que precisa funcionar (ex: Amaná)? | Fluxo de hotel "simples" sem depender do catálogo |
| D08 | Uma operação pode juntar mais de uma proposta num resultado só, ou proposta = operação sempre? | Decidir se "grupo" vira uma entidade própria |
| D09 | Cancelamento e devolução: qual política se aplica ao que já foi recebido ou pago? | Habilitar estorno/cancelamento com segurança |
| D10 | Qual deve ser o plano de contas da Atmos (estrutura, códigos, hierarquia)? | Classificação dos lançamentos pro contador |
| D11 | Qual critério de data a contabilidade usa pra fechar o mês (vencimento, competência ou caixa)? | Layout do relatório de fechamento |
| D12 | Quais bancos/formatos de extrato serão usados? Como tratar agrupamentos e taxas na conciliação? | Homologar a conciliação com extratos reais |
| D13 | Ambiente de destino (Supabase), capacidade esperada, política de retenção de dados/exports | Dimensionar o rollout pra produção |
| D14 | Quem pode liberar uma conferência de custo/venda sem ser o autor original (delegação)? | Regra de alçada na tela de conferência |

## Como usar esta lista com a Lina

Não precisa (nem deve) virar um questionário técnico. Sugestão de conversa, seguindo a ordem do roteiro de demonstração já proposto no levantamento de requisitos:

1. Mostrar o cenário fictício funcionando (produto → fornecedor → proposta → conta a receber/pagar → baixa → resultado).
2. Em cada etapa, perguntar só a decisão relevante daquele momento (D01/D02 na aprovação, D04 na comissão, D07 quando chegar em hospedagem, etc.) em vez de despejar as 14 de uma vez.
3. Registrar a resposta como `decision_reference` — é literalmente o campo que a API exige pra ativar cada flag em `/settings`, então a resposta de Lina vira auditoria permanente, não "uma conversa que a gente lembra".
4. D10/D11/D12 (plano de contas, fechamento, bancos) são perguntas pra levar à contabilidade dela, não pra Lina resolver sozinha.
5. D13 é sua decisão técnica (Gustavo), não da Lina.
