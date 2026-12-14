// Coleta ponta a ponta contra o D1 de teste, com a rede simulada (nenhuma requisição sai).
import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { eq, ne } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import csvSintetico from '../../../fixtures/coleta/Lista_imoveis_SP.sintetico.utf8.csv?raw'
import robotsCaixa from '../../../fixtures/coleta/robots-caixa.sintetico.txt?raw'
import { urlDoCsv } from '../../../shared/coleta/caixa'
import { urlDoEditalSfi } from '../../../shared/coleta/editais-sfi'
import {
  extrairTextoFalso,
  pdfFalso,
  rotasDosEditais,
} from '../../../shared/coleta/testes/editais-simulados'
import { urlDaMatricula } from '../../../shared/coleta/caixa'
import {
  codificarCp1252,
  redeSimulada,
  semEspera,
} from '../../../shared/coleta/testes/rede-simulada'
import { criarFetchDaColeta } from '../../../shared/coleta/rede'
import { criarLeitorDeRobots } from '../../../shared/coleta/robots'
import { buscarPorTexto, tirarDaBusca } from '../../../shared/db/busca'
import { documentosDoImovel } from '../../../shared/db/documentos'
import { imovelDaLinha } from '../../../shared/db/conversores'
import { EscopoGlobal, global } from '../../../shared/db/dono'
import { documento, editalCaixa, fonte, imovel, imovelEvento } from '../../../shared/db/schema'
import { flagLigada, gravarFlag, listarFlags } from '../../../shared/flags'
import { executarColeta, POR_BLOQUEIO, ufsAtivas, type AmbienteDaColeta } from './coleta'
import { consumirDocumento } from './documentos'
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

/** HEADs que a varredura de editais faz sem nenhum edital na fonte (1ª coleta do mês: + 0227). */
const VARREDURA_VAZIA = (primeiraDoMes: boolean) => [
  ...(primeiraDoMes ? [urlDoEditalSfi('00010227')] : []),
  ...[1, 2, 3, 4, 5].map((n) => urlDoEditalSfi(`000${n}0226`)),
]

