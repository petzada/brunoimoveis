// Frente B (analise.md §2). Stub do T0: a frente B troca o corpo sem mudar a assinatura.
// `extrairTexto(pdf)` devolve o texto de cada página (unpdf/pdf.js); página escaneada vai para
// transcrição. A frente A usa no indexador de editais SFI (coleta.md §2.2), sem transcritor (os
// editais SFI têm texto). O preparo serial da fatia 2 acrescentou `opcoes.transcrever` (opcional,
// contratos.md §3).
import type { Transcritor } from '../contratos/portas'

export interface PaginaDeTexto {
  /** Começa em 1. */
  numero: number
  texto: string
  /** A página era imagem e o texto veio da transcrição (analise.md §2). */
  transcrita: boolean
}

export interface OpcoesDeExtracao {
  /** Transcreve as páginas escaneadas. Sem ele, a página fica com o pouco texto que tiver. */
  transcritor?: Transcritor
}

export async function extrairTexto(
  _pdf: ArrayBuffer | Uint8Array,
  _opcoes: OpcoesDeExtracao = {},
): Promise<PaginaDeTexto[]> {
  throw new Error('não implementado')
}
