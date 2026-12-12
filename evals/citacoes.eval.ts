// Suite de citações (analise.md §9): % de campos informados com citação cujo trecho contém o valor
// (meta ≥ 98%).
import { evalite } from 'evalite'
import { casosDoGold, rodarCaso, type CasoDoGold, type SaidaDoCaso } from './caso'
import { citacoesComValor } from './metricas'

evalite<CasoDoGold, SaidaDoCaso, null>('citações: valor no trecho', {
  data: async () => casosDoGold().map((caso) => ({ input: caso, expected: null })),
  task: (caso) => rodarCaso(caso),
  scorers: [{ name: 'citação com o valor (meta ≥ 98%)', scorer: ({ output }) => citacoesComValor(output.campos) }],
})
