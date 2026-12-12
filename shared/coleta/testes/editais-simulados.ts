// Editais SFI simulados para os testes (nenhuma requisição sai da máquina; AGENTS.md regra 8). O PDF
// é um falso (`%PDF-` + o número) e o `extrairTexto` falso devolve as páginas da fixture sintética
// daquele número: a extração de verdade é da frente B.
import edital0001 from '../../../fixtures/coleta/edital-sfi-00010226.sintetico.txt?raw'
import edital0003 from '../../../fixtures/coleta/edital-sfi-00030226.sintetico.txt?raw'
import { urlDoEditalSfi } from '../editais-sfi'
import type { ExtrairTexto } from '../indexador-sfi'
import type { Rota } from './rede-simulada'

/** Texto (páginas separadas por `\f`) de cada edital sintético. */
export const TEXTOS_DOS_EDITAIS: Record<string, string> = {
  '00010226': edital0001,
  '00030226': edital0003,
}

/** Bytes de um PDF falso que identifica o edital (ou outro documento). */
export function pdfFalso(marca: string): Uint8Array<ArrayBuffer> {
  const texto = `%PDF-1.4\n% sintetico ${marca}\n%%EOF\n`
  const bytes = new Uint8Array(new ArrayBuffer(texto.length))
  for (let i = 0; i < texto.length; i++) bytes[i] = texto.charCodeAt(i)
  return bytes
}

/** `extrairTexto` falso: lê a marca do PDF falso e devolve as páginas da fixture. */
export const extrairTextoFalso: ExtrairTexto = async (pdf) => {
  const marca = /sintetico (\S+)/.exec(new TextDecoder().decode(pdf))?.[1] ?? ''
  const texto = TEXTOS_DOS_EDITAIS[marca]
  if (texto === undefined) throw new Error(`PDF sem texto simulado: ${marca}`)
  return texto.split('\f').map((pagina, i) => ({ numero: i + 1, texto: pagina, transcrita: false }))
}

/** Rotas que servem os editais pedidos (HEAD sem corpo, GET com o PDF falso). */
export function rotasDosEditais(numeros: string[]): Record<string, Rota> {
  return Object.fromEntries(
    numeros.map((numero) => [
      urlDoEditalSfi(numero),
      (_url: string, init?: RequestInit) =>
        init?.method === 'HEAD'
          ? new Response(null, { status: 200, headers: { 'content-type': 'application/pdf' } })
          : new Response(pdfFalso(numero), { headers: { 'content-type': 'application/pdf' } }),
    ]),
  )
}
