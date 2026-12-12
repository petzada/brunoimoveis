// Geocodificação (A5): endereço da Caixa → partes, precisões do geocodebr e do OpenCage, resultado
// com distrito e o cliente do OpenCage contra o simulador (nenhuma chamada real).
import { describe, expect, it, vi } from 'vitest'
import { simuladorEmMemoria } from '../../simulador/src/memoria'
import {
  consultaDoOpencage,
  CotaDoOpencageEsgotada,
  criarGeocoderOpencage,
  montarResultado,
  partesDoEndereco,
  pontoDaRespostaOpencage,
  precisaoBoa,
  precisaoDoGeocodebr,
  precisaoDoOpencage,
  precisaoMelhor,
  resultadoDoGeocodebr,
} from './geocodificacao'

describe('partesDoEndereco (formato da Caixa)', () => {
  it.each([
    ['RUA VISCONDE SINTETICO, N. 766, Apto 18, TR B', 'RUA VISCONDE SINTETICO', 766],
    ['AVENIDA RIO SINTETICO, N. 2201, Apto 3, BLOCO 06 VAGA 72', 'AVENIDA RIO SINTETICO', 2201],
    ['RUA FULANO SINTETICO ANTIGA RUA UM, N. 621, LT 2 QD 1', 'RUA FULANO SINTETICO', 621],
    ['RUA CICLANA SINTETICA (ANTIGA RUA PROJETADA 04), N. 353, LT 1', 'RUA CICLANA SINTETICA', 353],
    ['ESTRADA SINTETICA / RUA IPE ROSA, N. SN, AREA 12', 'ESTRADA SINTETICA', null],
    ['RUA JESO SINTETICO, N. S/N, LT 4A QD 12', 'RUA JESO SINTETICO', null],
    ['RUA SEBASTIAO SINTETICO, N. Nº 45, LT 7', 'RUA SEBASTIAO SINTETICO', 45],
    ['AVENIDA SINTETICA, N. 1.250, CASA 2', 'AVENIDA SINTETICA', 1250],
    ['RUA SEM NUMERO NENHUM', 'RUA SEM NUMERO NENHUM', null],
    ['  Rua  Com   Espaços , N. 0, Apto 1', 'Rua Com Espaços', null],
  ])('%s', (endereco, logradouro, numero) => {
    expect(partesDoEndereco(endereco)).toEqual({ logradouro, numero })
  })
})

describe('precisões', () => {
  it('geocodebr → PrecisaoGeo', () => {
    expect(precisaoDoGeocodebr('numero')).toBe('numero')
    expect(precisaoDoGeocodebr('numero_aproximado', 6)).toBe('numero')
    expect(precisaoDoGeocodebr('numero_aproximado', 100)).toBe('numero')
    expect(precisaoDoGeocodebr('numero_aproximado', 101)).toBe('logradouro')
    expect(precisaoDoGeocodebr('numero_aproximado', null)).toBe('logradouro')
    expect(precisaoDoGeocodebr('logradouro')).toBe('logradouro')
    expect(precisaoDoGeocodebr('cep')).toBe('cep')
    expect(precisaoDoGeocodebr('localidade')).toBe('bairro')
    expect(precisaoDoGeocodebr('municipio')).toBe('municipio')
    expect(precisaoDoGeocodebr(null)).toBeNull()
    expect(precisaoDoGeocodebr('estado')).toBeNull()
  })

  it('OpenCage (_type e confiança) → PrecisaoGeo', () => {
    expect(precisaoDoOpencage('building', 9)).toBe('numero')
    expect(precisaoDoOpencage('road', 8)).toBe('logradouro')
    expect(precisaoDoOpencage('postcode')).toBe('cep')
    expect(precisaoDoOpencage('neighbourhood', 7)).toBe('bairro')
    expect(precisaoDoOpencage('suburb')).toBe('bairro')
    expect(precisaoDoOpencage('city', 4)).toBe('municipio')
    expect(precisaoDoOpencage('state', 1)).toBeNull()
    expect(precisaoDoOpencage('country')).toBeNull()
    expect(precisaoDoOpencage('city', 2)).toBeNull() // caixa de dezenas de km
    expect(precisaoDoOpencage(undefined)).toBeNull()
  })

  it('ordem e precisões boas', () => {
    expect(precisaoMelhor('numero', null)).toBe(true)
    expect(precisaoMelhor('numero', 'logradouro')).toBe(true)
    expect(precisaoMelhor('bairro', 'municipio')).toBe(true)
    expect(precisaoMelhor('bairro', 'bairro')).toBe(false)
    expect(precisaoMelhor('municipio', 'cep')).toBe(false)
    expect(precisaoBoa('numero')).toBe(true)
    expect(precisaoBoa('logradouro')).toBe(true)
    expect(precisaoBoa('cep')).toBe(false)
    expect(precisaoBoa(null)).toBe(false)
  })
})

