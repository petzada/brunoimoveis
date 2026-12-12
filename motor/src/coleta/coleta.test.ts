// Coleta ponta a ponta contra o D1 de teste, com a rede simulada (nenhuma requisição sai).
import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { eq, ne } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import csvSintetico from '../../../fixtures/coleta/Lista_imoveis_SP.sintetico.utf8.csv?raw'
import robotsCaixa from '../../../fixtures/coleta/robots-caixa.sintetico.txt?raw'
import { urlDoCsv } from '../../../shared/coleta/caixa'
import {
  codificarCp1252,
  redeSimulada,
  semEspera,
} from '../../../shared/coleta/testes/rede-simulada'
import { buscarPorTexto, tirarDaBusca } from '../../../shared/db/busca'
import { imovelDaLinha } from '../../../shared/db/conversores'
import { EscopoGlobal, global } from '../../../shared/db/dono'
import { fonte, imovel, imovelEvento } from '../../../shared/db/schema'
import { flagLigada, gravarFlag, listarFlags } from '../../../shared/flags'
import { executarColeta, POR_BLOQUEIO, ufsAtivas, type AmbienteDaColeta } from './coleta'
import { modulo } from './index'

const ROBOTS = 'https://venda-imoveis.caixa.gov.br/robots.txt'
const CSV = urlDoCsv('SP')
const DIA_1 = new Date('2026-12-12T08:00:00Z')
const DIA_2 = new Date('2026-12-13T08:00:00Z')

/** O CSV sintético, com as linhas de dados trocadas por `transformar`. */
function csvCom(transformar: (linhas: string[]) => string[]): string {
  const [vazia, titulo, cabecalho, ...dados] = csvSintetico.split('\n')
  return [vazia, titulo, cabecalho, ...transformar(dados.filter(Boolean))].join('\n')
}

function preparar(csv: string | (() => Response)) {
  const rede = redeSimulada({
    [ROBOTS]: () => new Response(robotsCaixa),
    [CSV]: typeof csv === 'string' ? () => new Response(codificarCp1252(csv)) : csv,
  })
  const enviadas: unknown[] = []
  const ambiente: AmbienteDaColeta = {
    ...env,
    FILA_COMPATIBILIDADE: {
      sendBatch: vi.fn(async (mensagens: { body: unknown }[]) => {
        enviadas.push(...mensagens.map((m) => m.body))
      }),
    } as unknown as AmbienteDaColeta['FILA_COMPATIBILIDADE'],
  }
  const eventosDoLog: string[] = []
  const rodar = (agora: Date) =>
    executarColeta('caixa', {
      ambiente,
      agora: () => agora,
      rede: { fetch: rede.fetch, esperar: semEspera },
      log: (evento) => void eventosDoLog.push(evento),
    })
  return { rede, enviadas, rodar, eventosDoLog }
}

const linhaDaFonte = () => global(env.DB).primeiro(fonte, eq(fonte.id, 'caixa'))
const eventos = (tipo: string) =>
  global(env.DB).selecionar(imovelEvento, eq(imovelEvento.tipo, tipo))

let alertas: string[]
beforeEach(async () => {
  // O D1 é um por arquivo: cada teste começa com o catálogo vazio e a flag ligada.
  const banco = global(env.DB)
  const ids = (await banco.selecionarCampos({ id: imovel.id }, imovel)).map((linha) => linha.id)
  await tirarDaBusca(env.DB, ids)
  await banco.apagar(imovel, ne(imovel.id, ''))
  await banco.atualizar(
    fonte,
    {
      ativa: false,
      robotsOk: false,
      ultimaColetaEm: null,
      ultimaColetaItens: null,
      ultimaColetaErro: null,
    },
    eq(fonte.id, 'caixa'),
  )
  await gravarFlag(env.DB, 'coletor_caixa', { ligada: true }, 'usr_teste')
  await gravarFlag(env.DB, 'coletor_mega', { ligada: false }, 'usr_teste')
  alertas = []
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation((mensagem, dados) => {
    if (mensagem === 'alerta da equipe (sem Telegram)')
      alertas.push((dados as { tipo: string }).tipo)
  })
})

