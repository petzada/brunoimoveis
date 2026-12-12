// Flags (D44): leitura e gravação da tabela `flag`. Flag que não existe no banco conta como
// desligada. Gravar é só do fundador (a rota do painel confere o papel antes de chamar).
import type { D1Database } from '@cloudflare/workers-types'
import { eq } from 'drizzle-orm'
import { CHAVES_FLAG, type ChaveFlag, type EscopoFlag } from '../contratos/flags'
import { global } from '../db/dono'
import { flag } from '../db/schema'

export interface EstadoDaFlag {
  chave: ChaveFlag
  ligada: boolean
  escopo: EscopoFlag | null
  atualizadoPor: string | null
  atualizadoEm: string | null
}

function vale(ligada: boolean, escopo: EscopoFlag | null, usuarioId?: string): boolean {
  if (!ligada) return false
  const ids = escopo?.usuarioIds
  if (!ids || ids.length === 0) return true
  return usuarioId !== undefined && ids.includes(usuarioId)
}

/**
 * A flag está ligada? Com escopo de usuários, só vale para quem está nele (sem `usuarioId`, uma flag
 * com escopo conta como desligada).
 */
export async function flagLigada(
  d1: D1Database,
  chave: ChaveFlag,
  usuarioId?: string,
): Promise<boolean> {
  const linha = await global(d1).primeiro(flag, eq(flag.chave, chave))
  if (!linha) return false
  return vale(linha.ligada, linha.escopo ?? null, usuarioId)
}

/** Todas as flags do contrato, na ordem de `CHAVES_FLAG` (as que faltam no banco vêm desligadas). */
export async function listarFlags(d1: D1Database): Promise<EstadoDaFlag[]> {
  const linhas = await global(d1).selecionar(flag)
  const porChave = new Map(linhas.map((linha) => [linha.chave, linha]))
  return CHAVES_FLAG.map((chave) => {
    const linha = porChave.get(chave)
    return {
      chave,
      ligada: linha?.ligada ?? false,
      escopo: linha?.escopo ?? null,
      atualizadoPor: linha?.atualizadoPor ?? null,
      atualizadoEm: linha?.atualizadoEm ?? null,
    }
  })
}

/** Liga ou desliga uma flag (e troca o escopo, se vier). `por` é o id de quem mudou. */
export async function gravarFlag(
  d1: D1Database,
  chave: ChaveFlag,
  mudanca: { ligada: boolean; escopo?: EscopoFlag | null },
  por: string,
): Promise<void> {
  if (!CHAVES_FLAG.includes(chave)) throw new Error(`flag desconhecida: ${chave}`)
  const valores = {
    ligada: mudanca.ligada,
    ...(mudanca.escopo !== undefined ? { escopo: mudanca.escopo } : {}),
    atualizadoPor: por,
    atualizadoEm: new Date().toISOString(),
  }
  await global(d1)
    .inserir(flag, { chave, ...valores })
    .onConflictDoUpdate({ target: flag.chave, set: valores })
}