describe('resultado com distrito', () => {
  it('no município de São Paulo: distrito em chaveDeLugar', () => {
    const resultado = montarResultado(
      { lat: -23.5503, lng: -46.6339, precisao: 'numero' },
      'geocodebr',
      'SAO PAULO',
    )
    expect(resultado).toEqual({
      lat: -23.5503,
      lng: -46.6339,
      precisao: 'numero',
      fonte: 'geocodebr',
      distrito: 'SE',
    })
    expect(
      montarResultado({ lat: -23.5503, lng: -46.6339, precisao: 'bairro' }, 'opencage', 'São Paulo')
        ?.distrito,
    ).toBe('SE')
  })

  it('nível município ou outra cidade: distrito nulo (nunca inventado)', () => {
    expect(
      montarResultado(
        { lat: -23.5503, lng: -46.6339, precisao: 'municipio' },
        'geocodebr',
        'SAO PAULO',
      )?.distrito,
    ).toBeNull()
    // Ponto dentro de SP, mas o imóvel é de outra cidade: não ganha distrito de SP.
    expect(
      montarResultado({ lat: -23.5503, lng: -46.6339, precisao: 'numero' }, 'geocodebr', 'OSASCO')
        ?.distrito,
    ).toBeNull()
  })

  it('coordenada fora do contrato: null', () => {
    expect(montarResultado({ lat: -95, lng: 0, precisao: 'numero' }, 'geocodebr', 'X')).toBeNull()
  })

  it('linha do geocodebr', () => {
    expect(
      resultadoDoGeocodebr(
        { id: 'i1', lat: -23.5614, lon: -46.6912, precisao: 'numero_aproximado', desvioMetros: 7 },
        'SAO PAULO',
      ),
    ).toMatchObject({ precisao: 'numero', fonte: 'geocodebr', distrito: 'PINHEIROS' })
    expect(
      resultadoDoGeocodebr(
        { id: 'i2', lat: null, lon: null, precisao: null, desvioMetros: null },
        'SAO PAULO',
      ),
    ).toBeNull()
  })
})

