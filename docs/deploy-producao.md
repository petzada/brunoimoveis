# Deploy em produção — passo a passo para o fundador

Fatia 6 (tarefa Z). Nada aqui foi feito na Cloudflare, no GitHub nem nos provedores: são os passos que o fundador
roda (ou autoriza) quando tiver as chaves. Base: [operacao.md](specs/operacao.md) §1–§6, `.github/workflows/deploy.yml`,
`.github/workflows/reverter.yml`, `wrangler.jsonc` (web) e `motor/wrangler.jsonc` (motor).

A ordem completa do que é manual, com links de cada painel, está em [passo-a-passo-fundador.md](passo-a-passo-fundador.md).

Ordem: §1 conta → §2 recursos na Cloudflare → §3 domínio → §4 provedores → §5 segredos no GitHub → §6 deploy →
§7 carga inicial de SP → §8 roteiro de verificação do M0 → §9 reverter.

> Custo: o motor exige o plano **Workers Paid** (US$ 5/mês + uso). O motivo não são mais as Queues (desde fev/2026
> elas existem no plano grátis, com 10 mil operações/dia e retenção de 24 h, que o cron por minuto e as 16 filas
> passariam), e sim o `limits.cpu_ms: 300000` do motor: `limits` só vale no Workers Paid (no grátis a CPU é de 10 ms
> por invocação, sem ajuste), e a coleta e a extração de editais passam disso e dos 50 subrequests externos por
> invocação do grátis. D1, R2, Workers AI e rate limit têm cota grátis que o beta não deve passar. A IA (Anthropic) é
> paga por uso; o alerta de custo dispara acima de US$ 20/dia (`custo_ia_alerta_usd_dia`). Contratar é decisão do
> fundador.
>
> GitHub: o repositório é privado de conta pessoal. Environment com segredos e regra de branch em repositório
> privado exigem o **GitHub Pro** (no Free, os segredos do environment `producao` não chegam ao workflow e o deploy
> para no passo "Segredos obrigatórios cadastrados"). "Exigir aprovação" (required reviewers) e tempo de espera não
> existem em repositório privado nos planos Free, Pro ou Team.

---

## 1. Pré-requisitos

- Conta Cloudflare com a zona `marct.co` (o domínio `leiloes.marct.co` é um custom domain do Worker web).
- Plano Workers Paid ligado na conta (`limits.cpu_ms` do motor; ver o aviso de custo acima).
- GitHub Pro na conta dona do repositório (environment com segredos em repositório privado).
- Na máquina: `pnpm install`, `pnpm exec wrangler login` (só para os passos §2 e §7; o deploy é pelo GitHub).
- `gh auth login` com acesso a `petzada/brunoimoveis`.

## 2. Recursos na Cloudflare (uma vez)

```bash
# D1 (anote o database_id que o comando imprime)
pnpm exec wrangler d1 create leiloes

# R2 (privado; `pdfs/`, `textos/`; `fotos/` só no M1)
pnpm exec wrangler r2 bucket create leiloes

# Filas: 8 filas + 8 filas de mortas (nomes em shared/contratos/filas.ts). O wrangler atual também cria no
# deploy a fila que faltar (e a de mortas), mas criar antes deixa os nomes conferidos antes do 1º deploy.
for fila in coleta documentos analise lote-analise enriquecer geocodificar compatibilidade notificar; do
  pnpm exec wrangler queues create "leiloes-$fila"
  pnpm exec wrangler queues create "leiloes-$fila-mortas"
done
```

Depois, troque `00000000-0000-0000-0000-000000000000` pelo `database_id` real **nos dois arquivos**:
`wrangler.jsonc` e `motor/wrangler.jsonc` (o teste `scripts/configuracao-wrangler.test.mjs` exige o mesmo id nos
dois). O `deploy.yml` para no passo "IDs de produção preenchidos" enquanto o id fictício estiver lá. Commit na
`main` por PR, como qualquer mudança.

Não precisa criar: os `ratelimits` (os `namespace_id` 4101–4104 são escolhidos por nós) e o binding `AI`
(Workers AI) nascem com o deploy. Backup do D1: Time Travel (30 dias) já vem ligado.

## 3. Domínio `leiloes.marct.co`

O `wrangler.jsonc` da web já declara `{ "pattern": "leiloes.marct.co", "custom_domain": true }`: o primeiro deploy
cria o registro DNS e o certificado (a zona `marct.co` precisa estar na mesma conta). Não crie o registro à mão
antes — um CNAME/A existente com esse nome faz o deploy falhar. O motor não tem rota pública (`workers_dev: false`).

## 4. Provedores (fora da Cloudflare)

