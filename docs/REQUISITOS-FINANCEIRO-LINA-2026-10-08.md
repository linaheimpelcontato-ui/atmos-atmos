# Atmos — necessidades de Lina para construção e integração do módulo financeiro

**Data de consolidação:** 08/10/2026.  
**Fontes principais:** oito áudios de Lina enviados em 22 e 23/09/2026, a nota de retomada de 23/09 e os relatos da reunião original nela registrados.  
**Finalidade:** documentar o que Lina relatou, o resultado que espera conseguir operar e os pontos que precisam ser esclarecidos para a construção do módulo financeiro.  
**Situação deste documento:** levantamento de necessidades. Sua conclusão não representa implementação, homologação ou aprovação de novas regras comerciais.

## 1. O resultado que Lina espera

Lina quer conseguir conduzir uma operação de turismo inteira dentro da Atmos, com continuidade entre os cadastros, a montagem da proposta e o financeiro:

**Cadastrar produto e fornecedores → escolher o fornecedor e negociar os valores → montar e aprovar a proposta → acompanhar contas a receber e a pagar → registrar recebimentos e pagamentos → acompanhar o resultado do grupo → enviar informações à contabilidade.**

O problema central relatado é a ligação entre essas etapas. Ela percebeu mudanças na proposta, como o botão de validar custos, mas não compreendeu quais mudanças foram realizadas nos produtos e fornecedores nem como esses dados passaram a alimentar o financeiro.

No áudio das 23:55:08, ela explica que o erro de cálculo percebido era no resumo final e que sua maior preocupação era a organização do caminho inteiro. Isso mantém a correção dos cálculos como requisito, mas acrescenta uma exigência: demonstrar que cada cadastro tem efeito funcional nas etapas seguintes.

A operação deve permitir responder, de maneira clara:

1. Qual produto ou serviço está sendo vendido?
2. Quais fornecedores podem executar esse serviço?
3. Qual fornecedor foi escolhido para esta proposta?
4. Qual custo foi negociado e qual preço será cobrado do cliente?
5. Quem paga a quem, quanto e em quais condições?
6. Quais contas surgiram a partir dessa proposta?
7. Quais valores já foram recebidos ou pagos e quais continuam pendentes?
8. Qual foi o resultado da operação, incluindo valores extras?
9. Como esses movimentos aparecem no plano de contas e no relatório para a contabilidade?

**Fontes:** A03, A04, A05, A06, A07 e B01.

## 2. Fontes e limites de interpretação

### 2.1. Identificação dos oito áudios

Os códigos abaixo são usados ao longo do documento para permitir conferir a origem de cada necessidade.

| Código | Data e horário do arquivo | Conteúdo principal |
| --- | --- | --- |
| A01 | 22/09/2026, 23:35:11 | Dúvida sobre o que já foi alterado e sobre o que ela deve testar no painel. |
| A02 | 22/09/2026, 23:35:15 | Receio de apontar problemas em partes que ainda não foram trabalhadas. |
| A03 | 22/09/2026, 23:52:32 | Proposta de teste chamada Galápagos; pergunta sobre mudanças em produtos e fornecedores. |
| A04 | 22/09/2026, 23:54:50 | Organização dos dados do fornecedor, cadastro pelo produto, fornecedores alternativos e reflexo no financeiro. |
| A05 | 22/09/2026, 23:55:08 | Prioridade da integração entre as etapas, além da correção pontual do cálculo final. |
| A06 | 22/09/2026, 23:55:40 | Teste com produtos, fornecedores e proposta fictícios para verificar as contas geradas após aprovação. |
| A07 | 22/09/2026, 23:57:32 | Mudanças percebidas na proposta; plano de contas; exportação de DRE; demonstrações e orientação de testes. |
| A08 | 23/09/2026, 00:01:21 | Inventário das regras antes de modificá-las; bases de cálculo; edição de custo e venda com visão de lucro e margem. |

**B01** identifica a nota “ATMOS — necessidades da Lina e retomada — 23/09/2026”, acessível no Maestri como `atmos-necessidades-da-lina`. Ela reúne contexto da reunião original, relatos escritos adicionais e uma análise técnica anterior. Quando este documento usa B01, distingue o relato da cliente da interpretação técnica registrada nessa nota.

### 2.2. Como ler os requisitos

- **Pedido ou relato de Lina:** necessidade expressa nos áudios ou nos relatos preservados em B01.
- **Desdobramento funcional:** tradução da necessidade em um comportamento observável do sistema. Não é uma citação literal nem uma solução já aprovada por ela.
- **Critério de conferência proposto:** maneira sugerida de verificar a entrega. Os testes descritos aqui ainda precisam ser executados.
- **Decisão em aberto:** informação que não ficou determinada nas fontes. Não deve virar uma regra automática por suposição.
- **Estado conhecido:** observação de código ou registro anterior, separado das falas da cliente e de uma validação atual em produção.

As transcrições são automáticas. Foram preservadas incertezas como “Vão particular aeroporto”, provavelmente “Van particular aeroporto”, e “DRL”, provavelmente “DRE”. A interpretação de DRE é coerente com o contexto de contabilidade registrado em B01. Nenhum percentual, vencimento, preço comercial ou prazo de entrega foi deduzido dessas palavras incertas.

## 3. FIN-01 — Levantar as regras existentes antes de alterá-las

### O que Lina relatou

Lina reconhece que o sistema já contém muitas informações e regras construídas anteriormente. Ela pede um relatório para entender quais são essas regras, como funcionam suas bases de cálculo e onde estão os gargalos.

Trecho de A08:

> “Eu não quero que mexa nada nas regras, assim, antes a gente ver quais são elas”.

