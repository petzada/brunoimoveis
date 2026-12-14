// Textos legais das páginas públicas `/termos` e `/privacidade` (frente I1, fatia 5; D12, contrato em
// `shared/contratos/legal.ts`). A frente G entrega `docs/legal/documentos.json`; aqui fica só a camada
// de dados: validar o JSON, separar os documentos de cada página e montar o sumário dos títulos.
//
// As páginas (mockup aprovado `docs/telas/fatia5-conta-perfis-glossario-painel.html`, fatia 7)
// importam o JSON, passam por `lerDocumentosLegais` e renderizam o markdown com as âncoras do sumário.
import {
  DOCUMENTOS_LEGAIS,
  PAGINA_DO_DOCUMENTO_LEGAL,
  documentosLegaisSchema,
  type ChaveDocumentoLegal,
  type DocumentoLegal,
} from '@shared/contratos/legal'
import { VERSAO_ACEITE_LISTA } from '@shared/contratos/aceite'

export type PaginaLegal = (typeof PAGINA_DO_DOCUMENTO_LEGAL)[ChaveDocumentoLegal]

export type DocumentosLegais = Record<ChaveDocumentoLegal, DocumentoLegal>

/**
 * Valida o `docs/legal/documentos.json` e devolve os documentos por chave. Erro com a lista de
 * problemas se o arquivo não seguir `documentosLegaisSchema` ou se a versão da política de
 * privacidade não for a `VERSAO_ACEITE_LISTA` (a pessoa da lista de espera aceitou essa versão).
 */
export function lerDocumentosLegais(bruto: unknown): DocumentosLegais {
  const lido = documentosLegaisSchema.safeParse(bruto)
  if (!lido.success) {
    const problemas = lido.error.issues.map((p) => `${p.path.join('.') || '(raiz)'}: ${p.message}`)
    throw new Error(`docs/legal/documentos.json inválido: ${problemas.join('; ')}`)
  }
  const porChave = Object.fromEntries(lido.data.map((doc) => [doc.chave, doc])) as DocumentosLegais
  if (porChave.privacidade.versao !== VERSAO_ACEITE_LISTA) {
    throw new Error(
      `a política de privacidade está na versão ${porChave.privacidade.versao}, mas o aceite da lista ` +
        `de espera grava ${VERSAO_ACEITE_LISTA} (shared/contratos/aceite.ts): as duas mudam juntas`,
    )
  }
  return porChave
}

/**
 * Documentos de uma página, na ordem do contrato: `/termos` = termos de uso e o aviso;
 * `/privacidade` = política de privacidade e a LIA.
 */
export function documentosDaPagina(docs: DocumentosLegais, pagina: PaginaLegal): DocumentoLegal[] {
  return DOCUMENTOS_LEGAIS.filter((chave) => PAGINA_DO_DOCUMENTO_LEGAL[chave] === pagina).map(
    (chave) => docs[chave],
  )
}

/** Âncora de um título: minúsculas, sem acento, palavras separadas por `-` ("Seus direitos" → `seus-direitos`). */
export function ancoraDoTitulo(titulo: string): string {
  return (
    titulo
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[*_`~[\]()]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'secao'
  )
}

export interface ItemDoSumario {
  /** 2 para `##`, 3 para `###`. */
  nivel: 2 | 3
  /** Texto do título, sem a marcação de ênfase do markdown. */
  titulo: string
  /** `id` do título na página (único: repetidos ganham `-2`, `-3`...). */
  ancora: string
}

/**
 * Sumário de um texto em markdown: os títulos `##` e `###` fora de blocos de código. O `#` (título do
 * documento) fica de fora, porque a página já mostra o `titulo` do documento.
 */
export function sumarioDoMarkdown(md: string, usadas = new Map<string, number>()): ItemDoSumario[] {
  const itens: ItemDoSumario[] = []
  let dentroDeCodigo = false
  for (const linha of md.split(/\r?\n/)) {
    if (/^\s{0,3}(```|~~~)/.test(linha)) {
      dentroDeCodigo = !dentroDeCodigo
      continue
    }
    if (dentroDeCodigo) continue
    const titulo = /^\s{0,3}(#{2,3})\s+(.+?)\s*#*\s*$/.exec(linha)
    if (!titulo) continue
    const texto = titulo[2].replace(/[*_`]/g, '').trim()
    if (!texto) continue
    const base = ancoraDoTitulo(texto)
    const vezes = (usadas.get(base) ?? 0) + 1
    usadas.set(base, vezes)
    itens.push({
      nivel: titulo[1].length as 2 | 3,
      titulo: texto,
      ancora: vezes === 1 ? base : `${base}-${vezes}`,
    })
  }
  return itens
}

export interface SecaoDaPagina {
  documento: DocumentoLegal
  /** Âncora do documento inteiro (o aviso e a LIA entram como seções da página). */
  ancora: string
  sumario: ItemDoSumario[]
}

/**
 * O que a página de texto precisa: os documentos dela com âncoras únicas na página toda (o sumário
 * da esquerda no desktop e o recolhido no celular, segundo o mockup em aprovação) e a versão
 * mostrada no topo (a do primeiro documento).
 */
export function conteudoDaPaginaLegal(
  docs: DocumentosLegais,
  pagina: PaginaLegal,
): { versao: string; secoes: SecaoDaPagina[] } {
  const usadas = new Map<string, number>()
  const secoes = documentosDaPagina(docs, pagina).map((documento, i) => {
    // O aviso e a LIA entram como seções com âncora fixa (`/termos#aviso`, `/privacidade#lia`): os
    // textos linkam essas âncoras. O documento principal usa o título.
    const base = i === 0 ? ancoraDoTitulo(documento.titulo) : documento.chave
    const vezes = (usadas.get(base) ?? 0) + 1
    usadas.set(base, vezes)
    return {
      documento,
      ancora: vezes === 1 ? base : `${base}-${vezes}`,
      sumario: sumarioDoMarkdown(documento.textoMd, usadas),
    }
  })
  return { versao: secoes[0].documento.versao, secoes }
}
