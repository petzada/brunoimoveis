// Frente D (mercado.md §3). Módulo do motor:
// - fila `enriquecer { imovelId }`: processos citados na análise → DataJud;
// - rotina (06:30): revalida no DataJud, a cada 7 dias, os processos dos imóveis ativos (e tenta de
//   novo os que pegaram tribunal fora do ar).
// Detalhes em `./enriquecer.ts`.
import type { MensagensDasFilas } from '../../../shared/contratos/filas'
import type { ModuloDoMotor } from '../modulo'
import { consumirEnriquecer, rotinaDeRevalidacao } from './enriquecer'

export const modulo: ModuloDoMotor = {
  nome: 'enriquecimento',

  async rotina({ ambiente, agora }) {
    await rotinaDeRevalidacao(ambiente, new Date(agora))
  },

  async consumir(fila, mensagem, { ambiente, agora }) {
    if (fila !== 'enriquecer') throw new Error(`fila ${fila} não é do enriquecimento`)
    await consumirEnriquecer(mensagem as MensagensDasFilas['enriquecer'], ambiente, {
      agora: () => new Date(agora),
    })
  },
}
