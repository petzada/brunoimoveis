# AGENTS.md — regras para toda sessão neste repositório

Produto: SaaS que lê editais de leilão de imóveis e mostra **o que cabe no bolso** de cada pessoa (ideia do Bruno,
sócio de domínio). Decisões no [PRD.md](PRD.md) (D1–D45), plano em [docs/plano-mvp.md](docs/plano-mvp.md) e specs em
[docs/specs/](docs/specs/). Precedência em conflito: specs > PRD seções 10–11 > PRD seções 1–9 (entre decisões,
vale a mais recente do log da seção 8).

## Idioma
Tudo em português do Brasil: mensagens, relatórios, comentários de código, nomes de domínio (`imovel`, `analise`,
`premissa`). Termos técnicos (Worker, Zod, batch) e APIs externas ficam no original.

## Regras para toda sessão
1. **Leia antes de mexer:** este arquivo, a linha da sua frente no plano e a spec dela.
2. **Só altere os caminhos de que sua frente é dona** (tabela abaixo). O resto é só leitura. Precisou mudar algo
   compartilhado (contrato, coluna, migration, dependência, config, registro do motor, rota de outra frente)? Pare e
   escreva o pedido em `docs/pedidos-seriais.md` (o quê, por quê, proposta de diff). Uma tarefa serial aplica.
3. **Contratos são lei:** tipos e interfaces vêm de `shared/contratos`. Não redefina tipos localmente.
4. **Dados reais nunca vão para o git** (D38). Editais e matrículas têm nomes e CPFs: ficam em `.dados-locais/`.
   Fixture versionada é sintética ou anonimizada. Antes de commitar, `git diff --cached` não pode conter CPF.
5. **Coleta ética:** respeite o `robots.txt` e o rate limit, nunca contorne anti-bot (302 → perfdrive, 403 ou
   captcha = parar), nunca exiba logotipos de leiloeiros (D37).
6. **IA:** todo campo extraído tem citação; números e datas são conferidos no trecho em código; o LLM recebe só
   texto mascarado; nada de "recomendamos" ou "compre" (analise.md §6).
7. **Licenças:** proibido AGPL e GPL em produção; repositório sem licença só serve de referência de ideia (D45).
8. **Testes:** `vitest --run`; nenhum teste chama serviço externo real (use os simuladores); toda consulta a dado de
   usuário passa pela camada de dados com dono e tem teste de isolamento. Um job pesado por vez na máquina.
9. **Git:** a implementação roda em fatias conduzidas por um orquestrador ([docs/orquestracao.md](docs/orquestracao.md)).
   Cada subagente trabalha na sua worktree e branch, com commits pequenos e nunca `--no-verify`. A fatia vira um PR
   em `petzada/brunoimoveis` (privado); o orquestrador faz o squash-merge depois da revisão e do CI verde (D47).
   Deploy só pelo GitHub Actions, e só na fatia 6.
   - **Dados locais em worktrees:** `.dados-locais/` não existe nas worktrees. Use a variável
     `DADOS_LOCAIS=C:/Users/Marcio/Desktop/brunoimoveis/.dados-locais` (lida pelo `pnpm test:local`).
   - **R:** instalado em `C:/Program Files/R/R-4.6.2/bin/Rscript.exe`, com o geocodebr 0.7.0 na biblioteca do usuário.
10. **Interface:** nenhuma tela é codificada antes de o mockup dela ser aprovado (D31). Siga o `DESIGN.md`.
11. **Qualidade máxima:** não corte escopo para caber em prazo; se algo da spec parecer errado, registre a dúvida em
    `docs/pedidos-seriais.md` em vez de improvisar.
12. **Relatório final:** o que mudou, como foi validado (comandos e resultado), branch, se há pedido serial,
    migration, variável de ambiente ou dependência nova, e as pendências que pedem decisão.

