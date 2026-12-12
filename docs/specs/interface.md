# Interface (frente E — design; frentes I1–I3 — telas)

Base: F1–F14, D10, D28, D30, D31, D35, D42. **Regra D31:** nenhuma tela é codificada antes de o fundador aprovar o
mockup dela. A frente E produz `DESIGN.md` + mockups em `docs/telas/`; as frentes I1–I3 implementam.

## 1. Mapa de telas do M0
| Rota | Tela | Acesso | Funcionalidade |
|---|---|---|---|
| `/` | Landing + lista de espera | público | Proposta "o que cabe no seu bolso", como funciona, exemplo de ficha, formulário de e-mail com aceite LGPD |
| `/entrar` | Login | público | Google + link mágico; quem não está em `convite` vê "estamos em beta fechado" + lista de espera |
| `/glossario`, `/glossario/[termo]` | Glossário público | público | F7 (SEO no M1) |
| `/robo` | Sobre o coletor | público | D37/coleta §1 |
| `/comecar` | Onboarding em passos | usuário | F1: dinheiro → financiamento/FGTS/renda → objetivo → cidades e tipos → ocupado/reforma → margem |
| `/inicio` | Feed "cabe no seu bolso" | usuário | F5: abas Cabe / Apertado / Não cabe, filtros, ordenação, lista ↔ mapa |
| `/imovel/[id]` | Ficha | usuário | F6: abas Resumo, Custos, Riscos, Documentos, Pergunte (F14); ajustes; favorito; link oficial |
| `/analisar` | Upload de edital | usuário | F8: PDF ou link → progresso → ficha da análise |
| `/analises/[id]` | Ficha de upload | dono | Mesma ficha, sem dados do catálogo |
| `/favoritos` | Favoritos | usuário | F10 |
| `/comparar` | Comparação | usuário | F10: até 4 lado a lado |
| `/perfis` | Meus perfis | usuário | Editar perfis (cota do plano) |
| `/conta` | Conta | usuário | Dados, alertas (canais e frequência), apagar conta (LGPD) |
| `/interno` | Painel | especialista/fundador | F13: saúde dos coletores, fila de análise, revisões, premissas, regras de modalidade, glossário, convites e lista de espera, custos, flags (só fundador), métricas |

## 2. Estados obrigatórios (todo mockup mostra)
| Tela | Estados |
|---|---|
| Landing | Vazio; e-mail inválido; enviado ("você está na lista"); já inscrito ("na lista desde …"); erro de rede |
| Login | Link enviado; link expirado; e-mail fora do convite; erro do Google |
| Onboarding | Cada passo com validação; voltar sem perder dados; valores grandes (R$ 2 mi); nenhuma cidade coberta ("ainda só SP") |
| Feed | Carregando; nenhum "cabe" (sugere ajustar o perfil, mostrando os 3 mais próximos de caber); lista longa (paginação); imóvel sem coordenada (fora do mapa); análise ainda pendente ("analisando documentos") |
| Ficha | Análise pendente; campo `nao_verificado` (selo + explicação); `nao_informado`; sem edital (regras da modalidade + CTA para subir o edital); valor de mercado da avaliação (aviso); imóvel encerrado; ajuste do usuário ativo (marcar e permitir desfazer); endereço longo; zero risco alto |
| Pergunte | Vazio com sugestões; respondendo (stream); resposta com citações clicáveis; "o edital não informa"; cota esgotada |
| Upload | Arrastar; arquivo inválido ou grande (> 30 MB); link inacessível; processando (etapas); falhou (tentar de novo); PDF escaneado (demora mais) |
| Comparação | 1 a 4 imóveis; imóvel encerrado; tela de celular (rolagem horizontal) |
| Painel | Coletor com erro ou bloqueado; fila parada; revisão vazia; sem permissão |

## 3. Princípios de conteúdo
- Português simples. Todo termo técnico vira link para o glossário (F7) com explicação curta ao tocar.
- Todo número da ficha mostra a origem num toque: edital (com citação e página), regra, premissa ou ajuste seu.
- Nunca "recomendamos", "compre" ou "ótimo negócio". Use "cabe no seu perfil", "riscos encontrados", "lance máximo
  para sua margem".
- Aviso fixo na ficha: "Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance."
- Nunca mostrar nome ou CPF de pessoas (seção 4.4 do PRD). Nunca exibir logotipo de leiloeiro.

## 4. Técnica
- Next.js 16 App Router; Tailwind 4; shadcn (Base UI); componentes em `src/componentes/`.
- Mapa: MapLibre + react-map-gl + supercluster, estilo do OpenFreeMap configurável (`MAPA_ESTILO_URL`).
- PWA: Serwist (manifest, ícones, shell offline). Testar o build com OpenNext na fundação.
- Celular primeiro: o público usa o WhatsApp no celular. Todos os mockups têm versão de 375 px.
- Acessibilidade: contraste AA, foco visível, rótulos de formulário, semáforo de risco também em texto (não só cor).

## 5. Critério de pronto das frentes I1–I3
- Todas as telas do M0 batem com os mockups aprovados, incluindo os estados da seção 2.
- Playwright: fumaça de lista de espera → convite → login → onboarding → feed → ficha → pergunta → upload →
  favoritar → comparar.
- Lighthouse no celular: desempenho ≥ 85 e acessibilidade ≥ 95 na landing, no feed e na ficha.
