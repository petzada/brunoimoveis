// Frente H (H5; operacao.md §4). Rotina a cada 15 min: apaga as contas marcadas por `apagarConta()`
// com o prazo vencido (a exclusão sai em até 24 h do pedido). Às 03:00 (São Paulo) também a retenção
// de uploads, PDFs do catálogo e fotos, a conferência do rastreio, links mágicos e sessões vencidos e a
// varredura de órfãos do R2 (pedido #89 b e c). A lógica está em `./manutencao.ts`.
import { DESLOCAMENTO_DE_SAO_PAULO_MS, MINUTO_MS } from '../../../shared/contratos/tempo'
import type { ModuloDoMotor } from '../modulo'
import { rodarManutencao, type OpcoesDaManutencao } from './manutencao'

/** Minuto do dia, em São Paulo, da manutenção completa (03:00). */
export const MINUTO_DA_MANUTENCAO_COMPLETA = 3 * 60

/** O minuto agendado é o da manutenção completa (03:00 em São Paulo)? */
export function ehManutencaoCompleta(agendadoPara: number): boolean {
  const minuto = Math.floor((agendadoPara + DESLOCAMENTO_DE_SAO_PAULO_MS) / MINUTO_MS) % (24 * 60)
  return (minuto + 24 * 60) % (24 * 60) === MINUTO_DA_MANUTENCAO_COMPLETA
}

export function criarModulo(opcoes: OpcoesDaManutencao = {}): ModuloDoMotor {
  return {
    nome: 'manutencao',
    async rotina(contexto) {
      const completa = ehManutencaoCompleta(contexto.agendadoPara ?? contexto.agora)
      const resumo = await rodarManutencao(contexto.ambiente, new Date(contexto.agora), {
        ...opcoes,
        soContas: !completa,
      })
      if (completa || resumo.contas > 0 || resumo.falhas.length > 0) {
        console.log('manutenção', resumo)
      }
      if (resumo.falhas.length > 0) {
        // As outras etapas já rodaram; lançar leva o erro ao registro do motor (Sentry).
        throw new Error(`manutenção: etapas com falha: ${resumo.falhas.join(', ')}`)
      }
    },
  }
}

export const modulo: ModuloDoMotor = criarModulo()
