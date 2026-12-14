// Preço do m² pelo ITBI (mercado.md §1) com transações sintéticas: leitura das colunas, filtros,
// atípicos, janela de 12 meses, mediana por distrito, junção com a subprefeitura e fator de área.
import { describe, expect, it } from 'vitest'
import { MUNICIPIO_INTEIRO } from '../contratos/mercado'
import {
  aparar,
  calcularPrecosM2,
  classificar,
  indicesDasColunas,
  janelaDe12Meses,
  mediana,
  naturezaDoItbi,
  numeroDaCelula,
  percentil,
  setorQuadraDoSql,
  tipoDoUso,
  transacaoDaLinha,
  type TransacaoClassificada,
  type TransacaoItbi,
} from './itbi'

/** Cabeçalho como o das planilhas (com as variações de grafia entre os anos). */
const CABECALHO = [
  'N° do Cadastro (SQL)',
  'Nome do Logradouro',
  'Número',
  'Complemento',
  'Bairro',
  'Referência',
  'CEP',
  'Natureza de Transação',
  'Valor de Transação (declarado pelo contribuinte)',
  'Data de Transação',
  'Valor Venal de Referência',
  'Proporção Transmitida (%)',
  'Valor Venal de Referência (proporcional)',
  'Base de Cálculo adotada',
  'Tipo de Financiamento',
  'Valor Financiado',
  'Cartório de Registro',
  'Matrícula do Imóvel',
  'Situação do SQL',
  'Área do Terreno (m2)',
  'Testada (m)',
  'Fração Ideal',
  'Área Construída (m2)',
  'Uso (IPTU)',
  'Descrição do uso (IPTU)',
  'Padrão (IPTU)',
  'Descrição do pardão (IPTU)',
  'ACC (IPTU)',
]

const transacao = (dados: Partial<TransacaoItbi> = {}): TransacaoItbi => ({
  sql: '04412300017',
  natureza: '1.Compra e venda',
  valorDeclarado: 500_000,
  data: '2026-05-10',
  valorVenalProporcional: 400_000,
  proporcao: 100,
  uso: 'APARTAMENTO EM CONDOMÍNIO (EXIGE FRAÇÃO IDEAL)',
  areaConstruida: 50,
  ...dados,
})

describe('leitura da planilha', () => {
  it('acha as colunas pelo nome e lê uma linha (SQL sem o zero da frente, data ISO)', () => {
    const indices = indicesDasColunas(CABECALHO)!
    expect(indices).not.toBeNull()
    const linha = Array<string>(CABECALHO.length).fill('')
    linha[0] = '7104500083'
    linha[7] = '1.Compra e venda'
    linha[8] = '612345.67'
    linha[9] = '2026-01-21'
    linha[11] = '100'
    linha[12] = '455000'
    linha[22] = '98'
    linha[24] = 'RESIDÊNCIA'
    expect(transacaoDaLinha(linha, indices)).toEqual({
      sql: '07104500083',
      natureza: '1.Compra e venda',
      valorDeclarado: 612345.67,
      data: '2026-01-21',
      valorVenalProporcional: 455000,
      proporcao: 100,
      uso: 'RESIDÊNCIA',
      areaConstruida: 98,
    })
    expect(transacaoDaLinha(['', ...linha.slice(1)], indices)).toBeNull()
  })

  it('aba sem as colunas (LEGENDA, EXPLICAÇÕES) → null', () => {
    expect(indicesDasColunas(['Campo', 'Descrição'])).toBeNull()
  })

  it('números com ponto ou com vírgula decimal', () => {
    expect(numeroDaCelula('1234.5')).toBe(1234.5)
    expect(numeroDaCelula('1.234,50')).toBe(1234.5)
    expect(numeroDaCelula('')).toBeNaN()
  })

  it('setor e quadra do SQL', () => {
    expect(setorQuadraDoSql('13579200101')).toBe('135792')
    expect(setorQuadraDoSql('7104500083')).toBe('071045')
    expect(setorQuadraDoSql('12')).toBeNull()
  })
})

