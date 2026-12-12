// Uploads de edital (F8; preparo da fatia 4). Quem usa: a rota `POST /api/uploads` e o
// `GET /api/analises/:id` da frente B; a I2 lê o resultado (`/analisar`, `/analises/[id]`).
//
// Um upload é um `documento` do usuário (`origem = 'upload'`, `apagar_em` = retenção de 90 dias) +
// uma `analise` do usuário (`imovel_id` nulo). Tudo pela camada com dono: o usuário só vê os dele.
// A análise em si (extração, riscos) é a fila `analise` da B, no modo `imediato`.
import type { D1Database } from '@cloudflare/workers-types'
import { and, desc, eq, sql } from 'drizzle-orm'
import type { TipoDocumento } from '../contratos/dominio'
import {
  apagarUploadEm,
  motivoDaFalhaDoUpload,
  type EtapaDoUpload,
  type ResumoDoUpload,
  type SituacaoDoUpload,
} from '../contratos/upload'
import { analisePorId, criarAnalise, type LinhaAnalise } from './analises'
import { analiseDaLinha } from './conversores'
import { documentosPorIds, gravarDocumento } from './documentos'
import { doUsuario } from './dono'
import { analise, documento } from './schema'

export interface NovoUpload {
  /** `sha256DoConteudo(pdf)`; quem chama grava o PDF em `chaveDoPdf(sha256)` no R2. */
  sha256: string
  /** Padrão `edital` (F8: edital de qualquer leilão, inclusive judicial). */
  tipo?: TipoDocumento
  /** O link enviado (upload por link); nulo no arquivo. */
  urlOrigem?: string | null
  paginas?: number | null
  /** Versão do prompt que a análise vai usar (`analise.versao_prompt`). */
  versaoPrompt: string
}

export interface UploadRegistrado {
  analiseId: string
  documentoId: string
  /** `false`: o usuário já tinha enviado este mesmo PDF (o documento foi reaproveitado). */
  documentoNovo: boolean
}

/**
 * Registra o upload: grava (ou reaproveita, pelo `sha256` do mesmo usuário) o documento, renova a
 * retenção para 90 dias a partir de agora e cria a análise `pendente` dele. Quem chama enfileira
 * `analise` com `{ imovelId: null, documentoIds: [documentoId], modo: 'imediato', usuarioId }`.
 *
 * Antes de registrar de novo um PDF repetido, a rota pode consultar `analiseDeUploadDoDocumento`
 * e devolver a análise que já existe (decisão de produto: pedido #78).
 */
export async function registrarUpload(
  d1: D1Database,
  usuarioId: string,
  novo: NovoUpload,
  agora: Date = new Date(),
): Promise<UploadRegistrado> {
  if (!usuarioId) throw new Error('upload sem usuário')
  const apagarEm = apagarUploadEm(agora)
  const { documento: doc, novo: documentoNovo } = await gravarDocumento(d1, usuarioId, {
    tipo: novo.tipo ?? 'edital',
    origem: 'upload',
    urlOrigem: novo.urlOrigem ?? null,
    sha256: novo.sha256,
    paginas: novo.paginas ?? null,
    apagarEm,
  })
  if (!documentoNovo) {
    await doUsuario(d1, usuarioId).atualizar(documento, { apagarEm }, eq(documento.id, doc.id))
  }
  const analiseId = await criarAnalise(d1, usuarioId, {
    imovelId: null,
    documentoIds: [doc.id],
    versaoPrompt: novo.versaoPrompt,
  })
  return { analiseId, documentoId: doc.id, documentoNovo }
}

/** Análises de upload do usuário que usam este documento. */
function comDocumento(documentoId: string) {
  return sql`exists (select 1 from json_each(${analise.documentoIds}) where json_each.value = ${documentoId})`
}

/**
 * A análise mais nova do usuário sobre este documento que não falhou (rodando ou concluída), ou
 * `null`. Serve para a rota decidir se um PDF repetido precisa de outra análise.
 */
