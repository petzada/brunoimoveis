// Frente H (H5; operacao.md §4). Rotina das 03:00: retenção de uploads, PDFs do catálogo e fotos, e
// exclusão das contas marcadas por `apagarConta()`. A lógica está em `./manutencao.ts`.
import type { ModuloDoMotor } from '../modulo'
import { rodarManutencao, type OpcoesDaManutencao } from './manutencao'

export function criarModulo(opcoes: OpcoesDaManutencao = {}): ModuloDoMotor {
  return {
    nome: 'manutencao',
    async rotina(contexto) {
      const resumo = await rodarManutencao(contexto.ambiente, new Date(contexto.agora), opcoes)
      console.log('manutenção', resumo)
      if (resumo.falhas.length > 0) {
        // As outras etapas já rodaram; lançar leva o erro ao registro do motor (Sentry).
        throw new Error(`manutenção: etapas com falha: ${resumo.falhas.join(', ')}`)
      }
    },
  }
}

export const modulo: ModuloDoMotor = criarModulo()