Ela teme que uma reorganização elimine uma regra importante que a equipe ainda não identificou. Também sinaliza que não terá disponibilidade para investigar sozinha toda a complexidade do sistema.

### O que precisa ser produzido

Um inventário compreensível para a operação, com a regra atual, os dados utilizados, um exemplo numérico e sua localização no sistema. Deve ficar claro o que é comportamento existente, o que é defeito e o que seria uma mudança comercial.

**Cobertura proposta para o inventário**, a partir das bases de cálculo mencionadas em A08 e das dependências registradas em B01:

| Assunto | O que explicar |
| --- | --- |
| Preço por pessoa e preço total/fixo | Como quantidade e número de participantes influenciam custo e venda. |
| Valores do catálogo e da proposta | Quais valores são sugeridos pelo cadastro e quais são negociados para aquela operação. |
| Guias e veículos | Onde há variação por modalidade, quantidade ou veículo e como isso entra na proposta. |
| Hospedagem | Unidades, modalidades, ocupação, diárias, custo, venda, comissão e caminho do pagamento. |
| Serviço Atmos | Base de cobrança por pessoa/dia e possibilidade mencionada de valores diferentes por dia. |
| Cortesias | Como afetam pagantes, divisão de valores e total do grupo. |
| Descontos | Base e ordem de aplicação dos descontos existentes. |
| Impostos configurados | Como o sistema calcula a partir da configuração atual. A adequação tributária exige validação própria. |
| Comissões | Origem, base de cálculo, beneficiário e influência no resultado; distinguir fornecedor e vendedor quando aplicável. |
| Custos operacionais | Como entram no resultado e como se relacionam com fornecedores. |
| Conferência | O que significa marcar um custo como validado e o que acontece se o item for alterado. |
| Proposta e financeiro | Em qual etapa cada lançamento existe hoje e qual ligação ainda falta. |

**Critério de conferência proposto:** Lina e Gustavo conseguem revisar os exemplos e identificar quais regras devem ser preservadas ou discutidas antes de qualquer alteração comercial.

**Limite:** este documento de necessidades não substitui esse inventário técnico e operacional.

**Fontes:** A08; B01, seções 4, 5 e 9.

## 4. FIN-02 — Organizar o cadastro de produtos e fornecedores

### 4.1. Problema de organização percebido

No exemplo de um transfer de aeroporto, Lina encontra CNPJ do fornecedor na área Fiscal e nome da empresa na área Logística. Ela considera essa distribuição confusa e pergunta se faltam informações no cadastro do produto.

A preocupação inclui tanto a organização visual quanto a funcionalidade dos campos: os dados precisam identificar a empresa e participar do processo financeiro.

### 4.2. Cadastro do fornecedor no contexto do produto

Ela pergunta se seria possível cadastrar o fornecedor enquanto cadastra ou edita o produto, fazendo esse fornecedor aparecer também na área de Fornecedores.

**Desdobramento funcional:** oferecer um caminho coerente para selecionar um fornecedor existente ou cadastrar um novo a partir do produto, mantendo o vínculo entre as duas áreas. A empresa escolhida no produto deve ser reconhecível na proposta e nos lançamentos relacionados.

Isso implica evitar registros independentes que pareçam representar o mesmo fornecedor, mas que não tenham conexão entre si. A escolha de telas, abas ou janelas é de implementação; Lina descreveu o resultado esperado, sem definir um layout definitivo.

### 4.3. Dados que precisam sustentar a operação

O nome da empresa e o CNPJ são mencionados diretamente em A04. A necessidade de dados suficientes para identificar e pagar o fornecedor faz parte do contexto operacional registrado em B01.

**Organização de informações proposta para validação:**

| Grupo de informações | Finalidade |
| --- | --- |
| Identificação do fornecedor | Saber qual pessoa ou empresa executa o serviço e recebe o pagamento. |
| Informações fiscais | Relacionar o fornecedor aos documentos e registros necessários à operação. |
| Contato | Permitir confirmar disponibilidade, condições e valores. |
| Dados e condições de pagamento | Apoiar a identificação do destinatário e a organização do pagamento. |
| Produtos e serviços associados | Identificar o que aquele fornecedor pode executar. |

A lista exata de campos obrigatórios, incluindo os dados bancários exigidos para cada tipo de fornecedor, precisa ser definida. O áudio não autoriza tornar todo campo obrigatório nem inventar dados para completar cadastros históricos.

**Critério de conferência proposto:** cadastrar um fornecedor no contexto de um produto, encontrá-lo na área de Fornecedores e reutilizar o mesmo vínculo na proposta e na obrigação financeira correspondente.

**Fontes:** A04; B01, seções 2, 3 e 5.

## 5. FIN-03 — Permitir fornecedores alternativos para o mesmo serviço

### O que Lina relatou

Um mesmo serviço, como um transfer de aeroporto, pode ser executado por diferentes fornecedores de carro. Ela questiona como representar isso de maneira organizada.

### Resultado esperado

O sistema deve distinguir o serviço oferecido das empresas que podem executá-lo. Na operação concreta, deve ser possível identificar qual fornecedor foi escolhido e quais valores foram negociados com ele.

**Desdobramentos funcionais:**

- Representar mais de uma alternativa de fornecedor para o serviço.
- Permitir identificar o executor escolhido para cada venda.
- Relacionar o custo daquela venda ao fornecedor efetivamente escolhido.
- Conservar a identificação do fornecedor ao acompanhar a proposta no financeiro.
- Manter compreensível a diferença entre uma alternativa disponível no catálogo e uma contratação específica.

