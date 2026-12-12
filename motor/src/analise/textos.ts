// Texto dos documentos (analise.md §2–§3, B1): para cada documento com `texto_status = pendente`, lê
// o PDF do R2, extrai o texto, transcreve as páginas escaneadas (só com a flag `transcricao_llm`),
// mascara a PII, cifra o mapa e grava `textos/{sha256}.json`; depois grava `paginas`,
// `paginas_escaneadas`, `texto_r2_key` e `texto_status` no documento.
import type { R2Bucket } from '@cloudflare/workers-types'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import {
  chaveDoTexto,
  textoDoDocumentoSchema,
  type TextoDoDocumento,
} from '../../../shared/contratos/arquivos'
import type { TipoDocumento } from '../../../shared/contratos/dominio'
import type { ChaveFlag } from '../../../shared/contratos/flags'
import type { Transcritor } from '../../../shared/contratos/portas'
import {
  paginasSemTextoDoGuardado,
  type DocumentoComAvisos,
} from '../../../shared/analise/analisar'
import { cifrarMapa, mascararPII } from '../../../shared/analise/pii'
import { extrairTexto } from '../../../shared/analise/texto'
import { gravarTextoDoDocumento, type LinhaDocumento } from '../../../shared/db/documentos'
import { flagLigada } from '../../../shared/flags'

/**
 * Flag da transcrição por LLM (pedido serial #52). Ainda fora de `ChaveFlag` (contrato serial): a
 * leitura vale como desligada enquanto a semente não existir.
 */
export const FLAG_TRANSCRICAO = 'transcricao_llm' as ChaveFlag

export async function transcricaoLigada(d1: AmbienteDoMotor['DB']): Promise<boolean> {
  return flagLigada(d1, FLAG_TRANSCRICAO)
}

export interface DependenciasDoTexto {
  /** Só com a flag `transcricao_llm` ligada (quem monta decide). */
  transcritor?: Transcritor
  /** Fallback do unpdf (Workers AI `toMarkdown`). */
  fallback?: (pdf: Uint8Array) => Promise<string[]>
}

/** `toMarkdown` do Workers AI como fallback (o documento inteiro vira uma "página"). */
export function fallbackDoWorkersAi(ambiente: Pick<AmbienteDoMotor, 'AI'>) {
  if (!ambiente.AI) return undefined
  return async (pdf: Uint8Array): Promise<string[]> => {
    const ai = ambiente.AI as unknown as {
      toMarkdown(arquivos: { name: string; blob: Blob }[]): Promise<{ data?: string }[]>
    }
    const [resultado] = await ai.toMarkdown([
      { name: 'documento.pdf', blob: new Blob([pdf as unknown as BlobPart], { type: 'application/pdf' }) },
    ])
    return [resultado?.data ?? '']
  }
}

async function lerTextoGuardado(arquivos: R2Bucket, chave: string): Promise<TextoDoDocumento> {
  const objeto = await arquivos.get(chave)
  if (!objeto) throw new Error(`texto ${chave} não está no R2`)
  return textoDoDocumentoSchema.parse(await objeto.json())
}

/** Extrai, mascara e grava o texto de um documento pendente. Devolve o texto guardado. */
export async function prepararTexto(
  ambiente: Pick<AmbienteDoMotor, 'DB' | 'ARQUIVOS' | 'CHAVE_CIFRA_PII'>,
  usuarioId: string | null,
  documento: LinhaDocumento,
  dependencias: DependenciasDoTexto,
  log: (evento: string, dados?: Record<string, unknown>) => void = () => {},
): Promise<TextoDoDocumento | null> {
  const objeto = await ambiente.ARQUIVOS.get(documento.r2Key)
  if (!objeto) throw new Error(`PDF ${documento.id} não está no R2`)
  const pdf = new Uint8Array(await objeto.arrayBuffer())
  let paginas
  try {
    paginas = await extrairTexto(pdf, {
      transcritor: dependencias.transcritor,
      fallback: dependencias.fallback,
    })
  } catch (erro) {
    log('texto_falhou', {
      documentoId: documento.id,
      erro: erro instanceof Error ? erro.message : String(erro),
    })
    await gravarTextoDoDocumento(ambiente.DB, usuarioId, documento.id, {
      paginas: 0,
      paginasEscaneadas: 0,
      textoR2Key: null,
      textoStatus: 'falhou',
    })
    return null
  }
  const { paginas: mascaradas, mapa } = mascararPII(paginas.map((p) => p.texto))
  const texto: TextoDoDocumento = {
    paginas: mascaradas,
    escaneadas: paginas.filter((p) => p.transcrita).map((p) => p.numero),
    mapaCifrado: await cifrarMapa(mapa, documento.sha256, ambiente.CHAVE_CIFRA_PII),
  }
  const chave = chaveDoTexto(documento.sha256)
  await ambiente.ARQUIVOS.put(chave, JSON.stringify(textoDoDocumentoSchema.parse(texto)), {
    httpMetadata: { contentType: 'application/json' },
  })
  const escaneadas = paginas.filter((p) => p.escaneada).length
  await gravarTextoDoDocumento(ambiente.DB, usuarioId, documento.id, {
    paginas: paginas.length,
    paginasEscaneadas: escaneadas,
    textoR2Key: chave,
    textoStatus: 'pronto',
  })
  const semTexto = paginas.filter((p) => p.escaneada && !p.transcrita).length
  if (semTexto > 0) log('paginas_sem_texto', { documentoId: documento.id, paginas: semTexto })
  return texto
}

/**
 * Documentos prontos para a análise (texto mascarado + páginas sem texto). Prepara o texto dos
 * pendentes; os que falharam ficam de fora. A ordem segue `documentos`.
 */
export async function documentosParaAnalise(
  ambiente: Pick<AmbienteDoMotor, 'DB' | 'ARQUIVOS' | 'CHAVE_CIFRA_PII'>,
  usuarioId: string | null,
  documentos: LinhaDocumento[],
  dependencias: DependenciasDoTexto,
  log?: (evento: string, dados?: Record<string, unknown>) => void,
): Promise<DocumentoComAvisos[]> {
  const prontos: DocumentoComAvisos[] = []
  for (const documento of documentos) {
    let texto: TextoDoDocumento | null = null
    if (documento.textoStatus === 'pronto' && documento.textoR2Key) {
      texto = await lerTextoGuardado(ambiente.ARQUIVOS, documento.textoR2Key)
    } else if (documento.textoStatus === 'pendente') {
      texto = await prepararTexto(ambiente, usuarioId, documento, dependencias, log)
    }
    if (!texto) continue
    prontos.push({
      id: documento.id,
      tipo: documento.tipo as TipoDocumento,
      paginas: texto.paginas,
      paginasSemTexto: paginasSemTextoDoGuardado(texto),
    })
  }
  return prontos
}
