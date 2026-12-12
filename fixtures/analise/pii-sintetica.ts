// CPF sintético para os testes (D38): o número é montado em tempo de execução a partir de 9 dígitos
// inventados, com os dígitos verificadores calculados. Nenhum CPF formatado fica escrito no
// repositório (o CI recusa), e nenhum é de pessoa real de propósito.

function digito(base: number[]): number {
  const peso = base.length + 1
  const soma = base.reduce((total, d, i) => total + d * (peso - i), 0)
  const resto = (soma * 10) % 11
  return resto === 10 ? 0 : resto
}

/** CPF válido (dígito verificador certo) a partir de 9 dígitos. `formatado`: com pontos e hífen. */
export function cpfSintetico(nove: string, formatado = true): string {
  const base = nove.replace(/\D/g, '').split('').map(Number)
  if (base.length !== 9) throw new Error('cpfSintetico: informe 9 dígitos')
  const d1 = digito(base)
  const d2 = digito([...base, d1])
  const digitos = [...base, d1, d2].join('')
  if (!formatado) return digitos
  const separador = '.'
  return [digitos.slice(0, 3), digitos.slice(3, 6), digitos.slice(6, 9)].join(separador) + `-${digitos.slice(9)}`
}

/** Troca `{{CPF_A}}`, `{{CPF_B}}`… nos textos por CPFs sintéticos válidos (sempre os mesmos). */
export function comCpfsSinteticos(texto: string): string {
  const bases: Record<string, string> = { A: '529982247', B: '123456789', C: '987654321' }
  return texto.replace(/\{\{CPF_([A-C])\}\}/g, (_, letra: string) => cpfSintetico(bases[letra]!))
}
