// Camada de dados da fatia 3: preço e aluguel por m², geocodificação, processos citados (DataJud) e
// pins do mapa (com isolamento entre usuários).
import type { D1Database } from '@cloudflare/workers-types'
import { and, eq, inArray } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { novoId } from '../contratos/ids'
import type { PrecoM2 } from '../contratos/mercado'
import type { ResultadoFinanceiro } from '../contratos/regras'
import { doUsuario, entreUsuarios, global } from './dono'
import {
  consultasDeFallbackDesde,
  gravarGeocodificacao,
  gravarGeocodificacoes,
  imoveisParaFallback,
  imoveisSemCoordenada,
  registrarFallbackSemResultado,
} from './geocodificacao'
import { aluguelM2Vigente, gravarAlugueisM2, gravarPrecosM2, precosM2Vigentes } from './mercado'
import {
  gravarConsultaDatajud,
  imoveisComProcessosParaRevalidar,
  processosAConsultar,
  processosDaAnalise,
  processosDoImovel,
  registrarProcessosCitados,
} from './processos'
import { analise, compatibilidade, imovel, perfilFinanceiro } from './schema'
import { bancoDeTeste, criarUsuarioDeTeste, testarIsolamento } from './testes/isolamento'

async function criarImovel(
  d1: D1Database,
  dados: Partial<typeof imovel.$inferInsert> = {},
): Promise<string> {
  const id = dados.id ?? novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'venda_online',
    uf: 'SP',
    cidade: 'SAO PAULO',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
    precoCentavos: 20_000_000,
    ...dados,
  })
  return id
}

async function criarAnaliseDoImovel(d1: D1Database, imovelId: string): Promise<string> {
  const id = novoId('ana')
  await global(d1).inserir(analise, {
    id,
    imovelId,
    versaoPrompt: 'teste',
    status: 'concluida',
  })
  await global(d1).atualizar(imovel, { analiseId: id }, eq(imovel.id, imovelId))
  return id
}

// Preço do m² ------------------------------------------------------------------------------------

const preco = (dados: Partial<PrecoM2> = {}): PrecoM2 => ({
  municipio: 'SAO PAULO',
  distrito: 'PINHEIROS',
  tipo: 'apartamento',
  natureza: 'mercado',
  medianaCentavosM2: 1_300_000,
  n: 40,
  periodoInicio: '2025-11-01',
  periodoFim: '2026-10-31',
  fonte: 'itbi_sp',
  ...dados,
})

