# Passo a passo do fundador — o que falta para concluir o M0

Estado em 14/12/2026: as fatias 0–6 estão na `main` (PRs #1–#7), CI verde, 1.306 testes, e2e 16/16. Não há issue nem
PR aberto no GitHub. O que falta é **só manual**: decisões, aprovações de design, contas, chaves e o deploy. Este
arquivo é a ordem; os detalhes técnicos de cada comando estão em [deploy-producao.md](deploy-producao.md).

Legenda: 🔴 bloqueia o beta · 🟡 bloqueia um item do roteiro do M0 · ⚪ pode ficar para depois.

---

## Etapa A — Decisões e aprovações (sem custo, faça primeiro)

Destravam o código que ainda falta (telas) e evitam refazer o deploy. Responda no chat da sessão do orquestrador;
ele aplica numa fatia 7.

1. 🔴 **Aprovar os mockups** (D31; nenhuma tela é codificada sem isso). Abra no navegador:
   - [fatia5-conta-perfis-glossario-painel.html](telas/fatia5-conta-perfis-glossario-painel.html) — **primeiro os
     grupos "Páginas de texto" e "Glossário"**: sem eles `/termos` e `/privacidade` não existem e o beta não pode
     abrir (LGPD, pedido #83). Depois conta, perfis e painel.
   - [fatia2-ficha-riscos-documentos.html](telas/fatia2-ficha-riscos-documentos.html) e
     [fatia2-painel-revisao.html](telas/fatia2-painel-revisao.html) (item 12 do M0; #66, #67c).
   - [fatia3-mapa.html](telas/fatia3-mapa.html) (blocos de mercado e processos na ficha; estados do mapa; #72c).
   - [fatia4-pergunte-upload-comparar.html](telas/fatia4-pergunte-upload-comparar.html) (itens 7–10 do M0; #79).
   - Página de descadastro (exceção já no ar, segue o mockup da fatia 5; #88).
   - As 8 perguntas de [DESIGN.md › Perguntas em aberto](../DESIGN.md) e a rodada de ícones/ilustrações 3D.
2. 🔴 **Textos legais** ([docs/legal/documentos.json](legal/documentos.json), rascunho da frente G):
   - Preencher os `[PREENCHER: …]`: razão social, CNPJ, endereço, e-mail de contato e prazo de resposta, nome e
     e-mail do encarregado (DPO), instrumento de transferência internacional por fornecedor.
   - Com o advogado: Marco Civil art. 15 (guardar IP/data/hora por 6 meses) × logs de 30 dias de
     [operacao.md](specs/operacao.md); e-mail do convite e da lista de espera depois de apagar a conta (#82d, #90a).
   - Revisão jurídica final dos quatro documentos (termos, privacidade, aviso, LIA).
3. 🟡 **Decisões de produto com o Bruno** (regras e números que aparecem para o usuário):
   - `fator_area_privativa` (#76a): com 1,0, apartamento pelo ITBI sai a 54% da avaliação da Caixa e a margem de
     revenda fica pessimista demais. Também #76 b, c, e e #77 (recuo para o município, pins aproximados).
   - Premissas pesadas (#45: perfil de R$ 50 mil dá 0 "Cabe" em ~750 apartamentos) e faixas válidas (#89a).
   - "Cabe" com margem negativa para quem revende (#90).
   - Dúvidas de regra (#28, 12 itens; `docs/conteudo/pendencias-bruno.json`), região/centroide (#27), tipos do
     CSV (#46), questões da revisão (#48).
   - Comparar 20 imóveis com o Bruno (mercado.md §5).
4. 🟡 **Decisões de IA e privacidade:**
   - #52: a transcrição de páginas escaneadas manda a imagem sem máscara ao LLM (flag `transcricao_llm` desligada).
     Manter desligada no beta (matrículas escaneadas ficam sem leitura) ou aceitar o risco.
   - #53 (revisão só do catálogo), #57 (prompts em `.ts` × `.md`), #59 (sem `temperature` em analise.md),
     #69 (análise dupla de SFI, correção na análise antiga, virada de ano, rate limit entre filas).
   - #78 (a–h): tamanho da pergunta, PDF repetido, cota de upload, **fila própria para o upload (e)**, comparação
     sem os ajustes do usuário, "o edital não informa".
   - #62, #63, #64b (coleta: IDs de 8 dígitos, matrícula 404, documento `regras_modalidade`).
5. ⚪ **Demais pendências e confirmações:**
   - #21b, #23, #34, #35, #37, #40, #41, #79 (a–f), #80(2), #82 (a–k), #84 (b, c), #85, #86, #87 (5, 6).
   - Segurança ([seguranca-revisao-m0.md](seguranca-revisao-m0.md)): P1 CSP com `unsafe-inline`; P2 cookie
     `__Secure-` × `__Host-` (manter `marct.co` só com apps da equipe?).
   - Confirmar as edições que as integrações fizeram nas suas specs (`contratos.md`, `operacao.md`; falta
     `EMAILS_FUNDADORES` em operacao.md §2).
   - Licenças já conferidas (sem GPL/AGPL em produção): nada a fazer.

A lista completa, com o texto de cada pedido, está em [pedidos-seriais.md](pedidos-seriais.md).

---

## Etapa B — Contas e planos (custo)

6. 🔴 **Cloudflare Workers Paid** (US$ 5/mês + uso; exigido pelo `limits.cpu_ms` do motor):
   [Workers › Plans](https://dash.cloudflare.com/?to=/:account/workers/plans) ·
   [preços](https://developers.cloudflare.com/workers/platform/pricing/) ·
   [limites](https://developers.cloudflare.com/workers/platform/limits/).
7. 🔴 **Ativar o R2** na conta (pede um meio de pagamento, tem cota grátis):
   [R2 no painel](https://dash.cloudflare.com/?to=/:account/r2/overview) ·
   [primeiros passos](https://developers.cloudflare.com/r2/get-started/).
8. 🔴 **GitHub Pro** (ou decidir usar segredos do repositório): environment com segredos em repositório privado só
   funciona em plano pago. [Planos](https://github.com/pricing) ·
   [cobrança da sua conta](https://github.com/settings/billing) ·
   [environments (doc)](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
   Sem o Pro, a alternativa é cadastrar os segredos no nível do repositório (perde-se a regra "só a `main` usa os
   segredos"); nesse caso peça ao orquestrador para ajustar o `deploy.yml`.
9. 🔴 **Anthropic** com crédito e limite de gasto: [chaves](https://console.anthropic.com/settings/keys) ·
   [limites](https://console.anthropic.com/settings/limits) · [cobrança](https://console.anthropic.com/settings/billing).
   O app também alerta acima de US$ 20/dia.

## Etapa C — Chaves dos provedores

Guarde cada valor no seu cofre de senhas; eles só entram no GitHub na Etapa E. Nunca cole chave no chat.

10. 🔴 **MillionSend** ([site](https://millionsend.com) · [documentação](https://docs.millionsend.com)):
    verificar o domínio `marct.co` (registros DNS que o painel pede; adicione-os na
    [zona DNS da Cloudflare](https://dash.cloudflare.com/?to=/:account/:zone/dns)), o remetente `leiloes@marct.co`,
    **desligar o rastreio de abertura e clique** do domínio e criar a chave (envio + leitura de domínios) →
    `MILLIONSEND_API_KEY`.
11. 🔴 **Telegram** (alertas da equipe): criar o bot no [@BotFather](https://t.me/BotFather) → `TELEGRAM_BOT_TOKEN`;
    criar o grupo da equipe, adicionar o bot, mandar uma mensagem e abrir
    `https://api.telegram.org/bot<TOKEN>/getUpdates` para ler o `chat.id` → `TELEGRAM_CHAT_ID`
    ([tutorial oficial](https://core.telegram.org/bots/tutorial)).
12. 🔴 **DataJud (CNJ)**: copiar a chave pública vigente da
    [wiki do DataJud › Acesso](https://datajud-wiki.cnj.jus.br/api-publica/acesso) → `DATAJUD_API_KEY`
    ([página oficial da API](https://www.cnj.jus.br/sistemas/datajud/api-publica/)). O CNJ troca a chave sem aviso;
    o app alerta `datajud_chave` no Telegram quando ela for recusada.
13. 🟡 **Google OAuth** (item 2 do M0; sem ele só o link mágico funciona):
    [tela de consentimento](https://console.cloud.google.com/auth/overview) (externo, nome do produto, e-mail de
    suporte, domínio `marct.co`) e [credenciais › Criar ID do cliente OAuth › Aplicativo da Web](https://console.cloud.google.com/apis/credentials):
    origem `https://leiloes.marct.co`, redirecionamento `https://leiloes.marct.co/api/auth/callback/google` →
    `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` ([guia do Better Auth](https://www.better-auth.com/docs/authentication/google)).
14. ⚪ **Opcionais:** [Sentry](https://sentry.io/signup/) (projeto JavaScript → `SENTRY_DSN`) ·
    [OpenCage](https://opencagedata.com/users/sign_up) (plano grátis → `OPENCAGE_API_KEY`) ·
    [OpenRouter](https://openrouter.ai/settings/keys) (só para o verificador Jev → `OPENROUTER_API_KEY`).
15. 🔴 **Gerar os segredos internos** no seu computador (PowerShell com Git Bash ou WSL; `openssl` vem com o Git):
    `openssl rand -hex 32` → `BETTER_AUTH_SECRET`; `openssl rand -base64 32` duas vezes → `CHAVE_CIFRA_PERFIL` e
    `CHAVE_CIFRA_PII`. **As duas chaves de cifra nunca podem mudar depois do primeiro deploy.**
    `EMAILS_FUNDADORES` = seu e-mail e o do Bruno, separados por vírgula.

## Etapa D — Cloudflare (recursos e token)

16. 🔴 **Token de API** para o GitHub publicar: [Perfil › API Tokens › Create Token](https://dash.cloudflare.com/profile/api-tokens)
    com o modelo "Edit Cloudflare Workers" + D1 Edit + Queues Edit, restrito à sua conta e à zona `marct.co`
    ([como criar](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)) →
    `CLOUDFLARE_API_TOKEN`. O ID da conta → `CLOUDFLARE_ACCOUNT_ID`
    ([onde achar](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)).
17. 🔴 **Criar D1, R2 e filas** com o wrangler já logado na sua máquina (comandos em
    [deploy-producao.md §2](deploy-producao.md#2-recursos-na-cloudflare-uma-vez);
    [D1](https://developers.cloudflare.com/d1/get-started/)). Anote o `database_id`.
18. 🔴 **Pôr o `database_id`** nos dois `wrangler.jsonc` — mande o id ao orquestrador: ele abre o PR (o deploy para
    enquanto o id fictício estiver lá).
19. ⚪ **Domínio:** nada a fazer à mão. O primeiro deploy cria `leiloes.marct.co` como
    [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Não crie
    registro DNS com esse nome antes.

## Etapa E — GitHub

20. 🔴 Criar o environment `producao` restrito à `main` e cadastrar os segredos (comandos em
    [deploy-producao.md §5](deploy-producao.md#5-environment-producao-e-segredos-no-github); cada
    `gh secret set NOME --env producao --repo petzada/brunoimoveis` pede o valor sem mostrar). Obrigatórios:
    `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BETTER_AUTH_SECRET`, `CHAVE_CIFRA_PERFIL`, `CHAVE_CIFRA_PII`,
    `MILLIONSEND_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ANTHROPIC_API_KEY`, `DATAJUD_API_KEY`,
    `EMAILS_FUNDADORES`. Opcionais: Google, Sentry, OpenCage, OpenRouter. Página do repositório:
    [Settings › Environments](https://github.com/petzada/brunoimoveis/settings/environments).

## Etapa F — Antes do deploy (o orquestrador faz, com as chaves no lugar)

21. 🟡 **Fatia 7 — telas aprovadas:** codificar as telas dos mockups aprovados na Etapa A (páginas legais,
    glossário, chat, upload, favoritos, comparar, conta, painel, blocos de mercado e processos), com os textos
    legais finais. É a única parte de código que falta para o roteiro do M0 passar inteiro.
22. 🟡 **Evals com IA real** (`IA_REAL=1 pnpm evals`, com a sua `ANTHROPIC_API_KEY` no `.dev.vars` local) e o gold
    set anotado com o Bruno (B8) → decidir a flag `jev_verificador` (D39). Custa alguns dólares de API.
23. ⚪ Workflow mensal de mercado `mercado.yml` (ITBI + FipeZAP; #76e) ou autorizar a carga pela sua máquina.

## Etapa G — Deploy e carga

24. 🔴 Com a `main` verde: `gh workflow run deploy.yml --ref main` e acompanhar
    ([Actions](https://github.com/petzada/brunoimoveis/actions/workflows/deploy.yml)). Conferir
    `https://leiloes.marct.co/saude` (`ok: true`).
25. 🔴 **Carga de SP** ([deploy-producao.md §7](deploy-producao.md#7-carga-inicial-de-são-paulo)): esperar a coleta
    das 05:00, rodar a geocodificação offline (`--remoto`) e a carga de mercado na sua máquina, acompanhar custos
    em `/interno`.
26. 🔴 **Roteiro do M0 com o Bruno** (14 itens, [deploy-producao.md §8](deploy-producao.md#8-roteiro-de-verificação-do-m0-com-o-bruno)).
    Tudo passando = M0 concluído; aí abrir o beta fechado (convites pelo painel).

Reverter, se preciso: [deploy-producao.md §9](deploy-producao.md#9-reverter).
