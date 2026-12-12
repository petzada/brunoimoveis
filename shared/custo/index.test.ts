import { describe, expect, it } from 'vitest'
import { custoEmDolares, custoPassouDoLimite, somarUso, USO_ZERO } from './index'

describe('custoEmDolares', () => {
  it('cobra entrada, cache e saída pelo preço do modelo', () => {
    // 1M entrada (200k do cache) + 100k saída no Sonnet: 0,8×2 + 0,2×0,1 + 0,1×10 = 2,62
    expect(
      custoEmDolares('sonnet', {
        tokensEntrada: 1_000_000,
        tokensEmCache: 200_000,
        tokensSaida: 100_000,
      }),
    ).toBeCloseTo(2.62, 6)
  })

  it('aplica o desconto da Batch API', () => {
    const normal = custoEmDolares('haiku', { tokensEntrada: 50_000, tokensSaida: 2_000 })
    expect(
      custoEmDolares('haiku', { tokensEntrada: 50_000, tokensSaida: 2_000 }, { lote: true }),
    ).toBeCloseTo(normal / 2, 10)
  })

  it('multiplica o Haiku acima de 100 mil tokens', () => {
    const curto = custoEmDolares('haiku', { tokensEntrada: 100_000, tokensSaida: 0 })
    const longo = custoEmDolares('haiku', { tokensEntrada: 100_001, tokensSaida: 0 })
    expect(longo / curto).toBeGreaterThan(4.99)
  })

  it('soma usos e compara com o limite do dia', () => {
    expect(somarUso(USO_ZERO, { tokensEntrada: 1, tokensSaida: 2 })).toEqual({
      tokensEntrada: 1,
      tokensSaida: 2,
      tokensEmCache: 0,
    })
    expect(custoPassouDoLimite(5.01, 5)).toBe(true)
    expect(custoPassouDoLimite(5, 5)).toBe(false)
    expect(custoPassouDoLimite(100, 0)).toBe(false)
  })
})
