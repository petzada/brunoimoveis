// Documentos (PDFs) e o pedido de análise de cada imóvel (preparo da fatia 2; coleta.md §6,
// analise.md §2). Quem usa: a fila `documentos` (A2), o indexador de editais SFI (A3), a fila
// `analise` (B), o upload (B7, fatia 4) e a ficha (I2, aba Documentos).
//
// `documento` é mista: `usuarioId = null` é o catálogo (coleta); preenchido é o upload daquele
// usuário. O `sha256` é único por dono (pedido #16), e o PDF no R2 é endereçado pelo conteúdo
// (`chaveDoPdf`): duas linhas podem apontar para o mesmo objeto.
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { chaveDoPdf } from '../contratos/arquivos'
import type { TipoDocumento } from '../contratos/dominio'
import { novoId } from '../contratos/ids'
import { abrirBanco } from './banco'
import { doUsuario, global, type Linha } from './dono'
import { documento, imovel, imovelDocumento } from './schema'

export type LinhaDocumento = Linha<typeof documento>

export interface NovoDocumento {
  tipo: TipoDocumento
  origem: 'coleta' | 'upload'
  /** De onde veio (link da Caixa, link enviado pelo usuário). Nulo no upload de arquivo. */
  urlOrigem?: string | null
  /** `sha256DoConteudo(pdf)`. O PDF vai para `chaveDoPdf(sha256)` (quem grava no R2 é quem chama). */
  sha256: string
  paginas?: number | null
  /** Retenção (operacao.md §4): uploads em 90 dias; catálogo, nulo (a manutenção decide). */
  apagarEm?: string | null
}

/**
 * Grava o documento ou reaproveita o que o mesmo dono já tem com aquele `sha256` (coleta.md §6: "se
 * já existe, reaproveita"). `usuarioId = null` grava no catálogo. Idempotente: a mesma mensagem
 * repetida devolve a mesma linha com `novo: false`.
 */
export async function gravarDocumento(
  d1: D1Database,
  usuarioId: string | null,
  novo: NovoDocumento,
): Promise<{ documento: LinhaDocumento; novo: boolean }> {
  const linha = {
    id: novoId('doc'),
    tipo: novo.tipo,
    origem: novo.origem,
    urlOrigem: novo.urlOrigem ?? null,
    sha256: novo.sha256,
    r2Key: chaveDoPdf(novo.sha256),
    paginas: novo.paginas ?? null,
    apagarEm: novo.apagarEm ?? null,
  }
  const inseridas = usuarioId
    ? await doUsuario(d1, usuarioId).inserir(documento, linha).onConflictDoNothing().returning()
    : await global(d1).inserir(documento, linha).onConflictDoNothing().returning()
  if (inseridas[0]) return { documento: inseridas[0], novo: true }
  const mesmoSha = eq(documento.sha256, novo.sha256)
  const existente = usuarioId
    ? await doUsuario(d1, usuarioId).primeiro(documento, mesmoSha)
    : await global(d1).primeiro(documento, mesmoSha)
  if (!existente) throw new Error('documento não gravado e não encontrado')
  return { documento: existente, novo: false }
}

/** Liga um documento do catálogo a um imóvel. Repetir só atualiza o papel. */
export async function ligarDocumentoAoImovel(
  d1: D1Database,
  ligacao: { imovelId: string; documentoId: string; papel: TipoDocumento },
): Promise<void> {
  const dono = await global(d1).primeiro(documento, eq(documento.id, ligacao.documentoId))
  if (!dono) throw new Error('só documento do catálogo se liga a imóvel')
  await global(d1)
    .inserir(imovelDocumento, ligacao)
    .onConflictDoUpdate({
      target: [imovelDocumento.imovelId, imovelDocumento.documentoId],
      set: { papel: ligacao.papel },
    })
}

/** Documentos do catálogo de um imóvel, com o papel de cada um (aba Documentos da ficha, I2). */
export async function documentosDoImovel(
  d1: D1Database,
  imovelId: string,
): Promise<{ documento: LinhaDocumento; papel: TipoDocumento }[]> {
  const linhas = await abrirBanco(d1)
    .select({ documento, papel: imovelDocumento.papel })
    .from(imovelDocumento)
    .innerJoin(
      documento,
      and(eq(documento.id, imovelDocumento.documentoId), isNull(documento.usuarioId)),
    )
    .where(eq(imovelDocumento.imovelId, imovelId))
    .orderBy(asc(imovelDocumento.papel), asc(documento.criadoEm))
  return linhas.map((linha) => ({
    documento: linha.documento,
    papel: linha.papel as TipoDocumento,
  }))
}

/** O que a fila `analise` grava depois de extrair o texto (analise.md §2). */
/**
 * Documentos do dono por id, na ordem pedida (edital antes da matrícula, se vier assim). Ids de
 * outro dono ficam de fora: quem chama confere se vieram todos.
 */
export async function documentosPorIds(
  d1: D1Database,
  usuarioId: string | null,
  ids: string[],
): Promise<LinhaDocumento[]> {
  if (ids.length === 0) return []
  const onde = inArray(documento.id, ids)
  const linhas = usuarioId
    ? await doUsuario(d1, usuarioId).selecionar(documento, onde)
    : await global(d1).selecionar(documento, onde)
  const porId = new Map(linhas.map((linha) => [linha.id, linha]))
  return ids.map((id) => porId.get(id)).filter((linha) => linha !== undefined)
}

export interface TextoExtraido {
  paginas: number
  paginasEscaneadas: number
  /** `chaveDoTexto(sha256)`; nulo se falhou. */
  textoR2Key: string | null
  textoStatus: 'pronto' | 'falhou'
}

/** Grava o resultado da extração de texto no documento do dono (`usuarioId = null`: catálogo). */
export async function gravarTextoDoDocumento(
  d1: D1Database,
  usuarioId: string | null,
  documentoId: string,
  texto: TextoExtraido,
): Promise<boolean> {
  const onde = eq(documento.id, documentoId)
  const alteradas = usuarioId
    ? await doUsuario(d1, usuarioId)
        .atualizar(documento, texto, onde)
        .returning({ id: documento.id })
    : await global(d1).atualizar(documento, texto, onde).returning({ id: documento.id })
  return alteradas.length > 0
}

/**
 * Marca que a fila `documentos` pediu a análise deste conjunto de documentos (coleta.md §6:
 * enfileira `analise` uma vez por imóvel). Atômico: devolve `true` só para quem marcou primeiro;
 * o mesmo conjunto repetido devolve `false`. Um conjunto diferente (ex.: chegou o edital SFI depois
 * da matrícula) marca de novo e devolve `true`. Enfileire a `analise` só quando der `true`.
 */
export async function marcarAnalisePedida(
  d1: D1Database,
  imovelId: string,
  documentoIds: string[],
  agora: Date = new Date(),
): Promise<boolean> {
  const ids = [...new Set(documentoIds)].sort()
  if (ids.length === 0) throw new Error('pedido de análise sem documentos')
  const marcadas = await abrirBanco(d1)
    .update(imovel)
    .set({ analisePedidaEm: agora.toISOString(), analisePedidaDocumentos: ids })
    .where(
      and(
        eq(imovel.id, imovelId),
        sql`${imovel.analisePedidaDocumentos} is not ${JSON.stringify(ids)}`,
      ),
    )
    .returning({ id: imovel.id })
  return marcadas.length > 0
}
