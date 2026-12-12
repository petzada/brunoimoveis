// Frente A (coleta.md). Stub do T0: a frente A preenche.
// - rotina (05:00): enfileira `coleta` para cada fonte com a flag `coletor_<fonte>` ligada.
// - fila `coleta`: roda o `Coletor` da fonte; `documentos`: baixa o PDF no R2 e cria `documento`;
//   `geocodificar`: fallback OpenCage.
import type { ModuloDoMotor } from '../modulo'

export const modulo: ModuloDoMotor = {
  nome: 'coleta',
  async rotina() {},
  async consumir() {},
}