describe('preco_m2', () => {
  it('grava, faz upsert pelo período e lê o vigente por distrito e natureza', async () => {
    const d1 = bancoDeTeste()
    await gravarPrecosM2(d1, [
      preco(),
      preco({
        periodoInicio: '2025-12-01',
        periodoFim: '2026-11-30',
        medianaCentavosM2: 1_350_000,
      }),
      preco({ natureza: 'arrematacao', medianaCentavosM2: 800_000, n: 11 }),
      preco({ distrito: '', medianaCentavosM2: 1_000_000, n: 900 }),
      preco({ tipo: 'casa', medianaCentavosM2: 900_000 }),
    ])
    // Mesmo período de novo: substitui.
    await gravarPrecosM2(d1, [
      preco({
        periodoInicio: '2025-12-01',
        periodoFim: '2026-11-30',
        medianaCentavosM2: 1_360_000,
        n: 45,
      }),
    ])

    const vigentes = await precosM2Vigentes(d1, {
      municipio: 'SAO PAULO',
      tipo: 'apartamento',
      distritos: ['PINHEIROS', ''],
    })
    const porChave = Object.fromEntries(vigentes.map((v) => [`${v.distrito}|${v.natureza}`, v]))
    expect(Object.keys(porChave).sort()).toEqual([
      'PINHEIROS|arrematacao',
      'PINHEIROS|mercado',
      '|mercado',
    ])
    expect(porChave['PINHEIROS|mercado']).toMatchObject({
      medianaCentavosM2: 1_360_000,
      n: 45,
      periodoFim: '2026-11-30',
    })
    expect(porChave['|mercado']!.n).toBe(900)

    const soArrematacao = await precosM2Vigentes(d1, {
      municipio: 'SAO PAULO',
      tipo: 'apartamento',
      distritos: ['PINHEIROS'],
      naturezas: ['arrematacao'],
    })
    expect(soArrematacao.map((v) => v.medianaCentavosM2)).toEqual([800_000])
    expect(
      await precosM2Vigentes(d1, {
        municipio: 'SAO PAULO',
        tipo: 'apartamento',
        distritos: ['SE'],
      }),
    ).toEqual([])
  })

  it('carga grande passa do limite de 100 parâmetros em pedaços', async () => {
    const d1 = bancoDeTeste()
    const linhas = Array.from({ length: 60 }, (_, i) => preco({ distrito: `DISTRITO ${i}` }))
    expect(await gravarPrecosM2(d1, linhas)).toBe(60)
    const lidas = await precosM2Vigentes(d1, {
      municipio: 'SAO PAULO',
      tipo: 'apartamento',
      distritos: linhas.map((l) => l.distrito),
    })
    expect(lidas).toHaveLength(60)
  })

  it('linha inválida não grava nada', async () => {
    const d1 = bancoDeTeste()
    await expect(
      gravarPrecosM2(d1, [preco({ distrito: 'BUTANTA' }), preco({ municipio: 'São Paulo' })]),
    ).rejects.toThrow()
    expect(
      await precosM2Vigentes(d1, {
        municipio: 'SAO PAULO',
        tipo: 'apartamento',
        distritos: ['BUTANTA'],
      }),
    ).toEqual([])
  })
})

describe('aluguel_m2', () => {
  it('upsert pela chave e vigente por dormitórios, com fallback para "todos"', async () => {
    const d1 = bancoDeTeste()
    const base = { municipio: 'SAO PAULO', uf: 'SP' }
    await gravarAlugueisM2(d1, [
      { ...base, dormitorios: 0, centavosM2: 5_900, referencia: '2026-09' },
      { ...base, dormitorios: 0, centavosM2: 6_000, referencia: '2026-10' },
      { ...base, dormitorios: 2, centavosM2: 6_500, referencia: '2026-10' },
    ])
    await gravarAlugueisM2(d1, [
      { ...base, dormitorios: 0, centavosM2: 6_050, referencia: '2026-10' },
    ])

    expect(await aluguelM2Vigente(d1, base)).toMatchObject({
      centavosM2: 6_050,
      referencia: '2026-10',
    })
    expect(await aluguelM2Vigente(d1, { ...base, dormitorios: 2 })).toMatchObject({
      dormitorios: 2,
      centavosM2: 6_500,
    })
    expect(await aluguelM2Vigente(d1, { ...base, dormitorios: 3 })).toMatchObject({
      dormitorios: 0,
    })
    expect(await aluguelM2Vigente(d1, { municipio: 'CAMPINAS', uf: 'SP' })).toBeNull()
  })
})

// Geocodificação ---------------------------------------------------------------------------------

