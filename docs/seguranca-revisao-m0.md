# Revisão de segurança do M0 (tarefa Z.4)

Revisão do MVP inteiro antes do primeiro deploy em produção (operacao.md §5, equivalente ao
`/security-review`), feita na branch `fatia-6-integracao-beta` em 2026-12-12. Escopo: `src/app/**`,
`src/lib/**`, `shared/**`, `motor/**`, `simulador/**` (só o que poderia vazar para produção),
`.github/workflows/**`, os dois `wrangler.jsonc`, `next.config.ts`, cabeçalhos e o service worker.
Não há `src/middleware.ts`: cada página e rota se protege sozinha (`exigirUsuario`, `comUsuario`,
`comPapel`), e isso foi conferido rota a rota.

Critério: só vulnerabilidade real e explorável (cenário concreto). Estilo e preferência ficaram de fora.
Este documento não tem dado pessoal nem segredo.

## 1. Resumo

| Severidade | Achados | Corrigidos nesta branch | Pendentes |
|---|---|---|---|
| Crítica | 0 | — | — |
| Alta | 0 | — | — |
| Média | 3 | 3 (um com resíduo, P9) | — |
| Baixa | 4 | 3 | 1 (ação do fundador no GitHub) |
| Informativa / decisão | 9 | — | 9 |

Nenhuma rota sem guarda, nenhum IDOR, nenhuma injeção SQL, nenhum XSS e nenhum SSRF explorável foram
encontrados. A camada de dados com dono (`shared/db/dono.ts`) e as guardas de sessão e de origem
(`src/lib/sessao.ts`, `src/lib/mesma-origem.ts`) seguram as classes mais graves por construção.

## 2. Achados corrigidos

### M1 (média) — Open redirect em `/entrar?volta=` com caractere de controle
- **Onde:** `destinoSeguro` (`src/lib/sessao.ts`), usado pela página `/entrar`, que redireciona quem já
  está logado para `volta`.
- **Exploração:** o atacante manda o link `https://leiloes.marct.co/entrar?volta=/%09/site-falso.example`.
  A conferência antiga só olhava `//` e `/\` no começo; `"/\t/site-falso.example"` passava. O navegador
  apaga TAB, CR e LF do endereço e segue para `//site-falso.example`, outro site, com o domínio legítimo
  no link (phishing de "entre de novo").
