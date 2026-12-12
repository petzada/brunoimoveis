// Número CNJ: dígito verificador (ISO 7064 MOD 97-10) e tribunal pelo segmento J.TR.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { digitoVerificadorCnj, numeroCnjValido, tribunalDoNumeroCnj } from './cnj'

/** Monta um número com máscara e o dígito certo. */
function numero(sequencial: string, ano: string, segmento: string, tribunal: string, origem: string) {
  const dv = digitoVerificadorCnj({ sequencial, ano, segmento, tribunal, origem })
  return `${sequencial}-${dv}.${ano}.${segmento}.${tribunal}.${origem}`
}

describe('dígito verificador do CNJ', () => {
  it('confere pela regra da Resolução 65: o número inteiro (com o DV no fim) dá resto 1 em 97', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^\d{7}$/),
        fc.stringMatching(/^(19|20)\d{2}$/),
        fc.stringMatching(/^[1-9]$/),
        fc.stringMatching(/^\d{2}$/),
        fc.stringMatching(/^\d{4}$/),
        (sequencial, ano, segmento, tribunal, origem) => {
          const dv = digitoVerificadorCnj({ sequencial, ano, segmento, tribunal, origem })
          expect(BigInt(`${sequencial}${ano}${segmento}${tribunal}${origem}${dv}`) % 97n).toBe(1n)
          expect(numeroCnjValido(numero(sequencial, ano, segmento, tribunal, origem))).toBe(true)
        },
      ),
    )
  })

  it('aceita com ou sem máscara; recusa dígito errado e texto fora do padrão', () => {
    const certo = numero('1234567', '2020', '8', '26', '0100')
    expect(numeroCnjValido(certo)).toBe(true)
    expect(numeroCnjValido(certo.replace(/\D/g, ''))).toBe(true)
    const dv = Number(certo.slice(8, 10))
    const errado = `${certo.slice(0, 8)}${String((dv + 1) % 100).padStart(2, '0')}${certo.slice(10)}`
    expect(numeroCnjValido(errado)).toBe(false)
    expect(numeroCnjValido('processo 583/2009')).toBe(false)
    expect(numeroCnjValido('')).toBe(false)
  })
})

describe('tribunal pelo segmento J.TR', () => {
  const casos: [string, string, string | null][] = [
    ['8', '26', 'tjsp'],
    ['8', '19', 'tjrj'],
    ['8', '13', 'tjmg'],
    ['8', '07', 'tjdft'],
    ['8', '01', 'tjac'],
    ['8', '27', 'tjto'],
    ['8', '28', null],
    ['8', '00', null],
    ['4', '03', 'trf3'],
    ['4', '06', 'trf6'],
    ['4', '90', null],
    ['5', '02', 'trt2'],
    ['5', '15', 'trt15'],
    ['5', '00', 'tst'],
    ['5', '25', null],
    ['6', '26', 'tre-sp'],
    ['6', '00', 'tse'],
    ['3', '00', 'stj'],
    ['7', '00', 'stm'],
    ['9', '26', 'tjmsp'],
    ['9', '13', 'tjmmg'],
    ['9', '19', null],
    ['1', '00', null], // STF
    ['2', '00', null], // CNJ
  ]
  it.each(casos)('J=%s TR=%s → %s', (segmento, tribunal, alias) => {
    expect(tribunalDoNumeroCnj(numero('0001234', '2019', segmento, tribunal, '0100'))).toBe(alias)
  })

  it('texto fora do padrão → null', () => {
    expect(tribunalDoNumeroCnj('583/2009')).toBeNull()
  })
})
