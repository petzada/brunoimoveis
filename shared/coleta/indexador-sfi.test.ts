// Indexador de editais SFI contra o D1 e o R2 de teste, com a rede simulada (coleta.md §2.2 e §8).
import { env } from 'cloudflare:workers'
import { ne } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import robotsCaixa from '../../fixtures/coleta/robots-caixa.sintetico.txt?raw'
import { chaveDoPdf, chaveDoTexto, textoDoDocumentoSchema } from '../contratos/arquivos'
import { BloqueioDetectado } from '../contratos/portas'
import { global } from '../db/dono'
import { documento, editalCaixa } from '../db/schema'
import { RobotsNaoPermite } from './caixa'
import { urlDoEditalSfi } from './editais-sfi'
import { indexarEditaisSfi, type DependenciasDoIndexador } from './indexador-sfi'
import { criarFetchDaColeta } from './rede'
import { criarLeitorDeRobots } from './robots'
import { extrairTextoFalso, pdfFalso, rotasDosEditais } from './testes/editais-simulados'
import { redeSimulada, semEspera, type Rota } from './testes/rede-simulada'

const ROBOTS = 'https://venda-imoveis.caixa.gov.br/robots.txt'
const AGORA = new Date('2026-12-12T08:00:00Z')
const url = urlDoEditalSfi

function preparar(rotas: Record<string, Rota>, extras: Partial<DependenciasDoIndexador> = {}) {
  const rede = redeSimulada({ [ROBOTS]: () => new Response(robotsCaixa), ...rotas })
  const eventos: { evento: string; dados?: Record<string, unknown> }[] = []
  const dependencias: DependenciasDoIndexador = {
    d1: env.DB,
    arquivos: env.ARQUIVOS,
    buscar: criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera }),
    robots: criarLeitorDeRobots(),
    extrairTexto: extrairTextoFalso,
    agora: AGORA,
    primeiraDoMes: false,
    log: (evento, dados) => void eventos.push({ evento, dados }),
    ...extras,
  }
  return { rede, eventos, dependencias }
}

const editais = () => global(env.DB).selecionar(editalCaixa)

beforeEach(async () => {
  await global(env.DB).apagar(editalCaixa, ne(editalCaixa.numero, ''))
  await global(env.DB).apagar(documento, ne(documento.id, ''))
})

