# DESIGN.md · App de leilões (nome provisório; D23)

> Se este arquivo e o código discordarem, vale o código até o fundador decidir. Anote o conflito em
> "Perguntas em aberto". Regras de produto ficam no [PRD.md](PRD.md); telas e estados em
> [docs/specs/interface.md](docs/specs/interface.md).

## Produto
SaaS que lê editais e matrículas de leilão de imóveis e mostra **o que cabe no bolso** de cada pessoa, com o custo
total real e cada informação ligada ao trecho do documento de onde saiu. Quase sempre usado no **celular** (PWA); o
painel interno e a comparação também são usados no computador.

Trabalho da tela mais usada (feed): em poucos segundos, ver quais imóveis **cabem**, quais ficam **apertados** e por
quê. Trabalho da ficha: entender quanto custa de verdade e quais são os riscos, sem precisar ler o edital.

Superfícies: landing com lista de espera, entrada, onboarding, feed (lista ↔ mapa), ficha, upload de edital,
favoritos, comparação, conta e painel interno.

## Público e voz
Investidor iniciante (primeiro arremate, não domina os termos) e investidor recorrente (compara muitos imóveis).
Não são técnicos.

Voz de **consultor calmo e direto**, como um corretor experiente explicando a um amigo:
- Frases curtas, sem jargão. Todo termo técnico vira link para o glossário.
- Sério sem ser frio. Ex.: "Cabe no seu bolso, com R$ 42 mil de folga."
- Nunca "recomendamos", "compre", "ótimo negócio" ou "oportunidade imperdível". Diz "cabe no seu perfil", "riscos
  encontrados", "lance máximo para sua margem".
- Botão diz o que faz ("Ver custos", "Subir edital"). Erro explica o que houve e aponta a saída.

Só português do Brasil: dinheiro R$ 1.234,56 (no card, abreviado: R$ 312 mil), datas 11/12/2026, horas 14h05,
áreas 68 m².

## Clima
Palavras: **confiável e sóbrio, claro e didático, calmo e espaçoso** — e **afiado e profissional** onde o recorrente
compara (comparação e painel).

Nunca parecer:
- **site de leilão tradicional:** contagem regressiva piscando, "últimas horas!", vermelho de urgência, martelo;
- **portal imobiliário lotado:** grade infinita de fotos, banners, filtros sem fim;
- **promessa de dinheiro fácil:** cifrões, "lucre 200%", selos de garantia, cara de curso de investimento;
- **painel de banco ou planilha fria:** tabelas cinza e azul, números sem explicação.

