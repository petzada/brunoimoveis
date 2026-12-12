# Plano de implementação do MVP

O MVP é composto por **M0 (beta fechado) + M1 (abertura pública)**, sem datas (D24): cada marco termina quando
cumpre seus critérios de pronto. A execução é conduzida por um orquestrador com subagentes em paralelo (D46, D47), seguindo as regras do
[AGENTS.md](../AGENTS.md). As specs ficam em [docs/specs/](specs/) e as decisões no [PRD](../PRD.md).

## Ordem de execução: fatias verticais (D46)
Cada fatia entrega algo **testável de ponta a ponta** e vira **um PR**. Dentro de uma fatia, as tarefas rodam em
paralelo (um subagente por frente, cada um só nos caminhos da sua frente — tabela de donos no
[AGENTS.md](../AGENTS.md)). O protocolo do orquestrador está em [orquestracao.md](orquestracao.md).

| Fatia | Entrega testável | Tarefas (catálogo abaixo) | Paralelismo |
|---|---|---|---|
| **0 — Fundação** | Repo sobe local, login por link mágico com simulador, stubs no lugar | T0 inteiro | 1 subagente (serial) |
| **1 — Feed sem IA** ⏸️ | Coleta real do CSV da Caixa SP → perfil → feed Cabe/Apertado/Não cabe → ficha com custos e lance máximo (valor de mercado = avaliação, com aviso) | A1, A4; C1–C5 (+ casos C6 provisórios); H1, H4; I1 (landing, lista de espera, `/entrar`); I2 (onboarding, feed em lista, ficha abas Resumo e Custos, ajustes, perfis) | A · C · H · I1 · I2 |
| **2 — Documentos e IA** | Matrícula + editais SFI analisados com citação clicável; riscos e resumo na ficha; fila de revisão | A2, A3; B1–B5, B8 (gold set com fixtures; o Bruno anota depois); G1, G2; I2 (abas Riscos e Documentos, selos de status); I3 (revisões de campos, fila e lotes) | A · B · G · I2 · I3 |
| **3 — Mercado e mapa** | Valor de mercado por distrito + arrematações; processos do DataJud; mapa com pins | A5 (geocodebr local); D.1, D.2, D.3; I2 (mapa, blocos de mercado e processos) | A · D · I2 |
| **4 — Pergunte, upload e comparação** | Chat com citações; upload de edital judicial; favoritos e comparação | B6, B7; I2 (aba Pergunte, `/analisar`, `/analises/[id]`, favoritos, comparação) | B · I2 |
| **5 — Alertas, conta e painel** | Alertas e resumos por e-mail, preferências, descadastro, apagar conta, painel completo, textos legais | H2, H3, H5; G3, G4; I1 (`/glossario`, `/robo`, `/termos`, `/privacidade`); I2 (conta); I3 (premissas, regras, glossário, convites, flags, custos, métricas) | G · H · I1 · I2 · I3 |
| **6 — Integração e beta** ⏸️ | Tudo ligado com IA real, evals, revisão de segurança, deploy em `leiloes.marct.co` | Z (abaixo) | serial |

⏸️ = o orquestrador **para** e chama o fundador:
- **Fim da fatia 1:** teste manual do feed.
- **Antes do deploy da fatia 6:** chaves de produção, premissas validadas pelo Bruno e gold set anotado.

Pré-requisitos do fundador **antes de soltar o orquestrador**:
- `DESIGN.md` e mockups aprovados (D31, feitos com o fundador antes da fatia 0);
- repositório privado `petzada/brunoimoveis` criado (D47).

Chaves de API reais só são necessárias a partir da fatia 6. Até lá, tudo roda com simuladores e fixtures, e
`IA_REAL=1` é opcional, para evals locais.

---

## Fatia 0 — T0 Fundação (um subagente, serial; dono de todos os arquivos compartilhados)
**Objetivo:** deixar o repo pronto para as frentes trabalharem em paralelo sem tocar no mesmo arquivo.
1. Estrutura de pastas de [contratos.md §1](specs/contratos.md); `.nvmrc`, pnpm, TypeScript, ESLint,
   Prettier e Vitest iguais aos do Garimpo.