**Exemplo ilustrativo:** o produto “Transfer aeroporto” pode ser executado pelos fornecedores A e B. Na proposta de teste, escolhe-se B. A conta a pagar daquela contratação deve apontar para B.

**Decisões em aberto:** o uso das variações já existentes atende à operação ou é necessária uma associação própria entre serviço e fornecedores? É preciso guardar custos padrão por alternativa? Como tratar a troca do fornecedor depois de aprovar ou pagar uma proposta?

Essas perguntas devem ser respondidas a partir da estrutura existente e de uma demonstração concreta, sem exigir que Lina desenhe o banco de dados.

**Fontes:** A04; B01, seções 2, 5 e 7.

## 6. FIN-04 — Fazer os dados do cadastro alimentarem a proposta

### O que precisa ficar demonstrável

Lina quer entender o efeito dos cadastros na proposta. Ao selecionar um produto, a operação deve conseguir reconhecer o serviço, seu fornecedor e os valores utilizados, de maneira coerente com o que foi cadastrado e negociado.

O cadastro fornece a referência inicial. A proposta representa uma venda concreta e precisa manter identificável o executor e o custo combinado para essa operação.

**Desdobramentos funcionais propostos:**

1. Incluir o produto na proposta e identificar a origem dos dados apresentados.
2. Conferir a alternativa de fornecedor escolhida.
3. Conferir quantidade, custo e venda aplicáveis à operação.
4. Registrar os ajustes negociados sem perder a referência do produto e do fornecedor.
5. Reabrir a proposta e encontrar os valores que foram efetivamente salvos.

A preservação de propostas anteriores quando o catálogo muda é um requisito técnico de integridade proposto para essa ligação. Não foi definida nos oito áudios uma política completa de atualização retroativa.

### Caso Galápagos

Lina menciona uma proposta de teste chamada “Galápagos”, relacionada a um passeio no final do mês, para verificar o comportamento. O relato fornece um contexto de teste; não autoriza editar essa proposta real ou completar seus dados por suposição.

**Fontes:** A03, A04 e A06; B01, seções 2, 3 e 7.

## 7. FIN-05 — Conferir e ajustar custo e venda no mesmo contexto

### O que Lina relatou

Ao montar os dias da proposta, ela vê o preço de venda. Entretanto, ao abrir “Validar custos”, consegue editar apenas o custo. Ela sugere conferir também o valor de venda e visualizar o lucro e a margem durante esse trabalho.

Trecho de A08:

> “tanto nos custos quanto na venda, pra conseguir também ter essa visão ali do lucro”.

### Resultado esperado

Uma conferência que permita analisar o item completo: custo do fornecedor, preço cobrado, quantidade e efeito sobre a rentabilidade. A venda precisa poder ser ajustada no contexto dessa conferência, conforme a melhoria solicitada.

**Desdobramentos funcionais:**

- Mostrar qual item, dia e fornecedor estão sendo conferidos.
- Diferenciar valor por pessoa, por unidade e total quando houver essas modalidades.
- Exibir custo e venda da proposta em análise.
- Permitir ajustar os valores pertinentes.
- Atualizar a visão de lucro e margem com base nas regras preservadas.
- Salvar e reabrir os valores sem perder o vínculo com o item conferido.

**Ponto de atenção:** a definição do indicador precisa ficar clara. Resultado de um item, margem do serviço e lucro líquido da proposta podem incluir componentes diferentes. Os áudios não estabelecem uma fórmula nova para margem nem determinam que imposto, comissão ou custo operacional seja excluído dela.

**Critério de conferência proposto:** ajustar custo e venda de um item de teste, observar o efeito no resultado, salvar, reabrir e verificar que os mesmos valores são usados na proposta.

**Fontes:** A07 e A08; B01, seção 4.

## 8. FIN-06 — Fazer a proposta avançar para contas a receber e a pagar

### 8.1. Expectativa expressa

Lina pede para cadastrar produtos e fornecedores, incluí-los em uma proposta, aprová-la e verificar quais contas aparecem no financeiro.

Trecho de A06:

> “espelhando as contas a pagar, e que contas são essas”.

Ela precisa reconhecer a origem das obrigações financeiras e compreender o que aquela proposta gera para cliente, Atmos e fornecedores.

### 8.2. Contas a receber

**Desdobramento funcional:** identificar os valores que a Atmos deve receber naquela operação, distinguindo o recebimento do cliente de uma comissão devida por um parceiro.

A conferência deve permitir relacionar o valor ao pagador, à proposta e à sua natureza. Condições de pagamento precisam ser representadas conforme a operação acordada, com vencimentos e valores definidos.

O áudio não determina número de parcelas, percentuais de entrada ou regras de vencimento. Esses dados não devem ser preenchidos automaticamente por conveniência técnica.

### 8.3. Contas a pagar

**Desdobramento funcional:** transformar os custos que representam obrigações da Atmos em contas identificadas por fornecedor e proposta, respeitando o valor negociado e o caminho real do pagamento.

Entram nessa análise os serviços contratados, hospedagens pagas pela Atmos e custos operacionais, como o fotógrafo mencionado na reunião original. Um custo precisa permitir descobrir quem receberá o dinheiro quando isso fizer parte da operação.

Nem todo valor exibido na proposta significa que o dinheiro deve passar pelo caixa da Atmos. O tratamento da hospedagem paga diretamente ao fornecedor precisa permanecer distinto.

### 8.4. Momento de geração

A06 associa a aprovação da proposta ao avanço para o financeiro. B01 também registra dependências com assinatura e sinal que ainda precisam ser esclarecidas.

**Decisão em aberto:** a aprovação comercial cria imediatamente obrigações financeiras ou prepara um conjunto de contas que será confirmado após completar condições e datas? Assinatura ou sinal são condições para alguma parte desse processo?

