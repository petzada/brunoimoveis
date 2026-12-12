# Notificações, match e lista de espera (frente H — `shared/notificacoes/**`, `motor/src/alertas/**`, `shared/email/modelos/**`)

Base: F9, D9, D14, D28, D30. O cliente MillionSend e as regras de proteção do número do WhatsMiau são copiados do
Garimpo (`shared/email`, `shared/whatsapp`) na fundação (T0).

## 1. Recalcular compatibilidade
- Consumidor da fila `compatibilidade`:
  - `{ imovelId }` → recalcula todos os perfis cujas cidades e tipos casam com o imóvel.
  - `{ perfilId }` → recalcula todos os imóveis ativos das cidades do perfil.
- Usa as funções da frente C. Grava em `compatibilidade` só se o resultado ou a nota mudou (evita escrita à toa).
- Guarda a transição de resultado (`nao_cabe → cabe`, etc.) para decidir o alerta.

## 2. Alertas (F9)
| Plano (beta = Investidor) | Gatilho | Canal | Conteúdo |
|---|---|---|---|
| Investidor | Imóvel **novo** ou que **passou a caber** (`cabe`/`apertado`) | E-mail (M0) + WhatsApp (M1) | Até 5 imóveis por mensagem, agrupados em 15 minutos |
| Iniciante | Resumo diário às 08:00 | E-mail + WhatsApp (M1) | Novos que cabem + mudanças de preço ou praça nos favoritos |
| Grátis | Resumo semanal (segunda, 08:00) | E-mail | Até 5 que cabem |
- Mudanças importantes nos **favoritos** (preço caiu, foi para o 2º leilão, leilão em 48 h, encerrado) entram em
  todos os planos.
- Nunca mandar o mesmo imóvel duas vezes pelo mesmo motivo (`chave_idempotencia = usuario:imovel:motivo`).
- O usuário escolhe a frequência e os canais em `/conta` (tabela `preferencia_notificacao`). Descadastro com um
  clique em todo e-mail pela rota `/api/descadastro?token=` (cópia de `descadastro.ts` do Garimpo).

## 3. Modelos de e-mail (react-email, MillionSend)
`login` (link mágico, válido por 15 min), `lista_espera` (confirmação), `convite` (beta, com link de cadastro),
`alerta_imediato`, `resumo_diario`, `resumo_semanal`, `analise_pronta` (F8). Texto em português simples, sem
recomendação de compra e com o aviso legal no rodapé.

## 4. Lista de espera e convites (D30)
- `POST /api/lista-espera`: e-mail minúsculo e validado; dedupe pelo e-mail; grava a versão e a data do aceite LGPD;
  devolve `{ criado, desde }`. Rate limit por IP (5/min). Envia `lista_espera`.
- `convidar(email)` (em `shared/notificacoes/convites.ts`, frente H) cria o `convite` e envia o e-mail `convite`. O
  painel (frente I3) lista os inscritos por data e chama essa função pela sua rota `/api/interno/convites`.
- A trava (o cadastro só termina se o e-mail estiver em `convite` com a flag `trava_convite` ligada) é implementada
  no T0, junto com o Better Auth. Depois do cadastro, `convite.usado_por` é preenchido.

## 5. WhatsApp (M1)
- `Notifier` WhatsMiau com as mitigações da D9: número dedicado, opt-in explícito, "PARAR" para sair, ritmo de
  envio, resumo em vez de mensagem por imóvel e flag `whatsapp_alertas`.
- Iscas A e B (D14) usam o mesmo `Notifier`, com validação do número (ele precisa responder) antes da entrega.

## 6. Critério de pronto
- Testes com provedores simulados (nenhum teste chama MillionSend ou WhatsMiau de verdade).
- Idempotência comprovada por teste: reprocessar a fila não duplica envio.
- Mudança de perfil recalcula a compatibilidade em menos de 60 s para 4 mil imóveis.
