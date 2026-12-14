# Operação, segurança e LGPD na prática

Base: D18, D20, D28, D29, D35, D44, D47, seção 4.4 do PRD.

## 1. Ambientes (D29)
| Ambiente | Onde | Dados | Integrações |
|---|---|---|---|
| Local | `pnpm dev` + `wrangler dev` (D1/R2/Queues locais) | Fixtures sintéticas + `.dados-locais/` | Simuladores de WhatsMiau e Woovi; MillionSend em modo de teste (sem envio real); Anthropic/OpenRouter reais só com a variável `IA_REAL=1` |
| Produção | `leiloes.marct.co` (web) + Worker do motor | D1 `leiloes`, R2 `leiloes`, filas | Reais |

Não há ambiente dev publicado. O repositório privado `petzada/brunoimoveis` (D47) tem os workflows `ci.yml`,
`deploy.yml` e `reverter.yml` copiados do Garimpo (sem `entrega.yml`).

## 2. Segredos (`.dev.vars` local; GitHub/Wrangler secrets em produção)
`BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MILLIONSEND_API_KEY`, `ANTHROPIC_API_KEY`,
`OPENROUTER_API_KEY` (Jev), `OPENCAGE_API_KEY`, `DATAJUD_API_KEY`, `CHAVE_CIFRA_PERFIL` (AES-GCM dos perfis),
`CHAVE_CIFRA_PII` (mapa de placeholders), `SENTRY_DSN`, `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` (alertas da
equipe; o `TELEGRAM_CHAT_ID` é o chat privado do fundador, decisão de 14/12/2026), `EMAILS_FUNDADORES` (e-mails
que nascem com o papel `fundador`). `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` são opcionais: o beta abre só com o
link mágico (decisão do fundador, 14/12/2026) e o botão do Google só aparece em `/entrar` quando os dois existem.
M1: `WHATSMIAU_API_KEY`, `WOOVI_APP_ID`, `ABACATEPAY_API_KEY`. O script `scripts/credenciais.mjs` (copiado
do Garimpo) lista o que falta.

Variáveis não secretas (em `wrangler.jsonc`): `MAPA_ESTILO_URL` (padrão: estilo do OpenFreeMap, D42),
`URL_BASE` (`https://leiloes.marct.co`), `UFS_ATIVAS` (`SP`).

## 3. Observabilidade
- Sentry nos dois Workers.
- `/saude` com o estado de D1, R2, filas e a última coleta de cada fonte.
- Alertas por Telegram para a equipe, via `alertarEquipe()` de `shared/alertas-equipe` (serial, T0). Quem dispara:
  coletor bloqueado ou queda de volume → frente A; DLQ com mensagens → motor (T0); custo de IA → frente B; erro de
  pagamento → M1; chave do DataJud recusada → enriquecimento (frente D). Lista:
  - coletor bloqueado ou com queda de 30%;
  - DLQ com mensagens;
  - custo de IA do dia acima de US$ 20;
  - DataJud recusou a `DATAJUD_API_KEY` (401/403: o CNJ trocou a chave pública), no máximo uma vez a cada 6 h;
  - erro de pagamento (M1).
- O painel interno mostra as métricas da seção 7.3 do PRD a partir de `rastreio_evento`.

## 4. LGPD na prática
- Mapa de dados: usuários (e-mail, perfil financeiro cifrado), lista de espera (e-mail + aceite), documentos (dados de
  terceiros mascarados; PDFs originais privados).
- Direitos do titular: `/conta` → "apagar minha conta" apaga perfil, favoritos, chats e uploads em até 24 h, e
  também o e-mail no `convite` e na `lista_espera` (decisão do fundador, 14/12/2026; #82 d, #90 a). Pedido
  de terceiro (devedor citado num edital) por e-mail de contato → roteiro de supressão no estilo de
  `supressao-cnpj.md` do Garimpo.
- Retenção:
  - uploads (F8): 90 dias ou até o usuário apagar;
  - PDFs coletados: enquanto o imóvel estiver ativo + 1 ano;
  - fotos: 90 dias depois do fim do leilão;
  - logs técnicos (Workers Logs e Sentry): até 30 dias (a Cloudflare e o Sentry guardam por menos tempo no plano
    usado; nada no código estende);
  - registros de acesso (`registro_acesso`: IP, data e hora de cada entrada, gravados ao criar a sessão): 6 meses
    (Marco Civil da Internet, art. 15; decisão do fundador, 14/12/2026), mesmo depois de a conta ser apagada
    (obrigação legal, LGPD art. 16, I); a manutenção das 03:00 apaga os mais antigos;
  - links mágicos (`verificacao`) e sessões: apagados quando vencem (o registro de acesso fica à parte);
  - objetos do R2 sem nenhum `documento` (sobra de falha no `delete`): apagados com mais de 7 dias (#89 b).
- Rastreio de e-mail (decisão do fundador, 14/12/2026): os modelos não têm imagem, pixel nem script próprios, mas o
  rastreio de abertura e de clique da MillionSend (`open_tracking`/`click_tracking`, do domínio; o `POST /emails`
  não tem campo por e-mail) fica **ligado** no domínio `marct.co`, que é compartilhado com outro produto. A política
  de privacidade declara o rastreio (seção de cookies e fornecedores). A manutenção diária só confere e registra a
  situação no resumo (`conferirRastreioDaMillionSend`, `GET /domains`: `ligado`, `desligado`, `dominio_ausente` ou
  `erro`), sem alertar a equipe e sem mudar a configuração externa (#87, #89).
- Link mágico pelo rastreio de clique (decisão do fundador, 14/12/2026, risco aceito; #96): com o `click_tracking`
  ligado, o link de login passa pelo redirecionador da MillionSend antes de chegar ao `/api/auth`. Nada muda no
  código. Motivos: a MillionSend já recebe o e-mail inteiro (com o link) de qualquer jeito, por ser quem envia; o
  token vale 15 minutos e é de uso único; e o Garimpo usa o mesmo domínio com a mesma configuração.
- O LLM recebe só o texto mascarado (seção 2 de analise.md). A Anthropic e a OpenRouter entram como operadoras na
  política de privacidade.
- Os textos legais (D12) — termos de uso, política de privacidade, aviso de "não é recomendação" e LIA — ficam em
  `docs/legal/` e são publicados em `/termos` e `/privacidade` antes do beta.

## 5. Segurança
- Toda rota `/api/interno/*` checa o papel (D35). Flags e convites em massa só para `fundador`.
- Camada de dados com dono: consulta de dado 👤 sempre filtrada pelo `usuario_id` da sessão, com teste de isolamento
  entre contas (regra do Garimpo).
- Upload: só PDF (verificação do magic number), máximo de 30 MB, até 300 páginas; links só `https`, sem IP privado
  (proteção contra SSRF).
- Rate limit: login, lista de espera, upload e chat.
- Revisão de segurança antes do deploy do M0 (`/security-review`).

## 6. Deploy e reversão
Igual ao Garimpo: deploy só pelo GitHub Actions (`deploy.yml` aplica as migrations, publica os dois Workers, sobe os
segredos e confere `/saude`) e reversão pelo `reverter.yml`. Migrations em expand/contract; nunca reverter o banco.
