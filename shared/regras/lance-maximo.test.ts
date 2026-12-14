import { describe, expect, it } from 'vitest'
import { calcular } from './financeiro'
import { lanceMaximo } from './index'
import { AVISO_LANCE_PELA_AVALIACAO, MOTIVO_MORAR_SEM_MERCADO, PASSO_LANCE } from './lance-maximo'
import { fazerEntrada, type Sobre } from './testes/fabricas'

const margem = (sobre: Sobre, lance: number) =>
  calcular(fazerEntrada(sobre), lance).resultado.margemLiquida ?? Number.NaN
const rendimento = (sobre: Sobre, lance: number) =>
  calcular(fazerEntrada(sobre), lance).resultado.yieldLiquidoAnual ?? Number.NaN

describe('lance máximo para a margem-alvo (C4)', () => {
  it('revender: maior múltiplo de R$ 100 que ainda dá a margem', () => {
    const sobre: Sobre = { ajustes: { valorMercadoCentavos: 45_000_000 } }
    const { lanceCentavos } = lanceMaximo(fazerEntrada(sobre))
    expect(lanceCentavos).not.toBeNull()
    const lance = lanceCentavos as number
    expect(lance % PASSO_LANCE).toBe(0)
    expect(lance).toBeGreaterThan(20_000_000)
    expect(margem(sobre, lance)).toBeGreaterThanOrEqual(0.2)
    expect(margem(sobre, lance + PASSO_LANCE)).toBeLessThan(0.2)
  })

  it('o lance do usuário não muda o lance máximo', () => {
    const sobre: Sobre = { ajustes: { valorMercadoCentavos: 45_000_000 } }
    const comAjuste: Sobre = { ajustes: { valorMercadoCentavos: 45_000_000, lanceCentavos: 1 } }
    expect(lanceMaximo(fazerEntrada(comAjuste))).toEqual(lanceMaximo(fazerEntrada(sobre)))
  })

  it('margem-alvo maior dá lance máximo menor', () => {
    const base: Sobre = { ajustes: { valorMercadoCentavos: 45_000_000 } }
    const a = lanceMaximo(fazerEntrada({ ...base, perfil: { margemAlvo: 0.1 } })).lanceCentavos
    const b = lanceMaximo(fazerEntrada({ ...base, perfil: { margemAlvo: 0.3 } })).lanceCentavos
    expect(a).toBeGreaterThan(b as number)
  })

  it('se só o lance mínimo atinge a margem, devolve o próprio mínimo', () => {
    // Mínimo fora do passo de R$ 100; a margem fica no alvo só até um pouco acima dele.
    const sobre: Sobre = {
      imovel: { precoCentavos: 20_000_050 },
      ajustes: { valorMercadoCentavos: 34_200_000 },
    }
    const alvo = margem(sobre, 20_000_050)
    const r = lanceMaximo(fazerEntrada({ ...sobre, perfil: { margemAlvo: alvo } }))
    expect(r.lanceCentavos).toBe(20_000_050)
  })

  it('nem o lance mínimo atinge a margem', () => {
    expect(lanceMaximo(fazerEntrada())).toEqual({
      lanceCentavos: null,
      motivo: 'Nem o lance mínimo atinge sua margem.',
    })
  })

  it('morar: maior lance com custo total até o valor de mercado (decisão de 14/12/2026)', () => {
    const entrada = fazerEntrada({ perfil: { objetivo: 'morar' } })
    const { lanceCentavos } = lanceMaximo(entrada)
    expect(lanceCentavos).not.toBeNull()
    const custo = (lance: number) => calcular(entrada, lance).resultado
    expect(custo(lanceCentavos!).economiaCentavos!).toBeGreaterThanOrEqual(0)
    expect(custo(lanceCentavos! + PASSO_LANCE).economiaCentavos!).toBeLessThan(0)
    expect(
      lanceMaximo(
        fazerEntrada({ perfil: { objetivo: 'morar' }, imovel: { avaliacaoCentavos: undefined } }),
      ),
    ).toEqual({ lanceCentavos: null, motivo: MOTIVO_MORAR_SEM_MERCADO })
  })

  it('mercado pela avaliação do banco: o lance máximo vem com o aviso de que ela é otimista', () => {
    const morar = fazerEntrada({ perfil: { objetivo: 'morar' }, mercado: {} })
    expect(calcular(morar).resultado.valorMercadoOrigem).toBe('avaliacao')
    const r = lanceMaximo(morar)
    expect(r.lanceCentavos).not.toBeNull()
    expect(r.aviso).toBe(AVISO_LANCE_PELA_AVALIACAO)
    // Com o mercado informado pelo usuário, o aviso some.
    const ajustado = lanceMaximo(
      fazerEntrada({
        perfil: { objetivo: 'morar' },
        mercado: {},
        ajustes: { valorMercadoCentavos: 45_000_000 },
      }),
    )
    expect(ajustado.lanceCentavos).not.toBeNull()
    expect(ajustado.aviso).toBeUndefined()
    // Sem lance máximo, só o motivo (nada de aviso).
    const semLance = lanceMaximo(
      fazerEntrada({ mercado: {}, imovel: { avaliacaoCentavos: 21_000_000 } }),
    )
    if (semLance.lanceCentavos === null) expect(semLance.aviso).toBeUndefined()
  })

  it('sem valor de mercado ou sem preço: sem lance máximo, com motivo', () => {
    expect(lanceMaximo(fazerEntrada({ imovel: { avaliacaoCentavos: undefined } }))).toEqual({
      lanceCentavos: null,
      motivo: 'Sem valor de mercado para calcular a margem.',
    })
    expect(
      lanceMaximo(
        fazerEntrada({ imovel: { avaliacaoCentavos: undefined, precoCentavos: undefined } }),
      ),
    ).toEqual({ lanceCentavos: null, motivo: 'Sem lance mínimo nem avaliação para calcular.' })
  })

  it('alugar: usa o rendimento-alvo do perfil ou o padrão', () => {
    const sobre: Sobre = {
      perfil: { objetivo: 'alugar' },
      ajustes: { aluguelMensalCentavos: 300_000 },
    }
    const padrao = lanceMaximo(fazerEntrada(sobre)).lanceCentavos as number
    expect(rendimento(sobre, padrao)).toBeGreaterThanOrEqual(0.06)
    expect(rendimento(sobre, padrao + PASSO_LANCE)).toBeLessThan(0.06)
    const exigente = lanceMaximo(
      fazerEntrada({ ...sobre, perfil: { objetivo: 'alugar', yieldAlvo: 0.08 } }),
    ).lanceCentavos as number
    expect(exigente).toBeLessThan(padrao)
    expect(
      lanceMaximo(fazerEntrada({ ...sobre, perfil: { objetivo: 'alugar', yieldAlvo: 0.5 } })),
    ).toEqual({ lanceCentavos: null, motivo: 'Nem o lance mínimo atinge seu rendimento-alvo.' })
    expect(lanceMaximo(fazerEntrada({ perfil: { objetivo: 'alugar' } }))).toEqual({
      lanceCentavos: null,
      motivo: 'Sem aluguel de referência para calcular o rendimento.',
    })
  })

  it('alvo que nunca deixa de ser atingido para no limite de dobras', () => {
    // Margem-alvo negativa absurda: qualquer lance atinge; a busca para e devolve um múltiplo do passo.
    const r = lanceMaximo(
      fazerEntrada({ ajustes: { valorMercadoCentavos: 45_000_000 }, perfil: { margemAlvo: -1e9 } }),
    )
    expect(r.lanceCentavos).not.toBeNull()
    expect((r.lanceCentavos as number) % PASSO_LANCE).toBe(0)
  })
})
