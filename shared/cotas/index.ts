// Cotas (contratos.md §4 `cota_uso`, analise.md §7). `planoEfetivo` decide o plano de quem usa:
// com a flag `beta_fechado` ligada (M0), todo usuário é Investidor. `consumirCota` gasta uma unidade
// do mês de forma atômica e recusa quando o limite acabou.
import type { D1Database } from '@cloudflare/workers-types'
import { and, eq, lt, sql } from 'drizzle-orm'
import { DESLOCAMENTO_DE_SAO_PAULO_MS } from '../contratos/tempo'
import { LIMITES, planoDaAssinatura, type Plano } from '../assinatura'
import { doUsuario } from '../db/dono'
import { assinatura, cotaUso } from '../db/schema'
import { flagLigada } from '../flags'

export const RECURSOS_COM_COTA = ['chat', 'upload'] as const
export type RecursoComCota = (typeof RECURSOS_COM_COTA)[number]

/** Plano que vale para o usuário agora. */
export async function planoEfetivo(
  d1: D1Database,
  usuarioId: string,
  agora: Date = new Date(),
): Promise<Plano> {
  if (await flagLigada(d1, 'beta_fechado', usuarioId)) return 'investidor'
  const linha = await doUsuario(d1, usuarioId).primeiro(assinatura)
  return planoDaAssinatura(linha, agora)
}

export function limiteDoRecurso(plano: Plano, recurso: RecursoComCota): number {
  return recurso === 'chat' ? LIMITES[plano].perguntasPorMes : LIMITES[plano].uploadsPorMes
}

/**
 * Período da cota (AAAA-MM, mês em São Paulo). No grátis a cota é do total, não do mês: o período
 * é fixo (`total`).
 */
export function periodoDaCota(plano: Plano, agora: Date): string {
  if (plano === 'gratis') return 'total'
  return new Date(agora.getTime() + DESLOCAMENTO_DE_SAO_PAULO_MS).toISOString().slice(0, 7)
}

export interface SituacaoDaCota {
  plano: Plano
  limite: number
  usados: number
  restantes: number
}

export async function situacaoDaCota(
  d1: D1Database,
  usuarioId: string,
  recurso: RecursoComCota,
  agora: Date = new Date(),
): Promise<SituacaoDaCota> {
  const plano = await planoEfetivo(d1, usuarioId, agora)
  const limite = limiteDoRecurso(plano, recurso)
  const periodo = periodoDaCota(plano, agora)
  const linha = await doUsuario(d1, usuarioId).primeiro(
    cotaUso,
    and(eq(cotaUso.recurso, recurso), eq(cotaUso.periodo, periodo)),
  )
  const usados = linha?.usados ?? 0
  return { plano, limite, usados, restantes: Math.max(0, limite - usados) }
}

/** Gasta uma unidade. Devolve `false` (sem gastar) quando a cota do período acabou. */
export async function consumirCota(
  d1: D1Database,
  usuarioId: string,
  recurso: RecursoComCota,
  agora: Date = new Date(),
): Promise<boolean> {
  const plano = await planoEfetivo(d1, usuarioId, agora)
  const limite = limiteDoRecurso(plano, recurso)
  if (limite <= 0) return false
  const periodo = periodoDaCota(plano, agora)
  const linhas = await doUsuario(d1, usuarioId)
    .inserir(cotaUso, { recurso, periodo, usados: 1 })
    .onConflictDoUpdate({
      target: [cotaUso.usuarioId, cotaUso.recurso, cotaUso.periodo],
      set: { usados: sql`${cotaUso.usados} + 1` as unknown as number },
      setWhere: lt(cotaUso.usados, limite),
    })
    .returning()
  return linhas.length > 0
}

/** Devolve uma unidade (ex.: a análise falhou antes de gastar IA). */
export async function devolverCota(
  d1: D1Database,
  usuarioId: string,
  recurso: RecursoComCota,
  agora: Date = new Date(),
): Promise<void> {
  const plano = await planoEfetivo(d1, usuarioId, agora)
  await doUsuario(d1, usuarioId).atualizar(
    cotaUso,
    { usados: sql`max(${cotaUso.usados} - 1, 0)` as unknown as number },
    and(eq(cotaUso.recurso, recurso), eq(cotaUso.periodo, periodoDaCota(plano, agora))),
  )
}
