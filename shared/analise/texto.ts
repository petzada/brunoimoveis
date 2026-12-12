// Frente B (analise.md §2). Stub do T0: a frente B troca o corpo sem mudar a assinatura.
// `extrairTexto(pdf)` devolve o texto de cada página (unpdf/pdf.js); página escaneada vai para
// transcrição. A frente A usa no indexador de editais SFI (coleta.md §2.2).

export interface PaginaDeTexto {
  /** Começa em 1. */
  numero: number
  texto: string
  /** A página era imagem e o texto veio da transcrição (analise.md §2). */
  transcrita: boolean
}

export async function extrairTexto(_pdf: ArrayBuffer | Uint8Array): Promise<PaginaDeTexto[]> {
  throw new Error('não implementado')
}
