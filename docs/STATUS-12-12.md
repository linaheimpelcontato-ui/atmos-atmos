# O que foi feito em 12/12/2026 (noite)

Tudo foi desenvolvido e testado no ambiente de teste. **Nada foi gravado em produção pelo assistente.** O detalhe de cada parte está nas decisões #29 a #36 e no "Andamento" do `docs/SYSTEM-PROMPT-FINANCEIRO.md`.

## Pronto, em branches empilhadas, nesta ordem de merge

| # | Branch | O que tem |
|---|---|---|
| 1 | `feat/carga-cadastro` | Carga do cadastro, Partes 1–4: fornecedores, produtos, guias com fornecedor, Guia × Atrativos e regras de cadastro (comissão, sob consulta, campos de lanche, experiência, transporte e audiovisual, grupo mínimo dos wraps). Melhorias do financeiro: ligar fornecedor a uma conta já criada, erro que diz o campo, comissão do vendedor na B2C. |
| 2 | `feat/site-prioridade-1` | Sem sinal de R$ 1.500. Número do pedido ATM-0001. Resumos do WhatsApp no modelo da Lina. Nome, e-mail e WhatsApp num passo só. Calendário em português. "Chapada Diamantina" corrigido. "Dia 1" sem repetir. Login voltando à página certa. Código do ManyChat. Link direto do formulário B2B. |
| 3 | `feat/site-prioridade-2` | Publicar proposta no editor (status Em negociação) com atalho de WhatsApp, registro de quando o cliente abriu a proposta, Roteiros em abas (turistas / grupos) com preço por faixa e mostrar/esconder preço, Grupos com o formulário no topo e SEO de DMC. |
| 4 | `feat/proposta-visual-a` | Itinerário do dia editável (horário + texto, sugerido pelos itens, café da manhã, arrastar) no editor e na página da proposta. Textos padrão em Configurações, trocáveis por proposta. |
| 5 | `feat/perfil-fichas` | Perfil → Minhas viagens. "Quem vai com você": convite por link, vagas, ficha de cada participante (seguro Roca, restrições, emergência), preenchimento pelo organizador e privacidade. No editor, a lista para a equipe com Excel para a seguradora e o resumo das restrições. Prazo das fichas em Configurações. |
| 6 | `feat/perfil-pagamentos-dados` | Pagamentos da viagem no perfil (lidos das contas a receber, com a chave Pix), Meus dados ampliado (restrições, emergência, como ser avisado) preenchendo a ficha, pedido de exclusão da conta. |

O passo a passo de produção está em `docs/ROTEIRO-PRODUCAO-12-12.md`, na ordem:

1. 11 migrations;
2. publicar a `finance-api`;
3. carga das Partes 3–4 (ensaio → `--apply` → ensaio);
4. Redirect URLs no Supabase;
5. merges, na ordem da tabela.

Para abrir os PRs, cada link do GitHub mostra "Compare & pull request":

- 1 → `main`;
- 2 com base em 1;
- 3 com base em 2;
- 4 com base em 3;
- 5 com base em 4;
- 6 com base em 5.

O GitHub muda a base sozinho a cada merge.

## Testes

- **Vitest:** 89 arquivos, 697 testes, todos passando.
- **SQL das fichas:** suíte nova `trip_participants`, passando.
- **API (Deno):** 46 de 46.
- **SQL:** todas as suítes passam, menos `finance_v2_reports`. Ela falha só porque o banco de teste tem a carga do aceite (setembro em dobro), como já anotado em 10/12.
- `tsc` limpo e build de produção OK.

## Bloqueado (depende da Lina)

- **Pipelines B2C/B2B novos, e-mails automáticos e ManyChat:** esperam o doc "Fluxo de atendimento", que não abre, e a chave da API do ManyChat.
- **Contrato automático:** falta escolher a plataforma (ZapSign ou Autentique).
- **Textos finais** para aprovar: login, página do formulário, mensagem do WhatsApp da proposta e nome das abas de Roteiros.
- **Cadastro:** Veredas (faixa), Aldeia Macaco (é o mesmo produto?), região "Colinas" e os 18 produtos com valores "a verificar".

## Próximos passos possíveis

1. **Proposta visual, parte B:** a página nos 8 blocos do PDF e os cards de Incluso.
2. **Perfil do usuário, próximas partes:**
   - Depois da viagem (galeria, passaporte, avaliação, indicação).
3. **Prioridade 4 do doc de Alterações:**
   - calendário de viagens confirmadas;
   - checklist operacional;
   - Descobrir (prospecção);
   - login de guia.