2. Copiar do Garimpo (D20), adaptando os nomes:
   - `shared/email` (MillionSend), `shared/whatsapp`, `shared/pagamento`, `shared/assinatura`, `shared/cotas`,
     `shared/rastreio`, `shared/sentry`, `shared/custo`;
   - `simulador/`;
   - `scripts/credenciais.mjs`;
   - workflows `ci.yml` (roda em todo PR), `deploy.yml` e `reverter.yml` (só por `workflow_dispatch` até a fatia 6).
3. `wrangler.jsonc` da web e do motor: D1 `leiloes`, R2 `leiloes`, as filas de [contratos.md §5](specs/contratos.md)
   com DLQ, os crons e os bindings.
4. `shared/contratos/**`: todos os tipos, Zod schemas e interfaces de contratos.md §2–3, transcritos literalmente.
5. `shared/db/**`: schema Drizzle de **todas** as tabelas (§4), migration `0001`, camada de dados com dono, teste de
   isolamento entre contas e seeds (`premissa` com os valores de [premissas.md](premissas.md), `flag` com as flags
   iniciais desligadas, exceto `trava_convite`, `beta_fechado` e `coletor_caixa`).
6. Better Auth: Google + link mágico via MillionSend, papéis (D35) e trava de convite (D30). Rotas `/api/auth/*`. O e-mail
   do link mágico usa um modelo provisório em texto; a frente H o troca pelo modelo `login` definitivo.
7. `shared/flags` (ler e gravar flags) e `shared/rastreio` (eventos de contratos §6).
8. Motor: `index.ts` + `registro.ts` com **stubs** registrados para cada job/fila (`motor/src/{coleta,analise,
   alertas,mercado,enriquecimento,manutencao}/index.ts`, que exportam funções vazias), incluindo DLQ e o alerta de
   DLQ. Stubs entregues às frentes, com as assinaturas de contratos.md:
   - `shared/analise/texto.ts` (`extrairTexto`) → B;
   - `shared/regras/index.ts` (`calcularFinanceiro`, `avaliarCompatibilidade`, `lanceMaximo` +
     `avaliarCompatibilidadeFalsa` para testes) → C;
   - `shared/notificacoes/convites.ts` (`convidar`) → H.
   Cada frente só preenche os seus stubs.
   Módulos seriais completos: `shared/alertas-equipe` (Telegram: `alertarEquipe(tipo, dados)`), `shared/conta`
   (`apagarConta`, que marca para exclusão; a remoção roda na manutenção da frente H) e `/saude` (D1, R2, filas,
   última coleta por fonte a partir da tabela `fonte`).
9. Web: layout raiz, grupos de rotas `(site)`, `(app)` e `interno`, páginas placeholder, guarda de sessão e papel,
   `/saude`. Teste do build do Serwist + OpenNext (registrar o resultado no PR; se não funcionar, abrir questão).
10. Infra de testes: `pnpm test` (sintético, roda no CI), `pnpm test:local` (usa `.dados-locais/`), Playwright e
    evalite (`pnpm evals`).
11. Instalar as dependências aprovadas (D45) **de uma vez**, para que nenhuma frente precise mexer no `package.json`.

**Pronto quando:** `pnpm typecheck`, `lint`, `test`, `build` e `build:motor` passam; `wrangler dev` sobe web + motor
com o D1 migrado; o login por link mágico funciona localmente com o simulador; todos os stubs existem.

---

## Catálogo de tarefas por frente
As fatias acima dizem **quando** cada tarefa roda. Cada subagente só altera os **caminhos da frente** e lê o resto. Se precisar mudar algo
compartilhado (contrato, coluna, dependência, rota no motor), para e registra o pedido em `docs/pedidos-seriais.md`.

