// Job de compatibilidade (H1, notificacoes.md §1 e §6) com as regras falsas do T0
// (`avaliarCompatibilidadeFalsa`): quando a frente C entregar, o motor passa a real.
import { eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Compatibilidade, EntradaRegras } from '../contratos/regras'
import { doUsuario, entreUsuarios, global } from '../db/dono'
import { ajusteUsuario, compatibilidade, imovel, perfilFinanceiro } from '../db/schema'
import { linhaDoPerfil } from '../db/perfis'
import { bancoDeTeste, criarUsuarioDeTeste, testarIsolamento } from '../db/testes/isolamento'
import { avaliarCompatibilidadeFalsa } from '../regras'
import {
  cidadeComparavel,
  imovelNoAlcance,
  pedirRecalculo,
  recalcularCompatibilidade,
  type DependenciasDoRecalculo,
} from './compatibilidade'
import { CHAVE_PERFIL, criarImoveis, criarPerfil } from './testes/dados'

const AGORA = new Date('2026-12-12T12:00:00.000Z')

function deps(extra: Partial<DependenciasDoRecalculo> = {}): DependenciasDoRecalculo {
  return {
    avaliar: avaliarCompatibilidadeFalsa,
    chavePerfil: CHAVE_PERFIL,
    agora: () => AGORA,
    ...extra,
  }
}

const motor = () => entreUsuarios(bancoDeTeste(), 'teste: ler compatibilidades')

// O banco é o mesmo em todo o arquivo: cada teste começa sem imóveis nem perfis.
beforeEach(async () => {
  const d1 = bancoDeTeste()
  await entreUsuarios(d1, 'teste: limpar perfis').apagar(perfilFinanceiro, sql`1 = 1`)
  await global(d1).apagar(imovel, sql`1 = 1`)
})

async function linhasDoPerfil(perfilId: string) {
  return motor().selecionar(compatibilidade, eq(compatibilidade.perfilId, perfilId))
}

describe('alcance do perfil', () => {
  it('compara a cidade sem acento nem caixa e exige o tipo', () => {
    expect(cidadeComparavel('  São   Paulo ')).toBe('SAO PAULO')
    const perfil = { cidades: [{ uf: 'SP', cidade: 'São Paulo' }], tipos: ['apartamento' as const] }
    expect(imovelNoAlcance(perfil, { uf: 'SP', cidade: 'SAO PAULO', tipo: 'apartamento' })).toBe(
      true,
    )
    expect(imovelNoAlcance(perfil, { uf: 'SP', cidade: 'SAO PAULO', tipo: 'casa' })).toBe(false)
    expect(imovelNoAlcance(perfil, { uf: 'RJ', cidade: 'São Paulo', tipo: 'apartamento' })).toBe(
      false,
    )
    expect(imovelNoAlcance(perfil, { uf: 'SP', cidade: 'Santos', tipo: 'apartamento' })).toBe(false)
  })
})

