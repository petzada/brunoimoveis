# Prompt da fatia 7 — telas aprovadas, textos legais e pendências (um agente, em ordem)

Você é o único implementador da fatia 7 do projeto em `C:\Users\Marcio\Desktop\brunoimoveis` (repo `petzada/brunoimoveis`,
agora público). Trabalhe em sequência, sem paralelismo e sem subagentes. Responda e escreva tudo em português do Brasil.

## Antes de começar
1. Leia `AGENTS.md`, `DESIGN.md`, `docs/plano-mvp.md`, `docs/specs/interface.md`, `docs/specs/contratos.md`,
   `docs/estado-orquestracao.md` e as linhas abertas de `docs/pedidos-seriais.md`.
2. Crie a branch `fatia-7-telas` a partir da `main` atualizada. Commits pequenos, nunca `--no-verify`.
3. Esta fatia tem autorização do fundador (14/12/2026) para mexer em caminhos seriais e de qualquer frente que o
   trabalho exija; registre cada mudança serial em `docs/pedidos-seriais.md` (só acrescentando linhas no fim).

## Decisões do fundador já tomadas (14/12/2026)
- **Todos os mockups estão aprovados** (D31 destravado): `docs/telas/fatia2-ficha-riscos-documentos.html`,
  `fatia2-painel-revisao.html`, `fatia3-mapa.html`, `fatia4-pergunte-upload-comparar.html`,
  `fatia5-conta-perfis-glossario-painel.html` (inclui páginas de texto, glossário e descadastro). Registre a aprovação
  em `DESIGN.md` (seção "Perguntas em aberto": rodada E2 aprovada) e resolva as perguntas abertas de lá seguindo o que os
  mockups mostram.
- **Empresa:** Marct Tecnologia, CNPJ 63.940.273/0001-36. Preencha todos os `[PREENCHER: …]` de
  `docs/legal/documentos.json` com padrão de mercado: razão social e endereço do cadastro público do CNPJ (consulte
  `https://brasilapi.com.br/api/cnpj/v1/63940273000136`), e-mail de contato e do encarregado `privacidade@marct.co`, encarregado = o
  sócio-administrador do cadastro, prazo de resposta de 15 dias (LGPD art. 19), transferência internacional por
  cláusulas contratuais padrão dos fornecedores (Cloudflare, Anthropic, MillionSend). Marco Civil art. 15: guardar os
  registros de acesso (IP, data e hora) por 6 meses; ajuste a retenção onde o sistema a controla e o texto de
  `operacao.md` para bater. Ao apagar a conta, apague também o e-mail em `convite` e `lista_espera` (#82d, #90a).
- **Pendências técnicas (itens 4 e 5 do passo a passo):** decida você cada uma pela opção mais segura e mais simples
  que a spec permitir, e registre a decisão na linha do pedido. Mantenha a flag `transcricao_llm` desligada (#52).
  Segurança: troque o `unsafe-inline` da CSP por nonce se o Next/OpenNext permitir sem quebrar (P1) e avalie o cookie
  `__Host-` (P2). Não mexa nos números de negócio que dependem do Bruno (`fator_area_privativa`, premissas, regras
  do #28/#45/#48/#76/#90): eles ficam como estão até ele responder.

## Ordem de implementação (uma etapa concluída e testada antes da próxima)
1. Páginas de texto (`/termos`, `/privacidade`, aviso, robô) e glossário (`/glossario`, `/glossario/[termo]`), com os
   textos legais finais (#83, bloqueante do beta).
2. Conta e perfis (`/conta`, `/perfis`, apagar conta, preferências de notificação) e a página de descadastro.
3. Ficha: riscos e documentos (fatia 2) e blocos de mercado e processos (fatia 3); mapa conforme o mockup.
4. Pergunte (chat), upload de edital, favoritos e comparação (fatia 4).
5. Painel interno (`/interno`): revisão de campos (fatia 2) e as telas da fatia 5 (premissas, regras, glossário,
   convites, lista de espera, flags, custos, métricas).
6. Atualize `docs/verificacao-m0-local.md` com os itens 7–10 e 12 passando localmente e e2e novos para cada tela.

## Regras
Siga `AGENTS.md` (dados reais nunca no git, LLM só com texto mascarado, sem "recomendamos/compre", sem GPL/AGPL,
testes sem serviço externo real). Máquina fraca: `vitest --run --maxWorkers=1`, um job pesado por vez; e2e com
`PLAYWRIGHT_CANAL=msedge` e o `.dev.vars` renomeado durante o e2e. Dados reais em
`DADOS_LOCAIS=C:/Users/Marcio/Desktop/brunoimoveis/.dados-locais`. Não faça deploy.

## Entrega
Rode `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm e2e`, `pnpm build`, `pnpm build:motor`, gitleaks e a busca de
CPF no `git diff main`. Faça push e abra o PR `Fatia 7 — Telas aprovadas e textos legais` para a `main`. Não faça o
merge. Relatório final: o que mudou por etapa, validações com resultado, decisões tomadas por pedido, migrations,
variáveis ou dependências novas e o que ainda depende do Bruno.
