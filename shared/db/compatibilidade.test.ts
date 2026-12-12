// Gravação de compatibilidades pelo motor: transição do resultado e escrita só quando muda
// (notificacoes.md §1).
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { novoId } from '../contratos/ids'
import type { ResultadoFinanceiro } from '../contratos/regras'
import { doUsuario, entreUsuarios, global } from './dono'
import { compatibilidade, imovel, perfilFinanceiro } from './schema'
import { bancoDeTeste, criarUsuarioDeTeste } from './testes/isolamento'

const financeiro = (custo: number): ResultadoFinanceiro => ({
  itens: [],
  custoAquisicaoCentavos: custo,
  custoTotalCentavos: custo,
  dinheiroNecessarioCentavos: custo,
  avisos: [],
})

async function preparar() {
  const d1 = bancoDeTeste()
  const usuarioId = await criarUsuarioDeTeste(d1)
  const imovelId = novoId('imv')
  await global(d1).inserir(imovel, {
    id: imovelId,
    fonteId: 'caixa',
    chaveFonte: imovelId,
    modalidade: 'venda_online',
    uf: 'SP',
    cidade: 'São Paulo',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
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
  const motor = entreUsuarios(d1, 'teste: job de compatibilidade')
  const gravar = (
    resultado: 'cabe' | 'apertado' | 'nao_cabe',
    nota: number,
    calculadaEm: string,
    custo = 1,
    soSeMudou = false,
  ) =>
    motor.gravarCompatibilidades(
      [
        {
          perfilId,
          imovelId,
          resultado,
          nota,
          motivos: [],
          financeiro: financeiro(custo),
          calculadaEm,
        },
      ],
      { soSeMudou },
    )
  const ler = async () => (await doUsuario(d1, usuarioId).compatibilidades())[0]!
  return { gravar, ler }
}

describe('gravarCompatibilidades', () => {
  it('guarda o resultado anterior e quando mudou', async () => {
    const { gravar, ler } = await preparar()
    await gravar('nao_cabe', 20, '2026-12-12T10:00:00.000Z')
    expect(await ler()).toMatchObject({
      resultado: 'nao_cabe',
      resultadoAnterior: null,
      resultadoMudouEm: '2026-12-12T10:00:00.000Z',
    })

    // Mesmo resultado, nota nova: não é transição.
    await gravar('nao_cabe', 25, '2026-12-12T11:00:00.000Z')
    expect(await ler()).toMatchObject({
      nota: 25,
      resultadoAnterior: null,
      resultadoMudouEm: '2026-12-12T10:00:00.000Z',
    })

    await gravar('cabe', 80, '2026-12-12T12:00:00.000Z')
    expect(await ler()).toMatchObject({
      resultado: 'cabe',
      resultadoAnterior: 'nao_cabe',
      resultadoMudouEm: '2026-12-12T12:00:00.000Z',
      calculadaEm: '2026-12-12T12:00:00.000Z',
    })
  })

  it('com soSeMudou, não reescreve quando nada mudou', async () => {
    const { gravar, ler } = await preparar()
    await gravar('cabe', 80, '2026-12-12T10:00:00.000Z', 100)
    const repetida = await gravar('cabe', 80, '2026-12-12T11:00:00.000Z', 100, true)
    expect(repetida.meta.changes).toBe(0)
    expect(await ler()).toMatchObject({
      calculadaEm: '2026-12-12T10:00:00.000Z',
      financeiro: { custoTotalCentavos: 100 },
    })
  })

  it('com soSeMudou, regrava o financeiro novo mesmo com resultado e nota iguais', async () => {
    // Pedido serial #31: o preço mudou, a nota não; o feed não pode ficar com o custo velho.
    const { gravar, ler } = await preparar()
    await gravar('cabe', 80, '2026-12-12T10:00:00.000Z', 100)
    await gravar('cabe', 80, '2026-12-12T11:00:00.000Z', 200, true)
    expect(await ler()).toMatchObject({
      resultado: 'cabe',
      resultadoAnterior: null,
      resultadoMudouEm: '2026-12-12T10:00:00.000Z',
      calculadaEm: '2026-12-12T11:00:00.000Z',
      financeiro: { custoTotalCentavos: 200 },
    })

    await gravar('apertado', 60, '2026-12-12T12:00:00.000Z', 300, true)
    expect(await ler()).toMatchObject({
      resultado: 'apertado',
      resultadoAnterior: 'cabe',
      calculadaEm: '2026-12-12T12:00:00.000Z',
      financeiro: { custoTotalCentavos: 300 },
    })
  })
})

describe('contagem e página do feed (pedido serial #42)', () => {
  async function semear() {
    const d1 = bancoDeTeste()
    const motor = entreUsuarios(d1, 'teste: feed paginado')
    const donos: { usuarioId: string; perfilId: string }[] = []
    for (const nome of ['Ana', 'Beto']) {
      const usuarioId = await criarUsuarioDeTeste(d1, nome)
      const perfilId = novoId('prf')
      await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
        id: perfilId,
        nome: `Perfil de ${nome}`,
        dadosCifrados: 'cifrado-sintetico',
        objetivo: 'revender',
        cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
        tipos: ['apartamento'],
        margemAlvo: 0.2,
      })
      donos.push({ usuarioId, perfilId })
    }
    // (resultado, nota, custo): a mesma lista para os dois perfis.
    const pares = [
      ['cabe', 70, 300],
      ['cabe', 90, 100],
      ['cabe', 50, 200],
      ['apertado', 40, 400],
      ['nao_cabe', 10, 900],
    ] as const
    const imoveis: string[] = []
    for (const _ of pares) {
      const imovelId = novoId('imv')
      imoveis.push(imovelId)
      await global(d1).inserir(imovel, {
        id: imovelId,
        fonteId: 'caixa',
        chaveFonte: imovelId,
        modalidade: 'venda_online',
        uf: 'SP',
        cidade: 'São Paulo',
        tipo: 'apartamento',
        linkOficial: 'https://exemplo.invalid/imovel',
      })
    }
    for (const { perfilId } of donos) {
      await motor.gravarCompatibilidades(
        pares.map(([resultado, nota, custo], i) => ({
          perfilId,
          imovelId: imoveis[i]!,
          resultado,
          nota,
          motivos: [],
          financeiro: financeiro(custo),
          calculadaEm: '2026-12-12T10:00:00.000Z',
        })),
      )
    }
    return { d1, donos, imoveis }
  }

  it('conta por resultado só os perfis do usuário', async () => {
    const { d1, donos } = await semear()
    const ana = doUsuario(d1, donos[0]!.usuarioId)
    expect(await ana.contarCompatibilidades()).toEqual({ cabe: 3, apertado: 1, nao_cabe: 1 })
    expect(
      await ana.contarCompatibilidades(eq(compatibilidade.perfilId, donos[1]!.perfilId)),
    ).toEqual({ cabe: 0, apertado: 0, nao_cabe: 0 })
  })

  it('pagina no SQL pela folga ou pela nota, sem enxergar outro usuário', async () => {
    const { d1, donos, imoveis } = await semear()
    const ana = doUsuario(d1, donos[0]!.usuarioId)
    const cabe = eq(compatibilidade.resultado, 'cabe')
    const folga = await ana.paginaDeCompatibilidades(cabe, { ordem: 'folga', limite: 2 })
    expect(folga.map((l) => l.imovelId)).toEqual([imoveis[1], imoveis[2]])
    expect(folga.every((l) => l.perfilId === donos[0]!.perfilId)).toBe(true)
    const segunda = await ana.paginaDeCompatibilidades(cabe, {
      ordem: 'folga',
      limite: 2,
      deslocamento: 2,
    })
    expect(segunda.map((l) => l.imovelId)).toEqual([imoveis[0]])
    const nota = await ana.paginaDeCompatibilidades(cabe, { ordem: 'nota', limite: 10 })
    expect(nota.map((l) => l.nota)).toEqual([90, 70, 50])
    // O perfil de outro usuário não aparece nem pedindo por ele.
    expect(
      await ana.paginaDeCompatibilidades(eq(compatibilidade.perfilId, donos[1]!.perfilId), {
        ordem: 'folga',
        limite: 10,
      }),
    ).toEqual([])
  })
})
