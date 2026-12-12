// Consultas da frente B que a camada de dados (shared/db, serial) ainda não tem: estado dos lotes da
// Batch API, análise em andamento do imóvel e contexto do imóvel. Todas no catálogo, pelo escopo
// global (`shared/db/dono.ts`). Pedido serial para levar para `shared/db/analises.ts`.
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { EtapaDoLote } from '../../../shared/contratos/analise'
import type { ImovelBruto } from '../../../shared/contratos/dominio'
import { novoId } from '../../../shared/contratos/ids'
import type { LinhaLote } from '../../../shared/db/analises'
import { global } from '../../../shared/db/dono'
import { analise, documento, imovel, loteAnalise } from '../../../shared/db/schema'

/** Máximo de pedidos por lote (analise.md §3). */
export const MAXIMO_POR_LOTE = 500

/** Lote `montando` da etapa com espaço (menos de 500 itens), ou um novo. */
export async function loteComEspaco(d1: D1Database, etapa: EtapaDoLote): Promise<LinhaLote> {
  const escopo = global(d1)
  const aberto = await escopo.primeiro(
    loteAnalise,
    and(
      eq(loteAnalise.status, 'montando'),
      eq(loteAnalise.etapa, etapa),
      sql`json_array_length(${loteAnalise.itens}) < ${MAXIMO_POR_LOTE}`,
    ),
  )
  if (aberto) return aberto
  const [novo] = await escopo
    .inserir(loteAnalise, { id: novoId('lot'), etapa, status: 'montando' })
    .returning()
  return novo!
}

/** Lotes que a rotina de 30 min manda para a fila `lote_analise`: montando com itens, e enviados. */
export async function lotesPendentes(d1: D1Database): Promise<LinhaLote[]> {
  return global(d1)
    .selecionar(
      loteAnalise,
      sql`(${loteAnalise.status} = 'montando' and json_array_length(${loteAnalise.itens}) > 0) or ${loteAnalise.status} = 'enviado'`,
    )
    .orderBy(asc(loteAnalise.criadoEm))
}

export async function lotePorId(d1: D1Database, id: string): Promise<LinhaLote | null> {
  return global(d1).primeiro(loteAnalise, eq(loteAnalise.id, id))
}

/** Marca o lote como enviado (só se ainda estava montando). `false` se outro já enviou. */
export async function marcarLoteEnviado(
  d1: D1Database,
  id: string,
  batchId: string,
  agora: Date,
): Promise<boolean> {
  const alteradas = await global(d1)
    .atualizar(
      loteAnalise,
      { status: 'enviado', batchIdAnthropic: batchId, enviadoEm: agora.toISOString() },
      and(eq(loteAnalise.id, id), eq(loteAnalise.status, 'montando'))!,
    )
    .returning({ id: loteAnalise.id })
  return alteradas.length > 0
}

export async function concluirLote(
  d1: D1Database,
  id: string,
  resultado: { status: 'concluido' | 'falhou'; custoUsd: number; erro?: string | null },
  agora: Date,
): Promise<void> {
  await global(d1).atualizar(
    loteAnalise,
    {
      status: resultado.status,
      custoUsd: resultado.custoUsd,
      erro: resultado.erro?.slice(0, 500) ?? null,
      concluidoEm: agora.toISOString(),
    },
    eq(loteAnalise.id, id),
  )
}

/** Análises do catálogo por id (as do lote). */
export async function analisesDoCatalogo(d1: D1Database, ids: string[]) {
  if (ids.length === 0) return []
  return global(d1).selecionar(analise, inArray(analise.id, ids))
}

/** Uma análise do catálogo já rodando (ou concluída na mesma versão) para o mesmo conjunto. */
export async function analiseExistente(
  d1: D1Database,
  imovelId: string,
  documentoIds: string[],
  versaoPrompt: string,
): Promise<{ id: string; status: string } | null> {
  const ids = JSON.stringify([...documentoIds].sort())
  const linhas = await global(d1).selecionar(analise, eq(analise.imovelId, imovelId))
  const mesma = linhas.find(
    (linha) =>
      JSON.stringify([...linha.documentoIds].sort()) === ids &&
      (linha.status === 'pendente' ||
        linha.status === 'em_lote' ||
        (linha.status === 'concluida' && linha.versaoPrompt === versaoPrompt)),
  )
  return mesma ? { id: mesma.id, status: mesma.status } : null
}

/** Documentos do catálogo, na ordem pedida (edital antes da matrícula, se vier assim). */
export async function documentosDoCatalogo(d1: D1Database, ids: string[]) {
  const linhas = await global(d1).selecionar(documento, inArray(documento.id, ids))
  const porId = new Map(linhas.map((linha) => [linha.id, linha]))
  return ids.map((id) => porId.get(id)).filter((linha) => linha !== undefined)
}

/** Dados públicos do imóvel (CSV) para identificar o imóvel no edital (sem dado pessoal). */
export async function contextoDoImovel(
  d1: D1Database,
  imovelId: string | null,
): Promise<Partial<ImovelBruto>> {
  if (!imovelId) return {}
  const linha = await global(d1).primeiro(imovel, eq(imovel.id, imovelId))
  if (!linha) return {}
  return {
    fonte: linha.fonteId as ImovelBruto['fonte'],
    chaveFonte: linha.chaveFonte,
    uf: linha.uf,
    cidade: linha.cidade,
    bairro: linha.bairro ?? undefined,
    endereco: linha.endereco ?? undefined,
    modalidade: linha.modalidade as ImovelBruto['modalidade'],
  }
}