describe('geocodificação', () => {
  it('lista sem coordenada, grava o lote offline e manda ao fallback só o que ficou ruim', async () => {
    const d1 = bancoDeTeste()
    // UF só deste teste: o banco é do arquivo inteiro.
    const uf = 'RJ'
    const ufs = [uf]
    const bom = await criarImovel(d1, { uf, endereco: 'Rua Sintética, 10' })
    const ruim = await criarImovel(d1, { uf, endereco: 'Rua Sintética, 20' })
    const semNada = await criarImovel(d1, { uf, endereco: 'Rua Sem Número' })
    await criarImovel(d1, { uf, status: 'encerrado' })

    const pendentes = await imoveisSemCoordenada(d1, { ufs })
    expect(pendentes.map((p) => p.id).sort()).toEqual([bom, ruim, semNada].sort())
    // Paginação por id.
    const primeira = await imoveisSemCoordenada(d1, { ufs, limite: 1 })
    const segunda = await imoveisSemCoordenada(d1, { ufs, limite: 5, depoisDe: primeira[0]!.id })
    expect(segunda).toHaveLength(2)

    await gravarGeocodificacoes(d1, [
      {
        imovelId: bom,
        resultado: {
          lat: -23.56,
          lng: -46.69,
          precisao: 'numero',
          fonte: 'geocodebr',
          distrito: 'PINHEIROS',
        },
      },
      {
        imovelId: ruim,
        resultado: { lat: -23.5, lng: -46.6, precisao: 'cep', fonte: 'geocodebr' },
      },
    ])
    const linhaBoa = await global(d1).primeiro(imovel, eq(imovel.id, bom))
    expect(linhaBoa).toMatchObject({
      lat: -23.56,
      lng: -46.69,
      geoPrecisao: 'numero',
      geoFonte: 'geocodebr',
      distrito: 'PINHEIROS',
      geoFallbackEm: null,
    })
    expect(linhaBoa!.geohash6).toMatch(/^[0-9b-hjkmnp-z]{6}$/)
    expect((await imoveisSemCoordenada(d1, { ufs })).map((p) => p.id)).toEqual([semNada])

    const fallback = await imoveisParaFallback(d1, { ufs })
    expect(fallback.map((p) => p.id).sort()).toEqual([ruim, semNada].sort())

    const agora = new Date('2026-12-12T10:00:00.000Z')
    await gravarGeocodificacao(
      d1,
      ruim,
      { lat: -23.51, lng: -46.61, precisao: 'numero', fonte: 'opencage' },
      agora,
    )
    await registrarFallbackSemResultado(d1, semNada, agora)
    expect(await imoveisParaFallback(d1, { ufs })).toEqual([])
    const linhaRuim = await global(d1).primeiro(imovel, eq(imovel.id, ruim))
    expect(linhaRuim).toMatchObject({ geoFonte: 'opencage', geoFallbackEm: agora.toISOString() })
    // O distrito não veio: fica como estava (nulo).
    expect(linhaRuim!.distrito).toBeNull()
    expect(await consultasDeFallbackDesde(d1, new Date('2026-12-12T00:00:00.000Z'))).toBe(2)
    expect(await consultasDeFallbackDesde(d1, new Date('2026-12-13T00:00:00.000Z'))).toBe(0)
  })

  it('resultado inválido lança e não grava; imóvel inexistente devolve false', async () => {
    const d1 = bancoDeTeste()
    const id = await criarImovel(d1)
    await expect(
      gravarGeocodificacao(d1, id, { lat: 200, lng: 0, precisao: 'numero', fonte: 'geocodebr' }),
    ).rejects.toThrow()
    expect((await global(d1).primeiro(imovel, eq(imovel.id, id)))!.lat).toBeNull()
    expect(
      await gravarGeocodificacao(d1, 'imv_nao_existe', {
        lat: -23,
        lng: -46,
        precisao: 'numero',
        fonte: 'geocodebr',
      }),
    ).toBe(false)
  })
})

// Processos citados (DataJud) --------------------------------------------------------------------

