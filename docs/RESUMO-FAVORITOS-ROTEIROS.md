# Resumo do doc "Favoritos e roteiros prontos · Guia para o Gustavo" — 25/11/2026

> Lido em 12/12/2026 no claude.ai (artifact GaDgqazfgoF7xftbjFfCWt, compartilhado pela Lina).

Resumo: wishlist vira "favoritos do viajante" (perfil do que gosta). Função principal: recomendar roteiros prontos. Sob medida = segundo caminho (ocasiões especiais).
Problema hoje: textos dizem que o cliente monta o roteiro; botão final "Solicitar sua reserva"; escolhas não cabem; dias só na pergunta 4 de 13; página do atrativo não sugere nada; Roteiros só Jurássico 2 dias; aba 3 dias abre vazia por padrão.
Nova lógica: muitos roteiros prontos (2,3,4,5,7 dias); cada favorito leva a roteiros que o incluem; sob medida para ocasiões especiais.
Jornada: 1 Explora a Chapada (hoje "Monte seu Roteiro"); 2 salva com coração — aviso mostra em quantos roteiros o item está, com link; 3 atrativo mostra roteiros que o incluem; 4 Favoritos: no topo "Roteiros que combinam com você" ordenados por nº de favoritos, filtro de dias; 5 escolhe roteiro pronto e solicita reserva (caminho principal); 6 ou sob medida num bloco separado e discreto → formulário, texto: favoritos são referência. Favoritos ficam salvos após a viagem.
## Página do atrativo
- Bloco novo logo abaixo da ficha (dificuldade, localização, trilha), antes da galeria.
- Título "Roteiros com {atrativo}".
- Cards 2 a 4 roteiros que incluem o produto: foto, nome, duração, nível geral, outros atrativos em linha ("+ Segredo · Vale da Lua"), valor por pessoa "a partir de". >4: link "Ver todos os roteiros com X" → Roteiros filtrada.
- Ordem: mais itens em comum com os favoritos do usuário.
- Nenhum roteiro: texto de sob medida + botão "Falar com a ATMOS".
- Aviso ao favoritar: "Couros salvo nos seus favoritos · Está em 3 roteiros Atmos · Ver". Sem roteiro: só a primeira parte.
- Listagem de atrativos: etiqueta "Em 3 roteiros" ao lado de dificuldade e trilha (opcional).
## Favoritos (/wishlist vira "Seus favoritos")
1 Cabeçalho texto novo; 2 "Quantos dias você tem?" seletor 2,3,4,5,7 + "Ainda não sei", salvo, filtra; vem preenchido; 3 "Roteiros que combinam com você" (bloco principal)...
   cards: "3 dos seus favoritos estão neste roteiro" + miniaturas; duração, nível, "a partir de"; botões "Ver roteiro" e "Solicitar reserva".
