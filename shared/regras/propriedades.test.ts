// Testes de propriedade (regras.md §10): custo nunca negativo; aumentar o lance nunca reduz o custo;
// lance máximo monotônico na margem-alvo.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { compatibilidadeSchema, type EntradaRegras } from '../contratos/regras'
import { avaliarCompatibilidade, calcularFinanceiro, lanceMaximo } from './index'
import { campo, fazerAnalise, fazerEntrada } from './testes/fabricas'

const opcional = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined })

const entradaArb: fc.Arbitrary<EntradaRegras> = fc
  .record({
    tipo: fc.constantFrom('apartamento', 'casa', 'terreno', 'comercial'),
    modalidade: fc.constantFrom(
      'leilao_sfi',
      'licitacao_aberta',
      'venda_direta_online',
      'venda_online',
    ),
    cidade: fc.constantFrom('SAO PAULO', 'Campinas'),
    preco: opcional(fc.integer({ min: 1_000_000, max: 500_000_000 })),
    avaliacao: opcional(fc.integer({ min: 1_000_000, max: 800_000_000 })),
    area: opcional(fc.double({ min: 10, max: 500, noNaN: true })),
    aceitaFinanciamento: opcional(fc.boolean()),
    objetivo: fc.constantFrom('morar', 'revender', 'alugar'),
    dinheiro: fc.integer({ min: 0, max: 300_000_000 }),
    usaFinanciamento: fc.boolean(),
    renda: opcional(fc.integer({ min: 0, max: 10_000_000 })),
    fgts: opcional(fc.integer({ min: 0, max: 50_000_000 })),
    nivelReforma: opcional(fc.constantFrom('nenhuma', 'leve', 'media', 'pesada')),
    ocupacao: fc.constantFrom('ocupado', 'desocupado', 'nao_informado'),
    iptu: fc.constantFrom('comprador', 'vendedor', 'sub_rogado_no_preco', 'nao_informado'),
    condominio: fc.constantFrom('comprador', 'vendedor', 'nao_informado'),
    condominioValor: opcional(fc.integer({ min: 0, max: 5_000_000 })),
    aluguelM2: opcional(fc.integer({ min: 1_000, max: 20_000 })),
    comAnalise: fc.boolean(),
  })
  .map((x) =>
    fazerEntrada({
      imovel: {
        tipo: x.tipo,
        modalidade: x.modalidade,
        cidade: x.cidade,
        precoCentavos: x.preco,
        avaliacaoCentavos: x.avaliacao,
        areaPrivativaM2: x.area,
        aceitaFinanciamento: x.aceitaFinanciamento,
      },
      perfil: {
        objetivo: x.objetivo,
        dinheiroDisponivelCentavos: x.dinheiro,
        usaFinanciamento: x.usaFinanciamento,
        rendaMensalCentavos: x.renda,
        usaFgts: x.fgts !== undefined,
        fgtsCentavos: x.fgts,
        tipos: ['apartamento', 'casa', 'terreno', 'comercial'],
      },
      ajustes: { nivelReforma: x.nivelReforma },
      mercado: { aluguelM2Centavos: x.aluguelM2 },
      analise: x.comAnalise
        ? fazerAnalise({
            ocupacao: campo(x.ocupacao),
            iptu_atrasado_responsavel: campo(x.iptu),
            condominio_atrasado_responsavel: campo(x.condominio),
            ...(x.condominioValor !== undefined
              ? { condominio_atrasado_valor: campo(x.condominioValor) }
              : {}),
            aceita_fgts: campo('sim' as const),
          })
        : null,
    }),
  )

describe('propriedades das regras', () => {
  it('custo nunca é negativo e o resultado respeita o contrato', () => {
    fc.assert(
      fc.property(entradaArb, (e) => {
        const c = avaliarCompatibilidade(e)
        compatibilidadeSchema.parse(c)
        const f = c.financeiro
        for (const item of f.itens) expect(item.valorCentavos).toBeGreaterThanOrEqual(0)
        expect(f.custoAquisicaoCentavos).toBeGreaterThanOrEqual(0)
        expect(f.custoTotalCentavos).toBeGreaterThanOrEqual(f.custoAquisicaoCentavos)
        expect(f.dinheiroNecessarioCentavos).toBeGreaterThanOrEqual(0)
        expect(f.dinheiroNecessarioCentavos).toBeLessThanOrEqual(f.custoTotalCentavos)
        expect(c.nota).toBeGreaterThanOrEqual(0)
        expect(c.nota).toBeLessThanOrEqual(100)
        expect(c.motivos.length).toBeLessThanOrEqual(3)
        // Determinística: a mesma entrada dá o mesmo resultado.
        expect(avaliarCompatibilidade(e)).toEqual(c)
      }),
      { numRuns: 150 },
    )
  })

  it('aumentar o lance nunca reduz o custo', () => {
    fc.assert(
      fc.property(
        entradaArb,
        fc.integer({ min: 0, max: 400_000_000 }),
        fc.integer({ min: 0, max: 100_000_000 }),
        (e, lance, aumento) => {
          const menor = calcularFinanceiro({
            ...e,
            ajustes: { ...e.ajustes, lanceCentavos: lance },
          })
          const maior = calcularFinanceiro({
            ...e,
            ajustes: { ...e.ajustes, lanceCentavos: lance + aumento },
          })
          expect(maior.custoAquisicaoCentavos).toBeGreaterThanOrEqual(menor.custoAquisicaoCentavos)
          expect(maior.custoTotalCentavos).toBeGreaterThanOrEqual(menor.custoTotalCentavos)
        },
      ),
      { numRuns: 150 },
    )
  })

  it('lance máximo é monotônico na margem-alvo', () => {
    const comoNumero = (lance: number | null) => lance ?? Number.NEGATIVE_INFINITY
    fc.assert(
      fc.property(
        entradaArb,
        fc.double({ min: 0, max: 0.6, noNaN: true }),
        fc.double({ min: 0, max: 0.6, noNaN: true }),
        (e, a, b) => {
          const [menor, maior] = a <= b ? [a, b] : [b, a]
          const com = (alvo: number) =>
            lanceMaximo({ ...e, perfil: { ...e.perfil, margemAlvo: alvo, yieldAlvo: alvo / 4 } })
          expect(comoNumero(com(menor).lanceCentavos)).toBeGreaterThanOrEqual(
            comoNumero(com(maior).lanceCentavos),
          )
        },
      ),
      { numRuns: 100 },
    )
  })
})
