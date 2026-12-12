// Fila e lotes da análise (F13, analise.md §3 e §8): contagens do catálogo, lotes da Batch API,
// análises que falharam e o custo de IA do dia (o alerta compara com `custo_ia_alerta_usd_dia`).
import type { D1Database } from '@cloudflare/workers-types'
import { DESLOCAMENTO_DE_SAO_PAULO_MS } from '@shared/contratos/tempo'
import { custoIaDoDia, resumoDaFila } from '@shared/db/analises'
import { analisesQueFalharam, lotesRecentes } from './consultas'

/** O dia de hoje em São Paulo (`AAAA-MM-DD`). */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  return new Date(agora.getTime() + DESLOCAMENTO_DE_SAO_PAULO_MS).toISOString().slice(0, 10)
}

export async function carregarFila(d1: D1Database, agora: Date = new Date()) {
  const dia = hojeEmSaoPaulo(agora)
  const [resumo, lotes, falhas, custoUsd] = await Promise.all([
    resumoDaFila(d1),
    lotesRecentes(d1),
    analisesQueFalharam(d1, { agora }),
    custoIaDoDia(d1, dia),
  ])
  return {
    resumo,
    lotes: lotes.map(({ itens, ...lote }) => ({ ...lote, totalDeItens: itens.length })),
    falhas,
    custoIa: { dia, custoUsd },
  }
}

export async function carregarCustoDoDia(d1: D1Database, dia: string) {
  return { dia, custoUsd: await custoIaDoDia(d1, dia) }
}