describe('processos citados', () => {
  it('registra idempotente, separa número inválido e grava as consultas', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await criarImovel(d1)
    const analiseId = await criarAnaliseDoImovel(d1, imovelId)
    const citados = [
      { numero: '1234567-52.2020.8.26.0100', descricao: 'Execução do condomínio' },
      { numero: '12345675220208260100', descricao: 'repetido sem máscara' },
      { numero: '7654321-65.2019.5.02.0001', descricao: 'Reclamação trabalhista' },
      { numero: 'processo 583/2009', descricao: 'fora do padrão' },
      // Dígito verificador errado (erro de digitação no edital): inválido, com a máscara (pedido #75).
      { numero: '98765430020218260100', descricao: 'dígito errado' },
    ]
    const registrados = await registrarProcessosCitados(d1, analiseId, citados)
    expect(registrados.map((p) => [p.numeroCnj, p.situacao])).toEqual([
      ['1234567-52.2020.8.26.0100', 'pendente'],
      ['7654321-65.2019.5.02.0001', 'pendente'],
      ['9876543-00.2021.8.26.0100', 'numero_invalido'],
      ['processo 583/2009', 'numero_invalido'],
    ])
    // De novo: não duplica.
    expect(await registrarProcessosCitados(d1, analiseId, citados)).toHaveLength(4)

    const agora = new Date('2026-12-12T10:00:00.000Z')
    const aConsultar = await processosAConsultar(d1, analiseId, agora)
    expect(aConsultar).toHaveLength(2)
    const [civel, trabalhista] = aConsultar

    await gravarConsultaDatajud(
      d1,
      civel!.id,
      {
        situacao: 'encontrado',
        tribunal: 'tjsp',
        classe: 'Execução de Título Extrajudicial',
        ultimoMovimento: 'Mero expediente',
        ultimoMovimentoEm: '2026-11-03T14:22:00.000Z',
      },
      agora,
    )
    await gravarConsultaDatajud(
      d1,
      trabalhista!.id,
      { situacao: 'tribunal_indisponivel', tribunal: 'trt2', erro: 'HTTP 503' },
      agora,
    )
    const depois = await processosDaAnalise(d1, analiseId)
    expect(depois[0]).toMatchObject({
      situacao: 'encontrado',
      classe: 'Execução de Título Extrajudicial',
      consultadoEm: agora.toISOString(),
      tentadoEm: agora.toISOString(),
    })
    expect(depois[1]).toMatchObject({
      situacao: 'tribunal_indisponivel',
      tribunal: 'trt2',
      consultadoEm: null,
      tentadoEm: agora.toISOString(),
    })
    // Fora do ar volta para a fila; o encontrado só depois de 7 dias.
    expect((await processosAConsultar(d1, analiseId, agora)).map((p) => p.id)).toEqual([
      trabalhista!.id,
    ])
    const oitoDias = new Date('2026-12-20T10:00:00.000Z')
    expect(await processosAConsultar(d1, analiseId, oitoDias)).toHaveLength(2)

    // Tribunal fora do ar depois de uma consulta boa: mantém os dados (≠ processo inexistente).
    await gravarConsultaDatajud(
      d1,
      civel!.id,
      { situacao: 'tribunal_indisponivel', tribunal: 'tjsp', erro: 'timeout' },
      oitoDias,
    )
    expect((await processosDaAnalise(d1, analiseId))[0]).toMatchObject({
      situacao: 'tribunal_indisponivel',
      classe: 'Execução de Título Extrajudicial',
      consultadoEm: agora.toISOString(),
      tentadoEm: oitoDias.toISOString(),
    })
    // Processo inexistente limpa a classe.
    await gravarConsultaDatajud(
      d1,
      civel!.id,
      { situacao: 'nao_encontrado', tribunal: 'tjsp' },
      oitoDias,
    )
    expect((await processosDaAnalise(d1, analiseId))[0]).toMatchObject({
      situacao: 'nao_encontrado',
      classe: null,
      consultadoEm: oitoDias.toISOString(),
    })
    // Número inválido não muda.
    const invalido = depois[2]!
    await gravarConsultaDatajud(d1, invalido.id, { situacao: 'nao_encontrado', tribunal: 'tjsp' })
    expect((await processosDaAnalise(d1, analiseId))[2]!.situacao).toBe('numero_invalido')

    expect((await processosDoImovel(d1, imovelId)).map((p) => p.id)).toEqual(
      (await processosDaAnalise(d1, analiseId)).map((p) => p.id),
    )
  })

  it('revalidação: só imóveis ativos com processo pendente, fora do ar ou vencido', async () => {
    const d1 = bancoDeTeste()
    const agora = new Date('2026-12-12T10:00:00.000Z')
    const ativo = await criarImovel(d1)
    const encerrado = await criarImovel(d1, { status: 'encerrado' })
    const emDia = await criarImovel(d1)
    for (const id of [ativo, encerrado, emDia]) {
      const analiseId = await criarAnaliseDoImovel(d1, id)
      const [processo] = await registrarProcessosCitados(d1, analiseId, [
        { numero: '1234567-52.2020.8.26.0100', descricao: 'x' },
      ])
      if (id === emDia) {
        await gravarConsultaDatajud(
          d1,
          processo!.id,
          { situacao: 'nao_encontrado', tribunal: 'tjsp' },
          agora,
        )
      }
    }
    // O banco é do arquivo: ignora imóveis dos outros testes.
    const deste = (ids: string[]) => ids.filter((id) => [ativo, encerrado, emDia].includes(id))
    expect(deste(await imoveisComProcessosParaRevalidar(d1, agora))).toEqual([ativo])
    const depois = await imoveisComProcessosParaRevalidar(d1, new Date('2026-12-20T10:00:00.000Z'))
    expect(deste(depois).sort()).toEqual([ativo, emDia].sort())
  })

  it('análise de upload (com dono) não recebe nem expõe processos', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1, 'upload')
    const analiseId = novoId('ana')
    await doUsuario(d1, usuarioId).inserir(analise, { id: analiseId, versaoPrompt: 'teste' })
    await expect(
      registrarProcessosCitados(d1, analiseId, [
        { numero: '1234567-52.2020.8.26.0100', descricao: 'x' },
      ]),
    ).rejects.toThrow(/catálogo/)
    expect(await processosDaAnalise(d1, analiseId)).toEqual([])
  })
})

