# Verificação do M0 — passagem local com simuladores (fatia 6, Z)

Data: 2026-12-12. **Não é a verificação de produção**: nenhuma chave real, nenhuma IA real, nenhum deploy. Serve para
mostrar o que já funciona de ponta a ponta na máquina e o que falta para o roteiro de [plano-mvp.md](plano-mvp.md)
passar com o Bruno em produção ([deploy-producao.md](deploy-producao.md) §8). Este arquivo não tem dado pessoal: as
contas usadas são de teste (`@exemplo.invalid`) e os imóveis aparecem só pelo id interno.

## Como rodou

- D1 local reaproveitado (3.631 imóveis da Caixa/SP já coletados; nenhuma coleta nova). Backup do `.wrangler/state`
  antes de começar (fora do repositório). Migration 0011 aplicada (`pnpm db:migrate:local`): 74 termos do glossário
  e 8 regras de modalidade.
- Simulador (`pnpm dev:simulador`, porta 8788), motor (`wrangler dev` do `motor/wrangler.jsonc`, porta 8787, com as
  variáveis do `.dev.vars`, todas apontando para o simulador) e web (`pnpm build` + `next start`, porta 3000).
- As filas passam entre os dois processos locais (a web enfileira e o motor consome). As rotinas foram disparadas
  pelo `/cdn-cgi/local/scheduled?time=` do motor no minuto certo de cada uma (05:00, :00/:30, 06:30, 08:00, :15).
- Roteiro dirigido por chamadas HTTP às rotas da web, com sessão real (link mágico pelo simulador de e-mail), na
  mesma ordem do plano. As telas foram conferidas pela suíte e2e (16/16 com o Edge) onde a tela existe.
- **Fatia 7 (2026-12-14):** com as telas dos mockups aprovados, os itens 7–10 e 12 passaram também pela tela:
  `pnpm build && pnpm e2e` com o Edge, 22/22 (o arquivo novo `e2e/telas-fatia7.spec.ts` cobre texto e glossário,
  conta e perfis, Licitação Aberta → upload, Pergunte, favoritos e comparação e o painel).

Legenda: **OK (simulador)** = passou com os simuladores; **BLOQUEADO** = não dá para conferir agora (motivo ao lado);
**FALHOU** = nenhum.

## Os 14 itens

