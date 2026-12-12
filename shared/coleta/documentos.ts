// Documentos coletados (coleta.md §6; contratos.md §4–§5): download do PDF pela rede da coleta,
// gravação no R2 (endereçado pelo conteúdo), quais documentos ainda faltam a cada imóvel e o pedido
// de análise, uma vez por conjunto de documentos (`marcarAnalisePedida`). A frente A não lê o
// conteúdo do PDF (só os editais SFI, no indexador); a extração de texto é da frente B.
import type { D1Database, Queue, R2Bucket } from '@cloudflare/workers-types'
import { and, eq, inArray } from 'drizzle-orm'
import { chaveDoPdf, sha256DoConteudo } from '../contratos/arquivos'
import type { FonteId, TipoDocumento } from '../contratos/dominio'
import type { MensagensDasFilas } from '../contratos/filas'
import { documentosDoImovel, marcarAnalisePedida } from '../db/documentos'
import { global } from '../db/dono'
import { imovel, imovelDocumento } from '../db/schema'

/** Maior PDF aceito (os editais SFI têm ~1 MB; matrículas escaneadas, alguns MB). */
export const TAMANHO_MAXIMO_DO_PDF = 50 * 1024 * 1024

/** O arquivo começa como PDF (`%PDF-`, tolerando lixo curto antes, como o leitor de PDF tolera). */
export function pareceUmPdf(bytes: Uint8Array): boolean {
  const inicio = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  return inicio.includes('%PDF-')
}

export type PdfBaixado =
  | { situacao: 'baixado'; bytes: Uint8Array; sha256: string }
  /** A fonte não tem o arquivo (404/410) ou devolveu outra coisa que não um PDF. */
  | { situacao: 'indisponivel'; motivo: string }

/**
 * Baixa um PDF com o `fetch` da coleta (User-Agent, limite de taxa e detecção de bloqueio: um
 * `BloqueioDetectado` sobe como veio). 404/410 ou conteúdo que não é PDF: `indisponivel`. Outro erro
 * (5xx, rede) lança, para a fila tentar de novo.
 */
export async function baixarPdf(
  buscar: (url: string, init?: RequestInit) => Promise<Response>,
  url: string,
): Promise<PdfBaixado> {
  const resposta = await buscar(url)
  if (resposta.status === 404 || resposta.status === 410) {
    return { situacao: 'indisponivel', motivo: `${resposta.status}` }
  }
  if (!resposta.ok) throw new Error(`${new URL(url).pathname} respondeu ${resposta.status}`)
  const tamanho = Number(resposta.headers.get('content-length') ?? '0')
  if (tamanho > TAMANHO_MAXIMO_DO_PDF) {
    return { situacao: 'indisponivel', motivo: `arquivo grande demais (${tamanho} bytes)` }
  }
  const bytes = new Uint8Array(await resposta.arrayBuffer())
  if (bytes.byteLength > TAMANHO_MAXIMO_DO_PDF) {
    return { situacao: 'indisponivel', motivo: `arquivo grande demais (${bytes.byteLength} bytes)` }
  }
  if (!pareceUmPdf(bytes)) {
    const tipo = resposta.headers.get('content-type') ?? 'sem content-type'
    return { situacao: 'indisponivel', motivo: `não é PDF (${tipo})` }
  }
  return { situacao: 'baixado', bytes, sha256: await sha256DoConteudo(bytes) }
}

/** Grava o PDF em `pdfs/{sha256}.pdf` (privado) se ainda não estiver lá. Devolve a chave. */
export async function guardarPdf(
  arquivos: Pick<R2Bucket, 'head' | 'put'>,
  sha256: string,
  bytes: Uint8Array,
): Promise<string> {
  const chave = chaveDoPdf(sha256)
  if (!(await arquivos.head(chave))) {
    await arquivos.put(chave, bytes, { httpMetadata: { contentType: 'application/pdf' } })
  }
  return chave
}

export type PedidoDeAnalise =
  | 'pedida'
  /** Este mesmo conjunto de documentos já foi pedido. */
  | 'ja_pedida'
  /** Falta documento esperado (matrícula; edital SFI, se o imóvel tem). */
  | 'incompleta'
  /** Imóvel inexistente ou encerrado. */
  | 'inativo'

/**
 * Enfileira a `analise` do imóvel quando todos os documentos esperados existem (coleta.md §6):
 * matrícula e, se o imóvel tem edital SFI associado (`edital_id`), o edital. Uma vez por conjunto:
 * `marcarAnalisePedida` decide; se o envio falhar, a marca é desfeita e o erro sobe (a mensagem volta
 * para a fila e pede de novo).
 *
 * `matriculaIndisponivel`: a fonte respondeu 404 para a matrícula. Aí o imóvel é analisado com o que
 * existe (o edital), em vez de nunca ser analisado; quando a matrícula aparecer, o conjunto muda e a
 * análise é pedida de novo.
 */