A proposta de comportamento deve ser apresentada com exemplos. O objetivo de integração após aprovação está expresso; todos os detalhes do marco de geração ainda não estão.

### 8.5. Integridade necessária à implementação

Os pontos abaixo são critérios técnicos propostos para cumprir o resultado pedido, não falas literais de Lina:

- Repetir a geração não pode duplicar a mesma obrigação.
- Uma comissão do fornecedor e um recebível do cliente devem manter origens distintas.
- Uma alteração posterior não pode apagar o histórico de algo já pago ou conciliado.
- Ausência de fornecedor, vencimento ou condição deve ficar visível para resolução.
- Histórico incompleto deve ser reconhecido como incompleto, sem preencher dados fictícios.

**Fontes:** A04, A05 e A06; B01, seções 2, 5 e 7.

## 9. FIN-07 — Tratar hospedagem conforme o caminho do dinheiro

### 9.1. Cliente paga à Atmos

Na operação registrada em B01, o cliente pode pagar a hospedagem à Atmos, que depois repassa ao fornecedor.

**Resultado esperado:** identificar a cobrança correspondente ao cliente e a obrigação da Atmos com a hospedagem, vinculadas à mesma proposta. Custo, venda e comissão precisam respeitar as regras levantadas no inventário.

### 9.2. Cliente paga diretamente à hospedagem

Também há o caso em que o cliente paga ao estabelecimento e a hospedagem repassa uma comissão à Atmos.

**Resultado esperado:** acompanhar o valor que cabe à Atmos como comissão, sem tratar todo o pagamento feito ao hotel como entrada e saída de caixa da Atmos.

### 9.3. Unidades, modalidades e negociação

O relato escrito de Lina inclui o bloqueio “Hospedagem sem unidades cadastradas. Cadastre no produto”. Ela explica que unidades correspondem, por exemplo, a diferentes tipos de chalé da hospedagem Amaná.

A necessidade é conseguir montar a proposta corretamente para o tipo de hospedagem contratado. Não foi aprovada nos áudios uma simplificação específica do modelo de quartos.

**Alternativa funcional a validar:** permitir tanto hospedagem organizada em unidades/modalidades quanto uma forma de negociação simples, quando fizer sentido para a operação, conservando os dados necessários de ocupação, diárias, custo, venda, comissão e pagamento.

### 9.4. Serviço Atmos por dia

B01 registra que a reunião original mencionou a possibilidade de variar o valor do serviço Atmos entre os dias, por exemplo no primeiro e no último dia. Trata-se de uma necessidade a recuperar e validar no inventário; os oito áudios não definem quais valores, percentuais ou critérios de desconto usar.

**Decisões em aberto:** quando a comissão é devida, quem a paga, seu vencimento, se é recebida separadamente ou abatida de repasse e como tratar cancelamentos ou mudanças de hospedagem.

**Fontes:** B01, seções 2, 5 e 6.3; A08 quanto à preservação das regras.

## 10. FIN-08 — Acompanhar pagamentos, recebimentos e rotina financeira

Lina quer usar o financeiro no dia a dia da empresa. B01 registra a necessidade de acompanhar contas a pagar, contas a receber, pagamentos e recebimentos.

**Desdobramentos funcionais propostos:**

- Localizar o que ainda precisa ser pago ou recebido.
- Identificar a pessoa ou empresa envolvida em cada movimento.
- Registrar o pagamento ou recebimento efetivamente realizado.
- Distinguir valor previsto, obrigação em aberto e dinheiro movimentado.
- Consultar a relação com a proposta e a classificação financeira.
- Acompanhar o efeito dos movimentos no caixa e no resultado da operação.

Uma proposta aprovada não constitui, por si só, evidência de recebimento. Da mesma forma, cadastrar uma despesa não comprova seu pagamento.

**Decisões em aberto:** pagamentos parciais, adiantamentos, parcelamento, estornos, devoluções, diferenças entre valor previsto e realizado e consequências de cancelamento. São situações a especificar; este documento não atribui a Lina uma política que ela não informou.

**Fonte:** B01, seções 1, 2, 5, 7 e 8.

## 11. FIN-09 — Apurar o resultado por grupo ou operação, incluindo extras

### O que Lina relatou

Na reunião original, ela explicou que há custos da empresa e custos referentes a uma operação específica. Também há gastos e receitas que aparecem depois do orçamento inicial.

Os exemplos preservados em B01 incluem:

- Custo operacional de fotógrafo, com identificação de quem receberá.
- Despesa inesperada com borracheiro durante a execução de um grupo.
- Receita adicional, como uma caixinha recebida do grupo.

### Resultado esperado

Conseguir atribuir cada entrada e saída à operação correspondente e consultar seu resultado, incluindo os valores que não estavam na proposta original.

**Desdobramentos funcionais:**

- Vincular receitas e despesas à proposta ou ao grupo identificado pela operação.
- Registrar extras após o fechamento da proposta.
- Distinguir movimentos próprios da empresa daqueles associados a um grupo.
- Consultar a composição do resultado e sua origem.
- Identificar movimentos ainda sem vínculo para que possam ser revisados.

**Critério de conferência proposto:** após uma proposta de teste, registrar um custo extra e uma receita extra; verificar que ambos aparecem na operação correta e modificam seu resultado.

**Decisão em aberto:** no modelo atual registrado em B01, a proposta é a referência do agrupamento. Lina precisa confirmar se um único grupo pode reunir várias propostas ou vendas. A criação de uma entidade independente de grupo depende dessa necessidade concreta.

**Fonte:** B01, seções 1, 2, 5 e 7.