| Provedor | O que fazer | Gera |
|---|---|---|
| **MillionSend** ([site](https://millionsend.com), [docs](https://docs.millionsend.com)) | Verificar o domínio `marct.co` (registros DNS que o painel deles pede) e o remetente `leiloes@marct.co` (`EMAIL_REMETENTE` nos dois wrangler). **Desligar o rastreio de abertura e de clique do domínio** no painel (operacao.md §4; a manutenção só confere e alerta `rastreio_email` se estiver ligado). Chave com envio e leitura de domínios. | `MILLIONSEND_API_KEY` |
| **Google Cloud** ([credenciais](https://console.cloud.google.com/apis/credentials)) | Tela de consentimento OAuth (app externo, nome do produto, e-mail de suporte, domínio `marct.co`) e um cliente OAuth "Aplicativo da Web". Origem JavaScript: `https://leiloes.marct.co`. URI de redirecionamento: `https://leiloes.marct.co/api/auth/callback/google`. | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| **Anthropic** ([chaves](https://console.anthropic.com/settings/keys)) | Chave da API (console da Anthropic) com limite de gasto mensal configurado lá. | `ANTHROPIC_API_KEY` |
| **CNJ DataJud** ([wiki › acesso](https://datajud-wiki.cnj.jus.br/api-publica/acesso)) | Chave pública da API (publicada na wiki do DataJud; o CNJ troca de tempos em tempos — o motor alerta `datajud_chave` quando ela é recusada). | `DATAJUD_API_KEY` |
| **Telegram** ([@BotFather](https://t.me/BotFather)) | Bot pelo @BotFather; criar o grupo da equipe, pôr o bot e ler o `chat_id`. | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |
| **Sentry** (opcional, [sentry.io](https://sentry.io/signup/)) | Projeto JavaScript; o DSN serve aos dois Workers. | `SENTRY_DSN` |
| **OpenCage** (opcional, [cadastro](https://opencagedata.com/users/sign_up)) | Plano grátis (2.500/dia). Sem a chave, o fallback online da geocodificação não roda (o lote offline do geocodebr continua). | `OPENCAGE_API_KEY` |
| **OpenRouter** (opcional, [chaves](https://openrouter.ai/settings/keys)) | Só para o verificador Jev (flag `jev_verificador`, desligada até a decisão com evals reais, D39). | `OPENROUTER_API_KEY` |

## 5. Environment `producao` e segredos no GitHub

```bash
# cria o environment e só deixa a branch main usar os segredos dele (revisão de segurança Z.4): o
# `workflow_dispatch` roda o deploy.yml da branch escolhida, e uma branch com o arquivo alterado
# pularia a conferência "Só a main publica"; a regra do environment não depende do arquivo.
gh api -X PUT repos/petzada/brunoimoveis/environments/producao \
  -F 'deployment_branch_policy[protected_branches]=false' \
  -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/petzada/brunoimoveis/environments/producao/deployment-branch-policies \
  -f name=main -f type=branch
# "exigir aprovação" (required reviewers) não existe em repositório privado fora do GitHub Enterprise: o
# controle é o deploy só manual (`workflow_dispatch`) e só da main
gh secret set NOME --env producao --repo petzada/brunoimoveis      # pede o valor sem ecoar
```

Variáveis do ambiente local (`AMBIENTE`, `IA_REAL`, `*_BASE_URL`, `WOOVI_API_URL`) nunca entram como
segredo dos Workers: o `deploy.yml` para no passo "Nenhuma variável do ambiente local nos Workers" se
achar alguma (apague com `pnpm exec wrangler secret delete NOME --name leiloes-web` ou `leiloes-motor`).

Lista conferida contra `deploy.yml` e operacao.md §2. "Obrigatório" = o `deploy.yml` para no passo "Segredos
obrigatórios cadastrados", antes de instalar, testar ou tocar na Cloudflare.

| Segredo | Obrigatório | Worker | Onde obter / como gerar |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | sim | (só o GitHub) | Painel da Cloudflare › API Tokens: modelo "Edit Cloudflare Workers" (inclui Workers Scripts e, na zona, Workers Routes Edit, que o custom domain exige) + D1 Edit + Queues Edit, restrito à conta e à zona `marct.co`. O primeiro deploy cria os dois Workers: o token precisa poder criar Worker, não só editar um que já existe |
| `CLOUDFLARE_ACCOUNT_ID` | sim | (só o GitHub) | Painel da Cloudflare (barra lateral da conta) |
| `BETTER_AUTH_SECRET` | sim | web | `openssl rand -hex 32` (≥ 32 caracteres; o deploy confere) |
| `CHAVE_CIFRA_PERFIL` | sim | web, motor | `openssl rand -base64 32` (o deploy confere 32 bytes). **Nunca trocar depois do 1º deploy**: perfis cifrados ficariam ilegíveis. Guardar no cofre de senhas |
| `CHAVE_CIFRA_PII` | sim | web, motor | `openssl rand -base64 32`. Mesma regra: nunca trocar (mapas de PII dos textos) |
| `MILLIONSEND_API_KEY` | sim | web, motor | §4 |
| `TELEGRAM_BOT_TOKEN` | sim | web, motor | §4 |
| `TELEGRAM_CHAT_ID` | sim | web, motor | §4 |
| `ANTHROPIC_API_KEY` | sim | web (chat), motor (análise) | §4 |
| `DATAJUD_API_KEY` | sim | web, motor | §4 (sem ela cada análise concluída mandaria `enriquecer` para a fila de mortas) |
| `EMAILS_FUNDADORES` | sim | web, motor | E-mails separados por vírgula que nascem com o papel `fundador` e passam pela trava de convite (sem nenhum, ninguém convida no beta fechado). Dado pessoal: só aqui |
| `GOOGLE_CLIENT_ID` | não (aviso) | web | §4. Sem ele só o link mágico funciona (item 2 do roteiro pede os dois) |
| `GOOGLE_CLIENT_SECRET` | não (aviso) | web | §4 |
| `SENTRY_DSN` | não (aviso) | web, motor | §4 |
| `OPENCAGE_API_KEY` | não (aviso) | web, motor | §4 |
| `OPENROUTER_API_KEY` | não (aviso) | web, motor | §4 (só com a flag `jev_verificador`) |
| `WHATSMIAU_API_KEY`, `WOOVI_APP_ID`, `ABACATEPAY_API_KEY` | não | web, motor | M1; ficam de fora com aviso |

Variáveis não secretas já estão nos `wrangler.jsonc` (`URL_BASE=https://leiloes.marct.co`, `UFS_ATIVAS=SP`,
`MAPA_ESTILO_URL` do OpenFreeMap, `EMAIL_REMETENTE`). `COMMIT` entra pelo deploy. Para conferir o local antes:
`node scripts/credenciais.mjs`.

## 6. Deploy

Depois de §2–§5, com a `main` verde no CI:

```bash
gh workflow run deploy.yml --ref main
gh run watch "$(gh run list --workflow deploy.yml --limit 1 --json databaseId -q '.[0].databaseId')"
```

O workflow, em ordem: só roda da `main` → confere o id do D1 → confere os segredos obrigatórios (e o formato das
chaves) → `pnpm install --frozen-lockfile` → `pnpm test` → builds da web e do motor → `wrangler d1 migrations apply
leiloes --remote` (0001–0011, inclusive as sementes de premissas, flags, fontes, glossário e regras de modalidade)
→ publica o motor e sobe os segredos dele → publica a web e sobe os segredos dela → espera
`https://leiloes.marct.co/saude` responder com o commit publicado (até 6 min: no primeiro deploy o custom domain
ainda emite o certificado).

Conferências depois do deploy:
- `curl -s https://leiloes.marct.co/saude` → `ok: true`, D1 e R2 ok, `mensagensMortas: 0`, o commit.
- No painel da Cloudflare › Workers: `leiloes-web` com o domínio; `leiloes-motor` com o cron `* * * * *` e os 16
  consumidores de fila.
- O Telegram não deve receber nada além do que §7 provocar.

## 7. Carga inicial de São Paulo

1. **Coleta da Caixa — pela máquina do fundador (decisão de 14/12/2026):** a Caixa responde **403** aos IPs da
   Cloudflare (o `robots.txt` já é barrado; o motor parou a fonte e desligou a flag, como manda a regra 5). Não
   se contorna: o mesmo download diário do CSV público sai da máquina do fundador, com as mesmas regras
   (`robots.txt`, 1 req/s, 302/403/captcha = parar). `COLETA_FORA_DA_NUVEM=caixa` no `motor/wrangler.jsonc`
   impede o motor na nuvem de bater na Caixa (rotina, fila `coleta` e fila `documentos`).
   - Rodar à mão: `pnpm coleta:maquina [--documentos N]` (padrão 400 matrículas por execução, para espalhar o
     custo da análise). Usa o D1, o R2 e as filas de produção por bindings remotos
     (`scripts/coleta-pela-maquina/wrangler.jsonc`) e o login do wrangler. Segredos em
     `.dados-locais/coleta-producao.vars` (`CHAVE_CIFRA_PII` de produção, `TELEGRAM_BOT_TOKEN`,
     `TELEGRAM_CHAT_ID`, `CLOUDFLARE_FILAS_TOKEN` só com Queues e `CLOUDFLARE_ACCOUNT_ID`). D1 e R2 vão pelo
     proxy do wrangler; as filas `analise` e `compatibilidade` vão pela API REST (o proxy não liga filas remotas:
     o `send` simulava sucesso). Cada execução também pede as análises que ficaram sem pedido.
   - Agendar: `powershell -ExecutionPolicy Bypass -File scripts\coleta-pela-maquina\agendar.ps1 [-Hora 07:00]`
     (tarefa "Leiloes - coleta da Caixa"; PC desligado no horário → roda quando ligar). Log em
     `.dados-locais/coleta-pela-maquina/AAAA-MM-DD.log`.
   - Bloqueio também a partir da máquina: a flag `coletor_caixa` desliga e a equipe é alertada no Telegram.
     Religar é decisão do fundador.
2. **Análise em lote:** os documentos prontos pedem `analise` (modo lote, Batch API); a rotina de 30 em 30 min
   envia e coleta os lotes. Acompanhe custos em `/interno` (custos de IA) e o alerta de US$ 20/dia.
3. **Geocodificação offline (máquina do fundador, depois da 1ª coleta):**
   `pnpm exec tsx ferramentas/geocodificacao/geocodificar.ts --remoto` (R + geocodebr; ver o cabeçalho do script).
   A rotina das 05:00 seguinte recalcula a compatibilidade dos geocodificados.
4. **Mercado (ITBI e FipeZAP):** `pnpm exec tsx ferramentas/itbi/carregar.ts --remoto` e
   `pnpm exec tsx ferramentas/enriquecimento/fipezap.ts --remoto`. Os scripts dizem "só pelo GitHub Actions": o
   workflow mensal `mercado.yml` ainda não existe (pedido #76 e, com Python 3 + `openpyxl`). Até ele existir, a
   carga remota a partir da máquina do fundador é decisão dele. Antes, decidir o `fator_area_privativa` (#76 a,
   #77 b): com 1,0 a margem de revenda pelo ITBI sai muito pessimista.
5. **DataJud:** a análise concluída enfileira `enriquecer`; a rotina das 06:30 revalida a cada 7 dias.

Conferir no `/saude` a última coleta da Caixa e, no `/interno`, lotes, falhas e mensagens mortas.

## 8. Roteiro de verificação do M0 (com o Bruno)

Os 14 itens de [plano-mvp.md](plano-mvp.md) (seção "Roteiro de verificação do M0"). O resultado da passagem local
com simuladores está em [verificacao-m0-local.md](verificacao-m0-local.md); em produção, repetir item a item:

1. Lista de espera pela landing; repetir o e-mail → "na lista desde …".
2. Convite pelo painel (`/interno`, papel `fundador`) → e-mail chega → login por link mágico e pelo Google.
3. Onboarding do perfil do Bruno (R$ 50 mil, revender, São Paulo, apartamento).
4. Feed com imóveis reais de SP em Cabe / Apertado / Não cabe, com motivos; o mapa com os pins.
5. Ficha de um SFI: campos com citação e página; custos com origem; lucro líquido; lance máximo; riscos; mercado
   do distrito + arrematações; processos citados.
6. Ajustar a reforma → números recalculam e o ajuste fica marcado.
7. Ficha de uma Licitação Aberta: regras da modalidade (vindas do D1, migration 0011) + CTA para subir o edital.
8. Chat: 5 perguntas com citação; uma sem resposta → "o edital não informa".
9. Upload do PDF de um edital judicial → ficha em menos de 3 minutos.
10. Favoritar 3 e comparar.
11. Alterar o preço de um imóvel nos dados → alerta por e-mail chega uma vez só.
12. Painel: o Bruno corrige um campo `nao_verificado` → a ficha atualiza.
13. Apagar a conta de teste → os dados somem (em até 24 h; a rotina roda a cada 15 min).
14. Nenhum nome ou CPF em lugar nenhum da interface.

Itens que dependem de tela sem mockup aprovado (D31) só passam depois da aprovação: ver o arquivo de verificação.

## 9. Reverter

```bash
gh workflow run reverter.yml --ref main                      # os dois Workers para a versão anterior
gh workflow run reverter.yml --ref main -f alvo=web          # só a web (ou alvo=motor)
gh workflow run reverter.yml --ref main -f alvo=motor -f versao=<id>   # versão exata (wrangler deployments list --name leiloes-motor)
```

Volta o código, nunca o banco (migrations são expand/contract; para dados, D1 Time Travel:
`wrangler d1 time-travel restore leiloes --timestamp <ISO>` — decisão do fundador, apaga o que veio depois). O
workflow confere as credenciais da Cloudflare antes de tudo e mostra o `/saude` no fim. No primeiro deploy não há
versão anterior: reverter falha (esperado).
