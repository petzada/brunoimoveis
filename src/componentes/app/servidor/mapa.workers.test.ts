// Fatia 3 da frente I2: `/api/mapa` (pinos), o card do pino (`/api/imoveis/:id?card=1`) e os dados
// de mercado e processos da ficha, contra o D1 do Miniflare com dados sintéticos (D38). Isolamento
// entre usuários no fim (AGENTS.md regra 8).
import type { D1Database } from '@cloudflare/workers-types'
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { novoId } from '@shared/contratos/ids'
import type { PinDoMapa } from '@shared/contratos/mercado'
import { indexarNaBusca } from '@shared/db/busca'
import { global } from '@shared/db/dono'
import { gravarAlugueisM2, gravarPrecosM2 } from '@shared/db/mercado'
import { gravarConsultaDatajud, registrarProcessosCitados } from '@shared/db/processos'
import { analise, imovel } from '@shared/db/schema'
import { criarUsuarioDeTeste, testarIsolamento } from '@shared/db/testes/isolamento'
import { carregarFicha, salvarAjustes } from './ficha'
import { creditoFipeZap, mesAno, nomeDoLugar, processosDaFicha } from './mercado'
import { criarPerfil } from './perfis'
import { fichaRota, mapaRota } from './rotas'
import { comId, criarImovel, ENTRADA_BASICA, gravarCompat, pedido, sessaoDe } from './testes/semear'

const d1 = env.DB

async function corpo<T = Record<string, unknown>>(resposta: Response): Promise<T> {
  return (await resposta.json()) as T
}

interface RespostaDoMapa {
  pins: PinDoMapa[]
  proximo: string | null
  semCoordenada: number | null
}

async function posicionar(
  banco: D1Database,
  id: string,
  dados: { lat?: number; lng?: number; distrito?: string },
): Promise<void> {
  await global(banco).atualizar(imovel, dados, eq(imovel.id, id))
}