## 12. FIN-10 — Manter plano de contas e exportar relatórios para a contabilidade

### 12.1. Plano de contas da Atmos

Em A07, Lina pergunta se há um lugar para cadastrar o próprio plano de contas e relaciona esse cadastro à exportação do DRE.

**Resultado esperado:** classificar os movimentos segundo uma estrutura compreensível para a Atmos e utilizável pela contabilidade. O plano de contas precisa participar dos lançamentos e dos relatórios.

**Desdobramentos funcionais propostos:** cadastrar e consultar classificações, atribuí-las aos movimentos e conferir como esses valores são consolidados no relatório.

O catálogo definitivo de contas, seus códigos, a hierarquia e os critérios de uso não foram fornecidos nos áudios. Devem ser alinhados com a operação e a contabilidade.

### 12.2. DRE e fechamento mensal

B01 registra que Lina tem acompanhamento mensal de um escritório contábil e precisa exportar informações, incluindo DRE.

**Resultado esperado:** disponibilizar um relatório do período que permita compreender receitas, custos, despesas e resultado, com a classificação necessária para a conferência contábil.

**Detalhamento proposto para validação:** período explícito, critério de datas, total por conta, identificação dos movimentos que compõem o total e relação com as propostas/grupos quando pertinente.

É necessário distinguir rentabilidade prevista da proposta, resultado baseado em lançamentos e fechamento aceito pela contabilidade. O formato final do DRE não está definido pelos oito áudios.

### 12.3. Número de nota fiscal

B01 registra o pedido de relacionar número de nota fiscal aos lançamentos e a preocupação com a organização das informações para a contabilidade.

**Resultado esperado:** conseguir identificar o documento fiscal associado ao movimento e recuperar essa informação na conferência ou exportação pertinente.

O pedido registrado é de vínculo e organização documental. Não há, nessas fontes, uma especificação fechada para emissão de NF pelo sistema. A preocupação citada com mudanças tributárias também não define alíquotas, enquadramentos ou regras fiscais a implementar.

### 12.4. Lacunas que precisam ficar visíveis

Como critério técnico proposto, lançamentos sem classificação, vínculo ou data necessária ao relatório devem ser identificáveis. A ausência de dados não pode ser confundida com um fechamento completo.

**Critério de conferência proposto:** classificar movimentos fictícios, gerar o relatório do período e conferir a correspondência entre lançamentos, contas, documentos e totais. O aceite do formato contábil requer participação da contabilidade.

**Fontes:** A07; B01, seções 2, 5 e 8.

## 13. FIN-11 — Conciliar o financeiro com os movimentos bancários

Lina manifesta interesse em conciliação bancária para apoiar o acompanhamento financeiro e o fechamento mensal.

**Resultado esperado:** comparar os movimentos do banco com os registros do sistema e reconhecer a qual recebimento ou pagamento cada movimento corresponde.

**Desdobramentos funcionais propostos:**

- Disponibilizar um caminho para trazer ou consultar os movimentos bancários utilizados na conferência.
- Localizar o lançamento financeiro correspondente.
- Registrar o vínculo e a evidência da conciliação.
- Identificar movimentos sem correspondência ou com divergência.
- Permitir conferir a ligação com a proposta, fornecedor e classificação quando existirem.

B01 registra uma implementação de importação CSV/XLSX e associação aos lançamentos. Isso é estado conhecido, não uma exigência de formato expressa por Lina nos oito áudios.

**Decisões em aberto:** banco e formato de extrato usados, tratamento de taxas, pagamentos agrupados, divergências e pagamentos parciais. Não houve especificação de Open Finance, sincronização bancária automática ou iniciação de pagamentos.

**Critério de conferência proposto:** usar um extrato fictício ou autorizado, associar movimentos a lançamentos e verificar que a conciliação conserva a identificação e o histórico. O comportamento de baixa precisa estar explícito; no estado registrado em B01, conciliar não marca automaticamente como pago.

**Fonte:** B01, seções 2, 5 e 8.

## 14. Dependências e problemas adicionais relatados

Estes itens foram relatados junto ao contexto da integração. Devem permanecer identificados para não desaparecerem do planejamento, mas não são prova de que todo o módulo correspondente está ausente.

### DEP-01 — Novo cliente não aparece no pipeline

**Relato escrito:** “Cadastrei um novo lead não entrou no Pipeline”.

**Necessidade:** o cliente cadastrado precisa ficar acessível no fluxo comercial adequado, de maneira que a equipe consiga continuar o atendimento e chegar à proposta.

**Diagnóstico anterior registrado em B01:** a criação manual em Clientes não atribuía etapa, enquanto as colunas do Kanban selecionavam clientes por etapa. Isso é compatível com o relato, mas a causa do caso concreto de Lina ainda precisava de reprodução.

**Conferência proposta:** cadastrar um cliente fictício pelo mesmo caminho, identificar seu segmento e verificar onde aparece no pipeline. Se não houver etapa configurada, o comportamento esperado precisa ficar claro para o operador.

### DEP-02 — Erro ao enriquecer perfil do cliente

**Relato escrito:** “Erro ao clicar em enriquecer perfil no cadastro de clientes”.

**Necessidade:** o recurso deve executar sua função ou apresentar uma falha compreensível, permitindo que o operador saiba como seguir.

**Diagnóstico anterior:** B01 registra uma integração com serviço de IA e verificação de acesso administrativo. Não confirma falta de chave, crédito ou permissão como causa.

**Conferência proposta:** reproduzir o erro em ambiente autorizado, observar a resposta real e corrigir a causa encontrada. Não considerar a simples existência do botão como evidência de funcionamento.

