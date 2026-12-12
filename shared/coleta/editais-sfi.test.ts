// Leitura dos editais SFI com as fixtures sintéticas (coleta.md §2.2 e §8).
import { describe, expect, it } from 'vitest'
import edital0001 from '../../fixtures/coleta/edital-sfi-00010226.sintetico.txt?raw'
import edital0003 from '../../fixtures/coleta/edital-sfi-00030226.sintetico.txt?raw'
import {
  editalDeCadaImovel,
  lerEditalSfi,
  numeroDoEdital,
  ordemDoNumero,
  partesDoNumero,
  sufixoDoAnoSeguinte,
  sufixosDaViradaDeAno,
  urlDoEditalSfi,
} from './editais-sfi'

const paginas = (texto: string) => texto.split('\f')

describe('endereços e números dos editais', () => {
  it('monta o número e a URL do edital', () => {
    expect(numeroDoEdital(61, '0226')).toBe('00610226')
    expect(urlDoEditalSfi('00610226')).toBe(
      'https://venda-imoveis.caixa.gov.br/editais/EL00610226CPARE.PDF',
    )
    expect(partesDoNumero('00610226')).toEqual({ sequencia: 61, sufixo: '0226' })
    expect(() => numeroDoEdital(0, '0226')).toThrow()
    expect(() => numeroDoEdital(1, '226')).toThrow()
  })

  it('virada de ano: sufixo do ano seguinte de cada série', () => {
    expect(sufixoDoAnoSeguinte('0226')).toBe('0227')
    expect(sufixoDoAnoSeguinte('0299')).toBe('0200')
    expect(sufixosDaViradaDeAno(['0226'])).toEqual(['0227'])
    expect(sufixosDaViradaDeAno(['0226', '0227'])).toEqual(['0228'])
    expect(sufixosDaViradaDeAno(['0226', '0126'])).toEqual(['0227', '0127'])
  })

  it('ordem cronológica: ano antes da sequência', () => {
    expect(ordemDoNumero('00010227')).toBeGreaterThan(ordemDoNumero('00990226'))
    expect(ordemDoNumero('00030226')).toBeGreaterThan(ordemDoNumero('00010226'))
  })
})

describe('lerEditalSfi', () => {
  it('lê o resumo e os IDs (texto como o do unpdf)', () => {
    const lido = lerEditalSfi(paginas(edital0001))
    expect(lido).toMatchObject({
      numero: '00010226',
      leiloeiro: 'MARIA SINTETICA DE TESTE',
      siteLeiloeiro: 'www.leiloeirasintetica.com.br',
      dataLeilao1: '2027-01-10T10:00:00-03:00',
      dataLeilao2: '2027-01-17T10:00:00-03:00',
    })
    // O "Número do bem" de 8 dígitos (antes de um valor em reais) vira o ID de 13.
    expect(lido.idsImoveis).toContain('0000099900027')
    expect(lido.idsImoveis).toContain('8800000000002')
    // IPTU de 8 dígitos não é ID (não vem antes de um valor).
    expect(lido.idsImoveis).not.toContain('0000012345678')
    expect(lido.idsImoveis).toHaveLength(9)
  })

  it('lê o texto com o layout do pdftotext (espaços e quebras do layout)', () => {
    const lido = lerEditalSfi(paginas(edital0003))
    expect(lido).toMatchObject({
      numero: '00030226',
      leiloeiro: 'JOAO SINTETICO FILHO',
      siteLeiloeiro: 'https://www.leiloessinteticos.com.br',
      dataLeilao1: '2027-02-15T14:30:00-03:00',
      dataLeilao2: '2027-02-22T14:30:00-03:00',
    })
    expect(lido.idsImoveis).toEqual([
      '7700000000001',
      '8800000000022',
      '8800000000023',
      '8800000000025',
      '8800000000026',
      '8800000000028',
    ])
  })

  it('só o resumo por extenso também dá as datas; nunca guarda o CPF do leiloeiro', () => {
    const lido = lerEditalSfi([
      'LEILÃO PÚBLICO Nº 0007/0226\n1º LEILÃO - DATA e HORÁRIO: 3 de março de 2027, às 9:00h.\n' +
        '2º LEILÃO - DATA e HORÁRIO: 10 de março de 2027.\n' +
        'LEILOEIRO(A) OFICIAL: FULANO SINTETICO CPF: (omitido)',
    ])
    expect(lido.dataLeilao1).toBe('2027-03-03T09:00:00-03:00')
    expect(lido.dataLeilao2).toBe('2027-03-10T00:00:00-03:00')
    expect(lido.leiloeiro).toBe('FULANO SINTETICO')
    expect(lido.siteLeiloeiro).toBeNull()
  })

  it('texto sem resumo: campos nulos, sem lançar', () => {
    expect(lerEditalSfi(['nada aqui'])).toEqual({
      numero: null,
      leiloeiro: null,
      siteLeiloeiro: null,
      dataLeilao1: null,
      dataLeilao2: null,
      idsImoveis: [],
    })
  })
})

describe('editalDeCadaImovel', () => {
  it('ID em dois editais: vence o de 1º leilão mais recente', () => {
    const escolha = editalDeCadaImovel([
      { numero: '00030226', dataLeilao1: '2027-02-15T14:30:00-03:00', idsImoveis: ['B', 'C'] },
      { numero: '00010226', dataLeilao1: '2027-01-10T10:00:00-03:00', idsImoveis: ['A', 'B'] },
    ])
    expect(escolha.get('A')).toBe('00010226')
    expect(escolha.get('B')).toBe('00030226')
    expect(escolha.get('C')).toBe('00030226')
  })

  it('sem data, o número mais novo; com data, a data manda mesmo que o número seja mais antigo', () => {
    expect(
      editalDeCadaImovel([
        { numero: '00050226', dataLeilao1: null, idsImoveis: ['X'] },
        { numero: '00040226', dataLeilao1: null, idsImoveis: ['X'] },
      ]).get('X'),
    ).toBe('00050226')
    expect(
      editalDeCadaImovel([
        { numero: '00090226', dataLeilao1: '2027-01-01T10:00:00-03:00', idsImoveis: ['Y'] },
        { numero: '00020226', dataLeilao1: '2027-03-01T10:00:00-03:00', idsImoveis: ['Y'] },
      ]).get('Y'),
    ).toBe('00020226')
  })
})
