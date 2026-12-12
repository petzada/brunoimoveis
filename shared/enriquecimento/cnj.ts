// Número único de processo do CNJ (Resolução CNJ 65/2008): `NNNNNNN-DD.AAAA.J.TR.OOOO`.
// - `DD`: dígito verificador, ISO 7064 MOD 97-10 sobre `NNNNNNN AAAA J TR OOOO`;
// - `J.TR`: segmento do Judiciário e tribunal, que dizem qual índice do DataJud consultar
//   (`api_publica_{alias}`; mercado.md §3).
// Funções puras: a forma com máscara vem de `numeroCnjCanonico` (shared/contratos/mercado.ts).
import { digitosDoNumeroCnj, numeroCnjCanonico } from '../contratos/mercado'

/** UFs na ordem dos códigos `TR` da Justiça Estadual e da Eleitoral (01 = AC … 27 = TO). */
const UFS_POR_CODIGO = [
  'ac',
  'al',
  'ap',
  'am',
  'ba',
  'ce',
  'df',
  'es',
  'go',
  'ma',
  'mt',
  'ms',
  'mg',
  'pa',
  'pb',
  'pr',
  'pe',
  'pi',
  'rj',
  'rn',
  'rs',
  'ro',
  'rr',
  'sc',
  'se',
  'sp',
  'to',
] as const

/** Tribunais de Justiça Militar estaduais (J = 9) que existem: MG, RS e SP. */
const JUSTICA_MILITAR_ESTADUAL: Record<string, string> = { '13': 'tjmmg', '21': 'tjmrs', '26': 'tjmsp' }

function restoMod97(digitos: string): number {
  // Em pedaços, para não passar do inteiro seguro (o número tem até 22 dígitos).
  let resto = 0
  for (let i = 0; i < digitos.length; i += 7) {
    resto = Number(`${resto}${digitos.slice(i, i + 7)}`) % 97
  }
  return resto
}

/** Partes do número a partir dos 20 dígitos (sem conferir nada). */
function partes(digitos: string) {
  return {
    sequencial: digitos.slice(0, 7),
    digito: digitos.slice(7, 9),
    ano: digitos.slice(9, 13),
    segmento: digitos.slice(13, 14),
    tribunal: digitos.slice(14, 16),
    origem: digitos.slice(16, 20),
  }
}

/**
 * Os dois dígitos verificadores de um número CNJ, a partir das outras partes (sequencial de 7, ano
 * de 4, segmento de 1, tribunal de 2 e origem de 4 dígitos).
 */
export function digitoVerificadorCnj(p: {
  sequencial: string
  ano: string
  segmento: string
  tribunal: string
  origem: string
}): string {
  const base = `${p.sequencial}${p.ano}${p.segmento}${p.tribunal}${p.origem}00`
  return String(98 - restoMod97(base)).padStart(2, '0')
}

/** O texto é um número CNJ (com ou sem máscara) e o dígito verificador confere. */
export function numeroCnjValido(texto: string): boolean {
  const canonico = numeroCnjCanonico(texto)
  if (!canonico) return false
  const p = partes(digitosDoNumeroCnj(canonico))
  return digitoVerificadorCnj(p) === p.digito
}

/**
 * Alias do DataJud (`api_publica_{alias}`) pelo segmento `J.TR` do número; `null` quando o DataJud
 * não tem índice para esse órgão (STF, CNJ, conselhos) ou o código não existe. Não confere o dígito.
 */
export function tribunalDoNumeroCnj(texto: string): string | null {
  const canonico = numeroCnjCanonico(texto)
  if (!canonico) return null
  const { segmento, tribunal } = partes(digitosDoNumeroCnj(canonico))
  const codigo = Number(tribunal)
  switch (segmento) {
    case '3': // Superior Tribunal de Justiça
      return codigo === 0 ? 'stj' : null
    case '4': // Justiça Federal: TRF1 a TRF6 (90 = Conselho da Justiça Federal, sem índice)
      return codigo >= 1 && codigo <= 6 ? `trf${codigo}` : null
    case '5': // Justiça do Trabalho: TST (00) e TRT1 a TRT24 (90 = CSJT, sem índice)
      if (codigo === 0) return 'tst'
      return codigo >= 1 && codigo <= 24 ? `trt${codigo}` : null
    case '6': {
      // Justiça Eleitoral: TSE (00) e TREs pela ordem das UFs
      if (codigo === 0) return 'tse'
      const uf = UFS_POR_CODIGO[codigo - 1]
      return uf ? `tre-${uf}` : null
    }
    case '7': // Justiça Militar da União: STM (00) e as auditorias (01 a 12), todas no índice do STM
      return codigo >= 0 && codigo <= 12 ? 'stm' : null
    case '8': {
      // Justiça Estadual: TJs pela ordem das UFs (o do DF é `tjdft`)
      const uf = UFS_POR_CODIGO[codigo - 1]
      if (!uf) return null
      return uf === 'df' ? 'tjdft' : `tj${uf}`
    }
    case '9': // Justiça Militar Estadual
      return JUSTICA_MILITAR_ESTADUAL[tribunal] ?? null
    default: // 1 = STF e 2 = CNJ não estão no DataJud
      return null
  }
}