export async function pedirAnaliseSeCompleta(
  d1: D1Database,
  filaAnalise: Pick<Queue<MensagensDasFilas['analise']>, 'send'>,
  imovelId: string,
  opcoes: { agora: Date; matriculaIndisponivel?: boolean },
): Promise<PedidoDeAnalise> {
  const linha = await global(d1).primeiro(imovel, eq(imovel.id, imovelId))
  if (!linha || linha.status === 'encerrado') return 'inativo'
  const documentos = await documentosDoImovel(d1, imovelId)
  const doPapel = (papel: TipoDocumento) =>
    documentos.filter((doc) => doc.papel === papel).map((doc) => doc.documento.id)
  const matriculas = doPapel('matricula')
  const editais = doPapel('edital')
  if (matriculas.length === 0 && !opcoes.matriculaIndisponivel) return 'incompleta'
  if (linha.editalId !== null && editais.length === 0) return 'incompleta'
  const documentoIds = [...new Set([...matriculas, ...editais])].sort()
  if (documentoIds.length === 0) return 'incompleta'

  if (!(await marcarAnalisePedida(d1, imovelId, documentoIds, opcoes.agora))) return 'ja_pedida'
  try {
    await filaAnalise.send({ imovelId, documentoIds, modo: 'lote' })
  } catch (erro) {
    // Desfaz a marca: na nova tentativa, o mesmo conjunto ainda precisa ser pedido.
    await global(d1).atualizar(
      imovel,
      {
        analisePedidaEm: linha.analisePedidaEm,
        analisePedidaDocumentos: linha.analisePedidaDocumentos,
      },
      eq(imovel.id, imovelId),
    )
    throw erro
  }
  return 'pedida'
}

/** Ids por `where … in (…)` (o D1 aceita até 100 parâmetros por instrução). */
const IDS_POR_INSTRUCAO = 90

/** Papéis de documento que cada imóvel (dos ids pedidos) já tem ligados. */
export async function papeisDosImoveis(
  d1: D1Database,
  imovelIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  const papeis = new Map<string, Set<string>>()
  for (let i = 0; i < imovelIds.length; i += IDS_POR_INSTRUCAO) {
    const pedaco = imovelIds.slice(i, i + IDS_POR_INSTRUCAO)
    const linhas = await global(d1).selecionarCampos(
      { imovelId: imovelDocumento.imovelId, papel: imovelDocumento.papel },
      imovelDocumento,
      inArray(imovelDocumento.imovelId, pedaco),
    )
    for (const { imovelId, papel } of linhas) {
      const conjunto = papeis.get(imovelId) ?? new Set<string>()
      conjunto.add(papel)
      papeis.set(imovelId, conjunto)
    }
  }
  return papeis
}

/** Imóveis ativos da fonte (id e chave), para casar com os documentos que o coletor listou. */
export async function imoveisAtivosDaFonte(
  d1: D1Database,
  fonte: FonteId,
): Promise<{ id: string; chaveFonte: string }[]> {
  return global(d1).selecionarCampos(
    { id: imovel.id, chaveFonte: imovel.chaveFonte },
    imovel,
    and(eq(imovel.fonteId, fonte), eq(imovel.status, 'ativo')),
  )
}

/** Mensagens por `sendBatch` (limite das Queues). */
const MENSAGENS_POR_ENVIO = 100

/**
 * Enfileira na fila `documentos` cada documento que o coletor listou (`ImovelBruto.documentos`) e
 * que o imóvel ativo ainda não tem ligado (pelo papel). A fila é idempotente: uma mensagem repetida
 * (ex.: a fila ainda não andou desde ontem) não baixa de novo. Devolve quantas mensagens saíram.
 */
export async function enfileirarDocumentosFaltando(
  d1: D1Database,
  filaDocumentos: Pick<Queue<MensagensDasFilas['documentos']>, 'sendBatch'>,
  fonte: FonteId,
  documentosPorChave: ReadonlyMap<string, readonly { tipo: TipoDocumento; url: string }[]>,
): Promise<number> {
  const ativos = await imoveisAtivosDaFonte(d1, fonte)
  const papeis = await papeisDosImoveis(
    d1,
    ativos.filter((ativo) => documentosPorChave.has(ativo.chaveFonte)).map((ativo) => ativo.id),
  )
  const mensagens: MensagensDasFilas['documentos'][] = []
  for (const { id, chaveFonte } of ativos) {
    for (const documento of documentosPorChave.get(chaveFonte) ?? []) {
      if (papeis.get(id)?.has(documento.tipo)) continue
      mensagens.push({ imovelId: id, tipo: documento.tipo, url: documento.url })
    }
  }
  for (let i = 0; i < mensagens.length; i += MENSAGENS_POR_ENVIO) {
    await filaDocumentos.sendBatch(
      mensagens.slice(i, i + MENSAGENS_POR_ENVIO).map((body) => ({ body })),
    )
  }
  return mensagens.length
}

/** Imóveis (dos ids pedidos) que já têm matrícula ligada. */
export async function imoveisComMatricula(
  d1: D1Database,
  imovelIds: readonly string[],
): Promise<Set<string>> {
  const papeis = await papeisDosImoveis(d1, imovelIds)
  return new Set([...papeis].filter(([, conjunto]) => conjunto.has('matricula')).map(([id]) => id))
}