describe('coleta da Caixa', () => {
  it('primeira coleta: 30 imóveis ativos, eventos, busca, compatibilidade e estado da fonte', async () => {
    const { rodar, enviadas, rede } = preparar(csvSintetico)
    const resultado = await rodar(DIA_1)
    expect(resultado).toMatchObject({
      situacao: 'concluida',
      resumo: { coletados: 30, novos: 30, alterados: 0, encerrados: 0, quedaDeVolume: null },
    })
    expect(rede.pedidas).toEqual([ROBOTS, CSV])

    const imoveis = await global(env.DB).selecionar(imovel)
    expect(imoveis).toHaveLength(30)
    expect(imoveis.every((i) => i.status === 'ativo' && i.natureza === 'extrajudicial')).toBe(true)
    const curto = imoveis.find((i) => i.chaveFonte === '0000099900013')!
    expect(curto).toMatchObject({
      fonteId: 'caixa',
      uf: 'SP',
      cidade: 'CAMPINAS',
      tipo: 'casa',
      precoCentavos: 41370554,
      avaliacaoCentavos: 54164119,
      desconto: 0.2362,
      aceitaFinanciamento: false,
      modalidade: 'venda_online',
      enderecoNormalizado: 'R. SINTETICA 853 CS 28',
      vistoPrimeiroEm: DIA_1.toISOString(),
      vistoUltimoEm: DIA_1.toISOString(),
    })
    expect(curto.hashConteudo).toMatch(/^[0-9a-f]{64}$/)
    // O conversor das outras frentes aceita a linha.
    expect(imovelDaLinha(curto)).toMatchObject({ id: curto.id, tipo: 'casa', status: 'ativo' })

    expect(await eventos('novo')).toHaveLength(30)
    expect(await buscarPorTexto(env.DB, 'acacias ficticias')).toHaveLength(4)
    expect(new Set(enviadas)).toEqual(new Set(imoveis.map((i) => ({ imovelId: i.id }))))
    expect(enviadas).toHaveLength(30)
    expect(await linhaDaFonte()).toMatchObject({
      ativa: true,
      robotsOk: true,
      ultimaColetaItens: 30,
      ultimaColetaErro: null,
      ultimaColetaEm: DIA_1.toISOString(),
    })
    expect(alertas).toEqual([])
  })

  it('segunda coleta: preço novo vira evento, sumido é encerrado, igual só é visto de novo', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    const segunda = preparar(
      csvCom((linhas) =>
        linhas
          .filter((linha) => !linha.startsWith(' 8800000000030 '))
          .map((linha) =>
            linha.startsWith(' 8800000000002 ')
              ? linha.replace('258.319,03;', '199.999,99;')
              : linha,
          ),
      ),
    )
    const resultado = await segunda.rodar(DIA_2)
    expect(resultado).toMatchObject({
      situacao: 'concluida',
      resumo: { novos: 0, alterados: 1, inalterados: 28, encerrados: 1 },
    })

    const [alterado] = await global(env.DB).selecionar(
      imovel,
      eq(imovel.chaveFonte, '8800000000002'),
    )
    expect(alterado).toMatchObject({ precoCentavos: 19999999, vistoUltimoEm: DIA_2.toISOString() })
    const [preco] = await eventos('preco')
    expect(preco).toMatchObject({
      imovelId: alterado!.id,
      antes: { precoCentavos: 25831903 },
      depois: { precoCentavos: 19999999 },
    })

    const [sumido] = await global(env.DB).selecionar(imovel, eq(imovel.chaveFonte, '8800000000030'))
    expect(sumido).toMatchObject({ status: 'encerrado', vistoUltimoEm: DIA_1.toISOString() })
    expect(await eventos('status')).toEqual([
      expect.objectContaining({
        imovelId: sumido!.id,
        antes: { status: 'ativo' },
        depois: { status: 'encerrado' },
      }),
    ])
    expect(new Set(segunda.enviadas)).toEqual(
      new Set([{ imovelId: alterado!.id }, { imovelId: sumido!.id }]),
    )
    expect(await linhaDaFonte()).toMatchObject({ ultimaColetaItens: 29 })

    // Volta no dia seguinte: reativa com evento de status.
    await preparar(csvSintetico).rodar(new Date('2026-12-14T08:00:00Z'))
    const [voltou] = await global(env.DB).selecionar(imovel, eq(imovel.chaveFonte, '8800000000030'))
    expect(voltou!.status).toBe('ativo')
    expect((await eventos('status')).map((e) => e.depois)).toEqual([
      { status: 'encerrado' },
      { status: 'ativo' },
    ])
  })

  it('queda de 30% no volume: alerta, atualiza o que veio e não encerra nada', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    const queda = preparar(csvCom((linhas) => linhas.slice(0, 21)))
    const resultado = await queda.rodar(DIA_2)
    expect(resultado).toMatchObject({
      situacao: 'queda_de_volume',
      resumo: { encerrados: 0, inalterados: 21, quedaDeVolume: { anterior: 30, atual: 21 } },
    })
    expect(alertas).toEqual(['queda_volume'])
    expect(await global(env.DB).contar(imovel, eq(imovel.status, 'encerrado'))).toBe(0)
    // O volume de referência continua o da última coleta normal.
    expect(await linhaDaFonte()).toMatchObject({
      ultimaColetaItens: 30,
      ativa: true,
      ultimaColetaErro: expect.stringContaining('queda de volume'),
    })
  })

  it('302 para o perfdrive: para, alerta a equipe, não tenta de novo e não muda o catálogo', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    const bloqueada = preparar(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://validate.perfdrive.com/caixa?ssa=1' },
        }),
    )
    const resultado = await bloqueada.rodar(DIA_2)
    expect(resultado).toMatchObject({
      situacao: 'bloqueada',
      motivo: expect.stringMatching(/perfdrive/),
    })
    expect(bloqueada.rede.pedidas).toEqual([ROBOTS, CSV])
    expect(alertas).toEqual(['coletor_bloqueado'])
    expect(await global(env.DB).contar(imovel, eq(imovel.status, 'ativo'))).toBe(30)
    expect(bloqueada.enviadas).toEqual([])
    expect(await linhaDaFonte()).toMatchObject({
      ativa: false,
      ultimaColetaItens: 30,
      ultimaColetaErro: expect.stringMatching(/Bloqueio/),
    })
  })

  it('robots.txt que proíbe o CSV: para e alerta, sem baixar', async () => {
    const proibido = redeSimulada({
      [ROBOTS]: () => new Response('User-agent: *\nDisallow: /\n'),
    })
    const resultado = await executarColeta('caixa', {
      ambiente: env,
      rede: { fetch: proibido.fetch, esperar: semEspera },
      log: () => {},
    })
    expect(resultado.situacao).toBe('bloqueada')
    expect(proibido.pedidas).toEqual([ROBOTS])
    expect(alertas).toEqual(['coletor_bloqueado'])
    expect(await linhaDaFonte()).toMatchObject({ robotsOk: false, ativa: false })
  })

  it('falha comum (500): catálogo intacto e o erro sobe para a fila tentar de novo', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    const falha = preparar(() => new Response('fora do ar', { status: 500 }))
    await expect(falha.rodar(DIA_2)).rejects.toThrow(/respondeu 500/)
    expect(await global(env.DB).contar(imovel, eq(imovel.status, 'ativo'))).toBe(30)
    expect(alertas).toEqual([])
    expect(await linhaDaFonte()).toMatchObject({ ativa: false, ultimaColetaItens: 30 })
  })

  it('flag coletor_caixa desligada: não faz nenhuma requisição', async () => {
    await gravarFlag(env.DB, 'coletor_caixa', { ligada: false }, 'usr_teste')
    const { rodar, rede } = preparar(csvSintetico)
    expect(await rodar(DIA_1)).toEqual({ situacao: 'desligada' })
    expect(rede.pedidas).toEqual([])
  })
})

