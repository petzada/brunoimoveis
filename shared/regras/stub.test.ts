import { describe, expect, it } from 'vitest'
import type { EntradaRegras } from '../contratos/regras'
import { avaliarCompatibilidade, avaliarCompatibilidadeFalsa } from './index'

const entrada = {
  imovel: { id: 'imv_1', precoCentavos: 10_000_000 },
  perfil: { id: 'prf_1' },
  agora: new Date('2026-12-14T12:00:00Z'),
} as unknown as EntradaRegras

describe('stub das regras (T0)', () => {
  it('as funções de verdade ainda não existem', () => {
    expect(() => avaliarCompatibilidade(entrada)).toThrow('não implementado')
  })

  it('a compatibilidade falsa é determinística', () => {
    const a = avaliarCompatibilidadeFalsa(entrada)
    expect(avaliarCompatibilidadeFalsa(entrada)).toEqual(a)
    expect(a.nota).toBeGreaterThanOrEqual(0)
    expect(a.nota).toBeLessThanOrEqual(100)
    expect(a.financeiro.custoTotalCentavos).toBe(10_000_000)
    expect(a.calculadaEm).toBe('2026-12-14T12:00:00.000Z')
  })
})
