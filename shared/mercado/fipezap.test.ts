// Aluguel do FipeZAP (mercado.md §2) numa aba sintética no formato da série histórica: rótulos
// mesclados (vazios à direita), Venda e Locação, bloco comercial ao lado e "." para sem dado.
import { describe, expect, it } from 'vitest'
import { aluguelDaAba } from './fipezap'

const SUB = ['Total', '1D', '2D', '3D', '4D']

/** Monta a aba: [coluna vazia, Data, Venda (índice, preço), Locação (índice, preço), Comercial]. */
function aba(locacao: string = 'Locação', linhas: string[][] = []): string[][] {
  const vazio = (n: number) => Array<string>(n).fill('')
  return [
    ['', 'Cidade', 'Imóveis residenciais', ...vazio(9), 'Imóveis residenciais', ...vazio(9), 'Imóveis comerciais', ''],
    ['', '', 'Venda', ...vazio(9), locacao, ...vazio(9), 'Locação', ''],
    ['', '', 'Número-índice', ...vazio(4), 'Preço médio (R$/m²)', ...vazio(4), 'Número-índice', ...vazio(4), 'Preço médio (R$/m²)', ...vazio(4), 'Preço médio (R$/m²)', ''],
    ['', 'Data', ...SUB, ...SUB, ...SUB, ...SUB, 'Total', ''],
    ...linhas,
    ['', '', '', 'Fonte: sintética'],
  ]
}

const linha = (data: string, venda: string[], locacao: string[], comercial = '99') => [
  '',
  data,
  ...SUB.map(() => '100'),
  ...venda,
  ...SUB.map(() => '100'),
  ...locacao,
  comercial,
  '',
]

describe('aluguelDaAba', () => {
  it('pega o mês mais recente da locação residencial (total e por dormitórios)', () => {
    const linhas = aba('Locação', [
      linha('2026-09-01', ['9000', '9500', '8000', '9000', '12000'], ['60.1', '80', '55', '50', '52']),
      linha('2026-10-01', ['9100', '9600', '8100', '9100', '12100'], ['61.234', '81', '56', '51', '.']),
      // Mês com venda mas sem locação ainda: fica o anterior.
      linha('2026-11-01', ['9200', '9700', '8200', '9200', '12200'], ['.', '.', '.', '.', '.']),
    ])
    expect(aluguelDaAba('São Paulo', linhas)).toEqual([
      { municipio: 'SAO PAULO', uf: 'SP', dormitorios: 0, centavosM2: 6123, referencia: '2026-10' },
      { municipio: 'SAO PAULO', uf: 'SP', dormitorios: 1, centavosM2: 8100, referencia: '2026-10' },
      { municipio: 'SAO PAULO', uf: 'SP', dormitorios: 2, centavosM2: 5600, referencia: '2026-10' },
      { municipio: 'SAO PAULO', uf: 'SP', dormitorios: 3, centavosM2: 5100, referencia: '2026-10' },
    ])
  })

  it('aceita o rótulo "Preços de locação" e ignora o bloco comercial', () => {
    const linhas = aba('Preços de locação', [
      linha('2026-10-01', ['1', '1', '1', '1', '1'], ['40', '.', '.', '.', '.'], '77'),
    ])
    expect(aluguelDaAba('Belém', linhas)).toEqual([
      { municipio: 'BELEM', uf: 'PA', dormitorios: 0, centavosM2: 4000, referencia: '2026-10' },
    ])
  })

  it('cidade sem locação, aba que não é de cidade ou cidade fora da tabela → null', () => {
    const semLocacao = aba('Locação', [
      linha('2026-10-01', ['1', '1', '1', '1', '1'], ['', '', '', '', '']),
    ])
    expect(aluguelDaAba('Osasco', semLocacao)).toBeNull()
    expect(aluguelDaAba('Resumo', aba())).toBeNull()
    expect(aluguelDaAba('Cidade Inventada', aba())).toBeNull()
  })
})
