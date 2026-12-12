// Conversões de texto das fontes para os formatos do contrato (coleta.md §2.1; contratos.md,
// convenções): dinheiro em centavos inteiros, percentuais como fração, IDs da Caixa com 13 dígitos.

/** Tamanho do ID de imóvel da Caixa (o CSV traz alguns com 8 dígitos, sem os zeros à esquerda). */
export const DIGITOS_ID_CAIXA = 13

/** ID da Caixa completado com zeros até 13 dígitos. `null` se não for um número. */
export function idCaixa13(bruto: string): string | null {
  const digitos = bruto.trim()
  if (!/^\d{1,13}$/.test(digitos)) return null
  return digitos.padStart(DIGITOS_ID_CAIXA, '0')
}

/**
 * Decimal brasileiro em centavos: `"319.294,46"` → `31929446`. Aceita `R$` e espaços. `null` se o
 * texto não for um valor (vazio, traço, letras).
 */
export function centavosDeDecimalBr(bruto: string): number | null {
  const limpo = bruto.replace(/R\$/i, '').replace(/\s/g, '')
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(limpo)) return null
  const [inteiro, fracao = ''] = limpo.replace(/\./g, '').split(',')
  return Number(inteiro) * 100 + Number(fracao.padEnd(2, '0'))
}

/**
 * Desconto da Caixa, que vem em pontos percentuais com **ponto** decimal: `"36.27"` → `0.3627`.
 * `null` fora de 0–100.
 */
export function fracaoDePercentual(bruto: string): number | null {
  const limpo = bruto.replace('%', '').trim()
  if (!/^\d+(\.\d+)?$/.test(limpo)) return null
  const valor = Number(limpo)
  if (valor > 100) return null
  // Arredonda para evitar 0.36270000000000002 na divisão.
  return Math.round(valor * 100) / 10_000
}

/** Número com ponto ou vírgula decimal (`"44.82"`, `"44,82"`); zero ou inválido vira `null`. */
export function numeroPositivo(bruto: string | undefined): number | null {
  if (!bruto) return null
  const valor = Number(bruto.replace(',', '.'))
  return Number.isFinite(valor) && valor > 0 ? valor : null
}

/** `"Sim"` → `true`, `"Não"` → `false`; outro texto → `undefined`. */
export function simOuNao(bruto: string): boolean | undefined {
  const texto = semAcento(bruto).trim().toLowerCase()
  if (texto === 'sim') return true
  if (texto === 'nao') return false
  return undefined
}

/** Data `dd/mm/aaaa` → `aaaa-mm-dd`; `null` se não casar. */
export function dataBr(bruto: string): string | null {
  const casou = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(bruto.trim())
  if (!casou) return null
  const [, dia, mes, ano] = casou
  return `${ano}-${mes}-${dia}`
}

/** Tira acentos e cedilha (NFD sem as marcas combinantes). */
export function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '')
}
