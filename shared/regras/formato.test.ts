import { describe, expect, it } from 'vitest'
import { capacidadeSac, jurosSac, parcelaSac, somaParcelasSac, taxaMensal } from './financiamento'
import { metros, porcento, reais, reaisCurto } from './formato'

describe('formatação', () => {
  it('reais curtos e inteiros', () => {
    expect(reaisCurto(85_000)).toBe('R$ 850')
    expect(reaisCurto(4_200_000)).toBe('R$ 42 mil')
    expect(reaisCurto(123_456_789)).toBe('R$ 1,2 mi')
    expect(reaisCurto(99_960_000)).toBe('R$ 1 mi')
    expect(reaisCurto(99_940_000)).toBe('R$ 999 mil')
    expect(reaisCurto(120_000_000)).toBe('R$ 1,2 mi')
    expect(reaisCurto(100_000_000)).toBe('R$ 1 mi')
    expect(reaisCurto(-4_200_000)).toBe('-R$ 42 mil')
    expect(reais(19_800_000)).toBe('R$ 198.000')
    expect(reais(-150)).toBe('-R$ 2')
  })

  it('percentuais e áreas', () => {
    expect(porcento(0.05)).toBe('5%')
    expect(porcento(0.015)).toBe('1,5%')
    expect(porcento(0.0612)).toBe('6,1%')
    expect(porcento(-0.0029)).toBe('-0,3%')
    expect(porcento(12.5)).toBe('1.250%')
    expect(metros(80)).toBe('80 m²')
    expect(metros(35.06)).toBe('35,06 m²')
  })
})

describe('SAC', () => {
  const i = taxaMensal(0.115)

  it('taxa mensal equivalente à anual', () => {
    expect(Math.pow(1 + i, 12) - 1).toBeCloseTo(0.115, 12)
  })

  it('parcelas decrescentes, que quitam o principal', () => {
    const principal = 12_000_000
    expect(parcelaSac(principal, 120, i, 1)).toBeCloseTo(100_000 + principal * i, 6)
    expect(parcelaSac(principal, 120, i, 2)).toBeLessThan(parcelaSac(principal, 120, i, 1))
    const juros = Array.from({ length: 120 }, (_, k) => jurosSac(principal, 120, i, k + 1))
    const total = somaParcelasSac(principal, 120, i, 1, 120)
    expect(total - juros.reduce((s, j) => s + j, 0)).toBeCloseTo(principal, 4)
    expect(parcelaSac(principal, 120, i, 121)).toBe(0)
    expect(parcelaSac(0, 120, i, 1)).toBe(0)
    expect(jurosSac(principal, 120, i, 0)).toBe(0)
    expect(somaParcelasSac(principal, 120, i, 119, 200)).toBeCloseTo(
      parcelaSac(principal, 120, i, 119) + parcelaSac(principal, 120, i, 120),
      6,
    )
  })

  it('capacidade pela 1ª parcela', () => {
    const capacidade = capacidadeSac(600_000, 420, i)
    expect(parcelaSac(capacidade, 420, i, 1)).toBeLessThanOrEqual(600_000)
    expect(parcelaSac(capacidade + 2, 420, i, 1)).toBeGreaterThan(600_000)
    expect(capacidadeSac(0, 420, i)).toBe(0)
    expect(capacidadeSac(600_000, 0, i)).toBe(0)
  })
})
