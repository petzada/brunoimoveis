// Formatação do painel interno: dólar como a API cobra (US$ 6,40) e "há 19 h". Puro.
const usd2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const inteiros = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const decimal1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/** `US$ 6,40`. */
export function usd(valor: number): string {
  return `US$ ${usd2.format(valor)}`
}

/** `1.238`. */
export function numero(valor: number): string {
  return inteiros.format(valor)
}

/** `3,1%` a partir de 0.031 (uma casa). */
export function porcento1(fracao: number): string {
  return `${decimal1.format(fracao * 100)}%`
}

/** `há 12 min`, `há 19 h`, `há 3 dias` (o `agora` vem do servidor, para não mudar na hidratação). */
export function haQuanto(iso: string | null, agora: Date): string {
  if (!iso) return '—'
  const ms = agora.getTime() - new Date(iso).getTime()
  if (!Number.isFinite(ms)) return '—'
  const min = Math.max(0, Math.round(ms / 60_000))
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const horas = Math.round(min / 60)
  if (horas < 48) return `há ${horas} h`
  return `há ${Math.round(horas / 24)} dias`
}