function preparar(
  csv: string | (() => Response),
  rotasExtras: Parameters<typeof redeSimulada>[0] = {},
) {
  const rede = redeSimulada({
    [ROBOTS]: () => new Response(robotsCaixa),
    [CSV]: typeof csv === 'string' ? () => new Response(codificarCp1252(csv)) : csv,
    ...rotasExtras,
  })
  const enviadas: unknown[] = []
  const documentos: { imovelId: string; tipo: string; url: string }[] = []
  const analises: { imovelId: string; documentoIds: string[]; modo: string }[] = []
  const ambiente: AmbienteDaColeta = {
    ...env,
    FILA_COMPATIBILIDADE: {
      sendBatch: vi.fn(async (mensagens: { body: unknown }[]) => {
        enviadas.push(...mensagens.map((m) => m.body))
      }),
    } as unknown as AmbienteDaColeta['FILA_COMPATIBILIDADE'],
    FILA_DOCUMENTOS: {
      sendBatch: vi.fn(async (mensagens: { body: (typeof documentos)[number] }[]) => {
        documentos.push(...mensagens.map((m) => m.body))
      }),
    } as unknown as AmbienteDaColeta['FILA_DOCUMENTOS'],
    FILA_ANALISE: {
      send: vi.fn(async (corpo: (typeof analises)[number]) => void analises.push(corpo)),
    } as unknown as AmbienteDaColeta['FILA_ANALISE'],
  }
  const eventosDoLog: string[] = []
  const rodar = (agora: Date) =>
    executarColeta('caixa', {
      ambiente,
      agora: () => agora,
      rede: { fetch: rede.fetch, esperar: semEspera },
      log: (evento) => void eventosDoLog.push(evento),
      extrairTexto: extrairTextoFalso,
    })
  return { rede, enviadas, rodar, eventosDoLog, documentos, analises, ambiente }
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
  await banco.apagar(editalCaixa, ne(editalCaixa.numero, ''))
  await banco.apagar(documento, ne(documento.id, ''))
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
    // robots.txt lido uma vez (o indexador reaproveita) e a varredura de editais, sem edital na fonte.
    expect(rede.pedidas).toEqual([ROBOTS, CSV, ...VARREDURA_VAZIA(true)])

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

describe('coleta fora da nuvem (a Caixa responde 403 aos IPs da Cloudflare)', () => {
  it('com COLETA_FORA_DA_NUVEM=caixa o motor não faz nenhuma requisição à Caixa', async () => {
    const { ambiente, rede } = preparar(csvSintetico)
    const resultado = await executarColeta('caixa', {
      ambiente: { ...ambiente, COLETA_FORA_DA_NUVEM: 'caixa' },
      agora: () => DIA_1,
      rede: { fetch: rede.fetch, esperar: semEspera },
      log: () => {},
      extrairTexto: extrairTextoFalso,
    })
    expect(resultado).toEqual({ situacao: 'fora_da_nuvem' })
    expect(rede.pedidas).toEqual([])
    expect(await flagLigada(env.DB, 'coletor_caixa')).toBe(true)
  })

  it('a rotina não enfileira a fonte coletada fora da nuvem', async () => {
    const enviadas: unknown[] = []
    const ambiente = {
      ...env,
      COLETA_FORA_DA_NUVEM: 'mega, caixa',
      FILA_COLETA: { send: async (corpo: unknown) => void enviadas.push(corpo) },
    } as unknown as typeof env
    await modulo.rotina!({ ambiente, execucao: createExecutionContext(), agora: DIA_1.getTime() })
    expect(enviadas).toEqual([])
  })

  it('a fila documentos na nuvem não baixa documento da fonte coletada fora dela', async () => {
    const { rodar } = preparar(csvSintetico)
    await rodar(DIA_1)
    const [primeiro] = await global(env.DB).selecionarCampos({ id: imovel.id }, imovel)
    const buscar = vi.fn(async () => new Response('nao devia buscar'))
    const resultado = await consumirDocumento(
      {
        imovelId: primeiro!.id,
        tipo: 'matricula',
        url: 'https://venda-imoveis.caixa.gov.br/m.pdf',
      },
      {
        ambiente: { ...env, COLETA_FORA_DA_NUVEM: 'caixa' },
        buscar,
        log: () => {},
      },
    )
    expect(resultado).toEqual({ situacao: 'fora_da_nuvem' })
    expect(buscar).not.toHaveBeenCalled()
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

  it('a fila geocodificar vai para o consumidor (imóvel inexistente: confirma sem rede)', async () => {
    const buscar = vi.spyOn(globalThis, 'fetch')
    await expect(
      modulo.consumir!(
        'geocodificar',
        { imovelId: 'imv_inexistente' },
        { ambiente: env, execucao: createExecutionContext(), agora: 0 },
        { id: 'm1', tentativa: 1 },
      ),
    ).resolves.toBeUndefined()
    expect(buscar).not.toHaveBeenCalled()
  })

  it('fila que não é da frente A falha em vez de sumir com a mensagem', async () => {
    await expect(
      modulo.consumir!(
        'enriquecer',
        { imovelId: 'imv_1' },
        { ambiente: env, execucao: createExecutionContext(), agora: 0 },
        { id: 'm1', tentativa: 1 },
      ),
    ).rejects.toThrow(/não consome/)
  })

  it('a fila documentos vai para o consumidor (imóvel inexistente: confirma sem rede)', async () => {
    const buscar = vi.spyOn(globalThis, 'fetch')
    await expect(
      modulo.consumir!(
        'documentos',
        { imovelId: 'imv_inexistente', tipo: 'matricula', url: 'https://exemplo.teste/m.pdf' },
        { ambiente: env, execucao: createExecutionContext(), agora: 0 },
        { id: 'm1', tentativa: 1 },
      ),
    ).resolves.toBeUndefined()
    expect(buscar).not.toHaveBeenCalled()
  })

  it('UFS_ATIVAS aceita lista e ignora lixo', () => {
    expect(ufsAtivas('SP')).toEqual(['SP'])
    expect(ufsAtivas(' sp, RJ ,,X1')).toEqual(['SP', 'RJ'])
    expect(ufsAtivas(undefined)).toEqual([])
  })
})

describe('editais SFI e matrículas depois da coleta (fatia 2)', () => {
  const EDITAIS = rotasDosEditais(['00010226', '00030226'])
  const porChave = async (chave: string) =>
    (await global(env.DB).primeiro(imovel, eq(imovel.chaveFonte, chave)))!

  it('indexa os editais, associa cada SFI ao edital mais recente e enfileira as matrículas', async () => {
    const { rodar, documentos, analises, enviadas } = preparar(csvSintetico, EDITAIS)
    const resultado = await rodar(DIA_1)
    expect(resultado).toMatchObject({
      situacao: 'concluida',
      documentos: {
        editais: { encontrados: ['00010226', '00030226'], falharam: [], pendentes: 0 },
        associacao: { sfi: 14, sfiSemEdital: 2 },
        documentosEnfileirados: 30,
        analisesPedidas: 0,
      },
    })

    // ID em dois editais (0022 está no 0001 e no 0003): vence o de 1º leilão mais recente.
    const duplo = await porChave('8800000000022')
    expect(duplo).toMatchObject({
      editalId: '00030226',
      dataLeilao1: '2027-02-15T14:30:00-03:00',
      dataLeilao2: '2027-02-22T14:30:00-03:00',
      leiloeiro: 'JOAO SINTETICO FILHO',
    })
    const [ligado] = await documentosDoImovel(env.DB, duplo.id)
    expect(ligado).toMatchObject({ papel: 'edital', documento: { tipo: 'edital' } })
    expect(await documentosDoImovel(env.DB, duplo.id)).toHaveLength(1)
    // ID de 8 dígitos no CSV e no edital.
    expect(await porChave('0000099900027')).toMatchObject({ editalId: '00010226' })
    // O edital também lista um imóvel em Venda Direta: não é o edital vigente dele.
    expect(await porChave('8800000000001')).toMatchObject({ editalId: null })
    expect(await porChave('8800000000029')).toMatchObject({ editalId: null })
    expect(await eventos('documento')).toHaveLength(12)
    // 30 novos + 12 com edital novo.
    expect(enviadas).toHaveLength(42)

    expect(documentos).toHaveLength(30)
    expect(documentos).toContainEqual({
      imovelId: duplo.id,
      tipo: 'matricula',
      url: urlDaMatricula('SP', '8800000000022'),
    })
    expect(analises).toEqual([])
  })

  it('segunda coleta: não baixa edital de novo nem reenfileira matrícula já baixada', async () => {
    await preparar(csvSintetico, EDITAIS).rodar(DIA_1)
    const alvo = await porChave('8800000000005')
    const matricula = urlDaMatricula('SP', '8800000000005')
    const redeDaFila = redeSimulada({
      [ROBOTS]: () => new Response(robotsCaixa),
      [matricula]: () => new Response(pdfFalso('matricula-5')),
    })
    const { ambiente } = preparar(csvSintetico)
    const analisesDaFila: unknown[] = []
    await consumirDocumento(
      { imovelId: alvo.id, tipo: 'matricula', url: matricula },
      {
        ambiente: {
          ...ambiente,
          FILA_ANALISE: { send: async (corpo: unknown) => void analisesDaFila.push(corpo) },
        } as unknown as typeof ambiente,
        buscar: criarFetchDaColeta({ fetch: redeDaFila.fetch, esperar: semEspera }),
        robots: criarLeitorDeRobots(),
      },
    )
    expect(analisesDaFila).toHaveLength(1)

    const segunda = preparar(csvSintetico, EDITAIS)
    const resultado = await segunda.rodar(DIA_2)
    expect(segunda.rede.pedidas.filter((url) => url.endsWith('.PDF'))).toEqual(
      [4, 5, 6, 7, 8].map((n) => urlDoEditalSfi(`000${n}0226`)),
    )
    expect(resultado).toMatchObject({
      documentos: {
        editais: { encontrados: [] },
        associacao: { alterados: [] },
        documentosEnfileirados: 29,
      },
    })
    expect(segunda.documentos.map((d) => d.imovelId)).not.toContain(alvo.id)
  })

  it('edital que chega depois da matrícula pede a análise de novo, com os dois documentos', async () => {
    await preparar(csvSintetico).rodar(DIA_1)
    const alvo = await porChave('8800000000022')
    const matricula = urlDaMatricula('SP', '8800000000022')
    const { ambiente, analises } = preparar(csvSintetico)
    const resultado = await consumirDocumento(
      { imovelId: alvo.id, tipo: 'matricula', url: matricula },
      {
        ambiente,
        buscar: criarFetchDaColeta({
          fetch: redeSimulada({
            [ROBOTS]: () => new Response(robotsCaixa),
            [matricula]: () => new Response(pdfFalso('matricula-22')),
          }).fetch,
          esperar: semEspera,
        }),
        robots: criarLeitorDeRobots(),
      },
    )
    expect(resultado).toMatchObject({ situacao: 'gravado', analise: 'pedida' })
    expect(analises).toHaveLength(1)
    expect(analises[0]!.documentoIds).toHaveLength(1)

    const segunda = preparar(csvSintetico, EDITAIS)
    const coleta = await segunda.rodar(DIA_2)
    expect(coleta).toMatchObject({ documentos: { analisesPedidas: 1 } })
    expect(segunda.analises).toHaveLength(1)
    expect(segunda.analises[0]).toMatchObject({ imovelId: alvo.id, modo: 'lote' })
    expect(segunda.analises[0]!.documentoIds).toHaveLength(2)
    // Terceira coleta: o conjunto é o mesmo, nada é pedido de novo.
    const terceira = preparar(csvSintetico, EDITAIS)
    await terceira.rodar(new Date('2026-12-14T08:00:00Z'))
    expect(terceira.analises).toEqual([])
  })

  it('imóvel que deixa de ser SFI perde o edital (o PDF não é o edital vigente dele)', async () => {
    await preparar(csvSintetico, EDITAIS).rodar(DIA_1)
    const virouVendaDireta = csvCom((linhas) =>
      linhas.map((linha) =>
        linha.split(';')[0]!.trim() === '8800000000023'
          ? linha.replace('Leilão SFI - Edital Único', 'Venda Direta Online')
          : linha,
      ),
    )
    const segunda = preparar(virouVendaDireta, EDITAIS)
    await segunda.rodar(DIA_2)
    const alvo = await porChave('8800000000023')
    expect(alvo).toMatchObject({ modalidade: 'venda_direta_online', editalId: null })
    expect(await documentosDoImovel(env.DB, alvo.id)).toEqual([])
    expect(segunda.enviadas).toContainEqual({ imovelId: alvo.id })
  })

  it('302 para o perfdrive na varredura de editais: para a fonte, desliga a flag e não enfileira matrículas', async () => {
    const bloqueada = preparar(csvSintetico, {
      [urlDoEditalSfi('00010227')]: () => new Response(null, { status: 404 }),
      [urlDoEditalSfi('00010226')]: () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://validate.perfdrive.com/caixa?ssa=1' },
        }),
    })
    const resultado = await bloqueada.rodar(DIA_1)
    expect(resultado).toMatchObject({
      situacao: 'bloqueada',
      motivo: expect.stringMatching(/perfdrive/),
    })
    expect(alertas).toEqual(['coletor_bloqueado'])
    expect(await flagLigada(env.DB, 'coletor_caixa')).toBe(false)
    expect(bloqueada.documentos).toEqual([])
    // Nenhuma requisição depois do bloqueio.
    expect(bloqueada.rede.pedidas.at(-1)).toBe(urlDoEditalSfi('00010226'))
  })

  it('robots.txt que proíbe só /editais/: o CSV e as matrículas seguem, a equipe é alertada', async () => {
    const parcial = preparar(csvSintetico, {
      [ROBOTS]: () => new Response('User-agent: *\nDisallow: /editais/EL\n'),
    })
    const resultado = await parcial.rodar(DIA_1)
    expect(resultado).toMatchObject({
      situacao: 'concluida',
      documentos: { editais: null, documentosEnfileirados: 30 },
    })
    expect(parcial.rede.pedidas).toEqual([ROBOTS, CSV])
    expect(alertas).toEqual(['coletor_bloqueado'])
    expect(await flagLigada(env.DB, 'coletor_caixa')).toBe(true)
  })
})
