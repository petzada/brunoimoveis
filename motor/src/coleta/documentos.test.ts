// Fila `documentos` (A2) contra o D1 e o R2 de teste, com a rede simulada (nenhuma requisição sai).
import { env } from 'cloudflare:workers'
import { eq, ne } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import robotsCaixa from '../../../fixtures/coleta/robots-caixa.sintetico.txt?raw'
import { urlDaMatricula } from '../../../shared/coleta/caixa'
import { pdfFalso } from '../../../shared/coleta/testes/editais-simulados'
import { criarFetchDaColeta } from '../../../shared/coleta/rede'
import { criarLeitorDeRobots } from '../../../shared/coleta/robots'
import { redeSimulada, semEspera, type Rota } from '../../../shared/coleta/testes/rede-simulada'
import { chaveDoPdf } from '../../../shared/contratos/arquivos'
import { novoId } from '../../../shared/contratos/ids'
import {
  documentosDoImovel,
  gravarDocumento,
  ligarDocumentoAoImovel,
} from '../../../shared/db/documentos'
import { global } from '../../../shared/db/dono'
import { documento, imovel } from '../../../shared/db/schema'
import { flagLigada, gravarFlag } from '../../../shared/flags'
import { consumirDocumento, type AmbienteDosDocumentos } from './documentos'

const ROBOTS = 'https://venda-imoveis.caixa.gov.br/robots.txt'
const AGORA = new Date('2026-12-12T09:00:00Z')

let alertas: string[]
beforeEach(async () => {
  await global(env.DB).apagar(imovel, ne(imovel.id, ''))
  await global(env.DB).apagar(documento, ne(documento.id, ''))
  await gravarFlag(env.DB, 'coletor_caixa', { ligada: true }, 'usr_teste')
  alertas = []
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation((mensagem, dados) => {
    if (mensagem === 'alerta da equipe (sem Telegram)')
      alertas.push((dados as { tipo: string }).tipo)
  })
})

async function criarImovel(
  chave: string,
  extras: Partial<typeof imovel.$inferInsert> = {},
): Promise<{ id: string; url: string }> {
  const id = novoId('imv')
  await global(env.DB).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: chave,
    natureza: 'extrajudicial',
    modalidade: 'venda_direta_online',
    uf: 'SP',
    cidade: 'SAO PAULO',
    tipo: 'apartamento',
    linkOficial: `https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel=${chave}`,
    ...extras,
  })
  return { id, url: urlDaMatricula('SP', chave) }
}

function preparar(rotas: Record<string, Rota>, opcoes: { envioFalha?: boolean } = {}) {
  const rede = redeSimulada({ [ROBOTS]: () => new Response(robotsCaixa), ...rotas })
  const analises: { imovelId: string; documentoIds: string[]; modo: string }[] = []
  const ambiente: AmbienteDosDocumentos = {
    ...env,
    FILA_ANALISE: {
      send: vi.fn(async (corpo: (typeof analises)[number]) => {
        if (opcoes.envioFalha) throw new Error('fila fora do ar')
        analises.push(corpo)
      }),
    } as unknown as AmbienteDosDocumentos['FILA_ANALISE'],
  }
  const consumir = (mensagem: { imovelId: string; url: string; tipo?: 'matricula' | 'edital' }) =>
    consumirDocumento(
      { tipo: 'matricula', ...mensagem },
      {
        ambiente,
        buscar: criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera }),
        robots: criarLeitorDeRobots(),
        agora: () => AGORA,
      },
    )
  return { rede, analises, consumir }
}

const pdf = (marca: string) => () =>
  new Response(pdfFalso(marca), { headers: { 'content-type': 'application/pdf' } })

