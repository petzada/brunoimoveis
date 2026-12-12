// Fila `geocodificar` (A5) e a rotina que a alimenta, contra o D1 de teste e o simulador do
// OpenCage em memória (nenhuma requisição sai).
import { env } from 'cloudflare:workers'
import { eq, ne } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import { criarGeocoderOpencage } from '../../../shared/coleta/geocodificacao'
import { novoId } from '../../../shared/contratos/ids'
import type { RoteiroOpencage } from '../../../simulador/src/opencage'
import { global } from '../../../shared/db/dono'
import { imovel } from '../../../shared/db/schema'
import { MODULOS, CONSUMIDORES } from '../registro'
import {
  consumirGeocodificacao,
  enfileirarCompatibilidadeDoLote,
  enfileirarFallbacks,
  JANELA_DA_COMPATIBILIDADE_DO_LOTE_MS,
  ESPERA_PELO_LOTE_OFFLINE_MS,
  inicioDoDiaDaCota,
  type AmbienteDaGeocodificacao,
} from './geocodificacao'

const AGORA = new Date('2026-12-12T09:00:00Z')
const ONTEM = new Date(AGORA.getTime() - ESPERA_PELO_LOTE_OFFLINE_MS - 60_000).toISOString()
const BASE = 'https://simulador.teste/opencage/geocode/v1'

beforeEach(async () => {
  await global(env.DB).apagar(imovel, ne(imovel.id, ''))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

let sequencia = 0
async function criarImovel(extras: Partial<typeof imovel.$inferInsert> = {}): Promise<string> {
  const id = novoId('imv')
  await global(env.DB).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: String(8_800_000_000_000 + ++sequencia),
    natureza: 'extrajudicial',
    modalidade: 'venda_direta_online',
    uf: 'SP',
    cidade: 'SAO PAULO',
    bairro: 'BAIRRO SINTETICO',
    endereco: 'RUA SINTETICA, N. 100, Apto 1',
    tipo: 'apartamento',
    linkOficial: 'https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel=1',
    vistoPrimeiroEm: ONTEM,
    ...extras,
  })
  return id
}

const lerImovel = async (id: string) => (await global(env.DB).primeiro(imovel, eq(imovel.id, id)))!

function preparar(roteiros: RoteiroOpencage[] = [], opcoes: { limiteDiario?: number } = {}) {
  const sim = simuladorEmMemoria({ roteiros: { opencage: roteiros } })
  const compatibilidade: unknown[] = []
  const geocodificar: unknown[] = []
  const ambiente: AmbienteDaGeocodificacao = {
    ...env,
    FILA_COMPATIBILIDADE: {
      send: vi.fn(async (corpo: unknown) => void compatibilidade.push(corpo)),
    } as unknown as AmbienteDaGeocodificacao['FILA_COMPATIBILIDADE'],
    FILA_GEOCODIFICAR: {
      sendBatch: vi.fn(async (lote: { body: unknown }[]) => {
        for (const item of lote) geocodificar.push(item.body)
      }),
    } as unknown as AmbienteDaGeocodificacao['FILA_GEOCODIFICAR'],
  }
  const buscar = vi.fn(sim.fetch)
  const geocoder = criarGeocoderOpencage({
    base: BASE,
    chave: 'simulador',
    fetch: buscar as unknown as typeof fetch,
    intervaloMs: 0,
  })
  const consumir = (imovelId: string, agora = AGORA) =>
    consumirGeocodificacao(
      { imovelId },
      { ambiente, geocoder, agora: () => agora, limiteDiario: opcoes.limiteDiario },
    )
  return { ambiente, consumir, compatibilidade, geocodificar, buscar }
}

