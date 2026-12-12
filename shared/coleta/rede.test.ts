import { describe, expect, it } from 'vitest'
import { BloqueioDetectado } from '../contratos/portas'
import { criarFetchDaColeta, USER_AGENT } from './rede'
import { redeSimulada, semEspera } from './testes/rede-simulada'

const CSV = 'https://venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_SP.csv'

describe('fetch da coleta', () => {
  it('manda o User-Agent fixo e não segue redirecionamento sozinho', async () => {
    let redirecionamento: RequestRedirect | undefined
    const rede = redeSimulada({
      [CSV]: (_url, init) => {
        redirecionamento = init?.redirect
        return new Response('ok')
      },
    })
    const buscar = criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera })
    expect(await (await buscar(CSV)).text()).toBe('ok')
    expect(rede.agentes).toEqual([USER_AGENT])
    expect(redirecionamento).toBe('manual')
  })

  it('302 para o perfdrive é bloqueio', async () => {
    const rede = redeSimulada({
      [CSV]: () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://validate.perfdrive.com/?ssa=1&ssb=2' },
        }),
    })
    const buscar = criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera })
    await expect(buscar(CSV)).rejects.toThrow(BloqueioDetectado)
    await expect(buscar(CSV)).rejects.toThrow(/302 para validate\.perfdrive\.com/)
  })

  it('403, 429 e página de captcha são bloqueio', async () => {
    for (const resposta of [
      () => new Response('proibido', { status: 403 }),
      () => new Response('devagar', { status: 429 }),
      () =>
        new Response('<html><div class="g-recaptcha">captcha</div></html>', {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    ]) {
      const rede = redeSimulada({ [CSV]: resposta })
      const buscar = criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera })
      await expect(buscar(CSV)).rejects.toThrow(BloqueioDetectado)
    }
  })

  it('segue redirecionamento no mesmo domínio e recusa outro domínio', async () => {
    const outro = 'https://venda-imoveis.caixa.gov.br/listaweb/novo.csv'
    const rede = redeSimulada({
      [CSV]: () => new Response(null, { status: 301, headers: { location: '/listaweb/novo.csv' } }),
      [outro]: () => new Response('novo'),
    })
    const buscar = criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera })
    expect(await (await buscar(CSV)).text()).toBe('novo')

    const fora = redeSimulada({
      [CSV]: () =>
        new Response(null, { status: 302, headers: { location: 'https://outro.exemplo/x' } }),
    })
    const buscarFora = criarFetchDaColeta({ fetch: fora.fetch, esperar: semEspera })
    await expect(buscarFora(CSV)).rejects.toThrow(/Redirecionamento inesperado/)
  })

  it('espera o intervalo do domínio entre requisições (Caixa 1 s, demais 2 s)', async () => {
    let relogio = 0
    const esperas: number[] = []
    const rede = redeSimulada({
      [CSV]: () => new Response('a'),
      'https://leiloeiro.exemplo/lote': () => new Response('b'),
    })
    const buscar = criarFetchDaColeta({
      fetch: rede.fetch,
      agora: () => relogio,
      esperar: async (ms) => {
        esperas.push(ms)
        relogio += ms
      },
    })
    await buscar(CSV)
    relogio += 300
    await buscar(CSV)
    await buscar('https://leiloeiro.exemplo/lote')
    await buscar('https://leiloeiro.exemplo/lote')
    expect(esperas).toEqual([700, 2000])
  })
})

describe('página de desafio com status de erro (revisão do PR #2)', () => {
  it('503 com HTML de desafio do anti-bot é bloqueio, não falha comum', async () => {
    const rede = redeSimulada({
      [CSV]: () =>
        new Response('<html><script src="/cdn-cgi/challenge-platform/x.js"></script></html>', {
          status: 503,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    })
    const buscar = criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera })
    await expect(buscar(CSV)).rejects.toThrow(BloqueioDetectado)
  })
})