describe('/api/mapa', () => {
  it('pinos da aba com os filtros do feed, caixa do mapa e quantos ficam fora do mapa', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'mapa')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const centro = await criarImovel(d1, { tipo: 'apartamento', precoCentavos: 18_000_000 })
    const zonaNorte = await criarImovel(d1, { tipo: 'casa' })
    const semEndereco = await criarImovel(d1, { lat: null })
    const apertado = await criarImovel(d1)
    const encerrado = await criarImovel(d1, { status: 'encerrado' })
    await posicionar(d1, zonaNorte, { lat: -23.46, lng: -46.58 })
    await gravarCompat(d1, perfil.id, centro, 'cabe', 4_100_000, 80)
    await gravarCompat(d1, perfil.id, zonaNorte, 'cabe', 3_000_000, 60)
    await gravarCompat(d1, perfil.id, semEndereco, 'cabe', 3_500_000)
    await gravarCompat(d1, perfil.id, apertado, 'apertado', 5_000_000)
    await gravarCompat(d1, perfil.id, encerrado, 'cabe', 1_000_000)

    const cabe = await corpo<RespostaDoMapa>(await mapaRota(pedido('/api/mapa'), sessao, {}))
    expect(cabe.pins.map((p) => p.id).sort()).toEqual([centro, zonaNorte].sort())
    expect(cabe.semCoordenada).toBe(1)
    expect(cabe.proximo).toBeNull()
    expect(cabe.pins.find((p) => p.id === centro)).toEqual({
      id: centro,
      lat: -23.55,
      lng: -46.63,
      resultado: 'cabe',
      nota: 80,
      precoCentavos: 18_000_000,
      precisaTerCentavos: 4_100_000,
    })

    const apertados = await corpo<RespostaDoMapa>(
      await mapaRota(pedido('/api/mapa?resultado=apertado'), sessao, {}),
    )
    expect(apertados.pins.map((p) => p.id)).toEqual([apertado])
    expect(apertados.semCoordenada).toBe(0)

    const soCasas = await corpo<RespostaDoMapa>(
      await mapaRota(pedido('/api/mapa?tipo=casa'), sessao, {}),
    )
    expect(soCasas.pins.map((p) => p.id)).toEqual([zonaNorte])

    // Caixa só com a zona norte (oeste, sul, leste, norte).
    const naCaixa = await corpo<RespostaDoMapa>(
      await mapaRota(pedido('/api/mapa?bbox=-46.7,-23.5,-46.5,-23.4'), sessao, {}),
    )
    expect(naCaixa.pins.map((p) => p.id)).toEqual([zonaNorte])
  })

  it('pagina pelo id do imóvel (depoisDe) e recusa caixa ou cursor inválidos', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'pag')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const id = await criarImovel(d1)
      ids.push(id)
      await gravarCompat(d1, perfil.id, id, 'cabe', 3_000_000 + i)
    }
    ids.sort()
    const primeira = await corpo<RespostaDoMapa>(
      await mapaRota(pedido('/api/mapa?limite=2'), sessao, {}),
    )
    expect(primeira.pins.map((p) => p.id)).toEqual(ids.slice(0, 2))
    expect(primeira.proximo).toBe(ids[1])
    expect(primeira.semCoordenada).toBe(0)
    const segunda = await corpo<RespostaDoMapa>(
      await mapaRota(pedido(`/api/mapa?limite=2&depoisDe=${primeira.proximo}`), sessao, {}),
    )
    expect(segunda.pins.map((p) => p.id)).toEqual(ids.slice(2))
    expect(segunda.proximo).toBeNull()
    expect(segunda.semCoordenada).toBeNull()

    for (const ruim of ['bbox=-46.5,-23.4,-46.7,-23.5', 'bbox=abc', 'depoisDe=%27%3B--']) {
      const resposta = await mapaRota(pedido(`/api/mapa?${ruim}`), sessao, {})
      expect(resposta.status, ruim).toBe(400)
    }
  })

  it('todos os filtros juntos com a busca de 80 ids cabem no limite de 100 parâmetros do D1', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'm100')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const ids: string[] = []
    for (let i = 0; i < 85; i++) {
      const id = await criarImovel(d1, { bairro: 'Vila Parametrica', aceitaFinanciamento: true })
      ids.push(id)
      await gravarCompat(d1, perfil.id, id, 'cabe', 3_000_000 + i)
    }
    await indexarNaBusca(
      d1,
      ids.map((imovelId) => ({ imovelId, bairro: 'Vila Parametrica', cidade: 'São Paulo' })),
    )
    const resposta = await mapaRota(
      pedido(
        '/api/mapa?busca=Vila%20Parametrica&tipo=apartamento,casa,terreno,comercial' +
          '&financiamento=1&bbox=-47,-24,-46,-23&depoisDe=imv_&limite=5',
      ),
      sessao,
      {},
    )
    expect(resposta.status).toBe(200)
    const mapa = await corpo<RespostaDoMapa>(resposta)
    expect(mapa.pins).toHaveLength(5)
    expect(mapa.proximo).toBe(mapa.pins[4]!.id)
    // Com "desocupado" também (mais um parâmetro; nenhum tem análise, então nenhum pino).
    const todos = await mapaRota(
      pedido(
        '/api/mapa?busca=Vila%20Parametrica&tipo=apartamento,casa,terreno,comercial' +
          '&financiamento=1&desocupado=1&bbox=-47,-24,-46,-23&depoisDe=imv_&limite=5',
      ),
      sessao,
      {},
    )
    expect(todos.status).toBe(200)
    expect((await corpo<RespostaDoMapa>(todos)).pins).toEqual([])
  })

  it('busca por bairro vazia: nenhum pino; sem perfil: 409', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'mvazio')
    const { sessao } = sessaoDe(usuario)
    expect((await mapaRota(pedido('/api/mapa'), sessao, {})).status).toBe(409)
    await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const vazio = await corpo<RespostaDoMapa>(
      await mapaRota(pedido('/api/mapa?busca=Lugar%20Inexistente%20Xyz'), sessao, {}),
    )
    expect(vazio).toEqual({ pins: [], proximo: null, semCoordenada: 0 })
  })
})

describe('/api/imoveis/:id?card=1 (pino tocado)', () => {
  it('devolve o mesmo card do feed; imóvel fora do perfil dá 404', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'card')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const id = await criarImovel(d1, { bairro: 'Vila Mariana', quartos: 2 })
    await gravarCompat(d1, perfil.id, id, 'cabe', 4_100_000)
    const { card } = await corpo<{ card: Record<string, unknown> }>(
      await fichaRota(pedido(`/api/imoveis/${id}?card=1`), sessao, comId(id)),
    )
    expect(card).toMatchObject({
      id,
      titulo: 'Apartamento, 2 quartos',
      bairro: 'Vila Mariana',
      resultado: 'cabe',
      precisaTerCentavos: 4_100_000,
      retorno: { tipo: 'margem', valor: 0.25 },
    })
    const fora = await criarImovel(d1)
    const resposta = await fichaRota(pedido(`/api/imoveis/${fora}?card=1`), sessao, comId(fora))
    expect(resposta.status).toBe(404)
  })
})

async function criarAnaliseDoImovel(banco: D1Database, imovelId: string): Promise<string> {
  const id = novoId('ana')
  await global(banco).inserir(analise, {
    id,
    imovelId,
    versaoPrompt: 'teste',
    status: 'pendente',
  })
  await global(banco).atualizar(imovel, { analiseId: id }, eq(imovel.id, imovelId))
  return id
}