### DEP-03 — Hospedagem sem unidades

O bloqueio e a necessidade estão detalhados na seção 9. O caso precisa ser reproduzido com o tipo de hospedagem que Lina quer vender, preservando os dados de ocupação e precificação.

### DEP-04 — Contrato, assinatura e sinal

B01 registra implementação relacionada ao Clicksign e necessidade de esclarecer seu papel no fluxo. Assinar, aprovar comercialmente e pagar são etapas que precisam ser relacionadas de maneira explícita.

Não há evidência suficiente neste levantamento para considerar a integração externa completamente validada ou para escolher qual dessas etapas dispara todas as obrigações financeiras.

### DEP-05 — Atendimento e WhatsApp

A integração de atendimento/WhatsApp foi registrada para uma etapa posterior. Ela não deve ser usada como condição para começar o cenário fictício de produto, fornecedor, proposta e financeiro. O pipeline já existente e a futura integração de canais são trabalhos distintos.

**Fonte desta seção:** B01, seções 5, 6, 7 e 9.

## 15. FIN-12 — Demonstrar o funcionamento e orientar o que Lina deve testar

### 15.1. Problema de comunicação relatado

Em A01 e A02, Lina pergunta se deve revisar o painel inteiro, os valores ou os cadastros. Ela explica que pode acabar apontando problemas em partes que a equipe ainda não alterou.

Em A07, sugere compartilhar as entregas e, eventualmente, gravar a tela para mostrar “foi feito isso, testa isso”. A gravação aparece como uma sugestão de comunicação, sem formato ou duração obrigatórios definidos.

### 15.2. Resultado esperado

Cada entrega precisa informar claramente:

- O que foi alterado.
- Onde a alteração aparece.
- Qual problema ela pretende resolver.
- Como Lina pode testá-la.
- Qual resultado deve observar.
- O que continua pendente ou depende de uma definição dela.

**Formato de comunicação proposto:** uma explicação curta acompanhada do caminho na tela e de um exemplo reproduzível; vídeo ou capturas podem complementar quando ajudarem a mostrar a mudança.

### 15.3. Uso de dados fictícios

Em A06, Lina aceita expressamente um roteiro de teste com cadastros fictícios de produtos e fornecedores. O objetivo é demonstrar se a aprovação faz a proposta avançar para o financeiro e quais contas aparecem.

Isso permite iniciar a demonstração sem esperar que ela recadastre todo o catálogo ou envie uma planilha real. Uma operação real, como “Melhor aos 50”, continua útil para uma validação comercial posterior, conforme B01.

**Fontes:** A01, A02, A03, A06 e A07; B01, seções 7 e 8.

## 16. Roteiro de demonstração proposto

Este roteiro traduz os relatos em uma conferência prática. Os valores são fictícios, não são preços aprovados por Lina, e os passos abaixo não foram executados pela produção deste documento.

### 16.1. Cenário básico de serviço

**Premissas explícitas do exemplo:** um único transfer; cliente paga à Atmos; custo de R$ 2.000; venda de R$ 2.500; sem outros serviços, imposto, desconto, comissão ou custos no exemplo inicial. Condições e datas serão preenchidas com dados de teste definidos antes do lançamento.

| Passo | Ação | Resultado a conferir |
| --- | --- | --- |
| 1 | Cadastrar fornecedores fictícios A e B. | Fornecedores identificáveis, com os dados exigidos pelo cenário. |
| 2 | Cadastrar “Transfer aeroporto” e relacionar as alternativas. | Serviço disponível e alternativas reconhecíveis. |
| 3 | Incluir o transfer na proposta e escolher B. | Proposta conserva produto, executor e valores negociados. |
| 4 | Abrir a conferência de custo e venda. | Custo de R$ 2.000 e venda de R$ 2.500 aparecem no mesmo contexto. |
| 5 | Conferir a diferença entre venda e custo. | R$ 500 de diferença, antes de qualquer outro componente; 20% sobre a venda nesse exemplo isolado. |
| 6 | Salvar e reabrir a proposta. | Mesmos vínculos e valores persistidos. |
| 7 | Aprovar e seguir o marco financeiro definido. | Principal de R$ 2.500 a receber e obrigação de R$ 2.000 a pagar a B, conforme as condições definidas para o teste. |
| 8 | Repetir a ação de geração. | Nenhuma duplicação da mesma obrigação. |
| 9 | Registrar recebimento e pagamento fictícios. | Pendências e movimentos de caixa coerentes com as baixas realizadas. |
| 10 | Consultar a operação. | Entradas e saídas relacionadas à proposta e aos envolvidos corretos. |

### 16.2. Hospedagem e comissão

Executar casos separados para pagamento à Atmos e pagamento direto à hospedagem. No segundo, verificar que o pagamento do cliente ao hotel não aparece como dinheiro recebido pela Atmos e que a comissão da Atmos é identificada separadamente.

A definição da comissão e de suas datas deve preceder o teste. Não usar o teste para introduzir silenciosamente uma política comercial.

### 16.3. Extras, plano de contas e conciliação

Após o caso básico, incluir despesa extra e receita extra fictícias, vinculá-las à proposta, classificá-las e conferir o resultado. Relacionar um número fictício de documento quando fizer parte do cenário. Gerar o relatório do período e conferir os movimentos bancários de teste correspondentes.

### 16.4. Como registrar o resultado

Para cada passo, registrar o que foi observado e marcar **passou**, **falhou**, **bloqueado** ou **não executado**. Evidência de uma tela aberta, código existente ou teste automatizado isolado não equivale à conclusão do percurso inteiro.

