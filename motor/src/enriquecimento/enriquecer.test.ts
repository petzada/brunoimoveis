// Fila `enriquecer` e rotina de revalidação contra o D1 de teste, com o DataJud no simulador em
// memória: processos citados na análise → registrados → consultados; tribunal fora do ar mantém a
// última resposta boa; texto fora do padrão não é consultado; a rotina enfileira os vencidos.
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { camposVazios, type CamposAnalise } from '../../../shared/contratos/analise'
import { novoId } from '../../../shared/contratos/ids'
import { global } from '../../../shared/db/dono'
import { processosDoImovel } from '../../../shared/db/processos'
import { analise, imovel, processoCitado } from '../../../shared/db/schema'
import { digitoVerificadorCnj } from '../../../shared/enriquecimento/cnj'
import { consumirEnriquecer, esquecerAlertaDeChave, rotinaDeRevalidacao } from './enriquecer'
import { modulo } from './index'

const AGORA = new Date('2026-12-12T09:30:00Z')
const DIA = 24 * 60 * 60 * 1000

function cnj(segmento: string, tribunal: string, sequencial: string) {
  const dv = digitoVerificadorCnj({ sequencial, ano: '2021', segmento, tribunal, origem: '0001' })
  return `${sequencial}-${dv}.2021.${segmento}.${tribunal}.0001`
}

function ambienteDeTeste() {
  const enfileirados: { imovelId: string }[] = []
  const ambiente = {
    ...env,
    FILA_ENRIQUECER: {
      send: vi.fn(async (corpo: { imovelId: string }) => void enfileirados.push(corpo)),
      sendBatch: vi.fn(
        async (mensagens: { body: { imovelId: string } }[]) =>
          void enfileirados.push(...mensagens.map((m) => m.body)),
      ),
    },
  } as unknown as AmbienteDoMotor
  return { ambiente, enfileirados }
}