export async function analiseDeUploadDoDocumento(
  d1: D1Database,
  usuarioId: string,
  documentoId: string,
): Promise<LinhaAnalise | null> {
  const [linha] = await doUsuario(d1, usuarioId)
    .selecionar(analise, and(comDocumento(documentoId), sql`${analise.status} <> 'falhou'`))
    .orderBy(desc(analise.criadaEm), desc(analise.id))
    .limit(1)
  return linha ?? null
}

function etapaDo(linha: LinhaAnalise, textosProntos: boolean): EtapaDoUpload {
  if (linha.status === 'concluida') return 'concluida'
  if (linha.status === 'falhou') return 'falhou'
  return textosProntos ? 'analisando' : 'lendo_documento'
}

/**
 * Situação do upload para a tela (`GET /api/analises/:id`): etapa, documentos e, se concluída, a
 * análise no formato do contrato. `null` se a análise não é um upload deste usuário.
 */
export async function situacaoDoUpload(
  d1: D1Database,
  usuarioId: string,
  analiseId: string,
): Promise<SituacaoDoUpload | null> {
  const linha = await analisePorId(d1, usuarioId, analiseId)
  if (!linha) return null
  const documentos = await documentosPorIds(d1, usuarioId, linha.documentoIds)
  const textosProntos =
    documentos.length > 0 && documentos.every((doc) => doc.textoStatus === 'pronto')
  const apagarEm = documentos
    .map((doc) => doc.apagarEm)
    .filter((data): data is string => !!data)
    .sort()[0]
  const etapa = etapaDo(linha, textosProntos)
  return {
    analiseId: linha.id,
    etapa,
    motivoDaFalha: etapa === 'falhou' ? motivoDaFalhaDoUpload(linha.erro) : null,
    escaneado: documentos.some((doc) => (doc.paginasEscaneadas ?? 0) > 0),
    documentos: documentos.map((doc) => ({
      id: doc.id,
      tipo: doc.tipo as TipoDocumento,
      paginas: doc.paginas,
      paginasEscaneadas: doc.paginasEscaneadas,
      textoStatus: doc.textoStatus as 'pendente' | 'pronto' | 'falhou',
      urlOrigem: doc.urlOrigem,
    })),
    criadaEm: linha.criadaEm,
    concluidaEm: linha.concluidaEm,
    analise: linha.status === 'concluida' ? analiseDaLinha(linha) : null,
    apagarEm: apagarEm ?? null,
  }
}

/**
 * Os uploads do usuário, do mais novo para o mais velho (até `limite`, padrão 20, máximo 50: os ids
 * dos documentos vão num `IN`, e o D1 aceita até 100 variáveis por instrução).
 */
export async function uploadsDoUsuario(
  d1: D1Database,
  usuarioId: string,
  opcoes: { limite?: number } = {},
): Promise<ResumoDoUpload[]> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 20), 1), 50)
  const escopo = doUsuario(d1, usuarioId)
  const linhas = await escopo
    .selecionar(analise)
    .orderBy(desc(analise.criadaEm), desc(analise.id))
    .limit(limite)
  const primeiros = [...new Set(linhas.map((l) => l.documentoIds[0]).filter((id) => !!id))]
  const origens = new Map(
    (await documentosPorIds(d1, usuarioId, primeiros as string[])).map((doc) => [
      doc.id,
      doc.urlOrigem,
    ]),
  )
  return linhas.map((linha) => {
    const numero = linha.campos?.numero_edital
    return {
      analiseId: linha.id,
      status: linha.status as ResumoDoUpload['status'],
      criadaEm: linha.criadaEm,
      concluidaEm: linha.concluidaEm,
      numeroEdital:
        linha.status === 'concluida' && typeof numero?.valor === 'string' ? numero.valor : null,
      urlOrigem: (linha.documentoIds[0] && origens.get(linha.documentoIds[0])) ?? null,
    }
  })
}
