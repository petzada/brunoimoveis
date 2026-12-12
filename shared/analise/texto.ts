// Texto de um PDF, página a página (analise.md §2, B1). Quem usa: a fila `analise` (frente B, antes
// de analisar) e o indexador de editais SFI (frente A, coleta.md §2.2, sem transcritor).
//
// - Texto nativo pelo unpdf (pdf.js serverless; roda no Worker).
// - Página com menos de 200 caracteres é ESCANEADA. Com um `Transcritor` (porta de
//   `shared/contratos/portas.ts`), o texto dela vem da transcrição e sai com `transcrita: true`. Sem
//   transcritor (ou com a flag `transcricao_llm` desligada no motor), ela sai com o pouco texto que
//   tiver e `escaneada: true`: a análise segue com o que houver e sinaliza (pedido serial #52).
// - Fallback: se o unpdf falhar no PDF inteiro, `opcoes.fallback` (no motor, o `toMarkdown` do
//   Workers AI) devolve o texto de cada página.
// O texto devolvido ainda NÃO está mascarado: passe por `mascararPII` antes de qualquer LLM.
import { extractText, getDocumentProxy } from 'unpdf'
import type { Transcritor } from '../contratos/portas'

/** Abaixo disso a página é tratada como imagem (analise.md §2). */
export const MINIMO_DE_CARACTERES = 200

export interface PaginaDeTexto {
  /** Começa em 1. */
  numero: number
  texto: string
  /** A página era imagem e o texto veio da transcrição (analise.md §2). */
  transcrita: boolean
  /** A página tem menos de 200 caracteres de texto nativo (imagem). */
  escaneada: boolean
}

export interface OpcoesDeExtracao {
  /** Transcreve as páginas escaneadas. Sem ele, a página fica com o pouco texto que tiver. */
  transcritor?: Transcritor
  /** Texto por página quando o unpdf não abre o PDF (no motor: `toMarkdown` do Workers AI). */
  fallback?: (pdf: Uint8Array) => Promise<string[]>
  /** Custo da transcrição (US$), para quem grava o `custo_ia`. */
  aoTranscrever?: (custoUsd: number, paginas: number[]) => void
}

const comoBytes = (pdf: ArrayBuffer | Uint8Array) =>
  pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf)

/** Texto útil (sem espaços) da página. */
export function caracteresUteis(texto: string): number {
  return texto.replace(/\s+/g, '').length
}

async function textoNativo(pdf: Uint8Array, opcoes: OpcoesDeExtracao): Promise<string[]> {
  try {
    // O pdf.js pode transferir o buffer: trabalha numa cópia para o transcritor ainda ter o PDF.
    const documento = await getDocumentProxy(new Uint8Array(pdf))
    const { text } = await extractText(documento, { mergePages: false })
    return text
  } catch (erro) {
    if (!opcoes.fallback) throw erro
    return opcoes.fallback(pdf)
  }
}

export async function extrairTexto(
  pdf: ArrayBuffer | Uint8Array,
  opcoes: OpcoesDeExtracao = {},
): Promise<PaginaDeTexto[]> {
  const bytes = comoBytes(pdf)
  const nativo = await textoNativo(bytes, opcoes)
  const paginas: PaginaDeTexto[] = nativo.map((texto, i) => {
    const limpo = texto.replace(/[ \t]+\n/g, '\n').trim()
    return {
      numero: i + 1,
      texto: limpo,
      transcrita: false,
      escaneada: caracteresUteis(limpo) < MINIMO_DE_CARACTERES,
    }
  })

  const escaneadas = paginas.filter((pagina) => pagina.escaneada).map((pagina) => pagina.numero)
  if (escaneadas.length === 0 || !opcoes.transcritor) return paginas

  const { paginas: transcritas, custoUsd } = await opcoes.transcritor.transcrever({
    pdf: new Uint8Array(bytes),
    paginas: escaneadas,
  })
  opcoes.aoTranscrever?.(custoUsd, escaneadas)
  for (const { numero, texto } of transcritas) {
    const pagina = paginas[numero - 1]
    if (!pagina || !pagina.escaneada || caracteresUteis(texto) === 0) continue
    pagina.texto = texto.trim()
    pagina.transcrita = true
  }
  return paginas
}

/** Páginas escaneadas que ficaram sem transcrição (texto incompleto do documento). */
export function paginasSemTexto(paginas: PaginaDeTexto[]): number[] {
  return paginas.filter((p) => p.escaneada && !p.transcrita).map((p) => p.numero)
}

/**
 * Número de páginas do PDF (para o teto de 300 do upload, operacao.md §5), sem extrair o texto.
 * `null` se o pdf.js não abre o arquivo (quem chama decide: a extração ainda tenta o fallback).
 */
export async function contarPaginas(pdf: ArrayBuffer | Uint8Array): Promise<number | null> {
  try {
    const documento = await getDocumentProxy(new Uint8Array(comoBytes(pdf)))
    return documento.numPages
  } catch {
    return null
  }
}
