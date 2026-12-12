# Estado da orquestração

> Mantido pelo orquestrador ([orquestracao.md](orquestracao.md)). Atualize e faça commit a cada passo.

- **Fatia atual:** 4 — Pergunte, upload e comparação
- **Passo:** 2 — implementação (preparo pronto: contratos chat/upload/favoritos/comparação, shared/db, migration 0009, simulador com stream; frentes B e I2 disparadas)
- **Branch da fatia:** fatia-4-pergunte-upload
- **Branches de subagentes:** —
- **PR:** —

## Autorização do fundador (2026-12-12, noite)
O fundador autorizou rodar sem ele, **inclusive deploy em produção**: as pausas ⏸️ viram registro (perguntas acumuladas abaixo) e o orquestrador segue até a fatia 6. Limites mantidos: sem contratar plano/serviço pago, sem inventar chaves; recurso sem chave fica desligado por flag. Telas sem mockup aprovado continuam sem código (D31); a frente E desenhou os mockups restantes para aprovação.

## Histórico
| Fatia | PR | Merge | Observações |
|---|---|---|---|
| 3 — Mercado e mapa | [#4](https://github.com/petzada/brunoimoveis/pull/4) | cdafd9b (squash) | Preparo serial + A (A5 geocodebr, 3.625 geocodificados) + D (ITBI 148 mil transações, FipeZAP, DataJud) + I2 (mapa com pins, APIs) + integrador (mercado único feed/ficha, migration 0008) + revisor (CNJ inválido pendente, teste de 100 variáveis na rota, rótulo do pin). 883 testes, e2e 15/15. Cobertura de mercado 100% na capital. |
| 2 — Documentos e IA | [#3](https://github.com/petzada/brunoimoveis/pull/3) | 2821185 (squash) | A, B, G, I2, I3 + integrador (#54–#68, máscara [NOME_n], migration 0006) + revisor (7 bugs: limite de 100 variáveis do D1 em lotes e revisões, análise presa em pendente, filtro de "recomendamos" nos riscos, nome após quebra de linha, ficha 500 com texto corrompido). 710 testes, e2e 14/14, evals 12/12. Pontos abertos do revisor em #69. |
| 1 — Feed sem IA | [#2](https://github.com/petzada/brunoimoveis/pull/2) | squash | A, C, H, I1, I2, E + integrador + revisor (12 bugs corrigidos em regras e coleta). 499 testes, e2e 13/13. Ponta a ponta local: perfil R$ 50 mil → 0 Cabe/751 (#45). Pausa ⏸️ virou registro (autorização noturna). |
| 0 — Fundação | [#1](https://github.com/petzada/brunoimoveis/pull/1) | d66351f (squash) | T0 + revisão (isolamento no upsert, `analise.modelos` como lista, `.gitleaks.toml`). 193 testes. Pedidos #1–#15 aplicados; #16–#18 com o fundador. Licenças a rever na fatia 6: `@img/sharp-win32-x64` (LGPL, só local), CLI `sentry` (FSL-1.1), `evalite` sem licença declarada no pnpm. Login Google sem convite sem teste (sem simulador do Google). |

## Design (D31)
- Mockups aprovados: fatia 1 — landing, entrar, onboarding, feed (abre no mapa) e ficha, em `docs/telas/fatia1-*.html`,
  com a base em `docs/telas/tokens.css`, `componentes.css` e os guias. Fotos livres em `docs/telas/fotos/`.
- Mockups desenhados em 2026-12-12 (fatia2-*, fatia3-mapa, fatia4-*, fatia5-*), **aguardando aprovação**. Até aprovar, não codificar: Pergunte, upload e ficha de upload, favoritos, comparar,
  perfis, conta, glossário e painel interno. Pedir ao fundador quando a fatia chegar nelas.

## Pendências para o fundador
- Fatia 3: decidir #71d, #72c (aprovar mockup fatia3-mapa), #76 (calibrar `fator_area_privativa` — apartamentos pelo ITBI a 54% da avaliação), #77 (recuo para o município; pins aproximados). Revisor sugere: alerta de chave DataJud recusada (fatia 6) e situação própria para STF/conselhos sem índice.
- Fatia 2: decidir #52 (transcrição manda imagem sem máscara), #53, #57, #59, #62, #63, #64b, #66, #67c e os pontos do revisor em #69; aprovar o mockup fatia2 da ficha (Riscos/Documentos).
- Rodada final de design: ícones do app e ilustrações de estado vazio/resultado em 3D, tipo sticker (DESIGN.md › Perguntas em aberto).
- Fatia 1 (pausa virou registro): testar o feed localmente; decidir #25, #27, #28 (12 dúvidas do Bruno), #34, #35, #37, #40, #41, #45 (premissas: perfil de R$ 50 mil dá 0 Cabe em 751 apartamentos), #46.
- Design: aprovar os mockups das fatias 2–5 e responder as 8 perguntas em DESIGN.md › Perguntas em aberto.
