// Suite de extração (analise.md §9): acerto por campo. Valores e datas por igualdade exata, enums por
// acurácia, listas por F1; e a taxa de `nao_verificado` por análise. Sem IA_REAL, roda no simulador.
import { evalite } from 'evalite'
import { casosDoGold, esperadoDoCaso, rodarCaso, type CasoDoGold, type SaidaDoCaso } from './caso'
import {
  acertoDosCategoricos,
  acertoDosValores,
  f1DasListas,
  taxaNaoVerificado,
} from './metricas'

evalite<CasoDoGold, SaidaDoCaso, Record<string, unknown>>('extração: acerto por campo', {
  data: async () => casosDoGold().map((caso) => ({ input: caso, expected: esperadoDoCaso(caso).valores })),
  task: (caso) => rodarCaso(caso),
  scorers: [
    {
      name: 'valores (meta ≥ 95%)',
      scorer: ({ output, expected }) => acertoDosValores(output.campos, expected ?? {}),
    },
    {
      name: 'categóricos (meta ≥ 90%)',
      scorer: ({ output, expected }) => acertoDosCategoricos(output.campos, expected ?? {}),
    },
    { name: 'listas (F1)', scorer: ({ output, expected }) => f1DasListas(output.campos, expected ?? {}) },
    {
      name: 'até 5% nao_verificado',
      scorer: ({ output }) => {
        const taxa = taxaNaoVerificado(output.campos)
        return { score: taxa <= 0.05 ? 1 : 0, metadata: { taxa } }
      },
    },
    { name: 'nenhum CPF enviado', scorer: ({ output }) => (output.pedidosComCpf === 0 ? 1 : 0) },
  ],
})
