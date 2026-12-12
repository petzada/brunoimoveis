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

/** Dia e mês em São Paulo, como "12/12". */
export function diaEmSaoPauloCurto(instante: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO_DE_EXIBICAO,
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(instante))
}

/** Data e hora em São Paulo, como "13/12/2026 às 14:30". */
export function dataHoraEmSaoPaulo(instante: string | Date): string {
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO_DE_EXIBICAO,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(instante))
  return `${dataEmSaoPaulo(instante)} às ${partes}`
}

/** Endereço de `Nome <endereco@dominio>` (ou o texto inteiro, se não houver `<>`). */
export function enderecoDoRemetente(remetente: string): string {
  return (remetente.match(/<([^<>]+)>/)?.[1] ?? remetente).trim()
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