| # | Item | Situação | O que se viu / por quê |
|---|---|---|---|
| 1 | Lista de espera pela landing; repetir o e-mail | OK (simulador) | `POST /api/lista-espera` → 201 `{ criado: true, desde }`; repetido → 200 `{ criado: false, desde }` com a mesma data. Tela: e2e "landing: … a inscrição confirma" e "já inscrito". |
| 2 | Convite pelo painel → e-mail → login por link mágico e Google | OK (simulador) para convite e link mágico; **BLOQUEADO** para o Google | Convite pela rota do painel (papel `fundador`) → e-mail "Sua vaga abriu" no simulador → link mágico → sessão. Google: sem `GOOGLE_CLIENT_ID/SECRET` e o simulador não cobre OAuth; só dá para conferir em produção. Tela do painel (fatia 7): `/interno/convites` com a lista de espera e "Convidar por e-mail". |
| 3 | Onboarding do perfil do Bruno (R$ 50 mil, revender, SP, apartamento) | OK (simulador) | `POST /api/perfis` → 201; o motor recalculou 755 pares (apartamentos da cidade de SP). Tela: e2e "onboarding → feed → ficha". |
| 4 | Feed em Cabe / Apertado / Não cabe, com motivos; mapa com pins | OK (simulador) | Perfil de R$ 50 mil sem financiamento: os 755 em **Não cabe** ("Faltam R$ 88 mil para caber"): é o resultado esperado com esse dinheiro em SP, não erro. Perfil de teste de R$ 300 mil: as três abas com itens e motivo ("Cabe com R$ 178 mil de folga", "Apertado: usa R$ 209 da sua reserva", "Faltam R$ 60 mil"). Mapa devolve pins com lat/lng. Tela: e2e do feed e do mapa. |
| 5 | Ficha de um SFI: citação e página, custos com origem, lucro líquido, lance máximo, riscos, mercado do distrito + arrematações, processos | OK (simulador), com ressalvas | Análise em lote (Batch API simulada) de um SFI da cidade de SP, disparada pelo reprocessamento do painel: 10 campos, todos com citação e página; 6–7 `nao_verificado`; riscos alto/médio; custos com origem `edital`, `csv`, `regra`, `premissa`; lucro líquido e "lance máximo" (com motivo quando nem o mínimo dá margem); mercado `itbi_distrito` com vendas e arrematações do distrito. Ressalvas: (a) os valores lidos são os do roteiro sintético do simulador, não do edital real (a IA real só com chave); (b) as matrículas coletadas são escaneadas e ficam "sem texto" local (transcrição/Workers AI não rodam sem chave); (c) "processos": 0, porque o edital simulado não cita processo (o caminho do DataJud está coberto pelos testes do enriquecimento). |
| 6 | Ajustar a reforma → números recalculam e o ajuste fica marcado | OK (simulador) | `PUT …/ajustes { nivelReforma: 'pesada' }` → custo total sobe (R$ 267 mil → R$ 300 mil), `ajustes` gravado e um item com origem `usuario`. Tela: e2e "ajuste de reforma". |
| 7 | Ficha de uma Licitação Aberta: regras da modalidade + CTA para subir o edital | OK (simulador) | Ficha `sem_analise` traz a regra "Regras gerais · Licitação aberta" vinda do D1 (migration 0011) e o botão "Subir o edital" leva a `/analisar` (fatia 7). Tela: e2e "Licitação Aberta: regras da modalidade e CTA…". |
| 8 | Chat: 5 perguntas com citação; uma sem resposta → "o edital não informa" | OK (simulador) | API: 5 perguntas → stream `texto/citacao/fim`, todas com citação; a pergunta sem resposta volta com `citacoes: []` (#78 g). Tela (fatia 7): aba Pergunte da ficha e do edital enviado; o e2e "Pergunte: resposta com citação…" pergunta com o simulador da Anthropic (e o Jev no do OpenRouter), abre a citação ("Abrir página") e mostra o balão "o edital não informa". |
| 9 | Upload do PDF de um edital → ficha em menos de 3 minutos | OK (simulador) | API: PDF sintético → `202 { analiseId }` → `concluida` em menos de 5 s (o tempo real depende da IA); e-mail "A análise do seu edital está pronta" chegou. Tela (fatia 7): `/analisar` com a declaração, "Analisando o edital", a ficha do edital enviado e "Apagar agora" (e2e, com a conclusão gravada no D1 como a fila `analise` faria; conferido também no navegador com o `pnpm dev`). |
| 10 | Favoritar 3 e comparar | OK (simulador) | 3 × `POST /api/favoritos` → `adicionado`; `/favoritos` lista os 3, a seleção mostra "Comparar 3 imóveis" e `/comparar` abre a tabela (e2e "favoritos e comparação de 3 imóveis"). |
| 11 | Alterar o preço → alerta por e-mail chega uma vez só | OK (simulador) | Queda de 10% no preço de um favorito (evento `preco`, como a coleta grava). Rotina das 08:00 → 1 e-mail "Seu resumo de 13/12: 1 imóvel" com "O preço caiu de R$ 39 mil para R$ 35 mil", sem rastreio. Rodar de novo as 08:00 e as 08:15 não mandou outro. Depois o preço voltou ao original no D1 local. |
| 12 | Painel: corrigir um campo `nao_verificado` → a ficha atualiza | OK (simulador) | API: `POST …/correcao` → `corrigida: true`, recálculo enfileirado. Tela (fatia 7): `/interno/revisoes/[id]` com o trecho mascarado e a página do documento → escolher o valor → "Salvar e ir para a próxima" → a ficha mostra o valor novo com "Conferido por especialista" (e2e "painel: corrigir um campo…", que também abre as outras telas do painel). |
| 13 | Apagar a conta de teste → os dados somem | OK (simulador) | `DELETE /api/conta { confirmacao: 'APAGAR' }` → `apagarEm` em 24 h e sessão derrubada. Com o prazo vencido, a rotina de 15 min apagou usuário, 2 perfis, 1.564 pares de compatibilidade, 3 favoritos, a análise do upload, 14 mensagens do chat e 2 objetos do R2. Na passagem de 12/12 ficava a linha de `convite` com o e-mail; desde a fatia 7 ela sai junto, com a de `lista_espera` (pedido #92, teste em `shared/db/manutencao.test.ts`). |
| 14 | Nenhum nome ou CPF na interface | OK (simulador) | Fichas, feed, chat e as páginas de texto dos documentos: nenhum CPF formatado; o edital mostra `[CPF oculto]` (12 ocorrências). Números de 11 dígitos encontrados eram o código do imóvel na URL da Caixa e casas decimais. Telas: e2e. |

## Observações técnicas (não bloqueiam)

- **Primeiro `/saude` depois do `next start`:** loga uma vez "getCloudflareContext … initOpenNextCloudflareForDev"
  enquanto o `next.config.ts` ainda liga o D1 local; a próxima chamada responde. Só acontece em `next start` local
  e já está anotado no `playwright.config.ts`.
- **D1 local com perfis de chaves diferentes:** um perfil antigo do D1 local foi cifrado com a chave fictícia do e2e
  (`playwright.config.ts`); o motor de dev, com a chave do `.dev.vars`, registra "Decryption failed" ao recalcular
  esse perfil (os outros pares gravam). É só o estado local compartilhado entre `pnpm e2e` e `pnpm dev`. Em produção
  há uma chave só, e ela nunca pode mudar ([deploy-producao.md](deploy-producao.md) §5).
- **Simulador da Anthropic e edital sozinho:** o roteiro de extração guardado no simulador cita o documento 1
  (matrícula). Imóvel só com edital volta `errored` no lote. Para este roteiro, as citações foram apontadas para o
  documento 0, e o roteiro original foi restaurado no fim. Em produção não existe roteiro.
- **"Cabe" com margem negativa:** no SFI analisado o resultado foi `cabe` (o dinheiro cabe) com o motivo "Margem
  estimada negativa (−41,9%)" e "Nem o lance mínimo atinge sua margem". É a regra atual da frente C (a margem entra
  como motivo e na nota, não muda a faixa); ver "Para decidir".

## Para decidir (fundador)

1. ~~Item 13: a linha de `convite` fica depois de apagar a conta.~~ Decidido em 14/12: apaga junto (pedido #92).
2. **Faixa "Cabe" com margem negativa** para quem quer revender (pedido #90).
3. ~~Telas que esperam mockup (D31).~~ Mockups aprovados em 14/12 e telas codificadas na fatia 7 (itens 7–10 e 12 pela
   tela; veja acima).
4. **Google OAuth:** criar o cliente (deploy-producao.md §4) para o item 2 passar inteiro.