describe('fila geocodificar (fallback OpenCage)', () => {
  it('está ligada ao módulo coleta', () => {
    expect(CONSUMIDORES.geocodificar).toBe('coleta')
    expect(MODULOS.coleta.consumir).toBeTypeOf('function')
  })

  it('imóvel sem coordenada: grava ponto, distrito em chaveDeLugar e pede a compatibilidade', async () => {
    const id = await criarImovel()
    const { consumir, compatibilidade, buscar } = preparar([
      {
        quando: { contem: 'SINTETICA' },
        resultado: { lat: -23.5503, lng: -46.6339, tipo: 'building' },
      },
    ])
    expect(await consumir(id)).toBe('gravado')
    const gravado = await lerImovel(id)
    expect(gravado).toMatchObject({
      lat: -23.5503,
      lng: -46.6339,
      geoPrecisao: 'numero',
      geoFonte: 'opencage',
      distrito: 'SE',
      geoFallbackEm: AGORA.toISOString(),
      geoEm: AGORA.toISOString(),
    })
    expect(gravado.geohash6).toMatch(/^[0-9b-hjkmnp-z]{6}$/)
    expect(compatibilidade).toEqual([{ imovelId: id }])
    const q = new URL(String(buscar.mock.calls[0]![0])).searchParams.get('q')
    expect(q).toBe('RUA SINTETICA, 100, BAIRRO SINTETICO, SAO PAULO - SP, Brasil')

    // Repetir a mensagem não gasta a cota de novo.
    expect(await consumir(id)).toBe('dispensado')
    expect(buscar).toHaveBeenCalledTimes(1)
    expect(compatibilidade).toHaveLength(1)
  })

  it('melhora o que o geocodebr deixou no nível bairro; não troca por algo pior', async () => {
    const melhora = await criarImovel({
      lat: -23.6,
      lng: -46.7,
      geoPrecisao: 'bairro',
      geoFonte: 'geocodebr',
      distrito: 'MOEMA',
    })
    const piora = await criarImovel({
      endereco: 'RUA PIOR, N. 1',
      lat: -23.6,
      lng: -46.7,
      geoPrecisao: 'bairro',
      geoFonte: 'geocodebr',
      distrito: 'MOEMA',
    })
    const { consumir, compatibilidade } = preparar([
      { quando: { contem: 'PIOR' }, resultado: { lat: -23.55, lng: -46.63, tipo: 'city' } },
      {
        quando: { contem: 'SINTETICA' },
        resultado: { lat: -23.5614, lng: -46.6912, tipo: 'road' },
      },
    ])
    expect(await consumir(melhora)).toBe('gravado')
    expect(await lerImovel(melhora)).toMatchObject({
      geoPrecisao: 'logradouro',
      geoFonte: 'opencage',
      distrito: 'PINHEIROS',
    })
    expect(await consumir(piora)).toBe('sem_melhora')
    expect(await lerImovel(piora)).toMatchObject({
      lat: -23.6,
      geoPrecisao: 'bairro',
      geoFonte: 'geocodebr',
      distrito: 'MOEMA',
      geoFallbackEm: AGORA.toISOString(),
    })
    expect(compatibilidade).toEqual([{ imovelId: melhora }])
  })

  it('sem resultado: registra a tentativa e não tenta de novo', async () => {
    const id = await criarImovel({ endereco: 'RUA INEXISTENTE, N. 1' })
    const { consumir, buscar, compatibilidade } = preparar([
      { quando: { contem: 'INEXISTENTE' }, semResultado: true },
    ])
    expect(await consumir(id)).toBe('sem_resultado')
    expect(await lerImovel(id)).toMatchObject({ lat: null, geoFallbackEm: AGORA.toISOString() })
    expect(await consumir(id)).toBe('dispensado')
    expect(buscar).toHaveBeenCalledTimes(1)
    expect(compatibilidade).toEqual([])
  })

  it('fora de São Paulo: grava sem distrito', async () => {
    const id = await criarImovel({ cidade: 'CAMPINAS' })
    const { consumir } = preparar([
      { resultado: { lat: -22.9134, lng: -47.0814, tipo: 'building' } },
    ])
    expect(await consumir(id)).toBe('gravado')
    expect(await lerImovel(id)).toMatchObject({ lat: -22.9134, distrito: null })
  })

  it('dispensa imóvel com precisão boa, encerrado ou inexistente, sem chamar o OpenCage', async () => {
    const boa = await criarImovel({
      lat: -23.5,
      lng: -46.6,
      geoPrecisao: 'numero',
      geoFonte: 'geocodebr',
    })
    const encerrado = await criarImovel({ status: 'encerrado' })
    const { consumir, buscar } = preparar()
    expect(await consumir(boa)).toBe('dispensado')
    expect(await consumir(encerrado)).toBe('dispensado')
    expect(await consumir('imv_que_nao_existe')).toBe('dispensado')
    expect(buscar).not.toHaveBeenCalled()
  })

  it('cota do dia esgotada (nossa conta): não consulta e deixa para amanhã', async () => {
    const usado = await criarImovel({
      geoFallbackEm: new Date(AGORA.getTime() - 3600_000).toISOString(),
    })
    const ontem = await criarImovel({
      geoFallbackEm: new Date(inicioDoDiaDaCota(AGORA).getTime() - 1000).toISOString(),
    })
    const id = await criarImovel()
    const { consumir, buscar } = preparar([], { limiteDiario: 1 })
    expect([usado, ontem]).toHaveLength(2)
    expect(await consumir(id)).toBe('sem_cota')
    expect(buscar).not.toHaveBeenCalled()
    expect((await lerImovel(id)).geoFallbackEm).toBeNull()
    // No dia seguinte (00:00 UTC) a cota volta.
    const amanha = new Date(inicioDoDiaDaCota(AGORA).getTime() + 24 * 3600_000 + 60_000)
    expect(await consumir(id, amanha)).toBe('gravado')
  })

  it('402 do OpenCage: sem_cota, sem marcar; 429 e 5xx lançam para a fila tentar de novo', async () => {
    const cota = await criarImovel({ endereco: 'RUA DA COTA, N. 1' })
    const lenta = await criarImovel({ endereco: 'RUA RAPIDA, N. 1' })
    const fora = await criarImovel({ endereco: 'RUA FORA DO AR, N. 1' })
    const { consumir } = preparar([
      { quando: { contem: 'COTA' }, erro: { status: 402 } },
      { quando: { contem: 'RAPIDA' }, erro: { status: 429 } },
      { quando: { contem: 'FORA DO AR' }, erro: { status: 503 } },
    ])
    expect(await consumir(cota)).toBe('sem_cota')
    expect((await lerImovel(cota)).geoFallbackEm).toBeNull()
    await expect(consumir(lenta)).rejects.toThrow('429')
    await expect(consumir(fora)).rejects.toThrow('503')
    expect((await lerImovel(lenta)).geoFallbackEm).toBeNull()
  })

  it('sem OPENCAGE_API_KEY o geocoder padrão recusa (a mensagem vai para nova tentativa)', async () => {
    const id = await criarImovel()
    const { ambiente } = preparar()
    await expect(
      consumirGeocodificacao(
        { imovelId: id },
        { ambiente: { ...ambiente, OPENCAGE_API_KEY: undefined }, agora: () => AGORA },
      ),
    ).rejects.toThrow('OPENCAGE_API_KEY')
  })
})

