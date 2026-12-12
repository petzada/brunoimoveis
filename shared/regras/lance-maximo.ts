// C4 (regras.md §7): maior lance, em passos de R$ 100, em que a margem líquida (revender) ou o
// rendimento líquido (alugar) ainda atinge o alvo do perfil. Respeita o lance mínimo da praça.
import type { EntradaRegras } from '../contratos/regras'
import { num } from './entradas'
import { calcular, type Calculo } from './financeiro'

/** Passo da busca: R$ 100 em centavos. */
export const PASSO_LANCE = 10_000
const MAX_DOBRAS = 40

export const MOTIVO_MORAR =
  'O lance máximo é calculado para quem quer revender (margem) ou alugar (rendimento).'

export function buscarLanceMaximo(
  e: EntradaRegras,
  base: Calculo = calcular(e),
): { lanceCentavos: number | null; motivo?: string } {
  const objetivo = e.perfil.objetivo
  if (objetivo === 'morar') return { lanceCentavos: null, motivo: MOTIVO_MORAR }
  const revender = objetivo === 'revender'
  const minimo = base.lanceMinimo
  if (minimo <= 0) {
    return { lanceCentavos: null, motivo: 'Sem lance mínimo nem avaliação para calcular.' }
  }
  const alvo = revender ? e.perfil.margemAlvo : (e.perfil.yieldAlvo ?? num(e, 'yield_alvo_padrao'))
  const metrica = (lance: number): number | undefined => {
    const r = calcular(e, lance).resultado
    return revender ? r.margemLiquida : r.yieldLiquidoAnual
  }
  const atinge = (lance: number) => {
    const valor = metrica(lance)
    return valor !== undefined && valor >= alvo
  }

  if (metrica(minimo) === undefined) {
    return {
      lanceCentavos: null,
      motivo: revender
        ? 'Sem valor de mercado para calcular a margem.'
        : 'Sem aluguel de referência para calcular o rendimento.',
    }
  }
  if (!atinge(minimo)) {
    return {
      lanceCentavos: null,
      motivo: revender
        ? 'Nem o lance mínimo atinge sua margem.'
        : 'Nem o lance mínimo atinge seu rendimento-alvo.',
    }
  }

  // Limite de cima: dobra até deixar de atingir o alvo.
  let atingiu = minimo
  let falhou = Math.max(minimo * 2, minimo + PASSO_LANCE)
  for (let dobras = 0; atinge(falhou); dobras++) {
    if (dobras >= MAX_DOBRAS) return { lanceCentavos: falhou - (falhou % PASSO_LANCE) }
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
  return { lanceCentavos: Math.max(minimo, baixo * PASSO_LANCE) }
}