describe('fila documentos', () => {
  it('baixa a matrícula, grava no R2 e em documento, liga ao imóvel e pede a análise', async () => {
    const alvo = await criarImovel('8800000000001')
    const { consumir, analises, rede } = preparar({ [alvo.url]: pdf('m1') })
    const resultado = await consumir({ imovelId: alvo.id, url: alvo.url })
    expect(resultado).toMatchObject({ situacao: 'gravado', analise: 'pedida' })
    expect(rede.pedidas).toEqual([ROBOTS, alvo.url])
    expect(rede.agentes.every((agente) => agente?.startsWith('LeiloesBot/1.0'))).toBe(true)

    const [ligado] = await documentosDoImovel(env.DB, alvo.id)
    expect(ligado).toMatchObject({
      papel: 'matricula',
      documento: {
        tipo: 'matricula',
        origem: 'coleta',
        urlOrigem: alvo.url,
        textoStatus: 'pendente',
      },
    })
    const objeto = await env.ARQUIVOS.get(chaveDoPdf(ligado!.documento.sha256))
    expect(new TextDecoder().decode(await objeto!.arrayBuffer())).toContain('sintetico m1')
    expect(analises).toEqual([
      { imovelId: alvo.id, documentoIds: [ligado!.documento.id], modo: 'lote' },
    ])
  })

  it('mensagem repetida: não baixa de novo e não pede a mesma análise duas vezes', async () => {
    const alvo = await criarImovel('8800000000002')
    const { consumir, analises, rede } = preparar({ [alvo.url]: pdf('m2') })
    await consumir({ imovelId: alvo.id, url: alvo.url })
    const repetida = await consumir({ imovelId: alvo.id, url: alvo.url })
    expect(repetida).toMatchObject({ situacao: 'ja_existia', analise: 'ja_pedida' })
    expect(rede.pedidas.filter((url) => url === alvo.url)).toHaveLength(1)
    expect(analises).toHaveLength(1)
  })

  it('o mesmo PDF em dois imóveis reaproveita o documento (sha256)', async () => {
    const a = await criarImovel('8800000000003')
    const b = await criarImovel('8800000000004')
    const { consumir } = preparar({ [a.url]: pdf('igual'), [b.url]: pdf('igual') })
    const ra = await consumir({ imovelId: a.id, url: a.url })
    const rb = await consumir({ imovelId: b.id, url: b.url })
    expect(ra).toMatchObject({ situacao: 'gravado' })
    expect(rb).toMatchObject({ situacao: 'gravado' })
    expect((ra as { documentoId: string }).documentoId).toBe(
      (rb as { documentoId: string }).documentoId,
    )
    expect(await global(env.DB).contar(documento)).toBe(1)
  })

  it('SFI com edital associado ainda sem o documento do edital: espera (análise incompleta)', async () => {
    const alvo = await criarImovel('8800000000005', {
      modalidade: 'leilao_sfi',
      editalId: '00010226',
    })
    const { consumir, analises } = preparar({ [alvo.url]: pdf('m5') })
    expect(await consumir({ imovelId: alvo.id, url: alvo.url })).toMatchObject({
      situacao: 'gravado',
      analise: 'incompleta',
    })
    expect(analises).toEqual([])
  })

  it('matrícula 404: com o edital já ligado, analisa só com o edital; sem documento nenhum, não pede', async () => {
    const comEdital = await criarImovel('8800000000006', {
      modalidade: 'leilao_sfi',
      editalId: '00010226',
    })
    const { documento: edital } = await gravarDocumento(env.DB, null, {
      tipo: 'edital',
      origem: 'coleta',
      sha256: 'a'.repeat(64),
    })
    await ligarDocumentoAoImovel(env.DB, {
      imovelId: comEdital.id,
      documentoId: edital.id,
      papel: 'edital',
    })
    const semNada = await criarImovel('8800000000007')
    const { consumir, analises } = preparar({})
    expect(await consumir({ imovelId: comEdital.id, url: comEdital.url })).toMatchObject({
      situacao: 'indisponivel',
      motivo: '404',
      analise: 'pedida',
    })
    expect(analises).toEqual([{ imovelId: comEdital.id, documentoIds: [edital.id], modo: 'lote' }])
    expect(await consumir({ imovelId: semNada.id, url: semNada.url })).toMatchObject({
      situacao: 'indisponivel',
      analise: 'incompleta',
    })
    expect(analises).toHaveLength(1)
  })

  it('resposta que não é PDF (HTML com 200) não vira documento', async () => {
    const alvo = await criarImovel('8800000000008')
    const { consumir } = preparar({
      [alvo.url]: () =>
        new Response('<html>erro</html>', { headers: { 'content-type': 'text/html' } }),
    })
    expect(await consumir({ imovelId: alvo.id, url: alvo.url })).toMatchObject({
      situacao: 'indisponivel',
      motivo: expect.stringMatching(/não é PDF/),
    })
    expect(await global(env.DB).contar(documento)).toBe(0)
  })

  it('302 para o perfdrive: para a fonte, desliga a flag, alerta e não faz mais requisição', async () => {
    const a = await criarImovel('8800000000009')
    const b = await criarImovel('8800000000010')
    const { consumir, rede } = preparar({
      [a.url]: () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://validate.perfdrive.com/x' },
        }),
      [b.url]: pdf('b'),
    })
    expect(await consumir({ imovelId: a.id, url: a.url })).toMatchObject({ situacao: 'bloqueada' })
    expect(alertas).toEqual(['coletor_bloqueado'])
    expect(await flagLigada(env.DB, 'coletor_caixa')).toBe(false)
    const pedidasAntes = rede.pedidas.length
    expect(await consumir({ imovelId: b.id, url: b.url })).toEqual({
      situacao: 'coletor_desligado',
    })
    expect(rede.pedidas).toHaveLength(pedidasAntes)
  })

  it('403 também é bloqueio', async () => {
    const alvo = await criarImovel('8800000000011')
    const { consumir } = preparar({ [alvo.url]: () => new Response('proibido', { status: 403 }) })
    expect(await consumir({ imovelId: alvo.id, url: alvo.url })).toMatchObject({
      situacao: 'bloqueada',
    })
    expect(await flagLigada(env.DB, 'coletor_caixa')).toBe(false)
  })

  it('robots.txt que proíbe a matrícula: não baixa', async () => {
    const alvo = await criarImovel('8800000000012')
    const { consumir, rede } = preparar({
      [ROBOTS]: () => new Response('User-agent: *\nDisallow: /editais/matricula/\n'),
      [alvo.url]: pdf('m12'),
    })
    expect(await consumir({ imovelId: alvo.id, url: alvo.url })).toMatchObject({
      situacao: 'robots_nao_permite',
    })
    expect(rede.pedidas).toEqual([ROBOTS])
  })

  it('5xx sobe para a fila tentar de novo (nada gravado)', async () => {
    const alvo = await criarImovel('8800000000013')
    const { consumir } = preparar({ [alvo.url]: () => new Response('erro', { status: 502 }) })
    await expect(consumir({ imovelId: alvo.id, url: alvo.url })).rejects.toThrow(/502/)
    expect(await global(env.DB).contar(documento)).toBe(0)
  })

  it('envio da análise falhou: a marca é desfeita e a nova tentativa pede de novo', async () => {
    const alvo = await criarImovel('8800000000014')
    const falha = preparar({ [alvo.url]: pdf('m14') }, { envioFalha: true })
    await expect(falha.consumir({ imovelId: alvo.id, url: alvo.url })).rejects.toThrow(
      /fila fora do ar/,
    )
    const linha = await global(env.DB).primeiro(imovel, eq(imovel.id, alvo.id))
    expect(linha?.analisePedidaDocumentos).toBeNull()
    const nova = preparar({ [alvo.url]: pdf('m14') })
    expect(await nova.consumir({ imovelId: alvo.id, url: alvo.url })).toMatchObject({
      situacao: 'ja_existia',
      analise: 'pedida',
    })
    expect(nova.analises).toHaveLength(1)
  })

  it('imóvel encerrado ou inexistente: confirma sem nenhuma requisição', async () => {
    const alvo = await criarImovel('8800000000015', { status: 'encerrado' })
    const { consumir, rede } = preparar({ [alvo.url]: pdf('m15') })
    expect(await consumir({ imovelId: alvo.id, url: alvo.url })).toEqual({
      situacao: 'imovel_encerrado',
    })
    expect(await consumir({ imovelId: 'imv_nao_existe', url: alvo.url })).toEqual({
      situacao: 'imovel_inexistente',
    })
    expect(rede.pedidas).toEqual([])
  })
})
