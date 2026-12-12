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
equipe). M1: `WHATSMIAU_API_KEY`, `WOOVI_APP_ID`, `ABACATEPAY_API_KEY`. O script `scripts/credenciais.mjs` (copiado
do Garimpo) lista o que falta.

Variáveis não secretas (em `wrangler.jsonc`): `MAPA_ESTILO_URL` (padrão: estilo do OpenFreeMap, D42),
`URL_BASE` (`https://leiloes.marct.co`), `UFS_ATIVAS` (`SP`).

## 3. Observabilidade
- Sentry nos dois Workers.
- `/saude` com o estado de D1, R2, filas e a última coleta de cada fonte.
- Alertas por Telegram para a equipe, via `alertarEquipe()` de `shared/alertas-equipe` (serial, T0). Quem dispara:
  coletor bloqueado ou queda de volume → frente A; DLQ com mensagens → motor (T0); custo de IA → frente B; erro de
  pagamento → M1; rastreio de e-mail ligado → manutenção (frente H); chave do DataJud recusada → enriquecimento (frente D). Lista:
  - coletor bloqueado ou com queda de 30%;
  - DLQ com mensagens;
  - custo de IA do dia acima de US$ 20;
  - rastreio de abertura ou clique ligado no domínio da MillionSend (ou domínio fora da conta);
  - DataJud recusou a `DATAJUD_API_KEY` (401/403: o CNJ trocou a chave pública), no máximo uma vez a cada 6 h;
  - erro de pagamento (M1).
- O painel interno mostra as métricas da seção 7.3 do PRD a partir de `rastreio_evento`.

## 4. LGPD na prática
- Mapa de dados: usuários (e-mail, perfil financeiro cifrado), lista de espera (e-mail + aceite), documentos (dados de
  terceiros mascarados; PDFs originais privados).
- Direitos do titular: `/conta` → "apagar minha conta" apaga perfil, favoritos, chats e uploads em até 24 h. Pedido
  de terceiro (devedor citado num edital) por e-mail de contato → roteiro de supressão no estilo de
  `supressao-cnpj.md` do Garimpo.
- Retenção:
  - uploads (F8): 90 dias ou até o usuário apagar;
  - PDFs coletados: enquanto o imóvel estiver ativo + 1 ano;
  - fotos: 90 dias depois do fim do leilão;
  - logs: 30 dias;
  - links mágicos (`verificacao`): apagados quando vencem; sessões (com IP): 6 meses depois de vencer (mínimo
    do Marco Civil, art. 15; prazo a confirmar com o advogado, #86 b);
  - objetos do R2 sem nenhum `documento` (sobra de falha no `delete`): apagados com mais de 7 dias (#89 b).
- E-mail sem rastreador: os modelos não têm imagem, pixel nem script, e o rastreio de abertura e de clique da
  MillionSend (`open_tracking`/`click_tracking`, do domínio; o `POST /emails` não tem campo por e-mail) fica
  desligado (a equipe desliga no painel da MillionSend). A manutenção diária só confere, sem mudar a configuração
  externa (`conferirRastreioDaMillionSend`, `GET /domains`): ligado ou domínio ausente → `alertarEquipe`
  (`rastreio_email`); chave sem acesso de leitura a domínios → o resumo da manutenção mostra `rastreio: erro` (#87, #89).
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
