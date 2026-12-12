// Frente B (analise.md). Stub do T0: a frente B preenche.
// - rotina (a cada 30 min): monta, envia e coleta lotes da Batch API (`lote_analise`).
// - filas `analise` e `lote_analise`.
import type { ModuloDoMotor } from '../modulo'

export const modulo: ModuloDoMotor = {
  nome: 'analise',
  async rotina() {},
  async consumir() {},
}