- **Correção:** recusa qualquer caractere de controle ou `\`, interpreta o caminho como URL e só aceita
  se continuar na mesma origem; devolve o caminho normalizado. Teste em `src/lib/sessao.test.ts` (falha
  sem a correção).
- **Commits:** `42d4f23`, `ea030e6`.

### M2 (média) — Conta criada com e-mail não confirmado pelo provedor
- **Onde:** gancho `user.create.before` de `shared/auth/index.ts`.
- **Exploração:** o Better Auth cria a conta do Google com `emailVerified = email_verified` do Google. Uma
  conta Google com o e-mail de outra pessoa ainda não confirmado (contas criadas com e-mail de fora do
  Gmail) criaria aqui: (a) **pré-sequestro**: a conta nasce com o e-mail da vítima e a ligação com o
  Google do atacante; quando a vítima entra pelo link mágico, o Better Auth marca o e-mail como
  confirmado e ela usa a conta onde o atacante continua entrando pelo Google; (b) o **convite** (D30)
  daquele e-mail seria consumido pelo atacante; (c) se o e-mail estiver em `EMAILS_FUNDADORES` e o
  fundador ainda não tiver entrado, a conta nasceria **`fundador`** (D35: flags, convites em massa,
  reprocessar).
- **Correção:** a conta só é criada com `emailVerified === true` (o link mágico sempre confirma); senão,
  `403 EMAIL_NAO_VERIFICADO`. Testes em `shared/auth/auth.test.ts` (falham sem a correção).
- **Commit:** `9946e48`.

### M3 (média) — Variável do simulador esquecida num Worker de produção
- **Onde:** `MILLIONSEND_BASE_URL`, `TELEGRAM_BASE_URL` e `WHATSMIAU_BASE_URL` são usados sempre que
  existem, sem olhar `AMBIENTE`; `AMBIENTE=local` troca IA, DataJud e OpenCage pelo simulador
  (`shared/contratos/ia.ts`, `shared/contratos/mercado.ts`). Os `vars` dos `wrangler.jsonc` estão limpos,
  mas um **segredo** criado à mão no painel sobrevive a todo deploy.
- **Exploração:** um `MILLIONSEND_BASE_URL` esquecido (cópia do `.dev.vars`) manda a chave da MillionSend
  e todo e-mail (links mágicos, que valem como senha por 15 min) para outro endereço; o
  `TELEGRAM_BASE_URL`, o token do bot e os alertas.
- **Correção:** `scripts/variaveis-proibidas.mjs` e o passo "Nenhuma variável do ambiente local nos
  Workers" no `deploy.yml`, antes de publicar: lista os segredos de `leiloes-motor` e `leiloes-web`
  (`wrangler secret list`, só nomes) e para se houver `AMBIENTE`, `IA_REAL`, `WOOVI_API_URL` ou
  `*_BASE_URL`. O teste `scripts/variaveis-proibidas.test.mjs` também confere os `vars` dos dois
  `wrangler.jsonc` e a ordem do passo no workflow. Resíduo: P9.
- **Commit:** `39a10a8`.

### B1 (baixa) — Better Auth lia o IP do `x-forwarded-for`
- **Exploração:** o cliente controla o começo do `x-forwarded-for` (a Cloudflare acrescenta o IP real no
  fim). O limite por IP do próprio Better Auth e o `ip` gravado na sessão (guardado 6 meses, operacao.md
  §4) ficavam nas mãos de quem pede.
- **Correção:** `advanced.ipAddress.ipAddressHeaders: ['cf-connecting-ip']`. Teste: seis pedidos do mesmo
  `cf-connecting-ip` com `x-forwarded-for` diferentes → o sexto é 429. Commit `9946e48`.

### B2 (baixa) — Link mágico sem limite por e-mail
- **Exploração:** o binding `LIMITE_LOGIN` contava só por IP. Com vários IPs, dá para encher a caixa de
  quem já tem conta (ou convite) com links e gastar o envio da MillionSend.
- **Correção:** `src/lib/limite-login.ts`: a rota `/api/auth/[...all]` conta por IP e pelo e-mail pedido
  (5/min cada), lendo o corpo de uma cópia do pedido. Teste `src/lib/limite-login.test.ts`. Commit
  `9043a20`.

### B3 (baixa) — `reverter.yml` aceitava qualquer texto em `versao`
- **Exploração:** `wrangler rollback $VERSAO` sem aspas: `versao = "x --name outro-worker"` vira opções
  extras. Só quem pode disparar workflows (escrita no repositório), por isso baixa.
- **Correção:** só id de versão (UUID). Teste em `scripts/variaveis-proibidas.test.mjs`. Commit `39a10a8`.

### B4 (baixa) — Environment `producao` sem regra de branch (ação do fundador)
- **Exploração:** o `workflow_dispatch` roda o `deploy.yml` da branch escolhida; numa branch com o arquivo
  alterado, a conferência "Só a main publica" some e os segredos do environment ficam expostos ao
  workflow alterado (exige escrita no repositório).
- **Correção:** `docs/deploy-producao.md` §5 agora cria o environment com política de branch só `main`
  (comandos `gh api`) e recomenda aprovação do fundador. **Pendente:** o fundador rodar os comandos ao
  criar o environment. Commit `8b460b4`.

## 3. Pendentes (informativos ou que pedem decisão)

| # | Severidade | Achado | Por que não foi corrigido aqui | Proposta |
|---|---|---|---|---|
| P1 | baixa | CSP com `'unsafe-inline'` em `script-src` (`next.config.ts`) | Nonce exige intermediário (middleware) e muda o cache das páginas; não há sink de HTML no código (sem `dangerouslySetInnerHTML`, `react-markdown` sem HTML cru, e-mails escapados) | Reavaliar no M1 com `proxy`/nonce |
| P2 | baixa | Cookie de sessão `__Secure-` (não `__Host-`): outro subdomínio de `marct.co` consegue plantar cookie (cookie tossing → entrar na conta do atacante) | Mudar prefixo/nome dos cookies do Better Auth desloga todo mundo e mexe em `cookiesVencidos`; só apps da própria equipe vivem em `marct.co` | Manter `marct.co` só com apps da equipe; ou cookie `__Host-` numa versão futura |
| P3 | baixa | Login CSRF pelo link mágico (o `GET /magic-link/verify` loga quem clica na conta dona do link) | Comportamento padrão de link mágico | Aceitar |
| P4 | baixa | Enumeração: a lista de espera diz se o e-mail já estava (`200` + `desde`); com a trava, `SEM_CONVITE` diz que o e-mail não tem conta | É a UX pedida (notificacoes.md §4, D30) | Decisão de produto |
| P5 | baixa | `lerCorpo` (rotas logadas do app e do painel) lê JSON sem teto de tamanho | Só usuário logado; o Worker limita o corpo; mexe em todas as rotas da I2/I3 | **Aplicado (Z.5):** teto de 64 KiB (`lerJsonComLimite`, `shared/contratos/corpo-json.ts`) nos dois `lerCorpo`, no chat e na lista de espera; acima, 413 (testes nas quatro rotas) |
| P6 | info | `/saude` público devolve até 200 caracteres da mensagem de erro do D1/R2 | Útil para a equipe; não traz dado pessoal | Trocar por `ok: false` sem texto se incomodar |
| P7 | média (PII) | Nomes de pessoas não são mascarados no texto ao LLM nem na ficha (#67) | Já registrado; pede decisão (NER ou lista) | Seguir o #67 |
| P8 | média (PII) | Página escaneada vai como imagem, sem máscara, à transcrição (#52/#54) | Já registrado; a flag `transcricao_llm` controla | Manter a flag desligada até a decisão |
| P9 | baixa | No código, `MILLIONSEND_BASE_URL`, `TELEGRAM_BASE_URL` e `WHATSMIAU_BASE_URL` não olham `AMBIENTE` | O deploy agora barra (M3); ignorar no código muda `shared/email`, `shared/alertas-equipe` e `shared/whatsapp` e os testes que usam esses endereços | **Aplicado (Z.5):** `enderecoSoNoLocal` (`shared/contratos/ambiente.ts`) no e-mail, no Telegram, no WhatsMiau e na conferência do rastreio da manutenção; fora de `AMBIENTE=local` vale o endereço oficial (testes nos três clientes) |

## 4. Conferido sem achado

- **Autenticação (Better Auth 1.7.30):** link mágico de uso único (consumido de forma atômica) e 15 min;
  `callbackURL`, `errorCallbackURL` e `newUserCallbackURL` validados contra `trustedOrigins` (só
  `URL_BASE`); link montado de `URL_BASE`, não do `Host`; trava de convite no envio do link e na criação
  da conta (vale para o Google); papel com `input: false` (o `update-user` não muda o papel; teste
  existente); sem cache de sessão em cookie (apagar as sessões no D1 derruba na hora); exclusão
  cancelada ao entrar (pedido #17); `__Secure-`, `HttpOnly`, `SameSite=Lax`.
- **Autorização:** todas as 39 rotas de `src/app/api` conferidas: `comUsuario`/`comPapel` (o painel
  inteiro com `especialista`, flags e reprocessar com `soFundador`), públicas só `lista-espera`,
  `descadastro` (token de 32 bytes aleatórios), `glossario` e `/api/auth/*`; páginas da área logada
  chamam `contextoDaPagina`/`exigirUsuario` na própria página, não só no layout. Dado de usuário só pela
  camada com dono; `entreUsuarios` só em login, manutenção, descadastro e painel. Chat: alvo e histórico
  pelo dono; o modelo só recebe documentos do catálogo ou do upload do próprio usuário (prompt injection
  no edital não alcança dado de outra conta).
- **CSRF e CORS:** mutações exigem `Sec-Fetch-Site: same-origin` (ou `Origin` igual); Better Auth confere
  `Origin`; nenhuma rota responde `Access-Control-Allow-*`.
- **Cabeçalhos e cache:** CSP com `frame-ancestors 'none'`, `object-src 'none'`, `base-uri`, `form-action`;
  HSTS, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`; respostas de API com
  `Cache-Control: no-store`; o service worker não guarda API, páginas nem RSC.
- **SSRF:** upload por link só `https`, porta 443, sem IP, sem credenciais, sem `localhost`/`.local`/
  `.internal`, redirecionamentos à mão (3) conferidos a cada salto, `global_fetch_strictly_public` nos
  dois Workers (barra DNS que resolve para IP privado), 30 MB e 25 s. IA, DataJud e OpenCage ignoram
  `*_BASE_URL` em produção.
- **Injeção SQL:** Drizzle com parâmetros; `sql.raw` só com nomes de coluna fixos; FTS5 com a consulta
  montada só de letras e números.
- **XSS:** sem `dangerouslySetInnerHTML`; e-mails escapados (`shared/email/html.ts`); página de
  descadastro escapada; React 19 bloqueia `javascript:` em `href`.
- **R2:** chaves derivadas de SHA-256 e ids, nunca de texto do usuário (sem path traversal); o PDF
  original nunca é servido.
- **Segredos e PII:** nada em código (gitleaks limpo); Sentry sem corpo, cabeçalho, cookie, consulta,
  usuário e migalhas, com máscara de e-mail, CPF, CNPJ e telefone; logs só com ids; perfis e mapa de PII
  com AES-256-GCM, IV aleatório e dado adicional amarrado ao dono; `deploy.yml` confere as chaves de
  cifra (32 bytes) e o `BETTER_AUTH_SECRET` (≥ 32).
- **Abuso e custo:** bindings `LIMITE_LOGIN`, `LIMITE_LISTA_ESPERA`, `LIMITE_UPLOAD` e `LIMITE_CHAT`;
  cotas de upload e chat gastas antes da IA e devolvidas em falha; upload com corpo contado enquanto lê.
- **Workflows:** `permissions: contents: read`; actions pinadas por SHA; sem `pull_request_target`; PR de
  fork não recebe segredo (os segredos de deploy só existem no environment `producao`, em
  `workflow_dispatch`); sem `${{ }}` de dado de PR dentro de `run:`; gitleaks com checksum.
- **Simulador:** Worker separado, `workers_dev: false`, nunca publicado pelo `deploy.yml`; nenhum código
  de produção o importa.

## 5. Dependências e licenças

- `pnpm audit --prod`: nenhuma vulnerabilidade conhecida.
- Licenças de produção (`pnpm licenses list --prod`): nenhuma GPL ou AGPL.
  - `@img/sharp-*` (Apache-2.0 e LGPL-3.0): vem do `next` (otimização de imagem). Não entra nos bundles
    dos Workers (conferido no `.open-next/` e no `.wrangler/motor-dist/` depois do build, seção 6).
  - `sentry` (CLI, FSL-1.1-Apache-2.0): dependência de `@sentry/bundler-plugins`, puxado por
    `@sentry/cloudflare`; ferramenta de build, não entra nos bundles (seção 6). A FSL permite o uso
    interno; vira Apache-2.0 em dois anos.
  - `evalite` (sem licença declarada): só `devDependencies` (evals locais), fora da produção (D45: serve
    de ferramenta, não vai ao ar).

## 6. Checks rodados

Na máquina local, um job pesado por vez, depois de todas as correções:

| Check | Resultado |
|---|---|
| `pnpm typecheck` (com `next typegen`) | ok |
| `pnpm lint` | ok, sem aviso |
| `pnpm test --maxWorkers=1` | 119 arquivos, 1.293 testes, todos passaram |
| `pnpm build` (OpenNext) | ok |
| `pnpm build:motor` (`--dry-run`) | ok (7.108 KiB, 1.428 KiB gzip) |
| `PLAYWRIGHT_CANAL=msedge pnpm e2e` (sem `.dev.vars`, como o config exige) | 16 passaram |
| `gitleaks git --redact` | 274 commits, nenhum vazamento |
| `git diff main \| grep -E '[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}'` | vazio |
| `pnpm audit --prod` | nenhuma vulnerabilidade |
| `sharp`/`@img` e CLI do Sentry nos bundles (`.open-next/`, `motor/.wrangler/motor-dist/`) | ausentes (do `sharp` só sobram `detect-libc` e `semver`, MIT/ISC) |
