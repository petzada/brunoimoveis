import { describe, expect, it } from 'vitest'
import {
  centavosDeDecimalBr,
  dataBr,
  fracaoDePercentual,
  idCaixa13,
  numeroPositivo,
  simOuNao,
} from './numeros'

describe('números da Caixa', () => {
  it('completa o ID de 8 dígitos com zeros até 13', () => {
    expect(idCaixa13('99900013')).toBe('0000099900013')
    expect(idCaixa13(' 8555539791353 ')).toBe('8555539791353')
    expect(idCaixa13('12a45')).toBeNull()
    expect(idCaixa13('')).toBeNull()
    expect(idCaixa13('12345678901234')).toBeNull()
  })

  it('converte decimal BR em centavos', () => {
    expect(centavosDeDecimalBr('319.294,46')).toBe(31929446)
    expect(centavosDeDecimalBr('1.501.000,00')).toBe(150100000)
    expect(centavosDeDecimalBr('950,5')).toBe(95050)
    expect(centavosDeDecimalBr('R$ 1.000')).toBe(100000)
    expect(centavosDeDecimalBr('')).toBeNull()
    expect(centavosDeDecimalBr('319.294.46')).toBeNull()
  })

  it('converte o desconto com ponto em fração', () => {
    expect(fracaoDePercentual('36.27')).toBe(0.3627)
    expect(fracaoDePercentual('0.00')).toBe(0)
    expect(fracaoDePercentual('100')).toBe(1)
    expect(fracaoDePercentual('101')).toBeNull()
    expect(fracaoDePercentual('36,27')).toBeNull()
  })

  it('lê sim/não, datas e números positivos', () => {
    expect(simOuNao('Sim')).toBe(true)
    expect(simOuNao(' Não ')).toBe(false)
    expect(simOuNao('Nao')).toBe(false)
    expect(simOuNao('talvez')).toBeUndefined()
    expect(dataBr('11/12/2026')).toBe('2026-12-11')
    expect(dataBr('2026-12-11')).toBeNull()
    expect(numeroPositivo('44.82')).toBe(44.82)
    expect(numeroPositivo('0.00')).toBeNull()
    expect(numeroPositivo(undefined)).toBeNull()
  })
})
