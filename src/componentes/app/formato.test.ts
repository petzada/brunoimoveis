// Formatação e leitura de valores das telas do app (DESIGN.md › Voz).
import { describe, expect, it } from 'vitest'
import {
  dataCompleta,
  etapaDoLeilao,
  imoveis,
  lerReais,
  moeda,
  moedaCurta,
  porcentagem,
  reaisParaCampo,
  resumoDoPerfil,
  tituloDoImovel,
} from './formato'
import { entradaPerfilSchema, MENSAGENS } from './perfil-entrada'
import { faltaParaCaber } from './servidor/feed'

describe('formato', () => {
  it('dinheiro cheio e abreviado', () => {
    expect(moeda(19_800_000)).toBe('R$ 198.000')
    expect(moedaCurta(4_100_000)).toBe('R$ 41 mil')
    expect(moedaCurta(120_000_000)).toBe('R$ 1,2 mi')
    expect(moedaCurta(950_000)).toBe('R$ 9,5 mil')
    expect(moedaCurta(95_000)).toBe('R$ 950')
  })

  it('porcentagem, título e plural', () => {
    expect(porcentagem(0.27)).toBe('27%')
    expect(porcentagem(0.065, 1)).toBe('6,5%')
    expect(tituloDoImovel('casa', 1)).toBe('Casa, 1 quarto')
    expect(tituloDoImovel('terreno', null)).toBe('Terreno')
    expect(imoveis(1)).toBe('1 imóvel')
    expect(imoveis(1204)).toBe('1.204 imóveis')
  })

  it('datas no fuso de São Paulo', () => {
    expect(dataCompleta('2026-12-06T02:00:00Z')).toBe('05/12/2026')
  })

  it('etapa: depois da 1ª praça, vale a 2ª', () => {
    const imovel = {
      modalidade: 'leilao_sfi',
      dataLeilao1: '2026-12-01T13:00:00Z',
      dataLeilao2: '2026-12-18T13:00:00Z',
    }
    expect(etapaDoLeilao(imovel, new Date('2026-11-20T00:00:00Z')).rotulo).toBe('1º leilão')
    expect(etapaDoLeilao(imovel, new Date('2026-12-10T00:00:00Z'))).toEqual({
      rotulo: '2º leilão',
      data: imovel.dataLeilao2,
    })
    expect(etapaDoLeilao({ modalidade: 'venda_direta_online' }, new Date()).rotulo).toBe(
      'Venda direta',
    )
  })

  it('lê o que a pessoa digita em reais', () => {
    expect(lerReais('50.000')).toBe(5_000_000)
    expect(lerReais('R$ 1.234,5')).toBe(123_450)
    expect(lerReais('')).toBeNull()
    expect(reaisParaCampo(5_000_000)).toBe('50.000')
  })

  it('resumo do perfil sem dado pessoal', () => {
    expect(
      resumoDoPerfil({
        objetivo: 'revender',
        dinheiroDisponivelCentavos: 5_000_000,
        cidades: [{ cidade: 'São Paulo', bairros: ['Mooca'] }],
      }),
    ).toBe('Revender · R$ 50 mil · São Paulo (1 bairro)')
  })
})

describe('entrada do perfil', () => {
  const base = { objetivo: 'revender', dinheiroDisponivelCentavos: 5_000_000, financiamento: 'nao' }

  it('aceita o mínimo do onboarding e põe bairros vazios', () => {
    expect(entradaPerfilSchema.parse(base).bairros).toEqual([])
  })

  it('valores grandes e financiamento sem renda', () => {
    const grande = entradaPerfilSchema.safeParse({
      ...base,
      dinheiroDisponivelCentavos: 200_000_001,
    })
    expect(grande.error?.issues[0]?.message).toBe(MENSAGENS.dinheiroGrande)
    expect(
      entradaPerfilSchema.safeParse({ ...base, dinheiroDisponivelCentavos: 200_000_000 }).success,
    ).toBe(true)
    const semRenda = entradaPerfilSchema.safeParse({ ...base, financiamento: 'sim' })
    expect(semRenda.error?.issues[0]?.message).toBe(MENSAGENS.rendaFalta)
  })
})

describe('quanto falta para caber', () => {
  it('considera a reserva de segurança (regras.md §8)', () => {
    expect(faltaParaCaber(4_500_000, 5_000_000, 0.1)).toBe(0)
    expect(faltaParaCaber(5_000_000, 5_000_000, 0.1)).toBe(555_556)
  })
})
