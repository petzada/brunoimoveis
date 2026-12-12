// Conversão dos valores que o modelo escreve "como aparecem no documento" (analise.md §4.2):
// R$ → centavos; datas → ISO; percentuais → fração; enums → sem acento, minúsculos; áreas → número.
// Funções puras: devolvem `null` quando o texto não é um valor reconhecível.

/** Sem acento, minúsculo, espaços e hífens viram `_`. */
export function normalizarEnum(texto: string): string {
  return semAcento(texto)
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
}

export function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '')
}

/** O modelo disse que o documento não trata do assunto? */
export function ehNaoInformado(texto: string): boolean {
  const valor = normalizarEnum(texto)
  return (
    valor === 'nao_informado' || valor === 'naoinformado' || valor === '' || valor === 'nao_consta'
  )
}

/** Número no formato brasileiro (`1.234.567,89`, `150.000`, `45,5`) ou com ponto decimal (`45.5`). */
export function numeroBrasileiro(texto: string): number | null {
  const casado = texto.replace(/\s/g, '').match(/\d(?:[\d.,]*\d)?/)
  if (!casado) return null
  let numero = casado[0]
  if (numero.includes(',')) numero = numero.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(numero)) numero = numero.replace(/\./g, '')
  const valor = Number(numero)
  return Number.isFinite(valor) ? valor : null
}

/** "R$ 150.000,00" → 15000000. Aceita "150 mil" e "1,2 milhão". */
export function centavos(texto: string): number | null {
  const base = numeroBrasileiro(texto)
  if (base === null) return null
  const minusculo = semAcento(texto).toLowerCase()
  const fator = /\bmilh(ao|oes)\b/.test(minusculo) ? 1_000_000 : /\bmil\b/.test(minusculo) ? 1_000 : 1
  return Math.round(base * fator * 100)
}

/** "5%", "5,00 %", "cinco por cento (5%)" → 0.05. Sem `%`: número > 1 é percentual, ≤ 1 é fração. */
export function fracao(texto: string): number | null {
  const percentual = texto.match(/(\d+(?:[.,]\d+)?)\s*%/)
  if (percentual) {
    const valor = numeroBrasileiro(percentual[1]!)
    return valor === null ? null : arredondar(valor / 100, 6)
  }
  const valor = numeroBrasileiro(texto)
  if (valor === null) return null
  return arredondar(valor > 1 ? valor / 100 : valor, 6)
}

/** "45,50 m²" → 45.5. */
export function area(texto: string): number | null {
  const valor = numeroBrasileiro(texto)
  return valor === null || valor <= 0 ? null : arredondar(valor, 4)
}

const MESES: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
}

/** Data (e hora, se houver) de São Paulo como ISO com `-03:00`; só a data quando não há hora. */
export interface DataLida {
  dia: number
  mes: number
  ano: number
  hora?: number
  minuto?: number
}

export function lerData(texto: string): DataLida | null {
  const limpo = semAcento(texto).toLowerCase()
  let data: DataLida | null = null
  const numerica = limpo.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/)
  const iso = limpo.match(/\b(\d{4})-(\d{2})-(\d{2})/)
  const porExtenso = limpo.match(
    /\b(\d{1,2})(?:º|o)?\s+de\s+([a-z]+)\s+de\s+(\d{4})\b/,
  )
  if (iso) data = { ano: Number(iso[1]), mes: Number(iso[2]), dia: Number(iso[3]) }
  else if (numerica) {
    const ano = Number(numerica[3])
    data = { dia: Number(numerica[1]), mes: Number(numerica[2]), ano: ano < 100 ? 2000 + ano : ano }
  } else if (porExtenso && MESES[porExtenso[2]!]) {
    data = { dia: Number(porExtenso[1]), mes: MESES[porExtenso[2]!]!, ano: Number(porExtenso[3]) }
  }
  if (!data || data.mes < 1 || data.mes > 12 || data.dia < 1 || data.dia > 31) return null
  const hora =
    limpo.match(/\b(\d{1,2})\s*h\s*(\d{2})?\b/) ?? limpo.match(/\b(\d{1,2}):(\d{2})\b/)
  if (hora) {
    const h = Number(hora[1])
    const m = Number(hora[2] ?? 0)
    if (h < 24 && m < 60) {
      data.hora = h
      data.minuto = m
    }
  }
  return data
}

const doisDigitos = (n: number) => String(n).padStart(2, '0')

export function dataIso(texto: string): string | null {
  const data = lerData(texto)
  if (!data) return null
  const dia = `${data.ano}-${doisDigitos(data.mes)}-${doisDigitos(data.dia)}`
  if (data.hora === undefined) return dia
  return `${dia}T${doisDigitos(data.hora)}:${doisDigitos(data.minuto ?? 0)}:00-03:00`
}

/** "sim"/"não" → boolean. */
export function booleano(texto: string): boolean | null {
  const valor = normalizarEnum(texto)
  if (['sim', 's', 'true', 'verdadeiro', 'baixado', 'cancelado'].includes(valor)) return true
  if (['nao', 'n', 'false', 'falso', 'ativo', 'vigente'].includes(valor)) return false
  return null
}

function arredondar(valor: number, casas: number): number {
  const fator = 10 ** casas
  return Math.round(valor * fator) / fator
}

// Formas de escrever um valor (para conferir no trecho, analise.md §4.4) ----------------------------

/** 15000000 → ["150.000,00", "150000,00", "150.000"]. */
export function formasDoDinheiro(valorCentavos: number): string[] {
  const reais = Math.floor(valorCentavos / 100)
  const resto = doisDigitos(valorCentavos % 100)
  const comMilhar = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const formas = [`${comMilhar},${resto}`, `${reais},${resto}`]
  if (resto === '00') formas.push(comMilhar)
  return [...new Set(formas)]
}

export function formasDaData(iso: string): string[] {
  const [ano, mes, dia] = iso.slice(0, 10).split('-').map(Number) as [number, number, number]
  const nomeDoMes = Object.keys(MESES).find((nome) => MESES[nome] === mes)!
  return [
    `${doisDigitos(dia)}/${doisDigitos(mes)}/${ano}`,
    `${dia}/${mes}/${ano}`,
    `${doisDigitos(dia)}/${doisDigitos(mes)}/${String(ano).slice(2)}`,
    `${dia} de ${nomeDoMes} de ${ano}`,
    `${doisDigitos(dia)} de ${nomeDoMes} de ${ano}`,
    `${doisDigitos(dia)}.${doisDigitos(mes)}.${ano}`,
  ]
}

export function formasDaFracao(valor: number): string[] {
  const percentual = arredondar(valor * 100, 4)
  const virgula = String(percentual).replace('.', ',')
  return [`${virgula}%`, `${virgula} %`, `${percentual.toFixed(2).replace('.', ',')}%`, virgula]
}

export function formasDaArea(valor: number): string[] {
  const virgula = String(valor).replace('.', ',')
  return [...new Set([virgula, valor.toFixed(2).replace('.', ','), String(valor)])]
}