O resultado esperado para Lina é uma demonstração que possa ser repetida pelos caminhos normais da interface, com explicação das pendências, sem correção manual de banco para completar as etapas de uso.

## 17. O que já existe e o que ainda precisa ser conectado ou validado

Esta seção é contexto técnico, não fala da cliente. Baseia-se em B01 e nas leituras locais da versão `d8c57c2`, branch `codex/atmos-stabilization`, durante a retomada. Não é uma nova auditoria de produção e não certifica os módulos abaixo como prontos.

| Parte | Estado conhecido | Trabalho a demonstrar ou completar |
| --- | --- | --- |
| Produtos e fornecedores | Há cadastro de produto, vínculo de fornecedor e fornecedor por variação. | Organização dos dados, alternativas por serviço e escolha coerente do executor. |
| Propostas e cálculos | Há composição de proposta, cálculos, custos e conferência. | Inventário das regras, conferência de custo e venda e continuidade com o financeiro. |
| Receitas e despesas | Há lançamentos com vínculos e informações financeiras. | Relação completa com a origem na proposta e rotina demonstrável. |
| Recebível da proposta | Há geração manual pelo total; a função lida gera vencimento na data da ação. | Rever o fluxo à luz das condições definidas; o caminho atual não resolve automaticamente parcelas. |
| Comissão de hospedagem | Há automação específica ao salvar a proposta. | Verificar convivência com o principal, marco comercial e ausência de duplicação. |
| Contas de fornecedores | A proposta pode identificar fornecedor e custo. | A geração completa de obrigações a pagar não foi demonstrada. |
| Plano de contas | Existe tela de configuração. | Confirmar estrutura da Atmos e sua ligação com lançamentos e exportação. |
| Relatórios | Há fluxo de caixa, resultado por proposta e DRE gerencial. | Validar bases, composição dos totais e formato esperado pela contabilidade. |
| Conciliação | Há importação e associação de movimentos. | Conferir formato usado pela operação e comportamento dos casos relevantes. |
| Grupo | Proposta é a referência atual do agrupamento financeiro. | Confirmar se isso atende à operação ou se há grupos com várias propostas. |
| Integrações externas | Existem implementações citadas em registros anteriores. | Funcionamento completo com os provedores não comprovado por este documento. |

Uma lacuna relevante observada na leitura da geração de recebível é que ela considera também comissões vinculadas ao verificar se a proposta já foi lançada. Isso exige conferência específica para que comissão de hospedagem e recebível principal não sejam confundidos. É um achado técnico, não uma regra comercial pedida por Lina.

O levantamento de necessidades deve orientar tanto o aproveitamento do que existe quanto a implementação do que falta. A fala histórica de que o financeiro tinha apenas páginas não descreve, sozinha, o estado posterior registrado em B01.

## 18. Decisões que precisam ser esclarecidas

As perguntas abaixo complementam necessidades expressas, sem transferir para Lina a responsabilidade de especificar a arquitetura.

| Tema | Decisão a esclarecer | Exemplo de consequência |
| --- | --- | --- |
| Marco financeiro | Aprovação, assinatura, sinal ou combinação dessas etapas? | Define quando preparar ou efetivar cada obrigação. |
| Informações incompletas | O que fazer quando faltar fornecedor, vencimento ou condição? | Define pendências visíveis e possibilidade de confirmar os lançamentos. |
| Parcelamento | Quais condições, valores e vencimentos são usados? | Define o cronograma de contas, sem parcelas inventadas. |
| Pagamento parcial | Como registrar uma liquidação parcial e o saldo restante? | Evita tratar um recebimento parcial como quitação total. |
| Comissão de fornecedor | Recebida separadamente ou abatida de algum repasse? Quando é devida? | Modifica os movimentos financeiros e suas datas. |
| Comissão de vendedor | A regra existente atende à operação? Quando nasce a obrigação de pagar? | Tema a inventariar; os oito áudios não trazem nova política. |
| Alteração após aprovação | Como tratar mudança de custo, venda, fornecedor ou quantidade? | Exige distinguir o que pode ser atualizado do que precisa de ajuste explícito. |
| Cancelamento e devolução | Qual política se aplica ao que já foi recebido ou pago? | Determina estornos e obrigações remanescentes. |
| Serviço Atmos por dia | A tarifa deve variar entre dias? Quais critérios? | Retoma a necessidade registrada da reunião original sem escolher valores. |
| Hospedagem simples | Qual operação precisa existir sem unidades previamente cadastradas? | Define a solução adequada ao bloqueio relatado. |
| Grupo e proposta | Uma operação corresponde sempre a uma proposta? | Determina se é necessário agrupar várias propostas. |
| Plano de contas | Qual estrutura deve ser adotada? | Define classificação e correspondência com a contabilidade. |
| Competência e fechamento | Qual critério de datas e qual formato a contabilidade espera? | Define o que entra em cada período do relatório. |
| Documento fiscal | Quais vínculos e informações são necessários por movimento? | Define a conferência documental, sem pressupor emissão de NF. |
| Extrato bancário | Quais bancos, formatos e casos de divergência são usados? | Delimita a validação da conciliação. |

Essas definições não impedem levantar regras, organizar evidências, diagnosticar os problemas relatados e preparar cenários fictícios. Elas limitam a definição final das novas automações e o aceite comercial do módulo completo.

## 19. Sequência de trabalho proposta

A sequência abaixo é uma proposta de execução baseada nas dependências identificadas. Não é um prazo contratado nem uma ordem literal ditada por Lina.