describe('recálculo por perfil', () => {
  it('calcula os imóveis ativos das cidades e tipos do perfil, com o resultado das regras', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    const [noAlcance1, noAlcance2] = await criarImoveis(d1, [
      { cidade: 'SAO PAULO' },
      { cidade: 'São Paulo' },
    ])
    await criarImoveis(d1, [
      { cidade: 'SANTOS' },
      { tipo: 'casa' },
      { uf: 'RJ', cidade: 'SAO PAULO' },
      { status: 'encerrado' },
    ])

    const resumo = await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps())

    expect(resumo).toEqual({
      perfis: 1,
      imoveis: 2,
      calculados: 2,
      gravados: 2,
      removidos: 0,
      falhas: 0,
      alertas: 0,
    })
    const linhas = await linhasDoPerfil(perfil.id)
    expect(linhas.map((linha) => linha.imovelId).sort()).toEqual([noAlcance1, noAlcance2].sort())
    for (const linha of linhas) {
      // A falsa só olha os ids, o preço e o relógio.
      const esperada = avaliarCompatibilidadeFalsa({
        imovel: { id: linha.imovelId, precoCentavos: 150_000_00 },
        perfil,
        agora: AGORA,
      } as EntradaRegras)
      expect(linha).toMatchObject({
        resultado: esperada.resultado,
        nota: esperada.nota,
        calculadaEm: AGORA.toISOString(),
        resultadoAnterior: null,
      })
    }
    // O feed lê pela porta do dono.
    expect(await doUsuario(d1, usuarioId).compatibilidades()).toHaveLength(2)
  })

  it('entrega às regras o perfil decifrado, as premissas do banco e os ajustes do dono', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId, { dinheiroDisponivelCentavos: 123_456_00 })
    const [imovelId] = await criarImoveis(d1, [{ precoCentavos: 99_000_00 }])
    await doUsuario(d1, usuarioId).inserir(ajusteUsuario, [
      { imovelId: imovelId!, chave: 'lanceCentavos', valor: '110000000' },
      { imovelId: imovelId!, chave: 'numeros.comissao_leiloeiro', valor: '0.04' },
    ])
    const avaliar = vi.fn(avaliarCompatibilidadeFalsa)

    await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps({ avaliar }))

    expect(avaliar).toHaveBeenCalledTimes(1)
    const entrada = avaliar.mock.calls[0]![0]
    expect(entrada.perfil).toEqual(perfil)
    expect(entrada.imovel).toMatchObject({
      id: imovelId,
      precoCentavos: 99_000_00,
      cidade: 'SAO PAULO',
    })
    expect(entrada.ajustes).toEqual({
      lanceCentavos: 110000000,
      numeros: { comissao_leiloeiro: 0.04 },
    })
    expect(entrada.analise).toBeNull()
    expect(entrada.mercado).toEqual({})
    expect(entrada.agora).toEqual(AGORA)
    expect(entrada.premissas.numeros.reserva_seguranca).toEqual(expect.any(Number))
  })

  it('reprocessar a mesma mensagem não reescreve nada', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    await criarImoveis(d1, [{}, {}, {}])
    await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps())
    const antes = await linhasDoPerfil(perfil.id)

    const depois = new Date('2026-12-12T13:00:00.000Z')
    const resumo = await recalcularCompatibilidade(
      d1,
      { perfilId: perfil.id },
      deps({ agora: () => depois }),
    )

    expect(resumo).toMatchObject({ calculados: 3, gravados: 0 })
    expect(await linhasDoPerfil(perfil.id)).toEqual(antes)
  })

  it('guarda a transição quando o resultado muda', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    const [imovelId] = await criarImoveis(d1, [{}])
    const fixo =
      (resultado: Compatibilidade['resultado'], nota: number) =>
      (e: EntradaRegras): Compatibilidade => ({
        ...avaliarCompatibilidadeFalsa(e),
        resultado,
        nota,
      })
    await recalcularCompatibilidade(
      d1,
      { perfilId: perfil.id },
      deps({ avaliar: fixo('nao_cabe', 10) }),
    )
    const depois = new Date('2026-12-13T12:00:00.000Z')
    await recalcularCompatibilidade(
      d1,
      { imovelId: imovelId! },
      deps({ avaliar: fixo('cabe', 90), agora: () => depois }),
    )

    expect(await linhasDoPerfil(perfil.id)).toMatchObject([
      {
        resultado: 'cabe',
        nota: 90,
        resultadoAnterior: 'nao_cabe',
        resultadoMudouEm: depois.toISOString(),
      },
    ])
  })

  it('apaga as linhas de imóveis que saíram das cidades do perfil e mantém os encerrados', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId, {
      cidades: [
        { uf: 'SP', cidade: 'São Paulo' },
        { uf: 'SP', cidade: 'Santos' },
      ],
    })
    const [emSp, emSantos] = await criarImoveis(d1, [{}, { cidade: 'SANTOS' }])
    await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps())
    expect(await linhasDoPerfil(perfil.id)).toHaveLength(2)

    // O imóvel de SP encerra (continua no alcance) e o perfil deixa Santos.
    await global(d1).atualizar(imovel, { status: 'encerrado' }, eq(imovel.id, emSp!))
    const semSantos = { ...perfil, cidades: [{ uf: 'SP', cidade: 'São Paulo' }] }
    const { id: _id, ...linha } = await linhaDoPerfil(semSantos, CHAVE_PERFIL)
    await doUsuario(d1, usuarioId).atualizar(
      perfilFinanceiro,
      linha,
      eq(perfilFinanceiro.id, perfil.id),
    )

    const resumo = await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps())

    expect(resumo).toMatchObject({ imoveis: 0, removidos: 1 })
    const restantes = await linhasDoPerfil(perfil.id)
    expect(restantes.map((r) => r.imovelId)).toEqual([emSp])
    expect(restantes.map((r) => r.imovelId)).not.toContain(emSantos)
  })

  it('perfil que não existe mais não faz nada', async () => {
    const resumo = await recalcularCompatibilidade(
      bancoDeTeste(),
      { perfilId: 'prf_sumiu' },
      deps(),
    )
    expect(resumo).toEqual({
      perfis: 0,
      imoveis: 0,
      calculados: 0,
      gravados: 0,
      removidos: 0,
      falhas: 0,
      alertas: 0,
    })
  })

  it('regra que falha em tudo lança (a fila tenta de novo); falha parcial grava o resto', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    const [ruim] = await criarImoveis(d1, [{}, {}])
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      recalcularCompatibilidade(
        d1,
        { perfilId: perfil.id },
        deps({
          avaliar: () => {
            throw new Error('não implementado')
          },
        }),
      ),
    ).rejects.toThrow(/não implementado/)
    expect(await linhasDoPerfil(perfil.id)).toHaveLength(0)

    const parcial = await recalcularCompatibilidade(
      d1,
      { perfilId: perfil.id },
      deps({
        avaliar: (e) => {
          if (e.imovel.id === ruim) throw new Error('caso estranho')
          return avaliarCompatibilidadeFalsa(e)
        },
      }),
    )
    expect(parcial).toMatchObject({ calculados: 1, falhas: 1, gravados: 1 })
  })

  it('resultado fora do contrato não é gravado', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    await criarImoveis(d1, [{}])
    await expect(
      recalcularCompatibilidade(
        d1,
        { perfilId: perfil.id },
        deps({ avaliar: (e) => ({ ...avaliarCompatibilidadeFalsa(e), nota: 140 }) }),
      ),
    ).rejects.toThrow()
    expect(await linhasDoPerfil(perfil.id)).toHaveLength(0)
  })
})