// Pins do mapa ----------------------------------------------------------------------------------

const financeiro = (necessario: number): ResultadoFinanceiro => ({
  itens: [],
  custoAquisicaoCentavos: necessario,
  custoTotalCentavos: necessario,
  dinheiroNecessarioCentavos: necessario,
  avisos: [],
})

async function semearMapa(d1: D1Database, usuarioId: string) {
  const perfilId = novoId('prf')
  await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
    id: perfilId,
    nome: 'Perfil sintético',
    dadosCifrados: 'cifrado-sintetico',
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
    tipos: ['apartamento'],
    margemAlvo: 0.2,
  })
  const centro = await criarImovel(d1, { lat: -23.55, lng: -46.63, precoCentavos: 10_000_000 })
  const zonaSul = await criarImovel(d1, { lat: -23.65, lng: -46.7, precoCentavos: 12_000_000 })
  const semCoordenada = await criarImovel(d1)
  const casa = await criarImovel(d1, { lat: -23.56, lng: -46.64, tipo: 'casa' })
  const linhas = [
    { imovelId: centro, resultado: 'cabe' as const, nota: 80, necessario: 11_000_000 },
    { imovelId: zonaSul, resultado: 'apertado' as const, nota: 50, necessario: 13_000_000 },
    { imovelId: semCoordenada, resultado: 'cabe' as const, nota: 70, necessario: 9_000_000 },
    { imovelId: casa, resultado: 'nao_cabe' as const, nota: 10, necessario: 30_000_000 },
  ]
  await entreUsuarios(d1, 'teste: compatibilidades do mapa').gravarCompatibilidades(
    linhas.map((linha) => ({
      perfilId,
      imovelId: linha.imovelId,
      resultado: linha.resultado,
      nota: linha.nota,
      motivos: [],
      financeiro: financeiro(linha.necessario),
    })),
  )
  return { perfilId, centro, zonaSul, semCoordenada, casa }
}