| Frente | Caminhos de que é dona | Spec | Tarefas | Pronto quando |
|---|---|---|---|---|
| **A — Coleta** | `shared/coleta/**`, `motor/src/coleta/**`, `ferramentas/geocodificacao/**`, `fixtures/coleta/**` | [coleta.md](specs/coleta.md) | A1 CSV da Caixa + normalização; A2 matrícula + fila `documentos` + enfileirar `analise` por imóvel; A3 indexador de editais SFI; A4 dedup, eventos, encerramento, queda de volume e `alertarEquipe` em bloqueio; A5 geocodificação (geocodebr + distrito + fila `geocodificar`) | coleta.md §8 (o item "≥ 98% dos SFI com edital" é medido depois que B1 entrega `extrairTexto`) |
| **B — Análise IA** | `shared/analise/**`, `motor/src/analise/**`, `evals/**`, `src/app/api/uploads/**`, `src/app/api/analises/**`, `src/app/api/imoveis/[id]/chat/**`, `fixtures/analise/**` | [analise.md](specs/analise.md) | B1 texto + transcrição + PII; B2 extração com Citations + parser + Zod + valor no trecho; B3 verificador Jev + limiar; B4 riscos e resumo; B5 Batch API e lotes; B6 chat F14 (API); B7 F8 upload (API); B8 gold set (com o Bruno) + suites evalite | analise.md §9 (metas) |
| **C — Regras** | `shared/regras/**` | [regras.md](specs/regras.md) | C1 custo de aquisição e posse; C2 financiamento SAC e dinheiro necessário; C3 retorno (revender, alugar, morar); C4 lance máximo; C5 compatibilidade e nota; C6 25+ casos com o Bruno | regras.md §10 |
| **D — Mercado** | `ferramentas/itbi/**`, `ferramentas/enriquecimento/**`, `shared/mercado/**`, `shared/enriquecimento/**`, `motor/src/enriquecimento/**`, `motor/src/mercado/**` | [mercado.md](specs/mercado.md) | D.1 ITBI-SP (mercado + arrematação) por distrito, já em área privativa; D.2 FipeZAP aluguel; D.3 DataJud; D.4 alagamento (M1); D.5 score de localização (M1); exporta `dadosMercado(imovel) → DadosMercado` | mercado.md §5 (a cobertura de 90% é medida depois de A5, que grava o distrito) |
| **E — Design** | `DESIGN.md`, `docs/telas/**` | [interface.md](specs/interface.md) | E1 `DESIGN.md` (craft-setup); E2 mockups de todas as telas do M0 com os estados da §2, em 375 px e desktop. **Feito com o fundador antes da fatia 0** | Mockups aprovados |
| **G — Conteúdo** | `shared/glossario/**`, `docs/legal/**`, `docs/conteudo/**` | PRD 4.5, D12, D36 | G1 glossário (~60 termos: rascunho com IA + revisão do Bruno) em `shared/glossario/seed.json`; G2 textos de `regra_modalidade` em `docs/conteudo/regras-modalidade.json`; G3 termos de uso, privacidade, aviso e LIA (D12); G4 textos da landing, dos e-mails e da página `/robo` | Bruno revisou G1/G2; textos legais prontos para publicar. Os seeds são carregados no D1 pela tarefa Z; a partir daí o **banco** (editável no painel) é a fonte da verdade |
| **H — Notificações e manutenção** | `shared/notificacoes/**`, `motor/src/alertas/**`, `motor/src/manutencao/**`, `shared/email/modelos/**`, `src/app/api/{lista-espera,descadastro}/**` | [notificacoes.md](specs/notificacoes.md) | H1 job de compatibilidade (usa C pelas assinaturas; enquanto C não termina, usa `avaliarCompatibilidadeFalsa`); H2 alertas, resumos, preferências e descadastro; H3 modelos react-email (incluindo `login` definitivo e `analise_pronta`); H4 API da lista de espera + função `convidar()` (a rota do painel é da I3); H5 manutenção diária (retenção de fotos, uploads e PDFs; exclusão de contas marcadas) | notificacoes.md §6 |

**Dependências entre frentes:** só por contrato, nunca por código ainda não pronto. Ordem recomendada quando
houver espera: B1 (`extrairTexto`) cedo, porque A3 depende dele para fechar; A5 (distrito) antes de medir a
cobertura de D.1; C antes de H fechar H1 com dados reais. H1 chama
`avaliarCompatibilidade` (frente C) pela assinatura de contratos.md; até C entregar, usa a implementação stub do T0.
O mesmo vale para B consumindo documentos criados por A: os testes de B usam fixtures.

