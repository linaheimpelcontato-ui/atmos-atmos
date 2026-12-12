# Resumo do doc "Fluxo de atendimento (WhatsApp, site, pipeline e e-mails)" — 26/11/2026

> Lido em 12/12/2026 no claude.ai (artifact 6pdyNULDEGPo2qRQPEF9b8, compartilhado pela Lina). Anotações do que toca Site e Painel; textos do bot ficam no próprio doc.

Papéis: Lina e João aprovam textos; Claude monta ManyChat (rascunho); Gustavo implementa "Site"/"Painel".
Regra: tudo que acontece no site ou no bot move o card sozinho; o que depende de conversa é à mão.
## Fluxo 1 — Entrada WhatsApp (bot)
- Botão Turistas/Facilitador-Empresa aplica TIPO_B2C/TIPO_B2B → decide pipeline do card.
- Explorar site: B2C_SITE_ENVIADO, etapa_fluxo; link com ?mc={{id}}; card → Site enviado.
- Falar com equipe: B2C_ATENDIMENTO_HUMANO + B2C_AGUARDANDO_ATENDIMENTO; card → Aguardando atendente.
- FALTA HOJE (painel): botões Assumir (tira AGUARDANDO, card → Em atendimento) e Encerrar atendimento (tira ATENDIMENTO_HUMANO).
- Lembrete 5 dias (modelo Meta) se sem B2C_LOGIN_FEITO e sem atendente; aplica B2C_FOLLOW_UP_1; card fica em Site enviado até alguém mover p/ Sem resposta.
- Opcional: catálogo no WhatsApp com links de roteiros (Fluxo 3) e "Monte seu roteiro" (Fluxo 2).
## Fluxo 2 — Pedido pelo site
- Login: cadastro pede WhatsApp; site→ManyChat aplica B2C_LOGIN_FEITO (cancela lembrete); card → Login feito (ou nasce em Login feito, origem "site").
- 1º favorito: site→ManyChat B2C_WISHLIST_INICIADA; card ganha etiqueta "Wishlist iniciada" (não muda etapa).
- Formulário obrigatório: salva pedido com número; card → Pedido recebido (mesmo sem mensagem); e-mail "Recebemos seu pedido"; abre WhatsApp com resumo.
- Resumo: igual ao feito (#33). Sem sinal (decisão 26/11).
- Bot reconhece a frase → B2C_PEDIDO_RECEBIDO; tira B2C_SITE_ENVIADO, B2C_WISHLIST_INICIADA, B2C_ATENDIMENTO_INICIADO; gatilho = "Gostaria de solicitar um orçamento".
- Etiqueta renomeada: B2C_WISHLIST_COMPLETA → B2C_PEDIDO_RECEBIDO; B2B_WISHLIST_COMPLETA → B2B_PEDIDO_RECEBIDO. Gustavo: site/painel usar nomes novos.
- Passo 5 bot: "Tenho uma dúvida" (ATENDIMENTO_HUMANO+AGUARDANDO) / "Aguardar contato" (B2C_ORCAMENTO_PENDENTE + ATENDIMENTO_HUMANO). Card fica em Pedido recebido até alguém assumir → Em atendimento.
## Fluxo 3 — Roteiro pronto
- Instagram (automação "Roteiro Jurássico") e WhatsApp devem abrir direto a página do roteiro.
- Solicitar reserva: sem login → login rápido e volta ao pedido.
- Formulário igual sem "dias de passeio"; roteiro no topo de cada passo.
- Painel: pedido salvo com roteiro; card → Pedido recebido com etiqueta "Roteiro pronto: <nome>".
- Proposta criada a partir do roteiro, extras, publica; atalho WhatsApp.
- Resumo: "Olá! Gostaria de reservar o roteiro: X. Seguem minhas informações: ..." + Pedido nº (feito em #33).
- ManyChat: gatilho "Gostaria de reservar o roteiro"; B2C_ROTEIRO_PRONTO + B2C_PEDIDO_RECEBIDO.
- Site grava campo roteiro_escolhido no ManyChat (integração). Bot pergunta alteração: alteracao_pedido + B2C_PEDIU_ALTERACAO + ATENDIMENTO_HUMANO → card ganha etiqueta "Pediu alteração" com o texto. "Está ótimo": B2C_ORCAMENTO_PENDENTE + ATENDIMENTO_HUMANO.
- Depois: Em atendimento → Proposta enviada → Contrato assinado. Pipeline: nada muda nas etapas; só etiqueta do roteiro (prioridade).
## Fluxo 4 — B2B
- Reunião só depois do formulário de qualificação; agendamento manual (bot pede 3 datas, equipe confirma). Calendly sai.
- Preencher formulário: link direto do formulário B2B (login antes) → B2B_SITE_ENVIADO; card em Formulário solicitado.
- Falar com equipe: B2B_ATENDIMENTO_HUMANO + B2B_AGUARDANDO_ATENDIMENTO; card Aguardando atendente.
- Lembrete 5 dias p/ quem tem B2B_SITE_ENVIADO e não enviou formulário.
- Formulário recebido: resumo "NOVA SOLICITAÇÃO DE IMERSÃO — ATMOS"; resposta pede 3 opções de dia/horário (Calendly sai).
- 3 datas: ManyChat datas_sugeridas + B2B_REUNIAO_SOLICITADA + ATENDIMENTO_HUMANO. Pipeline: card → Formulário recebido mostrando datas sugeridas. E-mail "Recebemos as informações do seu projeto".
- Passo 4 (Painel): botão "Agendar reunião" no card (data, hora, link) → calendário de reuniões; card → Reunião agendada; Painel→ManyChat grava data_reuniao + B2B_REUNIAO_CONFIRMADA (FLUXO_06 confirmação; FLUXO_09/10 lembretes 1 dia/1 hora). Reagendar/Cancelar → B2B_REUNIAO_REAGENDADA / B2B_REUNIAO_CANCELADA (FLUXO_07/08). Sem integração: equipe aplica etiquetas à mão.
- Reunião não obrigatória: card pode ir de Formulário recebido direto p/ Em briefing.
- Em aberto B2B: perguntas a mais (CNPJ...), cargo; se Gabi faz pré-qualificação → etapa "Qualificado" entre Formulário recebido e Reunião agendada.
## PIPELINES
Regras: auto x manual; primeira pendência (após contrato, pagamento e fichas em qualquer ordem; card fica na primeira etapa que falta); saídas Perdido (motivo: preço, data, desistiu, escolheu outro) e Sem resposta (volta sozinho se a pessoa mandar mensagem).
B2C (15): 1 Lead recebido (auto: 1ª msg WhatsApp) · 2 Aguardando atendente (auto: "Falar com a equipe") · 3 Site enviado (auto B2C_SITE_ENVIADO) · 4 Login feito (auto: login; se não existia nasce aqui) · 5 Pedido recebido (auto: formulário, livre ou roteiro) · 6 Em atendimento (manual: alguém assume) · 7 Proposta enviada (auto: publicada e enviada pelo atalho) · 8 Em ajustes (manual: cliente pediu alteração) · 9 Contrato assinado · viagem confirmada (auto: assinatura; calendário + checklist) · 10 Pagamento parcial (auto: 1ª parcela paga no financeiro) · 11 Fichas dos participantes (auto: avança quando todas completas) · 12 Pagamento integral (auto: última parcela paga) · 13 Pré-viagem (auto: 30 dias antes) · 14 Em viagem (auto: data início) · 15 Pós-viagem (auto: dia seguinte ao fim).
B2B: 1 Lead recebido (auto) · 2 Aguardando atendente (auto) · 3 Formulário solicitado (auto B2B_SITE_ENVIADO) · 4 Formulário recebido (auto: formulário B2B; mostra 3 datas) · 5 Reunião agendada (auto: botão Agendar reunião; opcional) · 6 Em briefing (manual) · 7 Proposta enviada (auto) · 8 Negociação (manual) · 9 Contrato assinado · viagem confirmada (auto) ...
B2B (cont.): 10 Validação do grupo (manual: nº final de pessoas e hospedagem confirmados) · 11 Sinal pago (10%) (auto financeiro) · 12 Fichas dos participantes (auto) · 13 Segunda parcela (40%) (auto) · 14 Pagamento integral (50%) (auto) · 15–17 Pré-viagem, Em viagem, Pós-viagem (auto, datas). Percentuais 10/40/50 da planilha; se a proposta tiver outra divisão, etapas seguem as parcelas da proposta.
Etiquetas no card (não etapas): Origem (WhatsApp, site, Instagram, indicação), Wishlist iniciada, Roteiro pronto (nome), Pediu alteração (texto), Lembrete enviado.
Sai do pipeline atual: colunas repetidas; colunas fixas de % (trocadas pelas parcelas); 22 agências do Mapeado → Descobrir; no calendário gestão de atendimento/viagens e logística.
Ponto a decidir: material de boas-vindas fica para depois do pagamento da reserva → etapa 10 (B2C) e 11 (B2B), não na assinatura.
## Integração
- Mesma pessoa: ?mc={{Contact ID}} guardado no cadastro; reserva pelo número do WhatsApp (procurar no ManyChat).
- ManyChat → painel: "Solicitação externa" manda código do contato, nome, telefone, tipo (B2C/B2B) e evento (ex.: site_enviado); painel cria ou move o card.
- Site/painel → ManyChat: API (plano Pro) para aplicar etiquetas, preencher campos, disparar fluxo; chave só no servidor (Lina/Gustavo colam).
- Mapa de eventos: igual ao doc de Alterações.
- Eventos novos: Proposta enviada (Painel) → campo link_proposta + PROPOSTA_ENVIADA; Contrato assinado (plataforma→painel) → etiqueta contrato assinado (FLUXO_02); Parcela paga (financeiro) → PAGAMENTO_PARCIAL / PAGAM... (integral); Atendimento encerrado (Painel) → tira ..._ATENDIMENTO_HUMANO. etapa_fluxo continua. Nomes finais de reunião/contrato: Claude confere no ManyChat.
- Antes da integração: pipeline à mão; etiquetas na conversa; resumo continua disparando o bot. Dá para lançar o site antes da integração.
## E-MAILS (saem do site, disparados pelo painel quando o card muda de etapa ou chega uma data; assuntos = Sugestão; textos completos depois da aprovação da lista)
Antes da venda:
- Bem-vindo à ATMOS 🌿 — cadastro feito no site — como funcionam favoritos e roteiros prontos, onde pedir a proposta
- Recebemos seu pedido — formulário enviado (B2C) — resumo, número do pedido, aviso de que a equipe chama pelo WhatsApp
- Recebemos as informações do seu projeto — formulário enviado (B2B) — resumo + pedido das 3 opções de data pelo WhatsApp
- Reunião confirmada — reunião marcada no painel (B2B) — data, hora, link da chamada, botão adicionar à agenda
- Sua proposta está pronta — proposta publicada — link e validade
- Sua proposta está esperando por você — 3 dias depois, se não foi aberta — link
- Proposta atualizada — republicada depois de ajustes — link e o que mudou (linha escrita pela equipe)
- Sua proposta vence em 2 dias — 2 dias antes da validade, se não assinou — link e validade
Depois da assinatura:
- Contrato assinado: sua viagem está confirmada — contrato assinado — PDF do contrato, parcelas (valor, vencimento, forma)
- Lembrete de pagamento — 3 dias antes de cada vencimento e no dia — valor, vencimento, como pagar
- Pagamento em atraso — 1 dia depois do vencimento sem baixa — valor e contato; texto gentil
- Pagamento confirmado — parcela paga no financeiro — recibo e o que falta pagar
- Bem-vindo à sua viagem com a ATMOS — primeiro pagamento confirmado — material de boas-vindas (mala, mochila, restaurantes, itens indispensáveis, agradecimento)
Participantes:
- Complete sua ficha para a viagem — cada participante convidado — link da ficha e prazo
- Faltam fichas para a sua viagem — para quem fez a reserva, 7 dias antes do prazo das fichas — quem ainda não preencheu
Perto e depois da viagem:
- Falta 1 mês para a Chapada — 30 dias antes — o que preparar, link dos materiais
- Sua viagem começa em 7 dias — 7 dias antes — roteiro final, horários, o que levar em cada dia
- Amanhã é o grande dia — 1 dia antes — horário e ponto de encontro, contato do guia
- Como foi a sua experiência? — 2 dias depois do fim — pedido de avaliação e depoimento
Internos (equipe): Novo pedido recebido (card entra em Pedido recebido ou Formulário recebido); Contrato assinado; Pagamento em atraso (1 dia depois).
Regras: lembretes param quando a ação acontece (abriu, pagou, preencheu); contrato e pagamentos usam dados da proposta; materiais (boas-vindas, 30/7/1 dia) podem ser páginas do site na aba "Materiais" do painel — formato em aberto; remetente sugerido contato@ que receba resposta.
## CONTRATO AUTOMÁTICO
- Modelo pronto B2C e B2B preenchido com dados do cliente e da proposta.
- 1 Cliente toca "Aprovar proposta e assinar contrato" na proposta visual; 2 site preenche modelo e manda para plataforma; 3 link de assinatura abre na própria proposta e vai por e-mail; ATMOS assina em seguida (ou automático); 4 plataforma avisa o site; card → Contrato assinado; PDF assinado salvo no card; e-mail de contrato assinado.
- Botão "Gerar contrato" no card (sem passar pela proposta).
- Puxa: contratante (nome, CPF/CNPJ, endereço, e-mail, telefone); viagem (datas, nº participantes, hospedagem, roteiro dia a dia); itens incluídos e não incluídos, total, por pagante, cortesias; parcelas (%, valor, vencimento, forma); validade e cláusulas fixas (cancelamento, seguro, responsabilidades).
- Cadastro ou proposta precisa pedir CPF/CNPJ e endereço do contratante antes da assinatura.
- Modelos escritos/revisados com advogado; o sistema só preenche.
- Plataformas: Clicksign, ZapSign, (Autentique?) — comparação abaixo.
- Clicksign (Automação ~R$85/mês, cobra por documento finalizado, teste grátis) × ZapSign (modelo .docx com variáveis; API só Equipe/Enterprise; ambiente de testes grátis) × Autentique (mais barata; site gera o contrato).
- Sugestão: ZapSign com modelo .docx OU Autentique com o site gerando. Escolha deles; Gustavo testar no ambiente de testes da ZapSign.
## Para a Lina aprovar (caixas desmarcadas no doc): textos do bot; "Falar com a equipe" nos dois lados; lembrete 5 dias; ETAPAS DOS DOIS PIPELINES; material de boas-vindas depois do 1º pagamento; LISTA DE E-MAILS; plataforma de contrato.
## Em aberto: nome do botão final ("Concluir e enviar"); perguntas B2B e Gabi; formas de pagamento/parcelamento; materiais (páginas ou PDF).
## Próximos passos: Claude monta ManyChat em rascunho (pasta SITE NOVO 2027); Lina cadastra modelos Meta e testa; Claude escreve doc de alterações do site (= o PDF que já temos); Lina e João escrevem contratos; Claude escreve textos dos e-mails após aprovação da lista.
