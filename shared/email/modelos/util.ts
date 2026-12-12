// Pequenas peças dos modelos de e-mail.
import { FUSO_DE_EXIBICAO } from '../../contratos/tempo'

/** Data em São Paulo, como "12/12/2026". */
export function dataEmSaoPaulo(instante: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO_DE_EXIBICAO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(instante))
}

export function semBarraNoFim(url: string): string {
  return url.replace(/\/+$/, '')
}

/** "maria@email.com" → "m•••@email.com" (a página pública não mostra o e-mail inteiro). */
export function emailMascarado(email: string): string {
  const [nome, dominio] = email.split('@')
  if (!nome || !dominio) return '•••'
  return `${nome[0]}•••@${dominio}`
}