### Frentes de interface (seguem os mockups aprovados)
| Frente | Caminhos | Tarefas |
|---|---|---|
| **I1 — Site e acesso** | `src/app/(site)/**`, `src/componentes/site/**` | Landing + formulário da lista de espera (usa a API de H4), `/entrar` (estados de convite), `/glossario`, `/robo`, `/termos`, `/privacidade` (textos da frente G) |
| **I2 — App do usuário** | `src/app/(app)/**`, `src/componentes/app/**`, `src/app/api/{perfis,feed,mapa,imoveis,favoritos,comparacao,glossario,conta}/**` (exceto `imoveis/[id]/chat`) | Onboarding, feed + mapa, ficha (todas as abas; o chat consome a API de B6), upload e ficha de upload (consome B7 e `/api/analises/:id/chat`), favoritos, comparação, perfis, conta (preferências de alerta e apagar conta) |
| **I3 — Painel interno** | `src/app/interno/**`, `src/componentes/interno/**`, `src/app/api/interno/**` | Saúde, fila e lotes, revisões de campos, premissas, regras de modalidade, glossário, convites (chama `convidar()` da H) e lista de espera, custos, flags, métricas, reprocessar análises |

**Pronto quando:** interface.md §5.

## Fatia 6 — Z Integração e beta (serial)
1. Ligar todos os jobs reais no `registro.ts`; remover os stubs; aplicar os `docs/pedidos-seriais.md` pendentes;
   carregar no D1 os seeds da frente G (glossário e regras de modalidade).
2. Rodar a coleta real de SP localmente → análise em lote → compatibilidade → feed (com `IA_REAL=1`).
3. Evals completos registrados em `evals/resultados/`; decidir a flag `jev_verificador` (D39).
4. `/security-review` e correções.
5. ⏸️ Fundador fornece as chaves de produção → CI verde → `deploy.yml` → produção em `leiloes.marct.co` → carga
   inicial de SP.
6. Roteiro de verificação abaixo, com o Bruno.

### Roteiro de verificação do M0 (tudo precisa passar)
1. Entrar na lista de espera pela landing; repetir o e-mail → "na lista desde …".
2. Convidar pelo painel → e-mail chega → login por link mágico e pelo Google.
3. Onboarding do perfil do Bruno (R$ 50 mil, revender, São Paulo, apartamento).
4. O feed mostra imóveis reais de SP em Cabe / Apertado / Não cabe, com motivos; o mapa mostra os pins.
5. Ficha de um SFI: campos com citação e página; custos com origem; lucro líquido; lance máximo; riscos; valor de
   mercado do distrito + arrematações; processos citados (se houver).
6. Ajustar a reforma → os números recalculam e o ajuste fica marcado.
7. Ficha de uma Licitação Aberta: regras da modalidade + CTA para subir o edital.
8. Chat: 5 perguntas do Bruno respondidas com citação; uma pergunta sem resposta no edital → "o edital não informa".
9. Subir o PDF de um edital de leilão judicial → ficha em menos de 3 minutos.
10. Favoritar 3 e comparar.
11. Alterar o preço de um imóvel nos dados → alerta por e-mail chega uma vez só.
12. Painel: o Bruno corrige um campo `nao_verificado` → a ficha atualiza.
13. Apagar a conta de teste → os dados somem.
14. Nenhum nome ou CPF aparece em lugar nenhum da interface.

---

## M1 — abertura pública (planejar quando o beta estiver rodando)
Coletores Mega e Frazão (A); fotos no R2 (A, D11); alagamento e score de localização (D); WhatsApp + iscas A e B (H);
planos, Woovi e AbacatePay (novo módulo de cobrança, copiado do Garimpo); páginas SEO (I1); nome e domínio (D23);
preço de fundador (D21). Cada item ganha um brief de sessão com o mesmo formato abaixo.

## Modelo de brief
O modelo de brief para cada subagente está em [orquestracao.md](orquestracao.md).
