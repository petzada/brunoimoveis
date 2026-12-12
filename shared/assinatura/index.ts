// Assinatura (D13, D15). No M0 só existe o cálculo do plano a partir da linha de `assinatura`; o
// checkout, os estados e as rotinas de cobrança vêm do Garimpo no M1 (pedido serial #11).
export * from './planos'
import { ehPlano, type Plano } from './planos'

export const ESTADOS_DA_ASSINATURA = [
  'pendente',
  'ativa',
  'atrasada',
  'cancelada',
  'encerrada',
] as const
export type EstadoDaAssinatura = (typeof ESTADOS_DA_ASSINATURA)[number]

/** Estados em que o plano pago vale até `periodoAte` (cancelada vale até o fim do período pago). */
const VALEM = new Set<string>(['ativa', 'atrasada', 'cancelada'])

/** O plano que a linha de assinatura dá agora; sem assinatura válida, `gratis`. */
export function planoDaAssinatura(
  assinatura: { plano: string; estado: string; periodoAte: string | null } | null | undefined,
  agora: Date,
): Plano {
  if (!assinatura || !VALEM.has(assinatura.estado) || !ehPlano(assinatura.plano)) return 'gratis'
  if (!assinatura.periodoAte || Date.parse(assinatura.periodoAte) <= agora.getTime())
    return 'gratis'
  return assinatura.plano
}