4 Seus favoritos por categoria, remover, etiqueta "Em X roteiros"; 5 "Quer algo totalmente sob medida?" bloco discreto → formulário.
Botão flutuante "Concluir & enviar" → "Ver roteiros para mim" (vai ao bloco 3). Lista vazia: + 3 roteiros em destaque.
## Página Roteiros
- Abas 2,3,4,5,7 + "Todos"; abre em Todos; aba vazia não aparece. Filtros: atrativo (?com Couros), nível, região. Com favoritos: card "X dos seus favoritos", ordenação. Na página do roteiro, atrativos favoritados ganham coração preenchido.
- (Conflita com #34: abas turistas/grupos — combinar: público + duração.)
## Sob medida: fim dos favoritos, fim de Roteiros, atrativo sem roteiro; texto para ocasiões especiais; abre formulário (13 perguntas) com tela inicial nova explicando; dias pré-preenchidos.
- Roteiro pronto: formulário mais curto (período, pessoas, crianças, mobilidade, transporte, hospedagem, contato); quais perguntas = ATMOS.
## Regras de recomendação: cruzar favoritos × itens; mais em comum primeiro; filtro dias; empate → Destaque; sem favoritos → Destaques; só Ativo.
## Admin
- Roteiro montado com produtos e variações do catálogo, por dia, pelo ID (nunca texto solto).
- Campos: nome, slug, duração, descrição curta, capa, dias com produtos, nível geral (calculado pelo mais difícil, ajustável), região (calculada), sazonalidade (calculada), tabela de valores por pessoa por tamanho de grupo e transporte, incluso, status, Destaque.
- Etiquetas de perfil opcionais (aventura, contemplativo, família, bem-estar, gastronomia).
- Ao salvar avisa produto Inativo ou "A verificar".
- Botão "Criar proposta a partir deste roteiro".
- Leads: pedido chega com roteiro, favoritos, dias, respostas. Favoritos visíveis no cadastro do cliente e na proposta. Relatório: itens mais favoritados, roteiros mais vistos e pedidos.
## Textos: todos são sugestões a aprovar pela ATMOS (tabela "Textos que passam a ideia errada" a seguir)
Tabela "Textos que passam a ideia errada" (hoje → sugestão):
- Menu: Monte seu Roteiro → Explore a Chapada
- Monte seu roteiro · introdução → "Sua jornada começa aqui. Explore nossa seleção de cachoeiras, hospedagens, experiências e serviços extras e salve nos favoritos o que mais te inspira. A partir dos seus favoritos, mostramos os roteiros Atmos que mais combinam com você: combinações que já testamos e que funcionam perfeitamente juntas."
- Botão flutuante: Concluir & enviar → Ver roteiros para mim
- Wishlist · título da aba: Meu Roteiro → Meus favoritos
- Wishlist · cabeçalho → "Sua Chapada. Aqui ficam os lugares e experiências que mais combinam com você, para esta viagem ou para a próxima. Com base nos seus favoritos, separamos os roteiros Atmos ideais para o seu perfil."
- Wishlist vazia → "Explore nossa curadoria e salve o que mais te inspira. Com seus favoritos, mostramos os roteiros que combinam com você."
- Preferências · cabeçalho → "Seus favoritos contam muito sobre o seu jeito de viajar. Eles nos ajudam a indicar o roteiro certo, e a desenhar uma jornada sob medida quando a ocasião pedir."
- Preferências · próximo passo → substituir pelos dois caminhos
- Preferências · botão: Solicitar sua reserva → Ver roteiros para mim (principal) e Quero algo sob medida (secundário)
Textos novos:
- Bloco atrativo título: Roteiros com [nome do atrativo]
- Bloco atrativo apoio: "Se você se encantou com [nome], estes roteiros Atmos já incluem esse lugar, em combinações que funcionam perfeitamente juntas."
- Aviso ao favoritar: "[Nome] salvo nos seus favoritos · Está em [X] roteiros Atmos · Ver"
- Favoritos pergunta de dias: Quantos dias você tem na Chapada?
- Favoritos bloco principal: Roteiros que combinam com você
- Card: [X] dos seus favoritos estão neste roteiro
- Sob medida título: Quer algo totalmente sob medida?
- Sob medida texto: "Para ocasiões especiais, como uma comemoração, experiências privativas ou um chef na hospedagem, desenhamos uma jornada exclusiva do zero. Seus favoritos são o nosso ponto de partida, e a nossa curadoria cuida do resto: o que faz sentido para os seus dias, as distâncias e a época da viagem."
- Sob medida botão: Quero algo sob medida
- Formulário sob medida tela inicial: "Vamos desenhar sua jornada. Com suas respostas e seus favoritos como referência, nossa curadoria propõe um roteiro que funcione de verdade nos seus dias, com as distâncias e a época certas. Pode ser que alguns favoritos fiquem para a próxima viagem."
- Atrativo sem roteiro: "Este lugar ainda não está em um roteiro pronto. Fale com a gente e encaixamos ele na sua jornada."
Checklist do doc: correção imediata (Diamantina — feito #33; Roteiros abrir em Todos e esconder abas vazias); Admin (cadastro por ID por dia; nível/região/sazonalidade calculados, status, Destaque, etiquetas; 7 dias; criar proposta a partir do roteiro; favoritos/dias/roteiro no lead e na proposta); Site (bloco no atrativo; aviso; etiqueta "Em X roteiros"; favoritos na ordem; botão flutuante; Roteiros com Todos e filtros; pedido com roteiro vinculado; formulário sob medida com tela inicial e dias; textos após aprovação). Relatório depois.