describe('recálculo por imóvel', () => {
  it('calcula os perfis cujas cidades e tipos casam, cada um com os ajustes do próprio dono', async () => {
    const d1 = bancoDeTeste()
    const ana = await criarUsuarioDeTeste(d1, 'ana')
    const bia = await criarUsuarioDeTeste(d1, 'bia')
    const perfilAna = await criarPerfil(d1, ana)
    const perfilBia = await criarPerfil(d1, bia, { tipos: ['apartamento', 'casa'] })
    const perfilCasa = await criarPerfil(d1, bia, { tipos: ['casa'] })
    const perfilRio = await criarPerfil(d1, ana, {
      cidades: [{ uf: 'RJ', cidade: 'Rio de Janeiro' }],
    })
    const [imovelId] = await criarImoveis(d1, [{}])
    await doUsuario(d1, ana).inserir(ajusteUsuario, {
      imovelId: imovelId!,
      chave: 'ocupado',
      valor: 'true',
    })
    const avaliar = vi.fn(avaliarCompatibilidadeFalsa)

    const resumo = await recalcularCompatibilidade(d1, { imovelId: imovelId! }, deps({ avaliar }))

    expect(resumo).toMatchObject({ perfis: 2, imoveis: 1, calculados: 2, gravados: 2 })
    const porPerfil = new Map(avaliar.mock.calls.map(([e]) => [e.perfil.id, e.ajustes]))
    expect([...porPerfil.keys()].sort()).toEqual([perfilAna.id, perfilBia.id].sort())
    expect(porPerfil.get(perfilAna.id)).toEqual({ ocupado: true })
    expect(porPerfil.get(perfilBia.id)).toEqual({})
    expect(await linhasDoPerfil(perfilCasa.id)).toHaveLength(0)
    expect(await linhasDoPerfil(perfilRio.id)).toHaveLength(0)
  })

  it('imóvel encerrado também é recalculado (a transição vale para os alertas)', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    const [imovelId] = await criarImoveis(d1, [{ status: 'encerrado' }])
    const avaliar = vi.fn(avaliarCompatibilidadeFalsa)
    await recalcularCompatibilidade(d1, { imovelId: imovelId! }, deps({ avaliar }))
    expect(avaliar.mock.calls[0]![0].imovel.status).toBe('encerrado')
    expect(await linhasDoPerfil(perfil.id)).toHaveLength(1)
  })

  it('apaga as linhas de perfis que deixaram de casar com o imóvel', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    const [imovelId] = await criarImoveis(d1, [{}])
    await recalcularCompatibilidade(d1, { imovelId: imovelId! }, deps())
    expect(await linhasDoPerfil(perfil.id)).toHaveLength(1)

    // A coleta corrigiu o tipo do imóvel.
    await global(d1).atualizar(imovel, { tipo: 'casa' }, eq(imovel.id, imovelId!))
    const resumo = await recalcularCompatibilidade(d1, { imovelId: imovelId! }, deps())

    expect(resumo).toMatchObject({ perfis: 0, removidos: 1 })
    expect(await linhasDoPerfil(perfil.id)).toHaveLength(0)
  })

  it('perfil com cifra que não abre conta como falha e não derruba os outros', async () => {
    const d1 = bancoDeTeste()
    const ana = await criarUsuarioDeTeste(d1, 'ana')
    const bia = await criarUsuarioDeTeste(d1, 'bia')
    const bom = await criarPerfil(d1, ana)
    const ruim = await criarPerfil(d1, bia)
    await doUsuario(d1, bia).atualizar(
      perfilFinanceiro,
      { dadosCifrados: 'v1.AAAA.AAAA' },
      eq(perfilFinanceiro.id, ruim.id),
    )
    const [imovelId] = await criarImoveis(d1, [{}])
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const resumo = await recalcularCompatibilidade(d1, { imovelId: imovelId! }, deps())

    expect(resumo).toMatchObject({ perfis: 1, calculados: 1, falhas: 1 })
    expect(await linhasDoPerfil(bom.id)).toHaveLength(1)
  })

  it('imóvel que não existe mais não faz nada', async () => {
    const resumo = await recalcularCompatibilidade(
      bancoDeTeste(),
      { imovelId: 'imv_sumiu' },
      deps(),
    )
    expect(resumo.calculados).toBe(0)
  })
})

