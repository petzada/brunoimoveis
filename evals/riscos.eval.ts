// Suite de riscos (analise.md §9): recall dos riscos anotados (meta ≥ 90%) e zero termo proibido no
// resumo. O chat (F14) está em `chat.eval.ts`.
import { evalite } from 'evalite'
import { temTermoProibido } from '../shared/analise/riscos'
import { casosDoGold, esperadoDoCaso, rodarCaso, type CasoDoGold, type SaidaDoCaso } from './caso'
import { recallDosRiscos } from './metricas'

evalite<CasoDoGold, SaidaDoCaso, string[]>('riscos e resumo', {
  data: async () => casosDoGold().map((caso) => ({ input: caso, expected: esperadoDoCaso(caso).riscos })),
  task: (caso) => rodarCaso(caso),
  scorers: [
    {
      name: 'recall dos riscos (meta ≥ 90%)',
      scorer: ({ output, expected }) => recallDosRiscos(output.riscos.map((r) => r.codigo), expected ?? []),
    },
    { name: 'resumo sem termo proibido', scorer: ({ output }) => (temTermoProibido(output.resumo) ? 0 : 1) },
    { name: 'todo risco com citação', scorer: ({ output }) => (output.riscos.every((r) => r.citacoes.length > 0) ? 1 : 0) },
  ],
})
