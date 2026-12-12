# Protocolo de orquestração

Como o orquestrador (uma sessão do Claude Code iniciada com [prompt-orquestrador.md](prompt-orquestrador.md)) conduz
as fatias do [plano](plano-mvp.md). As regras de cada subagente estão no [AGENTS.md](../AGENTS.md).

## Papéis
| Papel | Quem | Faz |
|---|---|---|
| Orquestrador | A sessão principal | Lê o plano, cria branches, dispara subagentes, junta os resultados, abre o PR, acompanha a revisão, faz o merge, atualiza o estado. **Não escreve código de produto** |
| Implementador | Subagente `general-purpose`, modelo `opus`, esforço `medium`, `isolation: "worktree"` | Implementa as tarefas de **uma frente** numa fatia, se revisa e devolve o relatório |
| Integrador | Subagente igual, sem worktree | Junta as branches na branch da fatia, resolve conflitos e faz os checks passarem |
| Revisor | Subagente igual, sem worktree | Revisa o PR inteiro contra as specs, **corrige direto na branch**, faz push e comenta o resumo no PR |

O orquestrador confia nos relatórios: não refaz o trabalho, só confere se os checks da fatia passam.

## Estado
`docs/estado-orquestracao.md` é a memória do orquestrador. Ele atualiza o arquivo (e faz commit) a cada passo, para
poder retomar depois de uma compactação de contexto ou reinício: a fatia atual, o passo, as branches dos
subagentes, os PRs, as falhas e as pendências para o fundador.

## Ciclo de uma fatia N
1. **Preparo:** `git switch main && git pull`, depois `git switch -c fatia-N-<nome>`. Se houver linhas pendentes em
   `docs/pedidos-seriais.md` que esta fatia precisa, ou dependência nova prevista, disparar **um** subagente serial
   para aplicá-las primeiro (commit na branch da fatia).
2. **Implementação em paralelo:** em **uma única mensagem**, disparar um implementador por frente da fatia (tabela
   do plano), cada um com o brief abaixo. Todos partem do HEAD da branch da fatia.
3. **Integração:** quando todos voltarem, o orquestrador faz `git merge --no-ff` de cada branch de subagente na
   branch da fatia. Se houver conflito ou qualquer check falhar (`pnpm install --frozen-lockfile`, `typecheck`,
   `lint`, `test`, `build`, `build:motor`), dispara o integrador com a lista de erros.
4. **PR:** `git push -u origin fatia-N-<nome>` e `gh pr create --base main`. O corpo traz a entrega testável, as
   tarefas, os relatórios resumidos dos subagentes, os pedidos seriais abertos e como testar localmente.
5. **Revisão:** disparar o revisor com o número do PR. Ele lê o diff inteiro contra o AGENTS.md e as specs da fatia,
   corrige o que achar (bugs, desvios de spec, testes faltando, CPF ou segredo em fixture), roda os checks, faz push
   e comenta no PR o que mudou. Depois o orquestrador espera o CI com `gh pr checks <n> --watch`.
   - CI vermelho → revisor de novo, com o log (até 2 vezes).
6. **Merge:** com o CI verde, o orquestrador faz `gh pr merge <n> --squash --delete-branch` (o fundador delegou o
   merge das fatias ao orquestrador; D47). Depois atualiza o estado.
7. **Pausa ⏸️:** se a fatia é marcada ⏸️ no plano, o orquestrador para e escreve ao fundador o que testar
   (comandos e passos) e o que ele precisa fornecer. Só continua com a resposta.

## Falhas
- Implementador que voltar sem cumprir o critério de pronto → um novo implementador recebe o relatório anterior e a
  lista do que falta. Depois de 2 tentativas, a tarefa vai para "pendências" no estado, e a fatia segue se a
  entrega testável não depender dela; se depender, o orquestrador para e pergunta.
- Mudança de contrato pedida por subagente → o orquestrador aplica na próxima rodada de preparo (passo 1), dentro da
  mesma fatia se for bloqueante.
- Dúvida de produto (spec ambígua ou contraditória) → o orquestrador **não decide**: registra em
  `docs/pedidos-seriais.md` e pergunta ao fundador com opções.

## Brief do implementador (o orquestrador preenche os `<>`)
```
Você é o implementador da frente <X — nome> na fatia <N — nome> do projeto em
C:\\Users\\Marcio\\Desktop\\brunoimoveis (você está numa worktree própria). Responda em português.
Leia antes: AGENTS.md; a linha da fatia <N> e a linha da frente <X> em docs/plano-mvp.md; docs/specs/<spec>.md;
docs/specs/contratos.md.
Tarefas desta fatia: <IDs e descrição curta>. Entrega testável da fatia: <texto do plano>.
Só crie/altere: <caminhos da frente>. Todo o resto é só leitura. Contrato, schema, dependência ou config
compartilhada faltando → acrescente uma linha em docs/pedidos-seriais.md e contorne com stub local, sem mudar o
arquivo compartilhado.
Antes de devolver: rode pnpm typecheck, lint e test (e test:local se usar dados reais); releia seu diff
contra a spec e corrija o que estiver faltando. Faça commits na sua branch.
Devolva: branch, o que fez, checks rodados e resultado, critério de pronto cumprido (sim/não e por quê),
pedidos seriais criados, pendências.
```

## Brief do revisor
```
Revise o PR #<n> (branch fatia-<N>) do projeto em C:\\Users\\Marcio\\Desktop\\brunoimoveis. Responda em português.
Leia AGENTS.md, a fatia <N> em docs/plano-mvp.md e as specs das frentes envolvidas. Leia o diff inteiro
(gh pr diff <n>). Procure: bugs, desvios das specs e dos contratos, violação de dono por caminho, testes faltando
para o critério de pronto, dado pessoal ou segredo versionado, licença proibida. Corrija direto na branch, rode
pnpm typecheck, lint, test, build e build:motor, faça commit e push, e comente no PR (gh pr comment) o que
encontrou e corrigiu. Devolva: problemas achados, corrigidos, e os que ficaram (com motivo).
```
