// Exclusão de conta (operacao.md §4, LGPD). `apagarConta` só MARCA a conta: grava
// `usuario.apagar_em` (agora + 24 h) e derruba as sessões. A remoção de verdade (perfil, favoritos,
// chats, uploads e a própria linha do usuário) roda na manutenção diária da frente H.
// Chamada por `DELETE /api/conta` (frente I2).
import type { D1Database } from '@cloudflare/workers-types'
import { PRAZO_EXCLUSAO_MS } from '../contratos/conta'
import { doUsuario } from '../db/dono'
import { sessao } from '../db/schema'

export interface ContaMarcada {
  /** ISO UTC a partir de quando a manutenção apaga a conta. */
  apagarEm: string
}

export async function apagarConta(
  d1: D1Database,
  usuarioId: string,
  agora: Date = new Date(),
): Promise<ContaMarcada> {
  const eu = doUsuario(d1, usuarioId)
  const atual = await eu.eu()
  if (!atual) throw new Error('conta não encontrada')
  // Pedido repetido não adia a exclusão.
  if (atual.apagarEm) return { apagarEm: atual.apagarEm }
  const apagarEm = new Date(agora.getTime() + PRAZO_EXCLUSAO_MS).toISOString()
  await eu.lote([eu.atualizarEu({ apagarEm }), eu.apagar(sessao)])
  return { apagarEm }
}

/** Desfaz o pedido de exclusão enquanto a manutenção ainda não rodou. */
export async function cancelarExclusao(d1: D1Database, usuarioId: string): Promise<void> {
  await doUsuario(d1, usuarioId).atualizarEu({ apagarEm: null })
}
