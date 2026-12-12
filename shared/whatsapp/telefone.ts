// Filtro de celular brasileiro, sem consulta: DDD válido + nove dígitos começando em 9.
// Telefone fixo, número estrangeiro ou incompleto não passa.

/** DDDs em uso no Brasil (Anatel). */
export const DDDS_DO_BRASIL: ReadonlySet<string> = new Set([
  '11', '12', '13', '14', '15', '16', '17', '18', '19',
  '21', '22', '24', '27', '28',
  '31', '32', '33', '34', '35', '37', '38',
  '41', '42', '43', '44', '45', '46', '47', '48', '49',
  '51', '53', '54', '55',
  '61', '62', '63', '64', '65', '66', '67', '68', '69',
  '71', '73', '74', '75', '77', '79',
  '81', '82', '83', '84', '85', '86', '87', '88', '89',
  '91', '92', '93', '94', '95', '96', '97', '98', '99',
]) // prettier-ignore

/**
 * Normaliza um celular brasileiro para o formato gravado no banco e usado no envio: só dígitos,
 * com DDI (`55` + DDD + 9 dígitos, 13 no total). Aceita com ou sem `+55`, com pontuação, espaços
 * e o zero de discagem antes do DDD. Devolve `null` se não for celular brasileiro.
 */
export function normalizarCelular(entrada: string): string | null {
  let digitos = entrada.replace(/\D/g, '')
  if (digitos.length === 13 && digitos.startsWith('55')) digitos = digitos.slice(2)
  else if (digitos.length === 12 && digitos.startsWith('0')) digitos = digitos.slice(1)
  if (digitos.length !== 11) return null

  const ddd = digitos.slice(0, 2)
  if (!DDDS_DO_BRASIL.has(ddd) || digitos[2] !== '9') return null
  return `55${digitos}`
}

export function ehCelularBrasileiro(entrada: string): boolean {
  return normalizarCelular(entrada) !== null
}
