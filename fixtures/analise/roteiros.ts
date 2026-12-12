// Roteiros do simulador de IA para a análise (testes e evals sem IA real). Cada etapa casa por um
// texto que só o pedido dela tem (instrução final ou prompt de sistema).
import type { BlocoDoRoteiro, RoteiroAnthropic } from '../../simulador/src/anthropic'
import type { RoteiroOpenRouter } from '../../simulador/src/openrouter'
import { CAMPOS_CATEGORICOS } from '../../shared/contratos/analise'
import {
  blocosDaResposta,
  EXTRACAO_ESPERADA,
  RISCOS_ESPERADOS,
  type LinhaEsperada,
} from './documentos'

/** Textos que identificam cada pedido (vêm de shared/analise). */
export const MARCAS = {
  extracao: 'Extraia as chaves',
  reextracao: 'Confira de novo',
  riscos: 'Campos já extraídos',
  reforcoDoResumo: 'O resumo anterior foi rejeitado',
} as const

export interface RoteirosDaAnalise {
  extracao?: LinhaEsperada[]
  reextracao?: LinhaEsperada[]
  riscos?: LinhaEsperada[]
  reforcoDoResumo?: LinhaEsperada[]
  /** Escolhas do Jev por campo (padrão: o valor esperado, probabilidade 0,97). */
  jev?: Partial<Record<string, { escolha: string; probabilidade?: number }>>
}

const roteiro = (contem: string, linhas: LinhaEsperada[]): RoteiroAnthropic => ({
  quando: { contem },
  resposta: { blocos: blocosDaResposta(linhas) },
})

/** Valor esperado de um campo categórico na extração esperada. */
export function valorEsperado(chave: string, linhas = EXTRACAO_ESPERADA): string | undefined {
  const linha = linhas.find((l) => l.linha.startsWith(`${chave}:`))
  return linha?.linha.slice(chave.length + 1).trim()
}

export function roteirosDaAnalise(opcoes: RoteirosDaAnalise = {}): {
  anthropic: RoteiroAnthropic[]
  openrouter: RoteiroOpenRouter[]
} {
  const anthropic: RoteiroAnthropic[] = []
  if (opcoes.reforcoDoResumo) anthropic.push(roteiro(MARCAS.reforcoDoResumo, opcoes.reforcoDoResumo))
  anthropic.push(roteiro(MARCAS.reextracao, opcoes.reextracao ?? EXTRACAO_ESPERADA))
  anthropic.push(roteiro(MARCAS.riscos, opcoes.riscos ?? RISCOS_ESPERADOS))
  anthropic.push(roteiro(MARCAS.extracao, opcoes.extracao ?? EXTRACAO_ESPERADA))

  const openrouter: RoteiroOpenRouter[] = CAMPOS_CATEGORICOS.map((campo) => {
    const escolhido = opcoes.jev?.[campo]
    return {
      quando: { contem: `"campo":"${campo}"` },
      escolha: escolhido?.escolha ?? valorEsperado(campo) ?? 'nao_informado',
      probabilidade: escolhido?.probabilidade ?? 0.97,
    }
  })
  return { anthropic, openrouter }
}

/** Blocos avulsos (para montar respostas de teste à mão). */
export type { BlocoDoRoteiro }