describe('rotina: enfileirar o fallback', () => {
  const producao = (ambiente: AmbienteDaGeocodificacao): AmbienteDaGeocodificacao => ({
    ...ambiente,
    AMBIENTE: 'producao',
  })

  it('só o que precisa, visto antes da janela do lote offline, dentro da cota', async () => {
    const semCoordenada = await criarImovel()
    const bairro = await criarImovel({
      lat: -23.6,
      lng: -46.7,
      geoPrecisao: 'bairro',
      geoFonte: 'geocodebr',
    })
    await criarImovel({ lat: -23.5, lng: -46.6, geoPrecisao: 'numero', geoFonte: 'geocodebr' })
    await criarImovel({ geoFallbackEm: '2026-12-01T10:00:00.000Z' }) // já tentado
    await criarImovel({ vistoPrimeiroEm: new Date(AGORA.getTime() - 3600_000).toISOString() }) // novo
    await criarImovel({ status: 'encerrado' })
    await criarImovel({ uf: 'RJ', cidade: 'RIO DE JANEIRO' }) // UF fora de UFS_ATIVAS
    const { ambiente, geocodificar } = preparar()
    expect(await enfileirarFallbacks(producao(ambiente), AGORA)).toBe(2)
    expect(geocodificar).toEqual(
      expect.arrayContaining([{ imovelId: semCoordenada }, { imovelId: bairro }]),
    )
    expect(geocodificar).toHaveLength(2)
  })

  it('respeita a cota que resta hoje', async () => {
    for (let i = 0; i < 3; i++) await criarImovel()
    await criarImovel({ geoFallbackEm: new Date(AGORA.getTime() - 60_000).toISOString() })
    const { ambiente, geocodificar } = preparar()
    expect(await enfileirarFallbacks(producao(ambiente), AGORA, 3)).toBe(2)
    expect(geocodificar).toHaveLength(2)
  })

  it('não enfileira sem chave, nem no local apontado para o simulador (pontos sintéticos)', async () => {
    await criarImovel()
    const { ambiente, geocodificar } = preparar()
    expect(
      await enfileirarFallbacks({ ...producao(ambiente), OPENCAGE_API_KEY: undefined }, AGORA),
    ).toBe(0)
    expect(await enfileirarFallbacks(ambiente, AGORA)).toBe(0) // AMBIENTE local + simulador
    expect(geocodificar).toEqual([])
  })
})

describe('rotina: compatibilidade do lote offline (pedido #71 a)', () => {
  it('enfileira os geocodificados pelo geocodebr na janela; não os do fallback nem os antigos', async () => {
    const dentro = new Date(AGORA.getTime() - 60 * 60 * 1000).toISOString()
    const fora = new Date(AGORA.getTime() - JANELA_DA_COMPATIBILIDADE_DO_LOTE_MS - 1).toISOString()
    const recente = await criarImovel({
      geoFonte: 'geocodebr',
      geoEm: dentro,
      lat: -23.5,
      lng: -46.6,
    })
    const outro = await criarImovel({
      geoFonte: 'geocodebr',
      geoEm: dentro,
      lat: -23.5,
      lng: -46.6,
    })
    await criarImovel({ geoFonte: 'geocodebr', geoEm: fora, lat: -23.5, lng: -46.6 })
    await criarImovel({ geoFonte: 'opencage', geoEm: dentro, lat: -23.5, lng: -46.6 })
    await criarImovel()
    const enviados: unknown[] = []
    const ambiente = {
      DB: env.DB,
      FILA_COMPATIBILIDADE: {
        sendBatch: vi.fn(async (lote: { body: unknown }[]) => {
          for (const item of lote) enviados.push(item.body)
        }),
      } as unknown as AmbienteDaGeocodificacao['FILA_COMPATIBILIDADE'],
    }
    expect(await enfileirarCompatibilidadeDoLote(ambiente, AGORA)).toBe(2)
    expect(enviados).toEqual([recente, outro].sort().map((imovelId) => ({ imovelId })))
  })
})
