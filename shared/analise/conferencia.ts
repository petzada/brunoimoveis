// Conferência em código do valor dentro do trecho citado (analise.md §4.4, AGENTS.md regra 6). Para
// números, datas e R$, o valor normalizado precisa aparecer no `trecho` normalizado (NFKC, espaços
// colapsados, hifenização de fim de linha desfeita). Tolerância de até 10% de erros
// (`approx-string-match`) para a quebra de texto do PDF.
import search from 'approx-string-match'
import {
  formasDaArea,
  formasDaData,
  formasDaFracao,
  formasDoDinheiro,
} from './normalizacao'

/** Tipo de conferência de cada campo numérico ou de data. */
export type TipoConferido = 'dinheiro' | 'data' | 'fracao' | 'area'

/** NFKC, hifenização de fim de linha desfeita, espaços colapsados, minúsculo. */
export function normalizarTrecho(texto: string): string {
  return texto
    .normalize('NFKC')
    .replace(/(\p{L})-\s*\n\s*(\p{L})/gu, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Tira espaços (o PDF às vezes parte "150. 000,00"). */
const semEspacos = (texto: string) => texto.replace(/\s+/g, '')

function aparece(trecho: string, forma: string): boolean {
  const alvo = semEspacos(normalizarTrecho(forma))
  if (!alvo) return false
  const onde = semEspacos(trecho)
  if (onde.includes(alvo)) return true
  const maximoDeErros = Math.floor(alvo.length * 0.1)
  if (maximoDeErros === 0) return false
  // A tolerância é para a quebra do texto (pontuação, letra partida), nunca para um dígito trocado:
  // "160.000,00" não confirma "150.000,00". Os dígitos do trecho achado têm de ser os mesmos.
  const digitos = alvo.replace(/\D/g, '')
  return search(onde, alvo, maximoDeErros).some(
    (achado) => onde.slice(achado.start, achado.end).replace(/\D/g, '') === digitos,
  )
}

/** Formas textuais de um valor já normalizado. */
export function formasDoValor(tipo: TipoConferido, valor: number | string): string[] {
  switch (tipo) {
    case 'dinheiro':
      return formasDoDinheiro(Number(valor))
    case 'data':
      return formasDaData(String(valor))
    case 'fracao':
      return formasDaFracao(Number(valor))
    case 'area':
      return formasDaArea(Number(valor))
  }
}

/**
 * O valor está no trecho? Confere a forma como o modelo escreveu (`bruto`) e as formas canônicas do
 * valor normalizado. Qualquer uma basta.
 */
export function valorNoTrecho(
  tipo: TipoConferido,
  valor: number | string,
  trecho: string,
  bruto?: string,
): boolean {
  const normalizado = normalizarTrecho(trecho)
  const formas = formasDoValor(tipo, valor)
  if (bruto) {
    // A forma que o modelo copiou, sem o "R$" e sem a hora (a data basta para achar o trecho).
    const copiada = bruto.replace(/r\$\s*/i, '').replace(/\s*(?:às|as|,)?\s*\d{1,2}\s*h.*$/i, '')
    if (/\d/.test(copiada)) formas.unshift(copiada)
  }
  return formas.some((forma) => aparece(normalizado, forma))
}
