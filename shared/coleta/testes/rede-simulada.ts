// Rede simulada dos testes da coleta: nenhuma requisição sai da máquina (AGENTS.md regra 8).
import { CP1252_80_9F } from '../caixa'

/** Texto → bytes em windows-1252, como a Caixa serve o CSV (a fixture fica em UTF-8 no git). */
export function codificarCp1252(texto: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(texto.length))
  for (let i = 0; i < texto.length; i++) {
    const codigo = texto.charCodeAt(i)
    const especial = CP1252_80_9F.indexOf(texto[i]!)
    if (codigo < 0x80 || (codigo >= 0xa0 && codigo <= 0xff)) bytes[i] = codigo
    else if (especial >= 0) bytes[i] = 0x80 + especial
    else throw new Error(`caractere fora do windows-1252: ${texto[i]}`)
  }
  return bytes
}

export type Rota = (url: string, init?: RequestInit) => Response | Promise<Response>

export interface RedeSimulada {
  fetch: (url: string, init?: RequestInit) => Promise<Response>
  /** URLs pedidas, na ordem. */
  pedidas: string[]
  /** User-Agent de cada pedido. */
  agentes: (string | null)[]
}

/** `fetch` que responde pelas rotas (URL exata); fora delas, 404. */
export function redeSimulada(rotas: Record<string, Rota>): RedeSimulada {
  const pedidas: string[] = []
  const agentes: (string | null)[] = []
  return {
    pedidas,
    agentes,
    async fetch(url, init) {
      pedidas.push(url)
      agentes.push(new Headers(init?.headers).get('user-agent'))
      const rota = rotas[url]
      return rota ? rota(url, init) : new Response('não encontrado', { status: 404 })
    },
  }
}

/** Espera que não espera (o relógio é controlado pelo teste). */
export const semEspera = async () => {}