describe('classificação (mercado.md §1.3 e §1.4)', () => {
  it('naturezas e usos', () => {
    expect(naturezaDoItbi('1.Compra e venda')).toBe('mercado')
    expect(naturezaDoItbi('4.Arrematação (em leilão ou hasta pública)')).toBe('arrematacao')
    expect(naturezaDoItbi('17.Resolução da alienação fiduciária')).toBe('arrematacao')
    expect(naturezaDoItbi('20.Realização ou integralização de capital ')).toBeNull()
    expect(naturezaDoItbi('11.Doação')).toBeNull()
    expect(tipoDoUso('APARTAMENTO EM CONDOMÍNIO (EXIGE FRAÇÃO IDEAL)')).toBe('apartamento')
    expect(tipoDoUso('RESIDÊNCIA')).toBe('casa')
    expect(
      tipoDoUso('RESIDÊNCIA COLETIVA, EXCLUSIVE CORTIÇO (MAIS DE UMA RESIDÊNCIA NO LOTE)'),
    ).toBeNull()
    expect(tipoDoUso('PRÉDIO DE ESCRITÓRIO')).toBeNull()
  })

  it('aceita a transação típica e devolve o R$/m² da área do IPTU', () => {
    expect(classificar(transacao())).toEqual({
      ok: true,
      transacao: {
        sql: '04412300017',
        data: '2026-05-10',
        tipo: 'apartamento',
        natureza: 'mercado',
        reaisM2: 10_000,
      },
    })
  })

  it.each([
    [{ natureza: '11.Doação' }, 'natureza'],
    [{ proporcao: 50 }, 'proporcao'],
    [{ uso: 'LOJA' }, 'uso'],
    [{ areaConstruida: 15 }, 'area'],
    [{ valorDeclarado: 0 }, 'valor'],
    [{ valorVenalProporcional: 0 }, 'sem_venal'],
    [{ valorDeclarado: 190_000 }, 'razao'], // 0,475 do venal
    [{ valorDeclarado: 1_300_000 }, 'razao'], // 3,25 do venal
  ] as const)('descarta %o por %s', (dados, motivo) => {
    expect(classificar(transacao(dados))).toEqual({ ok: false, motivo })
  })

  it('razão exatamente nos limites (0,5 e 3,0) fica', () => {
    expect(classificar(transacao({ valorDeclarado: 200_000 })).ok).toBe(true)
    expect(classificar(transacao({ valorDeclarado: 1_200_000 })).ok).toBe(true)
  })
})

describe('estatística', () => {
  it('percentil com interpolação linear e mediana', () => {
    expect(percentil([1, 2, 3, 4], 0.5)).toBe(2.5)
    expect(mediana([1, 2, 3])).toBe(2)
    expect(percentil([10, 20], 0.05)).toBeCloseTo(10.5)
  })

  it('apara 5–95 com 10 ou mais valores; com menos, não apara', () => {
    const valores = Array.from({ length: 20 }, (_, i) => i + 1)
    const aparados = aparar([...valores, 1000])
    expect(aparados).not.toContain(1000)
    expect(aparados).not.toContain(1)
    expect(aparar([5, 1, 900])).toEqual([1, 5, 900])
  })

  it('janela de 12 meses', () => {
    expect(janelaDe12Meses('2026-10')).toEqual({ inicio: '2025-11-01', fim: '2026-10-31' })
    expect(janelaDe12Meses('2026-02')).toEqual({ inicio: '2025-03-01', fim: '2026-02-28' })
  })
})