describe('ficha: mercado e processos (fatia 3)', () => {
  it('usa a mediana do distrito no cálculo e monta o bloco de mercado com o crédito do FipeZAP', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'merc')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const id = await criarImovel(d1, { tipo: 'casa', quartos: 2, precoCentavos: 18_000_000 })
    await posicionar(d1, id, { distrito: 'JACANA' })
    const periodo = { periodoInicio: '2025-12-01', periodoFim: '2026-11-30', fonte: 'itbi_sp' }
    await gravarPrecosM2(d1, [
      {
        municipio: 'SAO PAULO',
        distrito: 'JACANA',
        tipo: 'casa',
        natureza: 'mercado',
        medianaCentavosM2: 485_000,
        n: 112,
        ...periodo,
      },
      {
        municipio: 'SAO PAULO',
        distrito: 'JACANA',
        tipo: 'casa',
        natureza: 'arrematacao',
        medianaCentavosM2: 310_000,
        n: 14,
        ...periodo,
      },
      // Período antigo e outro tipo: não entram.
      {
        municipio: 'SAO PAULO',
        distrito: 'JACANA',
        tipo: 'casa',
        natureza: 'mercado',
        medianaCentavosM2: 100_000,
        n: 50,
        periodoInicio: '2024-12-01',
        periodoFim: '2025-11-30',
        fonte: 'itbi_sp',
      },
      {
        municipio: 'SAO PAULO',
        distrito: 'JACANA',
        tipo: 'apartamento',
        natureza: 'mercado',
        medianaCentavosM2: 900_000,
        n: 50,
        ...periodo,
      },
    ])
    await gravarAlugueisM2(d1, [
      {
        municipio: 'SAO PAULO',
        uf: 'SP',
        dormitorios: 0,
        centavosM2: 3_900,
        referencia: '2026-11',
      },
      {
        municipio: 'SAO PAULO',
        uf: 'SP',
        dormitorios: 2,
        centavosM2: 4_100,
        referencia: '2026-10',
      },
    ])

    const ficha = await carregarFicha(sessao, id, perfil)
    expect(ficha.calculo?.financeiro.valorMercadoOrigem).toBe('itbi_distrito')
    // 60 m² × R$ 4.850/m².
    expect(ficha.calculo?.financeiro.valorMercadoCentavos).toBe(29_100_000)
    expect(ficha.mercado).toMatchObject({
      origem: 'itbi_distrito',
      distrito: 'JACANA',
      nomeDoDistrito: 'Jacana',
      vendas: { medianaM2Centavos: 485_000, n: 112 },
      arrematacoes: { medianaM2Centavos: 310_000, n: 14 },
      areaM2: 60,
      lanceM2Centavos: 300_000,
      valorDeVendaCentavos: 29_100_000,
      valorDeVendaSemAjusteCentavos: null,
      arrematacaoComparadaCentavos: 18_600_000,
      avaliacaoCentavos: 30_000_000,
      periodoFim: '2026-11-30',
      // Dois dormitórios: a série de 2 dormitórios, mesmo mais antiga que a de "todos".
      aluguel: {
        m2Centavos: 4_100,
        referencia: '2026-10',
        credito: 'Fonte: Índice FipeZAP (out/2026)',
      },
    })
    expect(ficha.processos).toEqual([])

    // Com o valor de venda ajustado: a origem vira "usuario" e o "era" vem do ITBI.
    await salvarAjustes(sessao, id, { valorMercadoCentavos: 36_000_000 })
    const ajustada = await carregarFicha(sessao, id, perfil)
    expect(ajustada.mercado).toMatchObject({
      origem: 'usuario',
      valorDeVendaCentavos: 36_000_000,
      valorDeVendaSemAjusteCentavos: 29_100_000,
    })
  })

  it('sem distrito ou sem dado: a avaliação vale (com aviso) e o bloco fica sem medianas', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'semdado')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const id = await criarImovel(d1, { tipo: 'apartamento' })
    await posicionar(d1, id, { distrito: 'DISTRITO SEM DADO' })
    const ficha = await carregarFicha(sessao, id, perfil)
    expect(ficha.calculo?.financeiro.valorMercadoOrigem).toBe('avaliacao')
    expect(ficha.mercado).toMatchObject({
      origem: 'avaliacao',
      distrito: null,
      vendas: null,
      arrematacoes: null,
      valorDeVendaCentavos: 30_000_000,
      avaliacaoCentavos: 30_000_000,
    })
  })

  it('processos citados com a situação da consulta, os sem número no fim', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'proc')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const id = await criarImovel(d1)
    const analiseId = await criarAnaliseDoImovel(d1, id)
    const registrados = await registrarProcessosCitados(d1, analiseId, [
      { numero: 'Ação de execução na 3ª Vara Cível', descricao: 'Execução' },
      { numero: '1012876-86.2022.8.26.0005', descricao: 'Cobrança' },
      { numero: '10012345420248260100', descricao: 'Cobrança de condomínio' },
    ])
    const encontrado = registrados.find((p) => p.numeroCnj === '1001234-54.2024.8.26.0100')!
    const foraDoAr = registrados.find((p) => p.numeroCnj === '1012876-86.2022.8.26.0005')!
    await gravarConsultaDatajud(d1, encontrado.id, {
      situacao: 'encontrado',
      tribunal: 'tjsp',
      classe: 'Cobrança de condomínio',
      ultimoMovimento: 'Juntada de petição',
      ultimoMovimentoEm: '2026-10-14T10:00:00.000Z',
    })
    await gravarConsultaDatajud(d1, foraDoAr.id, {
      situacao: 'tribunal_indisponivel',
      tribunal: 'tjsp',
      erro: 'HTTP 503',
    })

    const ficha = await carregarFicha(sessao, id, perfil)
    expect(ficha.processos.map((p) => [p.numeroCnj, p.estado])).toEqual([
      ['1001234-54.2024.8.26.0100', 'encontrado'],
      ['1012876-86.2022.8.26.0005', 'tribunal_indisponivel'],
      ['Ação de execução na 3ª Vara Cível', 'sem_numero'],
    ])
    expect(ficha.processos[0]).toMatchObject({
      tribunal: 'tjsp',
      classe: 'Cobrança de condomínio',
      ultimoMovimento: 'Juntada de petição',
    })
  })
})

