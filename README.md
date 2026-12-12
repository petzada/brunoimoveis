# brunoimoveis (nome provisório)

SaaS que lê editais de leilão de imóveis com IA, calcula o custo total real e mostra **quais imóveis cabem no bolso**
de cada pessoa, com cada informação ligada ao trecho do documento de onde saiu.

- Decisões de produto e técnicas: [PRD.md](PRD.md)
- Como trabalhar neste repositório: [AGENTS.md](AGENTS.md)
- Para iniciar a implementação: cole [docs/prompt-orquestrador.md](docs/prompt-orquestrador.md) numa sessão nova do Claude Code nesta pasta
- Plano de implementação do MVP: [docs/plano-mvp.md](docs/plano-mvp.md)
- Specs por módulo: [docs/specs/](docs/specs/)
- Premissas do cálculo (validação do Bruno): [docs/premissas.md](docs/premissas.md)

Status: documentação fechada; implementação começa pela tarefa serial T0 (fundação).

## Rodar localmente

```sh
pnpm install --frozen-lockfile
pnpm db:migrate:local          # D1 local em .wrangler/state
pnpm dev:motor                 # motor local (outro terminal, porta 8787)
pnpm coleta:local              # UMA coleta real da Caixa no D1 local (PORTA_MOTOR se a 8787 estiver ocupada)
pnpm dev                       # web local, lendo o mesmo D1
```