describe('calcularPrecosM2', () => {
  const subprefeituras = new Map([
    ['PINHEIROS', '11'],
    ['ALTO DE PINHEIROS', '11'],
    ['JARDIM PAULISTA', '11'],
    ['MARSILAC', '24'],
  ])

  function transacoes(
    distrito: string | null,
    quantidade: number,
    reaisM2: number,
    dados: Partial<TransacaoClassificada> = {},
  ) {
    return Array.from({ length: quantidade }, (_, i) => ({
      distrito,
      transacao: {
        sql: '00000000000',
        data: '2026-06-01',
        tipo: 'apartamento' as const,
        natureza: 'mercado' as const,
        // Variação pequena em torno do valor, para a mediana ser previsível.
        reaisM2: reaisM2 + (i - (quantidade - 1) / 2),
        ...dados,
      },
    }))
  }

  it('mediana do distrito com n ≥ 10; vizinhos da subprefeitura para n < 10; sem dado abaixo disso', () => {
    const { precos, grupos } = calcularPrecosM2(
      [
        ...transacoes('PINHEIROS', 21, 12_000),
        ...transacoes('ALTO DE PINHEIROS', 4, 9_000),
        ...transacoes('MARSILAC', 3, 2_000),
        // Fora da janela: não conta.
        ...transacoes('MARSILAC', 30, 2_000, { data: '2024-01-01' }),
        // Sem distrito: só no município.
        ...transacoes(null, 5, 5_000),
      ],
      { fim: '2026-10', fatorAreaPrivativa: 1, subprefeituraDoDistrito: subprefeituras },
    )
    const mercadoApto = (distrito: string) =>
      precos.find(
        (p) => p.distrito === distrito && p.tipo === 'apartamento' && p.natureza === 'mercado',
      )
    expect(mercadoApto('PINHEIROS')).toMatchObject({
      municipio: 'SAO PAULO',
      medianaCentavosM2: 1_200_000,
      periodoInicio: '2025-11-01',
      periodoFim: '2026-10-31',
      fonte: 'itbi_sp',
    })
    // Pinheiros aparado (21 → 19) + Alto de Pinheiros (4, sem aparar) = 23.
    expect(mercadoApto('ALTO DE PINHEIROS')?.n).toBe(23)
    expect(mercadoApto('JARDIM PAULISTA')?.n).toBe(23)
    expect(mercadoApto('MARSILAC')).toBeUndefined()
    expect(mercadoApto(MUNICIPIO_INTEIRO)?.n).toBe(19 + 4 + 3 + 5)
    expect(
      grupos.find(
        (g) =>
          g.distrito === 'ALTO DE PINHEIROS' &&
          g.tipo === 'apartamento' &&
          g.natureza === 'mercado',
      ),
    ).toEqual({
      distrito: 'ALTO DE PINHEIROS',
      tipo: 'apartamento',
      natureza: 'mercado',
      nProprio: 4,
      origem: 'subprefeitura',
    })
    // Sem arrematações nem casas: nenhuma linha dessas.
    expect(precos.every((p) => p.tipo === 'apartamento' && p.natureza === 'mercado')).toBe(true)
  })

  it('separa natureza e tipo, e divide pelo fator de área (privativa ÷ bruta)', () => {
    const { precos } = calcularPrecosM2(
      [
        ...transacoes('PINHEIROS', 13, 10_000),
        ...transacoes('PINHEIROS', 13, 6_000, { natureza: 'arrematacao' }),
        ...transacoes('PINHEIROS', 13, 8_000, { tipo: 'casa' }),
      ],
      { fim: '2026-10', fatorAreaPrivativa: 0.8, subprefeituraDoDistrito: subprefeituras },
    )
    const em = (tipo: string, natureza: string) =>
      precos.find((p) => p.distrito === 'PINHEIROS' && p.tipo === tipo && p.natureza === natureza)
    expect(em('apartamento', 'mercado')?.medianaCentavosM2).toBe(1_250_000)
    expect(em('apartamento', 'arrematacao')?.medianaCentavosM2).toBe(750_000)
    expect(em('casa', 'mercado')?.medianaCentavosM2).toBe(1_000_000)
  })

  it('fator de área inválido lança', () => {
    expect(() =>
      calcularPrecosM2([], {
        fim: '2026-10',
        fatorAreaPrivativa: 0,
        subprefeituraDoDistrito: subprefeituras,
      }),
    ).toThrow(/fatorAreaPrivativa/)
  })
})
