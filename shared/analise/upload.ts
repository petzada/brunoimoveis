// Regras do upload F8 (B7) que ainda esperam decisão do fundador (pedido #78 c e d). Ficam juntas
// aqui, numa constante, para trocar num lugar só. Implementado o lado mais seguro e reversível:
// - (c) PDF repetido pelo mesmo usuário: devolve a análise que já existe (rodando ou concluída) e
//   não gasta cota. Se a anterior falhou, vale como upload novo.
// - (d) a cota é gasta no aceite (antes de gravar e enfileirar) e devolvida se a análise falhar antes
//   de gastar IA (PDF ilegível, páginas demais, erro antes da primeira chamada).
import type { D1Database } from '@cloudflare/workers-types'
import { and, eq } from 'drizzle-orm'
import {
  apagarUploadEm,
  MOTIVOS_DA_FALHA_DO_UPLOAD as MOTIVOS_DO_CONTRATO,
  type MotivoDaFalhaDoUpload,
} from '../contratos/upload'
import { analiseDeUploadDoDocumento } from '../db/uploads'
import { doUsuario } from '../db/dono'
import { documento } from '../db/schema'

export const POLITICA_DO_UPLOAD = {
  /** #78 c: `true` = PDF repetido devolve a análise anterior; `false` = nova análise (gasta cota). */
  reaproveitarPdfRepetido: true,
  /** #78 d: `true` = devolve a cota se falhar antes de gastar IA; `false` = nunca devolve. */
  devolverCotaSeFalharSemIa: true,
} as const

/** Devolve a cota de upload numa análise que falhou? */
export function devolverCotaNaFalha(gastouIa: boolean): boolean {
  return POLITICA_DO_UPLOAD.devolverCotaSeFalharSemIa && !gastouIa
}

/**
 * Motivos de falha gravados em `analise.erro` no upload, como prefixo (`<motivo>: <detalhe>`). Os
 * códigos vêm do contrato (`shared/contratos/upload.ts`), que a tela lê em `motivoDaFalha` (#80).
 */
export const MOTIVOS_DA_FALHA_DO_UPLOAD = Object.fromEntries(
  MOTIVOS_DO_CONTRATO.map((motivo) => [motivo, motivo]),
) as { readonly [M in MotivoDaFalhaDoUpload]: M }

/**
 * A análise de um PDF que o usuário já enviou (pelo `sha256`), se a política reaproveita e ela não
 * falhou. Só os documentos do próprio usuário (camada com dono). Reaproveitou: a retenção do PDF
 * conta de novo a partir de agora (90 dias), como num upload novo.
 */
export async function analiseDoPdfRepetido(
  d1: D1Database,
  usuarioId: string,
  sha256: string,
  agora: Date = new Date(),
): Promise<string | null> {
  if (!POLITICA_DO_UPLOAD.reaproveitarPdfRepetido) return null
  const doc = await doUsuario(d1, usuarioId).primeiro(
    documento,
    and(eq(documento.sha256, sha256), eq(documento.origem, 'upload')),
  )
  if (!doc) return null
  const anterior = await analiseDeUploadDoDocumento(d1, usuarioId, doc.id)
  if (!anterior) return null
  await doUsuario(d1, usuarioId).atualizar(
    documento,
    { apagarEm: apagarUploadEm(agora) },
    eq(documento.id, doc.id),
  )
  return anterior.id
}