/** Imóvel do catálogo com análise concluída que cita os processos. */
async function imovelComProcessos(
  processos: { numero: string; descricao: string }[],
  dados: { status?: 'ativo' | 'encerrado'; usuarioId?: string } = {},
) {
  const imovelId = novoId('imv')
  await global(env.DB).inserir(imovel, {
    id: imovelId,
    fonteId: 'caixa',
    chaveFonte: imovelId,
    modalidade: 'venda_online',
    uf: 'SP',
    cidade: 'SAO PAULO',
    tipo: 'apartamento',
    status: dados.status ?? 'ativo',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  const campos: CamposAnalise = camposVazios()
  campos.processos_citados = {
    valor: processos,
    status: 'verificado',
    citacoes: [{ documentoId: 'doc_x', pagina: 1, trecho: 'processo sintético' }],
    origem: 'haiku',
  }
  // Um campo fora do contrato em outro lugar não esconde os processos.
  ;(campos as unknown as Record<string, unknown>).area_privativa_m2 = {
    valor: 'quarenta',
    status: 'verificado',
    citacoes: [],
    origem: 'haiku',
  }
  const analiseId = novoId('ana')
  await global(env.DB).inserir(analise, {
    id: analiseId,
    imovelId,
    versaoPrompt: 'teste',
    status: 'concluida',
    campos,
  })
  await global(env.DB).atualizar(imovel, { analiseId }, eq(imovel.id, imovelId))
  return { imovelId, analiseId }
}

describe('fila enriquecer (DataJud)', () => {
  it('registra os processos da análise e consulta só os números CNJ, pelo tribunal do J.TR', async () => {
    const tjsp = cnj('8', '26', '1000001')
    const trt2 = cnj('5', '02', '1000002')
    const { imovelId } = await imovelComProcessos([
      { numero: tjsp, descricao: 'Execução movida pelo condomínio' },
      { numero: trt2.replace(/\D/g, ''), descricao: 'Reclamação trabalhista' },
      { numero: 'processo 583/2009', descricao: 'Número fora do padrão' },
    ])
    const sim = simuladorEmMemoria({
      roteiros: { datajud: [{ quando: { tribunal: 'trt2' }, resultado: 'nao_encontrado' }] },
    })
    const { ambiente } = ambienteDeTeste()
    const resumo = await consumirEnriquecer({ imovelId }, ambiente, {
      fetchDoDatajud: sim.fetch,
      agora: () => AGORA,
      log: () => {},
    })
    expect(resumo).toEqual({
      registrados: 3,
      consultados: 2,
      porSituacao: { encontrado: 1, nao_encontrado: 1 },
    })
    expect(
      sim
        .pedidos()
        .map((p) => new URL(p.url).pathname)
        .sort(),
    ).toEqual(['/datajud/api_publica_tjsp/_search', '/datajud/api_publica_trt2/_search'])
    const processos = await processosDoImovel(env.DB, imovelId)
    expect(processos.map((p) => [p.numeroCnj, p.situacao, p.tribunal])).toEqual(
      [
        [tjsp, 'encontrado', 'tjsp'],
        [trt2, 'nao_encontrado', 'trt2'],
        ['processo 583/2009', 'numero_invalido', null],
      ].sort((a, b) => a[0]!.localeCompare(b[0]!)),
    )
    const encontrado = processos.find((p) => p.numeroCnj === tjsp)!
    expect(encontrado).toMatchObject({
      classe: 'Execução de Título Extrajudicial',
      ultimoMovimento: 'Mero expediente',
      ultimoMovimentoEm: '2026-11-03T14:22:00.000Z',
      consultadoEm: AGORA.toISOString(),
    })

    // Repetir a mensagem não consulta de novo (resposta com menos de 7 dias) nem duplica.
    const deNovo = await consumirEnriquecer({ imovelId }, ambiente, {
      fetchDoDatajud: sim.fetch,
      agora: () => new Date(AGORA.getTime() + DIA),
    })
    expect(deNovo.consultados).toBe(0)
    expect(await processosDoImovel(env.DB, imovelId)).toHaveLength(3)
  })

  it('tribunal fora do ar não apaga a última resposta boa e volta a ser consultado', async () => {
    const tjsp = cnj('8', '26', '2000001')
    const { imovelId } = await imovelComProcessos([{ numero: tjsp, descricao: 'Ação de cobrança' }])
    const { ambiente } = ambienteDeTeste()
    const sim = simuladorEmMemoria()
    await consumirEnriquecer({ imovelId }, ambiente, {
      fetchDoDatajud: sim.fetch,
      agora: () => AGORA,
    })

    await sim.roteirizar({ datajud: [{ resultado: 'fora_do_ar' }] })
    const oitoDias = new Date(AGORA.getTime() + 8 * DIA)
    const eventos: string[] = []
    const resumo = await consumirEnriquecer({ imovelId }, ambiente, {
      fetchDoDatajud: sim.fetch,
      agora: () => oitoDias,
      log: (evento) => void eventos.push(evento),
    })
    expect(resumo.porSituacao).toEqual({ tribunal_indisponivel: 1 })
    expect(eventos).toContain('enriquecer.tribunal_indisponivel')
    const [processo] = await processosDoImovel(env.DB, imovelId)
    expect(processo).toMatchObject({
      situacao: 'tribunal_indisponivel',
      classe: 'Execução de Título Extrajudicial',
      consultadoEm: AGORA.toISOString(),
      tentadoEm: oitoDias.toISOString(),
    })

    // No dia seguinte o tribunal voltou: consulta de novo, mesmo sem 7 dias.
    await sim.roteirizar({ datajud: [{ resultado: 'nao_encontrado' }] })
    const depois = await consumirEnriquecer({ imovelId }, ambiente, {
      fetchDoDatajud: sim.fetch,
      agora: () => new Date(oitoDias.getTime() + DIA),
    })
    expect(depois.porSituacao).toEqual({ nao_encontrado: 1 })
  })

  it('chave recusada (401): processos ficam indisponíveis, para na primeira e alerta a equipe uma vez', async () => {
    esquecerAlertaDeChave()
    const { imovelId } = await imovelComProcessos([
      { numero: cnj('8', '26', '3000001'), descricao: 'Ação 1' },
      { numero: cnj('8', '26', '3000002'), descricao: 'Ação 2' },
    ])
    const { ambiente } = ambienteDeTeste()
    const comChaveVelha = { ...ambiente, DATAJUD_API_KEY: 'chave-antiga' } as AmbienteDoMotor
    const sim = simuladorEmMemoria()
    const alertas: string[] = []
    const telegram = { enviar: vi.fn(async (texto: string) => void alertas.push(texto)) }
    const deps = { fetchDoDatajud: sim.fetch, agora: () => AGORA, log: () => {}, telegram }

    const resumo = await consumirEnriquecer({ imovelId }, comChaveVelha, deps)
    expect(resumo.consultados).toBe(1)
    expect(resumo.porSituacao).toEqual({ tribunal_indisponivel: 1 })
    expect(alertas).toHaveLength(1)
    expect(alertas[0]).toContain('DataJud recusou a chave')
    expect(alertas[0]).not.toContain('chave-antiga')

    // Outra mensagem logo depois: sem alerta repetido.
    await consumirEnriquecer({ imovelId }, comChaveVelha, deps)
    expect(alertas).toHaveLength(1)

    // Com a chave certa, os dois são consultados.
    const certo = await consumirEnriquecer({ imovelId }, ambiente, deps)
    expect(certo.consultados).toBe(2)
    expect(certo.porSituacao.tribunal_indisponivel ?? 0).toBe(0)
  })

  it('dígito verificador errado nunca vai ao DataJud, nem em linha pendente antiga', async () => {
    const certo = cnj('8', '26', '5000001')
    const errado = certo.replace(/-(\d{2})\./, (_t, dv: string) => `-${dv === '00' ? '01' : '00'}.`)
    const { imovelId, analiseId } = await imovelComProcessos([{ numero: errado, descricao: 'x' }])
    const { ambiente } = ambienteDeTeste()
    const sim = simuladorEmMemoria()
    expect(
      await consumirEnriquecer({ imovelId }, ambiente, {
        fetchDoDatajud: sim.fetch,
        log: () => {},
      }),
    ).toMatchObject({ registrados: 1, consultados: 0 })

    // Linha gravada como `pendente` antes da regra do pedido #75.
    await global(env.DB).atualizar(
      processoCitado,
      { situacao: 'pendente' },
      eq(processoCitado.analiseId, analiseId),
    )
    const eventos: string[] = []
    const resumo = await consumirEnriquecer({ imovelId }, ambiente, {
      fetchDoDatajud: sim.fetch,
      log: (evento) => void eventos.push(evento),
    })
    expect(resumo.consultados).toBe(0)
    expect(eventos).toContain('enriquecer.dv_invalido')
    expect(sim.pedidos()).toHaveLength(0)
    const [processo] = await processosDoImovel(env.DB, imovelId)
    expect(processo?.situacao).toBe('numero_invalido')
  })

  it('imóvel sem análise vigente, ou análise sem processos: nada a consultar', async () => {
    const { ambiente } = ambienteDeTeste()
    const sim = simuladorEmMemoria()
    expect(
      await consumirEnriquecer({ imovelId: novoId('imv') }, ambiente, {
        fetchDoDatajud: sim.fetch,
      }),
    ).toEqual({ registrados: 0, consultados: 0, porSituacao: {} })
    const { imovelId } = await imovelComProcessos([])
    expect(await consumirEnriquecer({ imovelId }, ambiente, { fetchDoDatajud: sim.fetch })).toEqual(
      { registrados: 0, consultados: 0, porSituacao: {} },
    )
    expect(sim.pedidos()).toHaveLength(0)
  })

  it('sem DATAJUD_API_KEY lança (a mensagem volta para a fila e a equipe vê na DLQ)', async () => {
    const { imovelId } = await imovelComProcessos([
      { numero: cnj('8', '26', '3000001'), descricao: 'x' },
    ])
    const { ambiente } = ambienteDeTeste()
    await expect(
      consumirEnriquecer(
        { imovelId },
        { ...ambiente, DATAJUD_API_KEY: undefined },
        {
          fetchDoDatajud: simuladorEmMemoria().fetch,
        },
      ),
    ).rejects.toThrow(/DATAJUD_API_KEY/)
  })
})

describe('rotina de revalidação (06:30)', () => {
  it('enfileira os imóveis ativos com processo pendente ou vencido; encerrados ficam de fora', async () => {
    const ativo = await imovelComProcessos([{ numero: cnj('8', '26', '4000001'), descricao: 'x' }])
    const encerrado = await imovelComProcessos(
      [{ numero: cnj('8', '26', '4000002'), descricao: 'x' }],
      { status: 'encerrado' },
    )
    const { ambiente, enfileirados } = ambienteDeTeste()
    // Registra (pendentes) sem consultar: um DataJud que falha não muda `pendente` para resposta.
    const sim = simuladorEmMemoria({ roteiros: { datajud: [{ resultado: 'fora_do_ar' }] } })
    await consumirEnriquecer(ativo, ambiente, { fetchDoDatajud: sim.fetch, agora: () => AGORA })
    await consumirEnriquecer(encerrado, ambiente, { fetchDoDatajud: sim.fetch, agora: () => AGORA })

    const total = await rotinaDeRevalidacao(ambiente, AGORA)
    expect(total).toBeGreaterThanOrEqual(1)
    const ids = enfileirados.map((m) => m.imovelId)
    expect(ids).toContain(ativo.imovelId)
    expect(ids).not.toContain(encerrado.imovelId)
  })

  it('o módulo liga a fila e a rotina; fila errada lança', async () => {
    const { ambiente } = ambienteDeTeste()
    const contexto = { ambiente, execucao: {} as never, agora: AGORA.getTime() }
    await expect(
      modulo.consumir!('coleta', { fonte: 'caixa' } as never, contexto, { id: '1', tentativa: 1 }),
    ).rejects.toThrow(/não é do enriquecimento/)
    await expect(modulo.rotina!(contexto)).resolves.toBeUndefined()
  })
})