describe('pedirRecalculo', () => {
  it('põe o alvo na fila `compatibilidade`', async () => {
    const send = vi.fn(async () => {})
    await pedirRecalculo({ FILA_COMPATIBILIDADE: { send } } as never, { perfilId: 'prf_1' })
    expect(send).toHaveBeenCalledWith({ perfilId: 'prf_1' })
  })
})

describe('desempenho (notificacoes.md §6)', () => {
  it(
    'mudança de perfil recalcula 4 mil imóveis em menos de 60 s',
    { timeout: 120_000 },
    async () => {
      const d1 = bancoDeTeste()
      const usuarioId = await criarUsuarioDeTeste(d1)
      const perfil = await criarPerfil(d1, usuarioId)
      await criarImoveis(
        d1,
        Array.from({ length: 4000 }, (_, i) => ({ precoCentavos: 100_000_00 + i * 100 })),
      )

      const inicio = performance.now()
      const resumo = await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps())
      const duracao = performance.now() - inicio

      expect(resumo).toMatchObject({ imoveis: 4000, calculados: 4000, gravados: 4000, falhas: 0 })
      expect(duracao).toBeLessThan(60_000)
      console.log(`compatibilidade: 4000 imóveis em ${Math.round(duracao)} ms`)
    },
  )
})

// Toda consulta a dado de usuário tem teste de isolamento (AGENTS.md regra 8). O job atravessa
// usuários por natureza; o que ele não pode é misturar: o recálculo do perfil de B não toca nas
// linhas de A nem usa os ajustes de A.
interface DadosDeA {
  imovelId: string
}
testarIsolamento<DadosDeA>('job de compatibilidade', {
  async semear(d1, usuarioA) {
    const perfil = await criarPerfil(d1, usuarioA)
    const [imovelId] = await criarImoveis(d1, [{}])
    await doUsuario(d1, usuarioA).inserir(ajusteUsuario, {
      imovelId: imovelId!,
      chave: 'lanceCentavos',
      valor: '12345600',
    })
    await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps())
    return { imovelId: imovelId! }
  },
  tentativas: {
    'mexer nas compatibilidades de A ao recalcular o próprio perfil': async (d1, usuarioB) => {
      const perfilB = await criarPerfil(d1, usuarioB)
      await recalcularCompatibilidade(
        d1,
        { perfilId: perfilB.id },
        deps({
          avaliar: (e) => ({ ...avaliarCompatibilidadeFalsa(e), resultado: 'cabe', nota: 99 }),
        }),
      )
      return null
    },
    'receber os ajustes de A no cálculo do próprio perfil': async (d1, usuarioB, { imovelId }) => {
      const perfilB = await criarPerfil(d1, usuarioB)
      const avaliar = vi.fn(avaliarCompatibilidadeFalsa)
      await recalcularCompatibilidade(d1, { perfilId: perfilB.id }, deps({ avaliar }))
      await recalcularCompatibilidade(d1, { imovelId }, deps({ avaliar }))
      return avaliar.mock.calls
        .filter(([e]) => e.perfil.usuarioId === usuarioB)
        .flatMap(([e]) => Object.entries(e.ajustes))
    },
    'ler as compatibilidades de A pela porta do usuário': async (d1, usuarioB) =>
      doUsuario(d1, usuarioB).compatibilidades(),
  },
})