describe('indexarEditaisSfi', () => {
  it('varre a partir do 1, para depois de 5 erros 404 seguidos e indexa o que achou', async () => {
    const { rede, dependencias } = preparar(rotasDosEditais(['00010226', '00030226']))
    const resumo = await indexarEditaisSfi(dependencias)

    // 1 e 3 existem; o 2 é um buraco (404) que não encerra; 4–8 são os 5 seguidos que encerram.
    const heads = rede.pedidas.filter((pedida) => pedida !== ROBOTS)
    expect(heads.slice(0, 8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => url(`000${n}0226`)))
    expect(resumo).toMatchObject({
      sufixos: ['0226'],
      encontrados: ['00010226', '00030226'],
      indexados: ['00030226', '00010226'], // o mais novo primeiro
      falharam: [],
      pendentes: 0,
    })
    const linhas = await editais()
    const e1 = linhas.find((linha) => linha.numero === '00010226')!
    expect(e1).toMatchObject({
      url: url('00010226'),
      leiloeiro: 'MARIA SINTETICA DE TESTE',
      siteLeiloeiro: 'www.leiloeirasintetica.com.br',
      dataLeilao1: '2027-01-10T10:00:00-03:00',
      dataLeilao2: '2027-01-17T10:00:00-03:00',
      indexadoEm: AGORA.toISOString(),
    })
    expect(e1.idsImoveis).toContain('0000099900027')
    // O PDF foi para o R2 e virou documento do catálogo.
    const doc = await global(env.DB).primeiro(documento)
    expect(doc).toMatchObject({ tipo: 'edital', origem: 'coleta', usuarioId: null })
    const docs = await global(env.DB).selecionar(documento)
    expect(docs).toHaveLength(2)
    expect(docs.map((d) => d.id)).toContain(e1.documentoId)
    const docE1 = docs.find((d) => d.id === e1.documentoId)!
    expect(docE1.urlOrigem).toBe(url('00010226'))
    expect(docE1.paginas).toBe(3)
    expect(await env.ARQUIVOS.head(chaveDoPdf(docE1.sha256))).not.toBeNull()
  })

  it('segunda execução: começa do maior número conhecido + 1 e não baixa de novo', async () => {
    const primeira = preparar(rotasDosEditais(['00010226', '00030226']))
    await indexarEditaisSfi(primeira.dependencias)
    const segunda = preparar(rotasDosEditais(['00010226', '00030226', '00040226']))
    const resumo = await indexarEditaisSfi(segunda.dependencias)
    expect(segunda.rede.pedidas.filter((p) => p !== ROBOTS)[0]).toBe(url('00040226'))
    expect(resumo.encontrados).toEqual(['00040226'])
    // O 4 não tem texto simulado: falha, fica pendente e a coleta segue.
    expect(resumo.falharam).toEqual([
      { numero: '00040226', motivo: 'PDF sem texto simulado: 00040226' },
    ])
    expect(resumo.pendentes).toBe(1)
    expect((await editais()).find((e) => e.numero === '00040226')?.indexadoEm).toBeNull()
  })

  it('limite por execução: processa os mais novos; o resto fica para a próxima coleta', async () => {
    const { dependencias } = preparar(rotasDosEditais(['00010226', '00030226']), { limite: 1 })
    const resumo = await indexarEditaisSfi(dependencias)
    expect(resumo.indexados).toEqual(['00030226'])
    expect(resumo.pendentes).toBe(1)
    const depois = preparar(rotasDosEditais(['00010226', '00030226']), { limite: 1 })
    expect((await indexarEditaisSfi(depois.dependencias)).indexados).toEqual(['00010226'])
  })

  it('virada de ano: na 1ª coleta do mês testa EL0001 do sufixo seguinte e passa a varrê-lo', async () => {
    const { rede, dependencias } = preparar(
      {
        ...rotasDosEditais(['00010226']),
        [url('00010227')]: () => new Response(null, { status: 200 }),
        [url('00020227')]: () => new Response(null, { status: 200 }),
      },
      { primeiraDoMes: true, limite: 0 },
    )
    const resumo = await indexarEditaisSfi(dependencias)
    expect(rede.pedidas[1]).toBe(url('00010227'))
    expect(resumo.sufixos).toEqual(['0226', '0227'])
    expect(resumo.encontrados).toEqual(['00010227', '00010226', '00020227'])
    // Fora da 1ª coleta do mês, o sufixo do ano seguinte não é testado.
    await global(env.DB).apagar(editalCaixa, ne(editalCaixa.numero, ''))
    const semVirada = preparar(rotasDosEditais(['00010226']), { limite: 0 })
    await indexarEditaisSfi(semVirada.dependencias)
    expect(semVirada.rede.pedidas).not.toContain(url('00010227'))
  })

  it('5xx na varredura interrompe o sufixo sem marcar nada; a próxima coleta retoma dali', async () => {
    const { dependencias, eventos } = preparar({
      ...rotasDosEditais(['00010226']),
      [url('00020226')]: () => new Response('erro', { status: 503 }),
    })
    const resumo = await indexarEditaisSfi(dependencias)
    expect(resumo.encontrados).toEqual(['00010226'])
    expect(eventos.map((e) => e.evento)).toContain('indexador_varredura_interrompida')
  })

  it('302 para o perfdrive no HEAD: BloqueioDetectado sobe (a coleta para a fonte)', async () => {
    const { dependencias } = preparar({
      [url('00010226')]: () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://validate.perfdrive.com/?ssa=1' },
        }),
    })
    await expect(indexarEditaisSfi(dependencias)).rejects.toBeInstanceOf(BloqueioDetectado)
    expect(await editais()).toEqual([])
  })

  it('robots.txt que proíbe /editais/: não faz nenhuma requisição aos editais', async () => {
    const { rede, dependencias } = preparar({
      [ROBOTS]: () => new Response('User-agent: *\nDisallow: /editais/\n'),
    })
    await expect(indexarEditaisSfi(dependencias)).rejects.toBeInstanceOf(RobotsNaoPermite)
    expect(rede.pedidas).toEqual([ROBOTS])
  })

  it('o que não é PDF (página de erro com 200) não vira documento', async () => {
    const { dependencias } = preparar({
      [url('00010226')]: (_u, init) =>
        init?.method === 'HEAD'
          ? new Response(null, { status: 200 })
          : new Response('<html>manutenção</html>', { headers: { 'content-type': 'text/html' } }),
    })
    const resumo = await indexarEditaisSfi(dependencias)
    expect(resumo.falharam[0]?.motivo).toMatch(/não é PDF/)
    expect(await global(env.DB).selecionar(documento)).toEqual([])
    expect(pdfFalso('x')[0]).toBe(0x25) // sanidade do PDF falso
  })

  it('extrai o texto uma vez só: guarda mascarado em textos/ e reaproveita depois (pedido #64)', async () => {
    const { dependencias } = preparar(rotasDosEditais(['00010226']))
    await indexarEditaisSfi(dependencias)
    const [doc] = await global(env.DB).selecionar(documento)
    expect(doc).toMatchObject({ textoStatus: 'pronto', textoR2Key: chaveDoTexto(doc!.sha256) })
    const guardado = textoDoDocumentoSchema.parse(
      await (await env.ARQUIVOS.get(chaveDoTexto(doc!.sha256)))!.json(),
    )
    expect(guardado.paginas.join('\n')).toContain('99900027')

    // Outra execução do zero (linhas apagadas), com o extrairTexto quebrado: lê do R2.
    await global(env.DB).apagar(editalCaixa, ne(editalCaixa.numero, ''))
    await global(env.DB).apagar(documento, ne(documento.id, ''))
    const semExtrair = preparar(rotasDosEditais(['00010226']), {
      extrairTexto: async () => {
        throw new Error('não devia extrair de novo')
      },
    })
    const resumo = await indexarEditaisSfi(semExtrair.dependencias)
    expect(resumo).toMatchObject({ indexados: ['00010226'], falharam: [] })
    const [edital] = await editais()
    expect(edital!.idsImoveis).toContain('0000099900027')
    expect(await global(env.DB).primeiro(documento)).toMatchObject({ textoStatus: 'pronto' })
    await env.ARQUIVOS.delete(chaveDoTexto(doc!.sha256))
  })
})
