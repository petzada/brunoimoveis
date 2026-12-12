# Estado da orquestração

> Mantido pelo orquestrador ([orquestracao.md](orquestracao.md)). Atualize e faça commit a cada passo.

- **Fatia atual:** 2 — Documentos e IA
- **Passo:** 2 — implementação (preparo: migration 0005, simulador Anthropic/OpenRouter, shared/db de documentos/análises/revisões; frentes A, B, G, I2, I3 disparadas)
- **Branch da fatia:** fatia-2-documentos-ia
- **Branches de subagentes:** G (worktree-agent-ab48350d0daab2cf8, pronta), I3 (worktree-agent-a696c06c812712ab9, pronta), A (worktree-agent-a304756575f84e4ba), B (worktree-agent-acebd524c8650bc57), I2 (worktree-agent-ac63bad397a19c0d7) — A, B e I2 retomadas após o limite semanal de uso (parou ~manhã de 12/12, reabriu às 13h)
- **PR:** —

## Autorização do fundador (2026-12-12, noite)
O fundador autorizou rodar sem ele, **inclusive deploy em produção**: as pausas ⏸️ viram registro (perguntas acumuladas abaixo) e o orquestrador segue até a fatia 6. Limites mantidos: sem contratar plano/serviço pago, sem inventar chaves; recurso sem chave fica desligado por flag. Telas sem mockup aprovado continuam sem código (D31); a frente E desenhou os mockups restantes para aprovação.

## Histórico
| Fatia | PR | Merge | Observações |
|---|---|---|---|
| 1 — Feed sem IA | [#2](https://github.com/petzada/brunoimoveis/pull/2) | squash | A, C, H, I1, I2, E + integrador + revisor (12 bugs corrigidos em regras e coleta). 499 testes, e2e 13/13. Ponta a ponta local: perfil R$ 50 mil → 0 Cabe/751 (#45). Pausa ⏸️ virou registro (autorização noturna). |
| 0 — Fundação | [#1](https://github.com/petzada/brunoimoveis/pull/1) | d66351f (squash) | T0 + revisão (isolamento no upsert, `analise.modelos` como lista, `.gitleaks.toml`). 193 testes. Pedidos #1–#15 aplicados; #16–#18 com o fundador. Licenças a rever na fatia 6: `@img/sharp-win32-x64` (LGPL, só local), CLI `sentry` (FSL-1.1), `evalite` sem licença declarada no pnpm. Login Google sem convite sem teste (sem simulador do Google). |

## Design (D31)
- Mockups aprovados: fatia 1 — landing, entrar, onboarding, feed (abre no mapa) e ficha, em `docs/telas/fatia1-*.html`,
  com a base em `docs/telas/tokens.css`, `componentes.css` e os guias. Fotos livres em `docs/telas/fotos/`.
- Mockups desenhados em 2026-12-12 (fatia2-*, fatia3-mapa, fatia4-*, fatia5-*), **aguardando aprovação**. Até aprovar, não codificar: Pergunte, upload e ficha de upload, favoritos, comparar,
  perfis, conta, glossário e painel interno. Pedir ao fundador quando a fatia chegar nelas.

## Pendências para o fundador
- Rodada final de design: ícones do app e ilustrações de estado vazio/resultado em 3D, tipo sticker (DESIGN.md › Perguntas em aberto).
- Fatia 1 (pausa virou registro): testar o feed localmente; decidir #25, #27, #28 (12 dúvidas do Bruno), #34, #35, #37, #40, #41, #45 (premissas: perfil de R$ 50 mil dá 0 Cabe em 751 apartamentos), #46.
- Design: aprovar os mockups das fatias 2–5 e responder as 8 perguntas em DESIGN.md › Perguntas em aberto.
