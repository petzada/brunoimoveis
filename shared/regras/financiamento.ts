// Amortização SAC (regra fixa, docs/premissas.md): amortização constante P/n e juros sobre o saldo.
// Funções puras em centavos (sem arredondar por parcela; quem chama arredonda o total).

/** Taxa mensal equivalente à taxa anual efetiva: (1 + a)^(1/12) − 1. */
export function taxaMensal(anual: number): number {
  return Math.pow(1 + anual, 1 / 12) - 1
}

/** Parcela k (1-based) de um financiamento SAC de `principal` em `n` meses à taxa mensal `i`. */
export function parcelaSac(principal: number, n: number, i: number, k: number): number {
  if (principal <= 0 || n <= 0 || k < 1 || k > n) return 0
  const amortizacao = principal / n
  return amortizacao + (principal - amortizacao * (k - 1)) * i
}

/** Só os juros da parcela k. */
export function jurosSac(principal: number, n: number, i: number, k: number): number {
  if (principal <= 0 || n <= 0 || k < 1 || k > n) return 0
  const amortizacao = principal / n
  return (principal - amortizacao * (k - 1)) * i
}

/** Soma das parcelas (juros + amortização) dos meses `de` a `ate`, inclusive. */
export function somaParcelasSac(
  principal: number,
  n: number,
  i: number,
  de: number,
  ate: number,
): number {
  let soma = 0
  for (let k = Math.max(1, de); k <= Math.min(ate, n); k++) soma += parcelaSac(principal, n, i, k)
  return soma
}

/** Soma só dos juros dos meses `de` a `ate`, inclusive. */
export function somaJurosSac(
  principal: number,
  n: number,
  i: number,
  de: number,
  ate: number,
): number {
  let soma = 0
  for (let k = Math.max(1, de); k <= Math.min(ate, n); k++) soma += jurosSac(principal, n, i, k)
  return soma
}

/**
 * Maior principal cuja primeira parcela SAC cabe em `tetoParcela` (regras.md §5): a 1ª parcela é
 * P/n + P·i, então P = teto / (1/n + i), arredondado para baixo.
 */
export function capacidadeSac(tetoParcela: number, n: number, i: number): number {
  if (tetoParcela <= 0 || n <= 0) return 0
  return Math.floor(tetoParcela / (1 / n + i))
}
