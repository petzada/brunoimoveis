# Pedidos seriais

Mudanças em arquivos compartilhados (contratos, schema, migrations, dependências, configs, registro do motor, rotas de
outra frente) pedidas pelas frentes paralelas. Uma tarefa serial aplica e marca como resolvido. Regras no
[AGENTS.md](../AGENTS.md).

| # | Data | Frente | O quê e por quê | Proposta | Status |
|---|---|---|---|---|---|
| 1 | 2026-12-12 | T0 | `evalite` não tem versão estável compatível com Vitest 4/5; instalado `evalite@1.0.0-beta.16` (MIT). | Manter a beta e trocar pela estável quando sair; a frente B confirma ao escrever as suites. | Aplicado no T0; confirmar |
| 2 | 2026-12-12 | T0 | `@lmammino/financial` (D45) não está publicado com esse nome; o pacote equivalente é `financial` (MIT, mesmo autor e API). | Atualizar D45 para `financial`. | Aplicado no T0; confirmar |
| 3 | 2026-12-12 | T0 | Tabela `mensagem_morta` (fila, corpo, tentativas, erro, recebida_em, resolvida_em) fora de contratos.md §4: o consumidor das filas `-mortas` grava nela e alerta a equipe; o `/saude` conta as não resolvidas. | Acrescentar a tabela a contratos.md §4 e ao painel interno (I3). | Aplicado no T0; confirmar |
| 4 | 2026-12-12 | T0 | `usuario.apagar_em` (exclusão de conta em 24 h, `apagarConta()`), não previsto em contratos.md §4. | Acrescentar a coluna ao contrato; a frente H apaga na rotina de manutenção. | Aplicado no T0; confirmar |
| 5 | 2026-12-12 | T0 | Rastreio (`shared/rastreio`) grava em `rastreio_evento` no D1 (mascarado), sem pixel de terceiros. | Registrar no PRD que o M0 mede só no D1; pixel de anúncio fica para quando houver campanha. | Aplicado no T0; confirmar |
| 6 | 2026-12-12 | T0 | Variáveis novas fora de operacao.md §2: `AMBIENTE` (local/production), `COMMIT` (deploy), `EMAILS_FUNDADORES` (papel fundador e entrada sem convite), `MILLIONSEND_BASE_URL` e `TELEGRAM_BASE_URL` (apontam para o simulador local). | Acrescentar a operacao.md §2; estão no `.dev.vars.example` e no `scripts/credenciais.mjs`. | Aplicado no T0; confirmar |
| 7 | 2026-12-12 | T0 | `aluguel_m2.dormitorios`: o contrato não diz como guardar "todos os dormitórios"; usei `0` = todos. | Confirmar com a frente D. | Pendente (D) |
| 8 | 2026-12-12 | T0 | `imovel_fts` (FTS5): colunas `imovel_id UNINDEXED`, `endereco`, `bairro`, `cidade`, `descricao`, tokenizador `unicode61 remove_diacritics 2`; o contrato só dizia "busca textual". | Confirmar com I2 (busca do feed) e A (quem escreve). | Pendente (A/I2) |
| 9 | 2026-12-12 | T0 | `assinatura` e `pagamento` com colunas enxutas (plano, estado, provedor, valores em centavos); o Garimpo tem bem mais estado (campanhas, sites, repasses), acoplado ao produto dele. | Completar as colunas no M1, com a integração (#11). | Aplicado no T0; confirmar |
| 10 | 2026-12-12 | T0 | Sementes (premissas, flags, fontes) viraram a migration `0002_sementes.sql` em vez de `shared/db/seeds/*.sql` avulso: assim o D1 local, o de teste e o remoto nascem iguais; `sqlDasSementes()` gera o SQL e um teste confere. | Atualizar contratos.md §4 (sementes). | Aplicado no T0; confirmar |
| 11 | 2026-12-12 | T0 | Pagamento e assinatura do Garimpo (Woovi/AbacatePay, checkout, avisos, rotinas de cobrança) estão acoplados a repositórios, sites e campanhas do Garimpo. No T0 entraram só planos (PRD §5.2), cotas e o vocabulário de pagamento. | Copiar e adaptar a integração no M1, com o simulador da Woovi. | Pendente (M1) |
| 12 | 2026-12-12 | T0 | Fila de mensagens mortas: uma DLQ por fila (`leiloes-<fila>-mortas`) em vez de uma única, para saber a origem sem ler o corpo. `filaDeMortas()` e `filaPeloNomeNaCloudflare()` em `shared/contratos/filas.ts`. | Atualizar contratos.md §5. | Aplicado no T0; confirmar |
| 13 | 2026-12-12 | T0 | O modelo HTML de e-mail do Garimpo tem a marca dele; usei um modelo neutro (`shared/email/modelo-html.ts`) e o link mágico só em texto. | A frente H faz os modelos com a identidade quando a marca existir (D23). | Pendente (H) |
| 14 | 2026-12-12 | T0 | Cotas do plano grátis: o PRD §5.2 dá limites "no total" (não por mês); usei o período `total` em `cota_uso.periodo` para o grátis e `AAAA-MM` (mês de SP) para os pagos; `beta_fechado` ligado dá o plano Investidor a todos. | Confirmar no PRD. | Aplicado no T0; confirmar |
| 15 | 2026-12-12 | T0 | Serwist: o plugin `@serwist/next` só funciona com webpack, e o Next 16 usa Turbopack por padrão. O build usa `next build --webpack` (`open-next.config.ts`); o `next dev` (Turbopack) roda sem service worker. Build Serwist + OpenNext testado e passando. | Rever quando sair o suporte do Serwist ao Turbopack. | Aplicado no T0; confirmar |
