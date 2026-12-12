// Métricas das evals (lógica pura, projeto `node`): conferem que as notas medem o que analise.md §9 pede.
import { describe, expect, it } from 'vitest'
import { VALORES_ESPERADOS } from '../fixtures/analise/documentos'
import { camposVazios, type CamposAnalise } from '../shared/contratos/analise'
import { manifesto } from './caso'
import {
  acertoDosCategoricos,
  acertoDosValores,
  citacoesComValor,
  desempenhoDoJev,
  f1DasListas,
  recallDosRiscos,
  taxaNaoVerificado,
} from './metricas'

function camposPerfeitos(): CamposAnalise {
  const campos = camposVazios('haiku') as unknown as Record<string, CamposAnalise[keyof CamposAnalise]>
  for (const [chave, valor] of Object.entries(VALORES_ESPERADOS)) {
    if (valor === null) continue
    campos[chave] = {
      valor,
      status: 'verificado',
      citacoes: [{ documentoId: 'doc', pagina: 1, trecho: String(valor) }],
      origem: 'haiku',
    } as CamposAnalise[keyof CamposAnalise]
  }
  return campos as unknown as CamposAnalise
}

describe('métricas das evals', () => {
  it('nota máxima para a resposta perfeita', () => {
    const campos = camposPerfeitos()
    expect(acertoDosValores(campos, VALORES_ESPERADOS)).toBe(1)
    expect(acertoDosCategoricos(campos, VALORES_ESPERADOS)).toBe(1)
    expect(f1DasListas(campos, VALORES_ESPERADOS)).toBe(1)
    expect(taxaNaoVerificado(campos)).toBe(0)
  })

  it('erro num valor e num categórico baixa as notas certas', () => {
    const campos = camposPerfeitos()
    campos.valor_avaliacao = { ...campos.valor_avaliacao, valor: 1 }
    campos.ocupacao = { ...campos.ocupacao, valor: 'desocupado', status: 'nao_verificado' }
    expect(acertoDosValores(campos, VALORES_ESPERADOS)).toBeLessThan(1)
    expect(acertoDosCategoricos(campos, VALORES_ESPERADOS)).toBeCloseTo(12 / 13)
    expect(taxaNaoVerificado(campos)).toBeGreaterThan(0)
  })

  it('citação sem o valor no trecho não conta', () => {
    const campos = camposPerfeitos()
    campos.valor_avaliacao = {
      ...campos.valor_avaliacao,
      citacoes: [{ documentoId: 'doc', pagina: 3, trecho: 'Avaliação R$ 350.000,00' }],
    }
    const total = citacoesComValor(campos)
    campos.valor_avaliacao = {
      ...campos.valor_avaliacao,
      citacoes: [{ documentoId: 'doc', pagina: 1, trecho: 'Avaliação R$ 1,00' }],
    }
    expect(citacoesComValor(campos)).toBeLessThan(total)
  })

  it('Jev: detecção e falso alarme', () => {
    const r = desempenhoDoJev(
      { ocupacao: 'desocupado', aceita_fgts: 'nao', natureza: 'extrajudicial' },
      VALORES_ESPERADOS,
      [
        { campo: 'ocupacao', escolha: 'ocupado', probabilidade: 0.95 },
        { campo: 'aceita_fgts', escolha: 'nao', probabilidade: 0.5 },
        { campo: 'natureza', escolha: 'extrajudicial', probabilidade: 0.99 },
      ],
      0.85,
    )
    expect(r).toEqual({ erros: 1, detectados: 1, acertos: 2, alarmes: 1 })
  })

  it('recall dos riscos e manifesto válido', () => {
    expect(recallDosRiscos(['ocupado'], ['ocupado', 'onus_ativo'])).toBe(0.5)
    expect(manifesto.casos.length).toBeGreaterThan(0)
  })
})
