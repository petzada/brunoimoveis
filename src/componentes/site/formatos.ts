// Formatos do site público (DESIGN.md: R$ 1.234,56; no destaque, abreviado: R$ 312 mil; datas 11/12/2026).

const inteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const umaCasa = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/** Valor por extenso no campo: 50000 → "R$ 50.000". */
export function reais(valor: number): string {
  return `R$ ${inteiro.format(valor)}`
}

/** Valor abreviado para frases: 50000 → "R$ 50 mil"; 1500000 → "R$ 1,5 milhão". */
export function reaisAbreviado(valor: number): string {
  if (valor >= 1_000_000) {
    const milhoes = valor / 1_000_000
    return `R$ ${umaCasa.format(milhoes)} ${milhoes < 2 ? 'milhão' : 'milhões'}`
  }
  if (valor >= 1_000) return `R$ ${umaCasa.format(valor / 1_000)} mil`
  return reais(valor)
}

/** Lê o que a pessoa digitou no campo de dinheiro ("R$ 50.000", "50000", "50.000,90") em reais inteiros. */
export function lerReais(texto: string): number | null {
  const semCentavos = texto.split(',')[0] ?? ''
  const digitos = semCentavos.replace(/\D/g, '')
  if (!digitos) return null
  const valor = Number(digitos)
  return Number.isSafeInteger(valor) ? valor : null
}

/** Data em português do Brasil, no fuso de São Paulo: "12/12/2026". */
export function dataCurta(iso: string): string | null {
  const data = new Date(iso)
  if (Number.isNaN(data.getTime())) return null
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Sao_Paulo',
  }).format(data)
}

/** Tempo desde a última coleta, para a faixa de números: "2 h", "35 min", "3 dias". */
export function tempoDesde(iso: string, agora: Date = new Date()): string | null {
  const momento = Date.parse(iso)
  if (Number.isNaN(momento)) return null
  const minutos = Math.max(0, Math.floor((agora.getTime() - momento) / 60_000))
  if (minutos < 60) return `${Math.max(1, minutos)} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 48) return `${horas} h`
  return `${Math.floor(horas / 24)} dias`
}

/** Contagem com separador de milhar: 1238 → "1.238". */
export function contagem(valor: number): string {
  return inteiro.format(valor)
}

/** Data sem hora (`AAAA-MM-DD`, versão de um texto) como "14/12/2026", sem passar por fuso. */
export function dataDoDia(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split('-')
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : iso
}
