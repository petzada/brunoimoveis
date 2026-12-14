// C4 (regras.md §7): maior lance, em passos de R$ 100, em que a margem líquida (revender) ou o
// rendimento líquido (alugar) ainda atinge o alvo do perfil. Para morar (decisão do fundador,
// 14/12/2026): o maior lance com o qual o custo total não passa do valor de mercado de um imóvel
// igual. Respeita o lance mínimo da praça.
import type { EntradaRegras } from '../contratos/regras'
import { num } from './entradas'
import { calcular, type Calculo } from './financeiro'

/** Passo da busca: R$ 100 em centavos. */
export const PASSO_LANCE = 10_000
const MAX_DOBRAS = 20

export const MOTIVO_MORAR_SEM_MERCADO = 'Sem valor de mercado para comparar o custo total.'

/**
 * Aviso que acompanha o lance máximo quando o valor de mercado veio da avaliação do banco (sem vendas
 * no distrito para comparar e sem ajuste do usuário): a avaliação costuma ser otimista, e o lance
 * máximo, que se mede contra ela, também.
 */
export const AVISO_LANCE_PELA_AVALIACAO =
  'Calculado sobre a avaliação do banco, que costuma ser otimista: o lance máximo real pode ser menor.'

export interface LanceMaximo {
  lanceCentavos: number | null
  /** Por que não há lance máximo (quando `lanceCentavos` é `null`). */
  motivo?: string
  /** Ressalva sobre o lance encontrado (hoje: mercado pela avaliação do banco). */
  aviso?: string
}

export function buscarLanceMaximo(e: EntradaRegras, base: Calculo = calcular(e)): LanceMaximo {
  const objetivo = e.perfil.objetivo
  const encontrado = (lanceCentavos: number): LanceMaximo =>
    base.resultado.valorMercadoOrigem === 'avaliacao' && objetivo !== 'alugar'
      ? { lanceCentavos, aviso: AVISO_LANCE_PELA_AVALIACAO }
      : { lanceCentavos }
  const revender = objetivo === 'revender'
  const morar = objetivo === 'morar'
  const minimo = base.lanceMinimo
  if (minimo <= 0) {
    return { lanceCentavos: null, motivo: 'Sem lance mínimo nem avaliação para calcular.' }
  }
  const alvo = morar
    ? 0
    : revender
      ? e.perfil.margemAlvo
      : (e.perfil.yieldAlvo ?? num(e, 'yield_alvo_padrao'))
  const metrica = (lance: number): number | undefined => {
    const r = calcular(e, lance).resultado
    if (morar) return r.economiaCentavos
    return revender ? r.margemLiquida : r.yieldLiquidoAnual
  }
  const atinge = (lance: number) => {
    const valor = metrica(lance)
    return valor !== undefined && valor >= alvo
  }

  if (metrica(minimo) === undefined) {
    return {
      lanceCentavos: null,
      motivo: morar
        ? MOTIVO_MORAR_SEM_MERCADO
        : revender
          ? 'Sem valor de mercado para calcular a margem.'
          : 'Sem aluguel de referência para calcular o rendimento.',
    }
  }
  if (!atinge(minimo)) {
    return {
      lanceCentavos: null,
      motivo: morar
        ? 'Já no lance mínimo o custo total passa do valor de mercado.'
        : revender
          ? 'Nem o lance mínimo atinge sua margem.'
          : 'Nem o lance mínimo atinge seu rendimento-alvo.',
    }
  }

  // Limite de cima: dobra até deixar de atingir o alvo.
  let atingiu = minimo
  let falhou = Math.max(minimo * 2, minimo + PASSO_LANCE)
  for (let dobras = 0; atinge(falhou); dobras++) {
    if (dobras >= MAX_DOBRAS) return encontrado(falhou - (falhou % PASSO_LANCE))
    atingiu = falhou
    falhou *= 2
  }

  // Busca binária nos múltiplos de R$ 100 entre `atingiu` e `falhou`.
  let baixo = Math.floor(atingiu / PASSO_LANCE) // atinge (monotonia)
  let alto = Math.ceil(falhou / PASSO_LANCE) // não atinge
  while (alto - baixo > 1) {
    const meio = Math.floor((baixo + alto) / 2)
    if (atinge(meio * PASSO_LANCE)) baixo = meio
    else alto = meio
  }
  return encontrado(Math.max(minimo, baixo * PASSO_LANCE))
}
