// Frente B (analise.md). Módulo do motor:
// - rotina (a cada 30 min): manda os lotes a enviar ou a coletar para a fila `lote_analise`;
// - fila `analise`: texto dos documentos + análise (lote ou imediata);
// - fila `lote_analise`: envia e coleta os lotes da Batch API (etapas extração e riscos).
// Detalhes em `./analise.ts`.
import type { MensagensDasFilas } from '../../../shared/contratos/filas'
import type { ModuloDoMotor } from '../modulo'
import { consumirAnalise, consumirLote, rotinaDosLotes } from './analise'

export const modulo: ModuloDoMotor = {
  nome: 'analise',

  async rotina({ ambiente }) {
    await rotinaDosLotes(ambiente)
  },

  async consumir(fila, mensagem, { ambiente }) {
    if (fila === 'analise') {
      await consumirAnalise(mensagem as MensagensDasFilas['analise'], ambiente)
      return
    }
    if (fila === 'lote_analise') {
      await consumirLote(mensagem as MensagensDasFilas['lote_analise'], ambiente)
      return
    }
    throw new Error(`fila ${fila} não é da análise`)
  },
}
