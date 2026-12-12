# Estado da orquestração

> Mantido pelo orquestrador ([orquestracao.md](orquestracao.md)). Atualize e faça commit a cada passo.

- **Fatia atual:** 1 — Feed sem IA
- **Passo:** 2 — implementação (preparo serial concluído: migrations 0003/0004, contratos §4–6 atualizados; frentes A, C, H, I1, I2 disparadas em worktrees)
- **Branch da fatia:** fatia-1-feed-sem-ia
- **Branches de subagentes:** —
- **PR:** —

## Histórico
| Fatia | PR | Merge | Observações |
|---|---|---|---|
| 0 — Fundação | [#1](https://github.com/petzada/brunoimoveis/pull/1) | d66351f (squash) | T0 + revisão (isolamento no upsert, `analise.modelos` como lista, `.gitleaks.toml`). 193 testes. Pedidos #1–#15 aplicados; #16–#18 com o fundador. Licenças a rever na fatia 6: `@img/sharp-win32-x64` (LGPL, só local), CLI `sentry` (FSL-1.1), `evalite` sem licença declarada no pnpm. Login Google sem convite sem teste (sem simulador do Google). |

## Design (D31)
- Mockups aprovados: fatia 1 — landing, entrar, onboarding, feed (abre no mapa) e ficha, em `docs/telas/fatia1-*.html`,
  com a base em `docs/telas/tokens.css`, `componentes.css` e os guias. Fotos livres em `docs/telas/fotos/`.
- Ainda sem mockup (não codificar a tela antes de aprovar): Pergunte, upload e ficha de upload, favoritos, comparar,
  perfis, conta, glossário e painel interno. Pedir ao fundador quando a fatia chegar nelas.

## Pendências para o fundador
- Rodada final de design: ícones do app e ilustrações de estado vazio/resultado em 3D, tipo sticker (DESIGN.md › Perguntas em aberto).
