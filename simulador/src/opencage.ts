// Simulador do OpenCage (fallback online da geocodificação, frente A; coleta.md §7). Determinístico.
//
// Rota: `GET <prefixo>/json?q=&key=&countrycode=br&limit=1` (o cliente usa
// `enderecoDoServico(env, 'opencage')` = `<simulador>/opencage/geocode/v1`). Chave em `key`.
//
// Resposta:
// 1. o primeiro ROTEIRO cujo `quando.contem` aparece no `q` (sem caixa): coordenada e tipo fixos,
//    nenhum resultado, ou um erro HTTP (402 cota do dia esgotada, 403 chave suspensa, 429 rápido demais);
// 2. sem roteiro: um ponto dentro de São Paulo derivado do hash do `q`, `_type: 'building'`,
//    confiança 9.
import { hashCurto } from './anthropic'

export interface RoteiroOpencage {
  quando?: { contem?: string }
  /** `_type` do OpenCage: `building`, `road`, `postcode`, `neighbourhood`, `city`… */
  resultado?: { lat: number; lng: number; tipo?: string; confianca?: number }
  semResultado?: boolean
  erro?: { status: 402 | 403 | 429 | 503 }
}

const MENSAGENS: Record<number, string> = {
  400: 'invalid request',
  401: 'invalid API key',
  402: 'quota exceeded',
  403: 'disabled API key',
  429: 'too many requests',
  503: 'service unavailable',
}

function corpoOpencage(status: number, resultados: unknown[]) {
  return {
    documentation: 'https://opencagedata.com/api',
    licenses: [{ name: 'see attribution guide', url: 'https://opencagedata.com/credits' }],
    rate: { limit: 2500, remaining: 2499, reset: 1767225600 },
    results: resultados,
    status: { code: status, message: status === 200 ? 'OK' : (MENSAGENS[status] ?? 'erro') },
    stay_informed: { blog: 'https://blog.opencagedata.com' },
    thanks: 'For using an OpenCage API',
    timestamp: { created_http: 'Sat, 12 Dec 2026 08:00:00 GMT', created_unix: 1796976000 },
    total_results: resultados.length,
  }
}

const resposta = (status: number, resultados: unknown[] = []) =>
  Response.json(corpoOpencage(status, resultados), { status })

/** Ponto sintético dentro da cidade de São Paulo, estável para o mesmo endereço. */
export function pontoSimulado(q: string): { lat: number; lng: number } {
  const hash = parseInt(hashCurto(q.toLowerCase()), 16)
  const lat = -23.7 + ((hash % 1000) / 1000) * 0.3 // −23,70 … −23,40
  const lng = -46.8 + ((Math.floor(hash / 1000) % 1000) / 1000) * 0.4 // −46,80 … −46,40
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) }
}

export function tratarOpencage(
  pedido: Request,
  caminho: string,
  url: URL,
  roteiros: RoteiroOpencage[],
  chaveEsperada: string,
): Response {
  if (pedido.method !== 'GET' || caminho !== '/geocode/v1/json') {
    return resposta(404)
  }
  if (url.searchParams.get('key') !== chaveEsperada) return resposta(401)
  const q = (url.searchParams.get('q') ?? '').trim()
  if (!q) return resposta(400)
  const roteiro = roteiros.find(
    (item) => !item.quando?.contem || q.toLowerCase().includes(item.quando.contem.toLowerCase()),
  )
  if (roteiro?.erro) return resposta(roteiro.erro.status)
  if (roteiro?.semResultado) return resposta(200)
  const ponto = roteiro?.resultado ?? pontoSimulado(q)
  const tipo = roteiro?.resultado?.tipo ?? 'building'
  return resposta(200, [
    {
      components: {
        'ISO_3166-1_alpha-2': 'BR',
        _category: tipo === 'building' ? 'building' : 'place',
        _type: tipo,
        city: 'São Paulo',
        country: 'Brasil',
        country_code: 'br',
        state: 'São Paulo',
        state_code: 'SP',
      },
      confidence: roteiro?.resultado?.confianca ?? 9,
      formatted: q,
      geometry: { lat: ponto.lat, lng: ponto.lng },
    },
  ])
}
