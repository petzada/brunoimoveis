// Formatação curta para rótulos, motivos e avisos (regras.md §8.4). Sem Intl de propósito: a saída
// precisa ser igual no Worker, no Node e no navegador, para os testes e para o cache do feed.

function milhares(inteiro: number): string {
  return String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function decimal(valor: number, casas: number): string {
  const fixo = valor.toFixed(casas)
  const [inteira, fracao] = fixo.split('.')
  const sinal = inteira.startsWith('-') ? '-' : ''
  const corpo = milhares(Math.abs(Number(inteira)))
  const resto = fracao && Number(fracao) !== 0 ? `,${fracao.replace(/0+$/, '')}` : ''
  return `${sinal}${corpo}${resto}`
}

/** Valor curto: "R$ 850", "R$ 42 mil", "R$ 1,2 mi". */
export function reaisCurto(centavos: number): string {
  const reais = Math.abs(centavos) / 100
  const sinal = centavos < 0 ? '-' : ''
  const mil = Math.round(reais / 1_000)
  if (mil >= 1_000) return `${sinal}R$ ${decimal(reais / 1_000_000, 1)} mi`
  if (reais >= 1_000) return `${sinal}R$ ${milhares(mil)} mil`
  return `${sinal}R$ ${milhares(Math.round(reais))}`
}

/** Valor inteiro em reais: "R$ 198.000". */
export function reais(centavos: number): string {
  const sinal = centavos < 0 ? '-' : ''
  return `${sinal}R$ ${milhares(Math.round(Math.abs(centavos) / 100))}`
}

/** Fração como percentual com até 1 casa: 0.05 → "5%", 0.015 → "1,5%", 0.061 → "6,1%". */
export function porcento(fracao: number): string {
  return `${decimal(Math.round(fracao * 1000) / 10, 1)}%`
}

/** Área: 80 → "80 m²", 35.06 → "35,06 m²". */
export function metros(m2: number): string {
  return `${decimal(m2, 2)} m²`
}
