import { describe, expect, it } from 'vitest'
import type { DadosDoImovel } from './normalizacao'
import { planejarSincronizacao, type ImovelExistente, type ItemColetado } from './plano'

function dados(chave: string, mudancas: Partial<DadosDoImovel> = {}): DadosDoImovel {
  return {
    fonteId: 'caixa',
    chaveFonte: chave,
    natureza: 'extrajudicial',
    modalidade: 'leilao_sfi',
    uf: 'SP',
    cidade: 'SAO PAULO',
    bairro: null,
    endereco: `RUA ${chave}`,
    enderecoNormalizado: `R. ${chave}`,
    cep: null,
    tipo: 'apartamento',
    areaPrivativaM2: 50,
    areaTotalM2: 60,
    quartos: 2,
    vagas: 1,
    precoCentavos: 100_000_00,
    avaliacaoCentavos: 100_000_00,
    desconto: 0,
    aceitaFinanciamento: true,
    comitente: 'Caixa Econômica Federal',
    leiloeiro: null,
    linkOficial: 'https://exemplo.teste/',
    descricao: null,
    ...mudancas,
  }
}

const item = (chave: string, hash = `h-${chave}`, mudancas: Partial<DadosDoImovel> = {}) =>
  ({ dados: dados(chave, mudancas), hash }) satisfies ItemColetado

function existente(chave: string, mudancas: Partial<ImovelExistente> = {}): ImovelExistente {
  return {
    id: `imv_${chave}`,
    chaveFonte: chave,
    status: 'ativo',
    hashConteudo: `h-${chave}`,
    precoCentavos: 100_000_00,
    avaliacaoCentavos: 100_000_00,
    desconto: 0,
    modalidade: 'leilao_sfi',
    dataLeilao1: null,
    dataLeilao2: null,
    ...mudancas,
  }
}

const chaves = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(13, '0'))

describe('planejarSincronizacao', () => {
  it('separa novos, alterados (com eventos), inalterados e encerrados', () => {
    const plano = planejarSincronizacao({
      existentes: [
        existente('A'),
        existente('B'),
        existente('C'),
        existente('D', { status: 'encerrado' }),
        existente('E'),
      ],
      coletados: [
        item('A'),
        item('B', 'novo-hash', { precoCentavos: 90_000_00, desconto: 0.1 }),
        item('C', 'outro-hash', { modalidade: 'licitacao_aberta' }),
        item('D'),
        item('N'),
      ],
      volumeAnterior: 5,
    })
    expect(plano.novos.map((n) => n.item.dados.chaveFonte)).toEqual(['N'])
    expect(plano.novos[0]!.eventos).toEqual([
      {
        tipo: 'novo',
        antes: null,
        depois: {
          modalidade: 'leilao_sfi',
          precoCentavos: 100_000_00,
          avaliacaoCentavos: 100_000_00,
        },
      },
    ])
    expect(plano.inalterados.map((e) => e.chaveFonte)).toEqual(['A'])
    expect(
      plano.alterados.map((a) => [a.existente.chaveFonte, a.eventos.map((e) => e.tipo)]),
    ).toEqual([
      ['B', ['preco']],
      ['C', ['praca']],
      ['D', ['status']], // reapareceu: volta a ativo
    ])
    expect(plano.alterados[0]!.eventos[0]).toMatchObject({
      antes: { precoCentavos: 100_000_00, desconto: 0 },
      depois: { precoCentavos: 90_000_00, desconto: 0.1 },
    })
    expect(plano.encerrar.map((e) => [e.existente.chaveFonte, e.eventos])).toEqual([
      ['E', [{ tipo: 'status', antes: { status: 'ativo' }, depois: { status: 'encerrado' } }]],
    ])
    expect(plano.quedaDeVolume).toBeNull()
  })

  it('chave repetida na mesma coleta conta uma vez (vale a última)', () => {
    const plano = planejarSincronizacao({
      existentes: [],
      coletados: [item('A', 'h1'), item('A', 'h2')],
      volumeAnterior: null,
    })
    expect(plano.repetidos).toBe(1)
    expect(plano.novos.map((n) => n.item.hash)).toEqual(['h2'])
  })

  it('queda de 30% no volume: alerta e não encerra nada', () => {
    const existentes = chaves(10).map((c) => existente(c))
    const plano = planejarSincronizacao({
      existentes,
      coletados: chaves(7).map((c) => item(c)),
      volumeAnterior: 10,
    })
    expect(plano.quedaDeVolume).toEqual({ anterior: 10, atual: 7 })
    expect(plano.encerrar).toEqual([])
    expect(plano.inalterados).toHaveLength(7)
  })

  it('queda menor que 30% encerra normalmente', () => {
    const plano = planejarSincronizacao({
      existentes: chaves(10).map((c) => existente(c)),
      coletados: chaves(8).map((c) => item(c)),
      volumeAnterior: 10,
    })
    expect(plano.quedaDeVolume).toBeNull()
    expect(plano.encerrar).toHaveLength(2)
  })

  it('sem volume anterior, compara com os ativos da fonte; coleta vazia nunca encerra tudo', () => {
    const plano = planejarSincronizacao({
      existentes: chaves(4).map((c) => existente(c)),
      coletados: [],
      volumeAnterior: null,
    })
    expect(plano.quedaDeVolume).toEqual({ anterior: 4, atual: 0 })
    expect(plano.encerrar).toEqual([])
  })

  it('primeira coleta (nada antes) não é queda', () => {
    const plano = planejarSincronizacao({
      existentes: [],
      coletados: [item('A')],
      volumeAnterior: null,
    })
    expect(plano.quedaDeVolume).toBeNull()
  })
})