## Marca
Ainda não existe marca; o nome sai depois (D23).
- Logo: só texto, provisório (assumido).
- Cores: **branco e preto** (botão principal, filtro ligado e item ativo em preto; campos e blocos em cinza
  #f4f4f4). A cor fica nas fotos e no que tem significado: Cabe (verde), Apertado (âmbar), Não cabe (cinza) e
  risco alto (vermelho). Nada de roxo. Tokens em `docs/telas/tokens.css`.
- Fonte: uma só, **Geist** (400/500/600); títulos grandes e de peso leve (500), números em 600 e tabulares.
- Formas do Hommie: botões e filtros em pílula, campo 12, card 16, folha 24, botões redondos sobre a foto.
- Nunca exibir logotipos de leiloeiros (D37).
- Componentes: shadcn sobre Base UI (D31), como no Garimpo.

## Referências
Valem as de 2026-12-12 (fim do dia), escolhidas pelo fundador depois de duas direções recusadas:
- **Hommie (app)** — levar: estrutura e formas (card com foto grande no topo, busca cinza, chips em pílula, barra
  inferior com item ativo cheio, mapa com preço nos pinos). Evitar: o azul da marca.
- **Brickwise (landing)** — levar: título grande e leve centralizado com foto dentro da frase, barra de busca em
  campos sobre o mapa cinza com fotos nos pinos e um card flutuante, faixa de números, cards de vantagens.
  Evitar: promessas de rendimento ("8–12% ao ano").
- **Morada (landing)** — levar: branco, um botão preto, muito respiro, título leve. Evitar: cara de imóvel de luxo.
- MODUS e CozyNest: vistos e não escolhidos (palavra gigante atrás da foto; tema escuro).

As referências abaixo eram da primeira entrevista e ficam só como registro:
- **Nubank (app)** — levar: linguagem simples; um número grande em destaque por bloco; fundo claro e muito respiro;
  fluxos passo a passo (uma pergunta por tela, botão grande embaixo). Evitar: roxo como identidade; cara de banco
  (saldo e cartão no centro; aqui o centro é o imóvel).
- **QuintoAndar** — levar: cards de imóvel limpos; alternância lista ↔ mapa; poucos filtros visíveis e o resto num
  painel; ficha organizada em blocos escaneáveis. Evitar: foto como protagonista (no M0 a Caixa não tem foto, então
  o card precisa funcionar sem ela); cara de vitrine de aluguel/compra comum; chamadas para agendar visita.
- **Linear** — levar: tipografia precisa (hierarquia clara, números tabulares); densidade na comparação e no painel.
  Evitar: tema escuro como padrão; cara de ferramenta de dev; densidade no app do iniciante (feed e ficha ficam
  espaçosos).

## Restrições
- Celular primeiro: 375 px; desktop a 1280 px. Os mockups do M0 trazem as duas larguras.
- **Só tema claro no MVP.**
- **Celulares simples e 4G fraco:** páginas leves, sem animação pesada, imagens otimizadas, mapa carregado só quando
  a pessoa abre o mapa.
- Acessibilidade: contraste WCAG AA, foco visível, rótulos em todo campo; semáforo e risco também em texto e ícone,
  nunca só pela cor.
- Um conjunto de ícones de traço (assumido: Lucide, como no Garimpo).
- Movimento: só transições curtas de feedback; respeitar "reduzir movimento".

## Registro de decisões
- 2026-12-12 — Voz de consultor calmo e direto — o público decide sobre muito dinheiro e precisa de clareza sem euforia.
- 2026-12-12 — Densidade só na comparação e no painel — o iniciante precisa de respiro; o recorrente, de velocidade ao comparar.
- 2026-12-12 — Card sem depender de foto — a Caixa (fonte do M0) não tem fotos copiadas; as fotos só chegam no M1 (D11).
- 2026-12-12 — Só tema claro no MVP — menos estados para desenhar e testar.
- 2026-12-12 — Primeira base (sans neutra, verde) recusada: "genérica, cara de SaaS vibecodado".
- 2026-12-12 — Direção "papel de cartório e tinta" (Plex + Newsreader, grifo amarelo, extrato pontilhado) recusada: tudo num fundo e numa cor só, sem contraste entre as partes.
- 2026-12-12 — Estrutura e formas do Hommie — o fundador quer cara de app de imóveis, com foto, e não de documento.
- 2026-12-12 — Foto grande quando houver; sem foto, o mapa do bairro no mesmo espaço — a lista não fica irregular e o M0 (Caixa, sem foto) continua funcionando.
- 2026-12-12 — Branco e preto, Geist, títulos grandes e leves (refs Brickwise e Morada) — substitui o off-white e o verde-oliva do Homeluxe, aprovados por pouco tempo.
- 2026-12-12 — Landing no estilo Brickwise: barra "quanto você tem / para / onde" sobre o mapa de SP com o card do resultado; lista de espera logo depois com o número que a pessoa viu.
- 2026-12-12 — Feed abre no mapa com fotos nos pinos; a lista fica a um toque (folha de baixo no celular, coluna ao lado do mapa no desktop).
- 2026-12-12 — Mockups usam fotos livres da Unsplash (`docs/telas/fotos/CREDITOS.md`) no lugar das fotos dos anúncios.
- 2026-12-12 — Fatia 1 aprovada (landing, entrar, onboarding, feed, ficha) em `docs/telas/fatia1-*.html`; ícones e ilustrações de vazio ficam provisórios até a rodada 3D.
- 2026-12-12 — Desktop com navegação no topo (logo, 4 destinos em pílula); painel interno com barra lateral.
- 2026-12-12 — Rodada E2 (aguarda aprovação): mockups de todas as telas restantes do M0 em `docs/telas/fatia2-*`,
  `fatia3-mapa`, `fatia4-*` e `fatia5-*` (.html + .png), feitos sem o fundador (sessão noturna); as escolhas abaixo
  seguem o recomendado pelo processo e ficam em aberto até a revisão.
- 2026-12-12 — "Não verificado" = selo âmbar + frase curta no item + folha com o trecho e "o que conferir"; contamos o
  item como risco até o especialista revisar — a pessoa não pode ler dúvida como "tudo certo".
- 2026-12-12 — Campo corrigido pelo especialista mostra o selo verde "Conferido por especialista · data".
- 2026-12-12 — Documentos abrem dentro do app, página a página, com o trecho marcado e nomes/CPFs ocultos (tarja preta);
  no desktop a página abre ao lado dos riscos — a pessoa confere sem perder o lugar.
- 2026-12-12 — Mercado na ficha: barras "vendas × arrematações × seu lance" em R$/m² com n e período; poucos dados →
  junta vizinhos com aviso; sem dados → avaliação com aviso âmbar. Processos citados ficam na aba Riscos.
- 2026-12-12 — Pergunte: balão preto (pessoa) e cinza (resposta) com selos de página; "o edital não informa" em balão
  com borda + "o que conferir"; pedido de opinião de compra é respondido devolvendo os fatos, sem recomendar.
- 2026-12-12 — Comparação: 1ª coluna presa, melhor valor de cada linha em verde com ✓ escrito; encerrado em cinza e
  fora do "melhor"; no celular as colunas rolam para o lado.
- 2026-12-12 — Painel: barra lateral em 5 grupos (Operação, Conteúdo, Pessoas, Números, Só fundador); problema de todo o
  sistema em aviso no topo, de um item na linha; toda edição mostra o efeito ("recalcula N perfis") antes de salvar.
- 2026-12-12 — Páginas de texto (glossário, /robo, termos, privacidade): coluna de 720 px com sumário à esquerda no
  desktop e recolhido no celular.
- 2026-12-12 — Peças novas no sistema (componentes.css, indexadas no guia): interruptor, linha de ajuste, conversa,
  área de soltar, página do documento, bloco de números, barra comparativa, estado de serviço, barra lateral do
  painel, página de texto e dica de termo. Ícones novos em `icones.js`; `quadro.js` só monta os mockups.
- 2026-12-12 — Ajustes de sistema feitos na autoconferência: itens de risco com conteúdo extra ficam na 2ª coluna;
  citação aberta dentro do balão fica preta; preço do card horizontal não quebra no meio e a legenda "Sem foto" some no
  card pequeno.

## Perguntas em aberto
- **Rodada E2 (12/12, para o fundador aprovar):** aprovar ou pedir ajustes nos mockups `docs/telas/fatia2-*`,
  `fatia3-mapa`, `fatia4-*` e `fatia5-*` (veja os .png). Até a aprovação, as frentes I1–I3 não codificam essas telas (D31).
- Cota de perfis e de editais enviados por plano não está no PRD: os mockups usam "até 3 perfis" e mostram a contagem
  de análises do mês sem limite. Definir os números (Grátis, Iniciante, Investidor).
- "Não verificado" entra no custo e no risco como se fosse verdade (mais conservador). Confirmar com o Bruno, ou mostrar
  os dois cenários.
- Quanto tempo o especialista promete para revisar ("normalmente em até 1 dia útil" no texto da folha)?
- Retenção do edital enviado (o mockup diz "apagamos 90 dias depois do leilão"): confirmar o prazo com a frente H e a
  política de privacidade.
- Resposta do Pergunte a "vale a pena comprar?": o mockup devolve margem e riscos sem opinar. Confirmar o tom com o
  Bruno e a frente B (prompt).
- Painel no celular: mockups só de leitura (saúde e revisão rápida). Confirmar se o Bruno revisa campos pelo celular.
- WhatsApp aparece em /conta desligado com "em breve" (M1). Esconder de vez no M0?
- **Pendente para o fim (pedido do fundador, 2026-12-12):** trocar os ícones do app e as ilustrações de estado vazio
  e de resultado (o círculo cinza com ícone de traço) por algo em 3D, tipo sticker. Os ícones de traço atuais
  ficaram feios para ele; seguem provisórios até essa rodada.
- No M0 a Caixa não traz foto (D11): a maioria dos cards vai mostrar o mapa do bairro, não foto. O mapa no feed
  pesa no 4G fraco; carregar o mapa só quando a tela abre e manter a lista leve como alternativa.
- Números da landing (imóveis em SP hoje, fontes acompanhadas, última atualização) precisam vir do banco, ao vivo.
- Logo e nome definitivos (D23).
- Lucide como conjunto de ícones (assumido).