describe('OpenCage', () => {
  it('consulta: logradouro, número, bairro, cidade - UF, Brasil', () => {
    expect(
      consultaDoOpencage({
        uf: 'SP',
        cidade: 'SAO PAULO',
        bairro: 'BELA VISTA',
        endereco: 'AVENIDA SINTETICA, N. 1000, Apto 12',
        cep: null,
      }),
    ).toBe('AVENIDA SINTETICA, 1000, BELA VISTA, SAO PAULO - SP, Brasil')
    expect(
      consultaDoOpencage({
        uf: 'SP',
        cidade: 'SANTOS',
        bairro: null,
        endereco: null,
        cep: '11000-000',
      }),
    ).toBe('SANTOS - SP, 11000-000, Brasil')
  })

  it('resposta: outra UF, outro país ou tipo grosso → null', () => {
    const resultado = (componentes: object, confidence = 9) => ({
      results: [{ geometry: { lat: -23.5, lng: -46.6 }, confidence, components: componentes }],
    })
    expect(
      pontoDaRespostaOpencage(
        resultado({ _type: 'building', state_code: 'SP', country_code: 'br' }),
        'SP',
      ),
    ).toEqual({ lat: -23.5, lng: -46.6, precisao: 'numero' })
    expect(
      pontoDaRespostaOpencage(resultado({ _type: 'building', state_code: 'RJ' }), 'SP'),
    ).toBeNull()
    expect(
      pontoDaRespostaOpencage(resultado({ _type: 'building', country_code: 'pt' }), 'SP'),
    ).toBeNull()
    expect(pontoDaRespostaOpencage(resultado({ _type: 'state' }), 'SP')).toBeNull()
    expect(pontoDaRespostaOpencage({ results: [] }, 'SP')).toBeNull()
  })

  const BASE = 'https://simulador.teste/opencage/geocode/v1'

  it('cliente contra o simulador: ponto, sem resultado, 402 e 429', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        opencage: [
          { quando: { contem: 'inexistente' }, semResultado: true },
          { quando: { contem: 'cota' }, erro: { status: 402 } },
          { quando: { contem: 'rapido' }, erro: { status: 429 } },
          {
            quando: { contem: 'bairro' },
            resultado: { lat: -23.55, lng: -46.63, tipo: 'neighbourhood' },
          },
        ],
      },
    })
    const geocoder = criarGeocoderOpencage({
      base: BASE,
      chave: 'simulador',
      fetch: sim.fetch,
      intervaloMs: 0,
    })
    expect(
      await geocoder.geocodificar('RUA SINTETICA, 10, SAO PAULO - SP, Brasil', 'SAO PAULO', 'SP'),
    ).toMatchObject({
      precisao: 'numero',
    })
    expect(await geocoder.geocodificar('Rua Inexistente', 'SAO PAULO', 'SP')).toBeNull()
    expect(await geocoder.geocodificar('Rua do bairro', 'SAO PAULO', 'SP')).toEqual({
      lat: -23.55,
      lng: -46.63,
      precisao: 'bairro',
    })
    await expect(geocoder.geocodificar('Rua da cota', 'SAO PAULO', 'SP')).rejects.toBeInstanceOf(
      CotaDoOpencageEsgotada,
    )
    await expect(geocoder.geocodificar('Rua rapido', 'SAO PAULO', 'SP')).rejects.toThrow('429')
    const errada = criarGeocoderOpencage({
      base: BASE,
      chave: 'outra',
      fetch: sim.fetch,
      intervaloMs: 0,
    })
    await expect(errada.geocodificar('Rua X', 'SAO PAULO', 'SP')).rejects.toThrow('401')
  })

  it('cliente: q completo, parâmetros do contrato e 1 chamada por segundo', async () => {
    const urls: string[] = []
    const sim = simuladorEmMemoria()
    const buscar = vi.fn(async (url: string | URL | Request) => {
      urls.push(String(url))
      return sim.fetch(url)
    }) as unknown as typeof fetch
    let relogio = 0
    const esperas: number[] = []
    const geocoder = criarGeocoderOpencage({
      base: `${BASE}/`,
      chave: 'simulador',
      fetch: buscar,
      intervaloMs: 1000,
      agora: () => relogio,
      esperar: async (ms) => {
        esperas.push(ms)
        relogio += ms
      },
    })
    await geocoder.geocodificar('RUA SINTETICA, 10', 'SAO PAULO', 'SP')
    relogio += 300
    await geocoder.geocodificar('RUA SINTETICA, 10, SAO PAULO - SP, Brasil', 'SAO PAULO', 'SP')
    expect(esperas).toEqual([700])
    const primeira = new URL(urls[0]!)
    expect(primeira.pathname).toBe('/opencage/geocode/v1/json')
    expect(primeira.searchParams.get('q')).toBe('RUA SINTETICA, 10, SAO PAULO - SP, Brasil')
    expect(primeira.searchParams.get('countrycode')).toBe('br')
    expect(primeira.searchParams.get('limit')).toBe('1')
    expect(new URL(urls[1]!).searchParams.get('q')).toBe(
      'RUA SINTETICA, 10, SAO PAULO - SP, Brasil',
    )
  })
})