## Dono por caminho
| Caminho | Dono |
|---|---|
| `package.json`, `pnpm-lock.yaml`, `tsconfig*`, configs de lint/teste, `wrangler*.jsonc`, `.github/**`, `scripts/**` | Serial (T0/Z) |
| `next.config.*`, `open-next.config.*`, `drizzle.config.*`, `public/**`, service worker do Serwist (`src/app/sw.ts`), `simulador/**` | Serial |
| `src/app/api/auth/**`, `src/app/saude/**` (`/saude`), `shared/alertas-equipe/**` (Telegram), `shared/conta/**` (`apagarConta()`) | Serial (T0) |
| `shared/contratos/**`, `shared/db/**` (schema, migrations, camada de dados) | Serial |
| `motor/src/index.ts`, `motor/src/registro.ts`, `src/app/layout.tsx`, `src/lib/**`, `src/middleware.ts` | Serial |
| `shared/{email,whatsapp,pagamento,assinatura,cotas,rastreio,flags,auth,sentry,custo}/**` (copiados do Garimpo) | Serial; `shared/email/modelos/**` é da frente H |
| `shared/coleta/**`, `motor/src/coleta/**`, `ferramentas/geocodificacao/**`, `fixtures/coleta/**` | A — Coleta |
| `shared/analise/**`, `motor/src/analise/**`, `evals/**` (o Z só acrescenta em `evals/resultados/`), `fixtures/analise/**`, `src/app/api/{uploads,analises}/**` (inclui `analises/[id]/chat`), `src/app/api/imoveis/[id]/chat/**` | B — Análise IA |
| `shared/regras/**` | C — Regras |
| `ferramentas/{itbi,enriquecimento}/**`, `shared/{mercado,enriquecimento}/**`, `motor/src/{mercado,enriquecimento}/**` | D — Mercado |
| `DESIGN.md`, `docs/telas/**` | E — Design |
| `src/app/(site)/**`, `src/componentes/site/**` | I1 — Site e acesso |
| `src/app/(app)/**`, `src/componentes/app/**`, `src/app/api/{perfis,feed,mapa,imoveis,favoritos,comparacao,glossario,conta}/**` (exceto `imoveis/[id]/chat`) | I2 — App do usuário |
| `src/app/interno/**`, `src/componentes/interno/**`, `src/app/api/interno/**` | I3 — Painel interno |
| `shared/glossario/**`, `docs/legal/**`, `docs/conteudo/**` | G — Conteúdo |
| `shared/notificacoes/**`, `motor/src/alertas/**`, `motor/src/manutencao/**`, `shared/email/modelos/**`, `src/app/api/{lista-espera,descadastro}/**` | H — Notificações e manutenção |
| `src/componentes/ui/**` (shadcn) | Serial (T0 instala; pedidos de componente novo via pedido serial) |
| `PRD.md`, `docs/specs/**`, `docs/plano-mvp.md`, `docs/premissas.md` | Fundador (sessões só propõem) |
| `docs/pedidos-seriais.md` | Todas as frentes, **só acrescentando linhas** no fim da tabela |

## Estrutura e comandos
Estrutura em [docs/specs/contratos.md §1](docs/specs/contratos.md). Comandos (criados no T0):

| Comando | O quê |
|---|---|
| `pnpm dev` | Web local (Next + bindings locais) |
| `pnpm dev:motor` | Worker do motor local (`wrangler dev`) |
| `pnpm typecheck` · `pnpm lint` | Tipos e lint |
| `pnpm test` | Vitest com fixtures sintéticas (CI) |
| `pnpm test:local` | Testes contra `.dados-locais/` (só na máquina) |
| `pnpm e2e` | Playwright |
| `pnpm evals` | Evals de IA (evalite; chama APIs reais só com `IA_REAL=1`) |
| `pnpm db:migrate:local` | Aplica migrations no D1 local |
| `node scripts/credenciais.mjs` | Lista segredos que faltam |

## Segredos
Nunca em código, log, fixture ou mensagem. Local em `.dev.vars` (no `.gitignore`). Lista em
[docs/specs/operacao.md §2](docs/specs/operacao.md).

## Fora do escopo do MVP (não implemente)
Leilões judiciais coletados (só via upload F8), revisão humana pré-publicação, app nativo, outras cidades antes de
SP estar redondo, clube de arremate ou cotas (CVM), recomendação de compra, busca de pessoas por CPF ou nome,
captação de proprietários (fluxo IPTU → WebGIS → Assertiva do Bruno — PRD seção 0, fase futura).

## Design (craft)
| Situação | Skill |
|---|---|
| Projetar ou refazer tela, página, fluxo | `craft` (sem `DESIGN.md` → `craft-setup` antes) |
| Opções e alternativas | `craft-explore` |
| Revisar ou polir | `craft-critique` |
| Tokens, componente, auditoria | `craft-system` |
| Estados faltando | `craft-states` |