describe('formato do mercado', () => {
  it('mês/ano, crédito, nome do distrito e pendente = consultando', () => {
    expect(mesAno('2026-11')).toBe('nov/2026')
    expect(creditoFipeZap('2026-01')).toBe('Fonte: Índice FipeZAP (jan/2026)')
    expect(nomeDoLugar('CIDADE DE DEUS')).toBe('Cidade de Deus')
    expect(
      processosDaFicha([
        {
          id: 'pcs_1',
          numeroCnj: '0000001-00.2020.8.26.0100',
          descricao: null,
          situacao: 'pendente',
          tribunal: null,
          classe: null,
          ultimoMovimento: null,
          ultimoMovimentoEm: null,
          consultadoEm: null,
          tentadoEm: null,
        },
      ])[0]?.estado,
    ).toBe('consultando')
  })
})

// Isolamento ------------------------------------------------------------------------------------

interface DadosDeA {
  perfilId: string
  imovelId: string
}

async function semearA(banco: D1Database, usuarioA: string): Promise<DadosDeA> {
  const { sessao } = sessaoDe(usuarioA, banco)
  const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
  const imovelId = await criarImovel(banco)
  await gravarCompat(banco, perfil.id, imovelId, 'cabe', 4_000_000)
  return { perfilId: perfil.id, imovelId }
}

async function soSeDeu(resposta: Response, campo?: string): Promise<unknown> {
  if (resposta.status >= 400) return null
  const dados = await corpo(resposta)
  return campo ? dados[campo] : dados
}

testarIsolamento<DadosDeA>('mapa e card do pino (I2)', {
  semear: semearA,
  tentativas: {
    'ver os pinos do perfil de A (GET /api/mapa?perfil=)': async (banco, b, a) =>
      soSeDeu(
        await mapaRota(pedido(`/api/mapa?perfil=${a.perfilId}`), sessaoDe(b, banco).sessao, {}),
      ),
    'ver os pinos de A pelo próprio mapa (GET /api/mapa)': async (banco, b) => {
      const { sessao } = sessaoDe(b, banco)
      await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      return soSeDeu(await mapaRota(pedido('/api/mapa'), sessao, {}), 'pins')
    },
    'ver o card do pino de A (GET /api/imoveis/:id?card=1&perfil=)': async (banco, b, a) =>
      soSeDeu(
        await fichaRota(
          pedido(`/api/imoveis/${a.imovelId}?card=1&perfil=${a.perfilId}`),
          sessaoDe(b, banco).sessao,
          comId(a.imovelId),
        ),
      ),
    'ver o card de A com o próprio perfil (GET /api/imoveis/:id?card=1)': async (banco, b, a) => {
      const { sessao } = sessaoDe(b, banco)
      await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      return soSeDeu(
        await fichaRota(pedido(`/api/imoveis/${a.imovelId}?card=1`), sessao, comId(a.imovelId)),
      )
    },
  },
})
