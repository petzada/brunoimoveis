// Planos (PRD §5.2, D15). Fonte única dos limites e preços; a cobrança (Woovi + AbacatePay) entra no
// M1 com a cópia do Garimpo. No M0, com `beta_fechado`, todo mundo usa o Investidor
// (`planoEfetivo` em `shared/cotas`).

export const PLANOS = ['gratis', 'iniciante', 'investidor'] as const
export type Plano = (typeof PLANOS)[number]

export interface LimitesDoPlano {
  perfis: number
  /** `null` = todas as cidades cobertas. */
  cidades: number | null
  /** Imóveis por semana no feed; `null` = completo. */
  feedPorSemana: number | null
  fichaCompleta: boolean
  /** Análises de edital enviado (F8) por mês. No grátis, 1 no total (a da isca). */
  uploadsPorMes: number
  /** Perguntas no chat (F14) por mês. No grátis, 3 no total. */
  perguntasPorMes: number
  /** `null` = ilimitados. */
  favoritos: number | null
  /** Imóveis lado a lado na comparação; 0 = sem comparação. */
  comparacao: number
  alertas: 'semanal' | 'diario' | 'imediato'
  whatsapp: boolean
}

export const LIMITES: Record<Plano, LimitesDoPlano> = {
  gratis: {
    perfis: 1,
    cidades: 1,
    feedPorSemana: 5,
    fichaCompleta: false,
    uploadsPorMes: 1,
    perguntasPorMes: 3,
    favoritos: 5,
    comparacao: 0,
    alertas: 'semanal',
    whatsapp: false,
  },
  iniciante: {
    perfis: 1,
    cidades: 1,
    feedPorSemana: null,
    fichaCompleta: true,
    uploadsPorMes: 10,
    perguntasPorMes: 50,
    favoritos: null,
    comparacao: 0,
    alertas: 'diario',
    whatsapp: true,
  },
  investidor: {
    perfis: 3,
    cidades: null,
    feedPorSemana: null,
    fichaCompleta: true,
    uploadsPorMes: 50,
    perguntasPorMes: 300,
    favoritos: null,
    comparacao: 4,
    alertas: 'imediato',
    whatsapp: true,
  },
}

/** Preços em centavos. Anual: paga 8, leva 12. */
export const PRECOS: Record<Exclude<Plano, 'gratis'>, { mensal: number; anual: number }> = {
  iniciante: { mensal: 4790, anual: 4790 * 8 },
  investidor: { mensal: 9700, anual: 9700 * 8 },
}

export function ehPlano(valor: unknown): valor is Plano {
  return typeof valor === 'string' && (PLANOS as readonly string[]).includes(valor)
}
