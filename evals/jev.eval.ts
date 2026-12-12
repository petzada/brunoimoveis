// Suite do Jev (analise.md §9): detecção dos erros categóricos do Haiku (meta ≥ 80%) e falsos alarmes
// (meta ≤ 10%). Os casos com variação injetam erros na extração simulada; com IA_REAL, os erros são os
// do Haiku de verdade.
import { evalite } from 'evalite'
import { casosDoGold, esperadoDoCaso, rodarCaso, type CasoDoGold, type SaidaDoCaso } from './caso'
import { desempenhoDoJev } from './metricas'

evalite<CasoDoGold, SaidaDoCaso, Record<string, unknown>>('Jev: detecção e falsos alarmes', {
  data: async () => casosDoGold().map((caso) => ({ input: caso, expected: esperadoDoCaso(caso).valores })),
  task: (caso) => rodarCaso(caso),
  scorers: [
    {
      name: 'detecção (meta ≥ 80%)',
      scorer: ({ output, expected }) => {
        const r = desempenhoDoJev(output.extraido, expected ?? {}, output.jev, output.limiarJev)
        return { score: r.erros === 0 ? 1 : r.detectados / r.erros, metadata: r }
      },
    },
    {
      name: 'sem falso alarme (meta ≥ 90%)',
      scorer: ({ output, expected }) => {
        const r = desempenhoDoJev(output.extraido, expected ?? {}, output.jev, output.limiarJev)
        return { score: r.acertos === 0 ? 1 : 1 - r.alarmes / r.acertos, metadata: r }
      },
    },
  ],
})