describe('correções da revisão do PR #2', () => {
  it('bloqueio desliga a flag do coletor: a rotina do dia seguinte não bate de novo na fonte', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    await preparar(() => new Response(null, { status: 403 })).rodar(DIA_2)
    expect(alertas).toEqual(['coletor_bloqueado'])
    const [flag] = await listarFlags(env.DB).then((todas) =>
      todas.filter((f) => f.chave === 'coletor_caixa'),
    )
    expect(flag).toMatchObject({ ligada: false, atualizadoPor: POR_BLOQUEIO })

    const enviadas: unknown[] = []
    const ambiente = {
      ...env,
      FILA_COLETA: { send: async (corpo: unknown) => void enviadas.push(corpo) },
    } as unknown as typeof env
    await modulo.rotina!({ ambiente, execucao: createExecutionContext(), agora: DIA_2.getTime() })
    expect(enviadas).toEqual([])
  })

  it('robots.txt com 5xx é falha passageira: volta para a fila, sem bloqueio nem flag desligada', async () => {
    const fora = redeSimulada({ [ROBOTS]: () => new Response('erro', { status: 503 }) })
    await expect(
      executarColeta('caixa', {
        ambiente: env,
        rede: { fetch: fora.fetch, esperar: semEspera },
        log: () => {},
      }),
    ).rejects.toThrow(/robots.txt da Caixa respondeu 503/)
    expect(alertas).toEqual([])
    expect(await flagLigada(env.DB, 'coletor_caixa')).toBe(true)
  })

  it('linha com ID válido que não normaliza (sem cidade) não encerra o imóvel', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    const quebrada = preparar(
      csvCom((linhas) =>
        linhas.map((linha) =>
          linha.startsWith(' 8800000000030 ') ? linha.replace('SAO PAULO ;', ';') : linha,
        ),
      ),
    )
    const resultado = await quebrada.rodar(DIA_2)
    expect(resultado).toMatchObject({ situacao: 'concluida', resumo: { encerrados: 0 } })
    const [linha] = await global(env.DB).selecionar(imovel, eq(imovel.chaveFonte, '8800000000030'))
    expect(linha!.status).toBe('ativo')
  })

  it('atualização não apaga o que outras etapas preencheram (leiloeiro, quartos)', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    await global(env.DB).atualizar(
      imovel,
      { leiloeiro: 'Leiloeiro Sintético', quartos: 3 },
      eq(imovel.chaveFonte, '8800000000002'),
    )
    // Preço muda e a descrição perde os quartos: a coluna fica como estava.
    await preparar(
      csvCom((linhas) =>
        linhas.map((linha) =>
          linha.startsWith(' 8800000000002 ')
            ? linha.replace('258.319,03;', '199.999,99;').replace(' 2 qto(s),', '')
            : linha,
        ),
      ),
    ).rodar(DIA_2)
    const [alterado] = await global(env.DB).selecionar(
      imovel,
      eq(imovel.chaveFonte, '8800000000002'),
    )
    expect(alterado).toMatchObject({
      precoCentavos: 19999999,
      leiloeiro: 'Leiloeiro Sintético',
      quartos: 3,
    })
  })

  it('falha no meio da gravação: o que foi gravado já está na fila de compatibilidade', async () => {
    const { rodar, enviadas } = preparar(csvSintetico)
    const original = EscopoGlobal.prototype.lote
    let chamadas = 0
    const lote = vi.spyOn(EscopoGlobal.prototype, 'lote').mockImplementation(function (
      this: EscopoGlobal,
      consultas,
    ) {
      chamadas++
      if (chamadas === 2) return Promise.reject(new Error('D1 caiu')) as never
      return original.call(this, consultas)
    })
    await expect(rodar(DIA_1)).rejects.toThrow(/D1 caiu/)
    lote.mockRestore()
    const gravados = await global(env.DB).selecionarCampos({ id: imovel.id }, imovel)
    expect(gravados.length).toBeGreaterThan(0)
    expect(new Set(enviadas)).toEqual(new Set(gravados.map((g) => ({ imovelId: g.id }))))
    expect(await linhaDaFonte()).toMatchObject({
      ativa: false,
      ultimaColetaErro: expect.stringMatching(/sincronização: D1 caiu/),
    })
  })
})

