// `fetch` da coleta (coleta.md §1; contratos.md §3, `ContextoColeta`): User-Agent fixo, limite de
// taxa por domínio e detecção de bloqueio. Bloqueio (302 para o perfdrive, 403, captcha) lança
// `BloqueioDetectado`: a fonte para e a equipe é alertada. Nunca tentamos contornar.
import { BloqueioDetectado } from '../contratos/portas'

export const USER_AGENT = 'LeiloesBot/1.0 (+https://leiloes.marct.co/robo)'

/** Intervalo mínimo entre requisições ao mesmo domínio (coleta.md §1, item 4). */
export const INTERVALO_POR_DOMINIO_MS: Record<string, number> = {
  'venda-imoveis.caixa.gov.br': 1000,
}
/** Leiloeiros e qualquer outro domínio: 1 requisição a cada 2 s. */
export const INTERVALO_PADRAO_MS = 2000

/** Redirecionamentos seguidos à mão, sempre no mesmo domínio. */
const MAXIMO_DE_REDIRECIONAMENTOS = 3

const SINAIS_DE_BLOQUEIO = /perfdrive|captcha|radware|shieldsquare|cf-chl|challenge-platform/i

export interface OpcoesDoFetchDaColeta {
  /** `fetch` de verdade (Worker) ou simulado (testes). */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
  /** Espera `ms` milissegundos. Testes trocam por um relógio falso. */
  esperar?: (ms: number) => Promise<void>
  /** Relógio em ms. */
  agora?: () => number
  intervaloPorDominio?: Record<string, number>
  intervaloPadrao?: number
}

const esperarDeVerdade = (ms: number) => new Promise<void>((pronto) => setTimeout(pronto, ms))

function bloqueio(url: string, motivo: string): BloqueioDetectado {
  const { host, pathname } = new URL(url)
  return new BloqueioDetectado(`Bloqueio em ${host}${pathname}: ${motivo}`)
}

/**
 * Cria o `fetch` da coleta. Cada chamada espera o intervalo do domínio desde a anterior, manda o
 * User-Agent fixo, não segue redirecionamento sozinho (para ver o 302 do anti-bot) e examina a
 * resposta antes de devolver.
 */
export function criarFetchDaColeta(
  opcoes: OpcoesDoFetchDaColeta = {},
): (url: string, init?: RequestInit) => Promise<Response> {
  const buscar = opcoes.fetch ?? ((url: string, init?: RequestInit) => fetch(url, init))
  const esperar = opcoes.esperar ?? esperarDeVerdade
  const agora = opcoes.agora ?? Date.now
  const intervalos = opcoes.intervaloPorDominio ?? INTERVALO_POR_DOMINIO_MS
  const padrao = opcoes.intervaloPadrao ?? INTERVALO_PADRAO_MS
  const ultimaPorDominio = new Map<string, number>()

  async function umaRequisicao(url: string, init?: RequestInit): Promise<Response> {
    const { host } = new URL(url)
    const intervalo = intervalos[host] ?? padrao
    const ultima = ultimaPorDominio.get(host)
    if (ultima !== undefined) {
      const falta = ultima + intervalo - agora()
      if (falta > 0) await esperar(falta)
    }
    ultimaPorDominio.set(host, agora())
    const cabecalhos = new Headers(init?.headers)
    cabecalhos.set('user-agent', USER_AGENT)
    return buscar(url, { ...init, headers: cabecalhos, redirect: 'manual' })
  }

  return async function fetchDaColeta(url: string, init?: RequestInit): Promise<Response> {
    let atual = url
    for (let saltos = 0; ; saltos++) {
      const resposta = await umaRequisicao(atual, init)
      if (resposta.status >= 300 && resposta.status < 400) {
        const destino = resposta.headers.get('location') ?? ''
        if (SINAIS_DE_BLOQUEIO.test(destino)) {
          throw bloqueio(atual, `${resposta.status} para ${new URL(destino, atual).host}`)
        }
        const proximo = destino ? new URL(destino, atual) : null
        if (!proximo || proximo.host !== new URL(atual).host) {
          throw new Error(`Redirecionamento inesperado (${resposta.status}) em ${atual}`)
        }
        if (saltos >= MAXIMO_DE_REDIRECIONAMENTOS) {
          throw new Error(`Redirecionamentos demais a partir de ${url}`)
        }
        atual = proximo.toString()
        continue
      }
      if (resposta.status === 403) throw bloqueio(atual, '403')
      if (resposta.status === 429) throw bloqueio(atual, '429 (limite de taxa da fonte)')
      const tipo = resposta.headers.get('content-type') ?? ''
      // A página de desafio do anti-bot pode vir com qualquer status (200, 503…): olha o HTML sempre.
      if (tipo.includes('text/html')) {
        const corpo = await resposta.clone().text()
        if (SINAIS_DE_BLOQUEIO.test(corpo)) throw bloqueio(atual, 'página de captcha/anti-bot')
      }
      return resposta
    }
  }
}