1. **Consolidar as fontes e explicar o pedido.** Manter este documento e os áudios identificáveis.
2. **Inventariar as regras existentes.** Registrar exemplos e separar regras, defeitos e decisões em aberto.
3. **Diagnosticar os bloqueios relacionados.** Reproduzir os relatos de clientes, enriquecimento e hospedagens no escopo pertinente.
4. **Organizar produto e fornecedor.** Demonstrar cadastro, alternativas e escolha do executor na proposta.
5. **Ampliar a conferência de custo e venda.** Preservar as regras identificadas e conferir persistência.
6. **Definir os comportamentos financeiros pendentes.** Apresentar exemplos de aprovação, parcelas, comissões e ajustes para validação.
7. **Completar a integração da proposta com as obrigações.** Implementar as ligações necessárias e verificar integridade e histórico.
8. **Executar a demonstração fictícia.** Conferir o caminho completo, os extras, o resultado, o relatório e a conciliação pertinente.
9. **Validar uma operação real e o fechamento contábil.** Usar materiais autorizados e participação da cliente/contabilidade.
10. **Comunicar o aceite e as pendências.** Mostrar o que está pronto para uso e o que ainda depende de implementação ou decisão.

## 20. Quadro de necessidades e conclusão esperada

Os itens abaixo são resultados a verificar. Não estão marcados como entregues pela existência deste documento.

| ID | Necessidade | Conclusão esperada |
| --- | --- | --- |
| FIN-01 | Entender e preservar as regras. | Inventário com bases, exemplos e decisões revisáveis. |
| FIN-02 | Organizar produtos e fornecedores. | Dados compreensíveis e vínculo funcional entre cadastro e operação. |
| FIN-03 | Representar fornecedores alternativos. | Serviço com alternativas e executor escolhido por proposta. |
| FIN-04 | Alimentar a proposta com os cadastros. | Origem, fornecedor e valores da venda reconhecíveis e persistidos. |
| FIN-05 | Conferir custo e venda juntos. | Ajustes e visão de resultado no mesmo contexto, com regras preservadas. |
| FIN-06 | Conectar proposta e obrigações financeiras. | Contas devidas identificadas por origem e envolvido, sem duplicação. |
| FIN-07 | Respeitar os caminhos da hospedagem. | Pagamento à Atmos, pagamento direto e comissão tratados conforme a operação. |
| FIN-08 | Operar pagamentos e recebimentos. | Pendências e movimentos efetivos distinguíveis na rotina. |
| FIN-09 | Apurar resultado do grupo e extras. | Entradas e saídas adicionais atribuídas à operação correta. |
| FIN-10 | Plano de contas, relatórios e NF. | Classificação e informações conferíveis, com formato contábil validado. |
| FIN-11 | Conciliar os movimentos bancários. | Vínculos e divergências identificáveis com evidência da conferência. |
| FIN-12 | Demonstrar e orientar os testes. | Lina sabe o que mudou, como testar e o que continua pendente. |
| DEP-01 | Cliente ausente do pipeline. | Caminho relatado reproduzido e comportamento corrigido ou explicado. |
| DEP-02 | Erro de enriquecimento. | Causa observada e tratamento validado. |
| DEP-03 | Hospedagem sem unidades. | Operação necessária definida e caminho de uso validado. |
| DEP-04 | Contrato, assinatura e sinal. | Relação com os marcos financeiros definida e integração pertinente validada. |
| DEP-05 | Atendimento/WhatsApp posterior. | Escopo mantido separado e planejado conforme a prioridade registrada. |

## 21. Referências para conferência e continuidade

### Fontes da cliente

- **Consolidado dos oito áudios:** `TRANSCRICAO-OITO-AUDIOS.txt`.
- **Pasta local das transcrições:** `/Users/gustavosextaro/Downloads/atmos-transcricoes-2026-09-22/`.
- **Arquivos individuais:** TXT, SRT e JSON preservados nessa pasta; os horários da tabela da seção 2 identificam cada áudio.
- **Briefing B01:** `ATMOS-necessidades-Lina-retomada-2026-09-23.md`, na mesma pasta, e nota Maestri `atmos-necessidades-da-lina`.
- **Checklist de execução:** nota Maestri `executar-integracao-financei`. Os IDs FIN/DEP deste documento identificam necessidades; AF/CFG no checklist identificam tarefas da sessão.

### Referências técnicas de contexto

- `docs/FINANCEIRO-RETOMADA-2026-09-17.md`: funcionalidades e definições externas registradas. Seus trechos históricos de publicação/migrations devem ser lidos à luz dos registros posteriores.
- `docs/FINANCEIRO-RASTREABILIDADE.md`: vínculos e informações dos lançamentos financeiros.
- `src/components/admin/ProposalFormDialog.tsx`: composição e salvamento da proposta.
- `src/components/admin/ProposalCostChecklist.tsx`: conferência de custos.
- `src/lib/proposalCalcs.ts` e `src/lib/accommodationCalcs.ts`: fórmulas atuais a inventariar.
- `src/pages/admin/AdminFinanceReceitas.tsx` e `src/pages/admin/AdminFinanceDespesas.tsx`: lançamentos de receitas e despesas.
- `src/pages/admin/AdminFinanceConfig.tsx`: configuração financeira e plano de contas.
- `src/pages/admin/AdminFinanceReports.tsx` e `src/pages/admin/finance/financeReporting.ts`: relatórios.
- `src/pages/admin/AdminFinanceConciliacao.tsx`: conciliação.
- `supabase/migrations/20260912220000_generate_proposal_receivable.sql`: geração atual do recebível da proposta.

**Registro da elaboração:** documento produzido a partir das fontes identificadas, sem alterar regras, código da aplicação ou dados de produção. Critérios, exemplos e sequência técnica estão assinalados como propostas. A construção e a validação funcional continuam sendo trabalhos separados deste levantamento.