describe('módulo coleta do motor', () => {
  it('a rotina enfileira só as fontes com coletor e flag ligada', async () => {
    const enviadas: unknown[] = []
    const ambiente = {
      ...env,
      FILA_COLETA: { send: async (corpo: unknown) => void enviadas.push(corpo) },
    } as unknown as typeof env
    await gravarFlag(env.DB, 'coletor_mega', { ligada: true }, 'usr_teste')
    await modulo.rotina!({ ambiente, execucao: createExecutionContext(), agora: DIA_1.getTime() })
    expect(enviadas).toEqual([{ fonte: 'caixa' }])

    await gravarFlag(env.DB, 'coletor_caixa', { ligada: false }, 'usr_teste')
    enviadas.length = 0
    await modulo.rotina!({ ambiente, execucao: createExecutionContext(), agora: DIA_1.getTime() })
    expect(enviadas).toEqual([])
  })

  it('filas desta frente ainda sem consumidor falham em vez de sumir com a mensagem', async () => {
    await expect(
      modulo.consumir!(
        'documentos',
        { imovelId: 'imv_1', tipo: 'matricula', url: 'https://exemplo.teste/m.pdf' },
        { ambiente: env, execucao: createExecutionContext(), agora: 0 },
        { id: 'm1', tentativa: 1 },
      ),
    ).rejects.toThrow(/ainda não implementado/)
  })

  it('UFS_ATIVAS aceita lista e ignora lixo', () => {
    expect(ufsAtivas('SP')).toEqual(['SP'])
    expect(ufsAtivas(' sp, RJ ,,X1')).toEqual(['SP', 'RJ'])
    expect(ufsAtivas(undefined)).toEqual([])
  })
})