describe('pins do mapa', () => {
  it('só imóveis com coordenada, com filtro do feed, bbox e paginação por id', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1, 'mapa')
    const { perfilId, centro, zonaSul, semCoordenada, casa } = await semearMapa(d1, usuarioId)
    const escopo = doUsuario(d1, usuarioId)
    const doPerfil = eq(compatibilidade.perfilId, perfilId)

    const todos = await escopo.pinsDoMapa(doPerfil)
    expect(todos.map((p) => p.id).sort()).toEqual([centro, zonaSul, casa].sort())
    expect(todos.find((p) => p.id === centro)).toEqual({
      id: centro,
      lat: -23.55,
      lng: -46.63,
      resultado: 'cabe',
      nota: 80,
      precoCentavos: 10_000_000,
      precisaTerCentavos: 11_000_000,
    })
    expect(await escopo.contarSemCoordenada(doPerfil)).toBe(1)

    // Mesmo veredito e filtro de imóvel que o feed (subconsulta de ids).
    const apartamentos = global(d1).selecionarCampos(
      { id: imovel.id },
      imovel,
      eq(imovel.tipo, 'apartamento'),
    )
    const filtroDoFeed = and(doPerfil, inArray(compatibilidade.imovelId, apartamentos))
    expect((await escopo.pinsDoMapa(filtroDoFeed)).map((p) => p.id).sort()).toEqual(
      [centro, zonaSul].sort(),
    )
    expect(
      (await escopo.pinsDoMapa(and(doPerfil, eq(compatibilidade.resultado, 'cabe')))).map(
        (p) => p.id,
      ),
    ).toEqual([centro])

    // Caixa que só pega o centro (e a casa, vizinha).
    const caixa = { oeste: -46.66, sul: -23.6, leste: -46.6, norte: -23.5 }
    expect((await escopo.pinsDoMapa(doPerfil, { caixa })).map((p) => p.id).sort()).toEqual(
      [centro, casa].sort(),
    )

    // Paginação.
    const primeira = await escopo.pinsDoMapa(doPerfil, { limite: 2 })
    const segunda = await escopo.pinsDoMapa(doPerfil, { limite: 2, depoisDe: primeira.at(-1)!.id })
    expect([...primeira, ...segunda].map((p) => p.id)).toEqual(todos.map((p) => p.id))
    expect(segunda).toHaveLength(1)
    expect(semCoordenada).toBeTruthy()
  })

  it('filtro com 80 ids da busca cabe no limite de parâmetros do D1', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1, 'mapa80')
    const { perfilId, centro } = await semearMapa(d1, usuarioId)
    const ids = [centro, ...Array.from({ length: 79 }, () => novoId('imv'))]
    const pins = await doUsuario(d1, usuarioId).pinsDoMapa(
      and(
        eq(compatibilidade.perfilId, perfilId),
        eq(compatibilidade.resultado, 'cabe'),
        inArray(compatibilidade.imovelId, ids),
      ),
      { caixa: { oeste: -47, sul: -24, leste: -46, norte: -23 }, depoisDe: 'imv_', limite: 10 },
    )
    expect(pins.map((p) => p.id)).toEqual([centro])
  })
})

testarIsolamento('pins do mapa', {
  semear: (d1, usuarioA) => semearMapa(d1, usuarioA),
  tentativas: {
    'ver os pins do perfil de A': (d1, usuarioB, { perfilId }) =>
      doUsuario(d1, usuarioB).pinsDoMapa(eq(compatibilidade.perfilId, perfilId)),
    'ver todos os pins sem filtro': (d1, usuarioB) => doUsuario(d1, usuarioB).pinsDoMapa(undefined),
    'contar os imóveis de A sem coordenada': (d1, usuarioB, { perfilId }) =>
      doUsuario(d1, usuarioB).contarSemCoordenada(eq(compatibilidade.perfilId, perfilId)),
  },
})
