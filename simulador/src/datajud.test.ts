// Simuladores da fatia 3 (DataJud e OpenCage), pelo `fetch` do simulador em memória: é assim que as
// frentes D e A testam sem chamar o serviço real (AGENTS.md regra 8).
import { describe, expect, it } from 'vitest'
import { respostaDatajudSchema } from '../../shared/contratos/mercado'
import { simuladorEmMemoria } from './memoria'

const BASE = 'https://simulador.teste'
const NUMERO = '12345678920208260100'

function buscarNoDatajud(
  sim: ReturnType<typeof simuladorEmMemoria>,
  tribunal: string,
  numero = NUMERO,
  chave = 'simulador',
) {
  return sim.fetch(`${BASE}/datajud/api_publica_${tribunal}/_search`, {
    method: 'POST',
    headers: { authorization: `APIKey ${chave}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: { match: { numeroProcesso: numero } } }),
  })
}

describe('simulador do DataJud', () => {
  it('sem roteiro: processo encontrado, no formato da API (validado pelo contrato)', async () => {
    const sim = simuladorEmMemoria()
    const resposta = await buscarNoDatajud(sim, 'tjsp')
    expect(resposta.status).toBe(200)
    const corpo = respostaDatajudSchema.parse(await resposta.json())
    expect(corpo.hits.total?.value).toBe(1)
    const fonte = corpo.hits.hits[0]!._source
    expect(fonte.numeroProcesso).toBe(NUMERO)
    expect(fonte.tribunal).toBe('TJSP')
    expect(fonte.classe?.nome).toBeTruthy()
    // Movimentos fora de ordem, como a API pode mandar.
    const datas = fonte.movimentos!.map((m) => m.dataHora)
    expect(datas).not.toEqual([...datas].sort())
  })

  it('roteiros: não encontrado (200, zero hits) ≠ fora do ar (503) ≠ tempo esgotado (504)', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        datajud: [
          { quando: { numero: '0000001-00.2020.8.26.0100' }, resultado: 'nao_encontrado' },
          { quando: { tribunal: 'trt2' }, resultado: 'fora_do_ar' },
          { quando: { tribunal: 'trf3' }, resultado: 'tempo_esgotado' },
          {
            quando: { tribunal: 'tjrj' },
            resultado: 'encontrado',
            processo: { classe: 'Usucapião' },
          },
        ],
      },
    })
    const inexistente = await buscarNoDatajud(sim, 'tjsp', '00000010020208260100')
    expect(inexistente.status).toBe(200)
    expect(respostaDatajudSchema.parse(await inexistente.json()).hits.hits).toEqual([])

    const foraDoAr = await buscarNoDatajud(sim, 'trt2')
    expect(foraDoAr.status).toBe(503)
    expect(foraDoAr.headers.get('content-type')).toContain('text/html')
    expect((await buscarNoDatajud(sim, 'trf3')).status).toBe(504)

    const rj = respostaDatajudSchema.parse(await (await buscarNoDatajud(sim, 'tjrj')).json())
    expect(rj.hits.hits[0]!._source.classe?.nome).toBe('Usucapião')
  })

  it('alias desconhecido → 404 do Elasticsearch; chave errada → 401; sem número → 400', async () => {
    const sim = simuladorEmMemoria()
    const alias = await buscarNoDatajud(sim, 'tjxx')
    expect(alias.status).toBe(404)
    expect(JSON.stringify(await alias.json())).toContain('index_not_found_exception')
    expect((await buscarNoDatajud(sim, 'tjsp', NUMERO, 'outra')).status).toBe(401)
    expect((await buscarNoDatajud(sim, 'tjsp', '123')).status).toBe(400)
  })

  it('roteiros podem ser trocados em tempo de teste', async () => {
    const sim = simuladorEmMemoria()
    await sim.roteirizar({ datajud: [{ resultado: 'fora_do_ar' }] })
    expect((await buscarNoDatajud(sim, 'tjsp')).status).toBe(503)
    expect((await sim.roteiros()).anthropic).toEqual([])
  })
})

describe('simulador do OpenCage', () => {
  const geocodificar = (
    sim: ReturnType<typeof simuladorEmMemoria>,
    q: string,
    chave = 'simulador',
  ) =>
    sim.fetch(
      `${BASE}/opencage/geocode/v1/json?${new URLSearchParams({ q, key: chave, countrycode: 'br', limit: '1' })}`,
    )

  it('sem roteiro: ponto estável dentro de São Paulo', async () => {
    const sim = simuladorEmMemoria()
    const q = 'Rua Sintética, 10, São Paulo, SP'
    const corpo = (await (await geocodificar(sim, q)).json()) as {
      results: { geometry: { lat: number; lng: number }; components: { _type: string } }[]
      status: { code: number }
    }
    expect(corpo.status.code).toBe(200)
    const { lat, lng } = corpo.results[0]!.geometry
    expect(lat).toBeGreaterThan(-23.71)
    expect(lat).toBeLessThan(-23.39)
    expect(lng).toBeGreaterThan(-46.81)
    expect(lng).toBeLessThan(-46.39)
    expect(corpo.results[0]!.components._type).toBe('building')
    const deNovo = (await (await geocodificar(sim, q)).json()) as typeof corpo
    expect(deNovo.results[0]!.geometry).toEqual({ lat, lng })
  })

  it('roteiros: sem resultado, tipo menos preciso e cota esgotada; chave errada → 401', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        opencage: [
          { quando: { contem: 'inexistente' }, semResultado: true },
          { quando: { contem: 'cota' }, erro: { status: 402 } },
          {
            quando: { contem: 'bairro' },
            resultado: { lat: -23.5, lng: -46.6, tipo: 'neighbourhood' },
          },
        ],
      },
    })
    const vazio = (await (await geocodificar(sim, 'Rua Inexistente')).json()) as {
      total_results: number
    }
    expect(vazio.total_results).toBe(0)
    expect((await geocodificar(sim, 'cota do dia')).status).toBe(402)
    const bairro = (await (await geocodificar(sim, 'Só o bairro')).json()) as {
      results: { components: { _type: string } }[]
    }
    expect(bairro.results[0]!.components._type).toBe('neighbourhood')
    expect((await geocodificar(sim, 'x', 'errada')).status).toBe(401)
  })
})
