// Exclusão de conta (operacao.md §4, LGPD). `apagarConta` só MARCA a conta: grava
// `usuario.apagar_em` (agora + `PRAZO_EXCLUSAO_MS`) e derruba as sessões. A remoção (perfil, favoritos,
// chats, uploads e a própria linha do usuário) roda na manutenção da frente H, em até 24 h do pedido.
// Chamada por `DELETE /api/conta` (frente I2).
//
// Entrar de novo enquanto a conta existe cancela a exclusão (pedido #17, decisão do fundador de
// 2026-12-12): o login chama `cancelarExclusaoAoEntrar` ao criar a sessão e registra o evento
// `exclusao_cancelada`. A frente I2 mostra o aviso usando `exclusaoCanceladaEm`.
import type { D1Database } from '@cloudflare/workers-types'
import { desc, eq } from 'drizzle-orm'
import { PRAZO_EXCLUSAO_MS } from '../contratos/conta'
import { doUsuario } from '../db/dono'
import { rastreioEvento, sessao } from '../db/schema'
import { rastrear } from '../rastreio'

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

/**
 * Chamada pelo login ao criar uma sessão: se a conta estava marcada para exclusão, desfaz o pedido e
 * registra `exclusao_cancelada`. Vale enquanto a conta existir, mesmo que a data já tenha passado e a
 * manutenção ainda não tenha rodado. Devolve se havia exclusão para cancelar.
 */
export async function cancelarExclusaoAoEntrar(
  d1: D1Database,
  usuarioId: string,
): Promise<boolean> {
  const atual = await doUsuario(d1, usuarioId).eu()
  if (!atual?.apagarEm) return false
  await cancelarExclusao(d1, usuarioId)
  await rastrear(d1, 'exclusao_cancelada', { marcadaPara: atual.apagarEm }, usuarioId)
  return true
}

/**
 * Quando o último login cancelou a exclusão da conta (ISO UTC), ou `null`. A interface (I2) usa para
 * avisar "sua conta não será mais apagada" no primeiro acesso depois do login.
 */
export async function exclusaoCanceladaEm(
  d1: D1Database,
  usuarioId: string,
): Promise<string | null> {
  const eventos = await doUsuario(d1, usuarioId)
    .selecionar(rastreioEvento, eq(rastreioEvento.nome, 'exclusao_cancelada'))
    .orderBy(desc(rastreioEvento.em))
    .limit(1)
  return eventos[0]?.em ?? null
}
