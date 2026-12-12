// Cliente do DataJud contra o simulador em memória (nenhuma chamada real, AGENTS.md regra 8):
// encontrado, não encontrado, tribunal fora do ar, tempo esgotado, alias sem índice, chave recusada,
// rede e corpo inválido. Tribunal fora do ar nunca vira processo inexistente.
import { describe, expect, it } from 'vitest'
import { simuladorEmMemoria } from '../../simulador/src/memoria'
import { consultaDatajudSchema } from '../contratos/mercado'
import { digitoVerificadorCnj } from './cnj'
import { consultarDatajud, dataIsoDoDatajud, type DependenciasDoDatajud } from './datajud'

const ambiente: DependenciasDoDatajud['ambiente'] = {
  AMBIENTE: 'local',
  DATAJUD_BASE_URL: 'https://simulador.teste/datajud',
  DATAJUD_API_KEY: 'simulador',
}

function numero(segmento: string, tribunal: string, sequencial = '0001234') {
  const partes = { sequencial, ano: '2020', segmento, tribunal, origem: '0100' }
  return `${sequencial}-${digitoVerificadorCnj(partes)}.2020.${segmento}.${tribunal}.0100`
}

const TJSP = numero('8', '26')

describe('consultarDatajud', () => {
  it('encontrado: classe e o movimento mais novo (a API manda fora de ordem); corpo pelo número', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        datajud: [
          {
            resultado: 'encontrado',
            processo: {
              classe: 'Execução de Título Extrajudicial',
              movimentos: [
                { nome: 'Distribuição', dataHora: '2020-03-10T09:12:00.000Z' },
                { nome: 'Penhora', dataHora: '2026-10-01T12:00:00.000Z' },
                { nome: 'Mero expediente', dataHora: '2025-01-05T08:00:00.000Z' },
              ],
            },
          },
        ],
      },
    })
    const consulta = await consultarDatajud(TJSP, { ambiente, fetch: sim.fetch })
    expect(consultaDatajudSchema.parse(consulta)).toEqual({
      situacao: 'encontrado',
      tribunal: 'tjsp',
      classe: 'Execução de Título Extrajudicial',
      ultimoMovimento: 'Penhora',
      ultimoMovimentoEm: '2026-10-01T12:00:00.000Z',
    })
    const [pedido] = sim.pedidos()
    expect(pedido!.url).toBe('https://simulador.teste/datajud/api_publica_tjsp/_search')
    expect(JSON.parse(pedido!.corpo)).toEqual({
      query: { match: { numeroProcesso: TJSP.replace(/\D/g, '') } },
    })
  })

  it('não encontrado (200 sem hits) ≠ fora do ar (503) ≠ tempo esgotado (504)', async () => {
    const trt2 = numero('5', '02')
    const trf3 = numero('4', '03')
    const sim = simuladorEmMemoria({
      roteiros: {
        datajud: [
          { quando: { tribunal: 'tjsp' }, resultado: 'nao_encontrado' },
          { quando: { tribunal: 'trt2' }, resultado: 'fora_do_ar' },
          { quando: { tribunal: 'trf3' }, resultado: 'tempo_esgotado' },
        ],
      },
    })
    const dependencias = { ambiente, fetch: sim.fetch }
    expect(await consultarDatajud(TJSP, dependencias)).toEqual({
      situacao: 'nao_encontrado',
      tribunal: 'tjsp',
    })
    expect(await consultarDatajud(trt2, dependencias)).toMatchObject({
      situacao: 'tribunal_indisponivel',
      tribunal: 'trt2',
      erro: expect.stringContaining('503'),
    })
    expect(await consultarDatajud(trf3, dependencias)).toMatchObject({
      situacao: 'tribunal_indisponivel',
      tribunal: 'trf3',
      erro: expect.stringContaining('504'),
    })
  })

  it('segmento sem índice no DataJud (STF): indisponível sem chamar a rede', async () => {
    const sim = simuladorEmMemoria()
    const consulta = await consultarDatajud(numero('1', '00'), { ambiente, fetch: sim.fetch })
    expect(consulta).toMatchObject({ situacao: 'tribunal_indisponivel', tribunal: null })
    expect(sim.pedidos()).toHaveLength(0)
  })

  it('404 do índice, chave recusada, 429, rede, timeout e corpo inválido → indisponível', async () => {
    const respostas: (() => Promise<Response>)[] = [
      async () => Response.json({ error: { type: 'index_not_found_exception' } }, { status: 404 }),
      async () => new Response('', { status: 401 }),
      async () => new Response('', { status: 429 }),
      async () => {
        throw new TypeError('fetch failed')
      },
      async () => {
        throw new DOMException('esgotou', 'TimeoutError')
      },
      async () => new Response('<html>manutenção</html>', { status: 200 }),
      async () => Response.json({ resultado: 'outro formato' }),
    ]
    const erros: string[] = []
    for (const responder of respostas) {
      const consulta = await consultarDatajud(TJSP, {
        ambiente,
        fetch: (async () => responder()) as unknown as typeof fetch,
      })
      expect(consulta.situacao).toBe('tribunal_indisponivel')
      expect(consultaDatajudSchema.safeParse(consulta).success).toBe(true)
      if (consulta.situacao === 'tribunal_indisponivel') erros.push(consulta.erro)
    }
    expect(erros).toEqual([
      expect.stringContaining('404'),
      expect.stringContaining('chave'),
      expect.stringContaining('limite'),
      expect.stringContaining('rede'),
      'tempo esgotado',
      expect.stringContaining('JSON'),
      expect.stringContaining('formato'),
    ])
  })

  it('a chave do simulador errada dá 401 (chave recusada), sem vazar a chave no erro', async () => {
    const sim = simuladorEmMemoria({ chave: 'outra' })
    const consulta = await consultarDatajud(TJSP, { ambiente, fetch: sim.fetch })
    expect(consulta).toMatchObject({ situacao: 'tribunal_indisponivel' })
    expect(JSON.stringify(consulta)).not.toContain('simulador')
  })

  it('erros de quem chama lançam: sem chave, base local vazia, número fora do padrão', async () => {
    const sim = simuladorEmMemoria()
    await expect(
      consultarDatajud(TJSP, { ambiente: { ...ambiente, DATAJUD_API_KEY: '' }, fetch: sim.fetch }),
    ).rejects.toThrow(/DATAJUD_API_KEY/)
    await expect(
      consultarDatajud(TJSP, { ambiente: { ...ambiente, DATAJUD_BASE_URL: '' }, fetch: sim.fetch }),
    ).rejects.toThrow(/DATAJUD_BASE_URL/)
    await expect(consultarDatajud('583/2009', { ambiente, fetch: sim.fetch })).rejects.toThrow(/CNJ/)
  })

  it('produção vai sempre ao endereço oficial', async () => {
    const urls: string[] = []
    await consultarDatajud(TJSP, {
      ambiente: { ...ambiente, AMBIENTE: 'producao' },
      fetch: (async (url: string) => {
        urls.push(String(url))
        return Response.json({ hits: { total: { value: 0 }, hits: [] } })
      }) as unknown as typeof fetch,
    })
    expect(urls).toEqual(['https://api-publica.datajud.cnj.jus.br/api_publica_tjsp/_search'])
  })
})

describe('dataIsoDoDatajud', () => {
  it('com fuso, sem fuso (Brasília), só a data e inválida', () => {
    expect(dataIsoDoDatajud('2026-11-03T14:22:00.000Z')).toBe('2026-11-03T14:22:00.000Z')
    expect(dataIsoDoDatajud('2023-05-10T10:22:33')).toBe('2023-05-10T13:22:33.000Z')
    expect(dataIsoDoDatajud('2023-05-10')).toBe('2023-05-10T03:00:00.000Z')
    expect(dataIsoDoDatajud('ontem')).toBeNull()
    expect(dataIsoDoDatajud(undefined)).toBeNull()
  })
})
