// Contrato dos módulos do motor. Cada módulo mora em `motor/src/<nome>/` e exporta `modulo` em
// `index.ts`; a frente dona preenche o módulo sem tocar no registro. Quem liga cada módulo às
// rotinas e às filas é `motor/src/registro.ts` (serial).
import type { ExecutionContext } from '@cloudflare/workers-types'
import type { AmbienteDoMotor } from '../../shared/contratos/ambiente'
import type { MensagemDaFila, NomeDaFila } from '../../shared/contratos/filas'

export const NOMES_DOS_MODULOS = [
  'coleta', // frente A
  'analise', // frente B
  'mercado', // frente D (sem job no M0: scripts offline em ferramentas/)
  'enriquecimento', // frente D
  'alertas', // frente H
  'manutencao', // frente H
] as const
export type NomeDoModulo = (typeof NOMES_DOS_MODULOS)[number]

export interface ContextoDoMotor {
  ambiente: AmbienteDoMotor
  execucao: ExecutionContext
  /** Horário real (ms) em que o motor começou a tratar a rotina ou a mensagem. */
  agora: number
  /**
   * Só nas rotinas: o minuto agendado do cron (ms), que não atrasa com as rotinas anteriores do
   * mesmo minuto. Use-o para decidir "é 08:00?" (`minutoDoDiaEmSaoPaulo` do registro).
   */
  agendadoPara?: number
}

/** Dados da entrega da mensagem, para quem quiser decidir algo pela tentativa. */
export interface EntregaDaFila {
  id: string
  /** 1 na primeira entrega. */
  tentativa: number
}

export interface ModuloDoMotor {
  readonly nome: NomeDoModulo

  /**
   * Rotina periódica, nos horários de `ROTINAS` (registro). O gatilho dispara a cada minuto: compare
   * horários com "não antes de", nunca igualdade. Erro lançado aqui é registrado e não impede as
   * rotinas dos outros módulos.
   */
  rotina?(contexto: ContextoDoMotor): Promise<void>

  /**
   * Mensagem de uma fila que o registro liga a este módulo (`CONSUMIDORES`). Já chega validada pelo
   * schema da fila. Se lançar, a mensagem volta para a fila com backoff e, depois de 5 tentativas,
   * vai para a fila de mortas: o tratamento precisa aguentar repetição (idempotente).
   */
  consumir?<F extends NomeDaFila>(
    fila: F,
    mensagem: MensagemDaFila<F>,
    contexto: ContextoDoMotor,
    entrega: EntregaDaFila,
  ): Promise<void>
}
