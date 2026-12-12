import { describe, expect, it } from 'vitest'
import type { EntradaRegras } from '../contratos/regras'
import { avaliarCompatibilidadeFalsa } from './index'

const entrada = {
  imovel: { id: 'imv_1', precoCentavos: 10_000_000 },
  perfil: { id: 'prf_1' },
  agora: new Date('2026-12-14T12:00:00Z'),
} as unknown as EntradaRegras

describe('compatibilidade falsa (para testes de outras frentes)', () => {
  it('é determinística', () => {
    const a = avaliarCompatibilidadeFalsa(entrada)
    expect(avaliarCompatibilidadeFalsa(entrada)).toEqual(a)
    expect(a.nota).toBeGreaterThanOrEqual(0)
    expect(a.nota).toBeLessThanOrEqual(100)
    expect(a.financeiro.custoTotalCentavos).toBe(10_000_000)
    expect(a.calculadaEm).toBe('2026-12-14T12:00:00.000Z')
  })

  it('sem preço, o custo é zero', () => {
    const semPreco = { ...entrada, imovel: { id: 'imv_2' } } as unknown as EntradaRegras
    expect(avaliarCompatibilidadeFalsa(semPreco).financeiro.custoTotalCentavos).toBe(0)
  })
})
