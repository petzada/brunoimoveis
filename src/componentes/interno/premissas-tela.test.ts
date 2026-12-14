import { describe, expect, it } from 'vitest'
import { chaveDoTermo } from './cliente/glossario'
import {
  abaDaPremissa,
  ehPremissaTecnica,
  textoDaPremissa,
  valorDoCampo,
  valorParaCampo,
} from './premissas-tela'

describe('premissas na tela do painel', () => {
  it('mostra cada unidade como o especialista lê', () => {
    expect(textoDaPremissa('comissao_leiloeiro', '0.05')).toBe('5%')
    expect(textoDaPremissa('desocupacao_custo', '1000000')).toBe('R$ 10.000')
    expect(textoDaPremissa('desocupacao_meses', '6')).toBe('6 meses')
  })

  it('o campo de edição usa a mesma unidade e volta ao valor guardado', () => {
    expect(valorParaCampo('comissao_leiloeiro', '0.05')).toBe('5')
    expect(valorParaCampo('desocupacao_custo', '1000000')).toBe('10000')
    expect(valorDoCampo('comissao_leiloeiro', '5,5')).toBe(0.055)
    expect(valorDoCampo('desocupacao_custo', '18.000')).toBe(1800000)
    expect(valorDoCampo('desocupacao_custo', '18.000,50')).toBe(1800050)
    expect(valorDoCampo('desocupacao_meses', '0.5')).toBe(0.5)
  })

  it('recusa texto que não é número e número negativo', () => {
    expect(valorDoCampo('desocupacao_custo', 'dez mil')).toBeNull()
    expect(valorDoCampo('desocupacao_custo', '-5')).toBeNull()
    expect(valorDoCampo('desocupacao_custo', '')).toBeNull()
  })

  it('separa as premissas técnicas (só o fundador muda)', () => {
    expect(ehPremissaTecnica('limiar_jev')).toBe(true)
    expect(ehPremissaTecnica('custo_ia_alerta_usd_dia')).toBe(true)
    expect(ehPremissaTecnica('peso_risco')).toBe(true)
    expect(ehPremissaTecnica('comissao_leiloeiro')).toBe(false)
    expect(abaDaPremissa('limiar_jev')).toBe('Técnicos')
    expect(abaDaPremissa('comissao_leiloeiro')).toBe('Aquisição')
  })
})

describe('chave de um termo novo do glossário', () => {
  it('tira acento, troca espaço por _ e corta pontuação', () => {
    expect(chaveDoTermo('Área privativa')).toBe('area_privativa')
    expect(chaveDoTermo('Arrependimento (7 dias)')).toBe('arrependimento_7_dias')
    expect(chaveDoTermo('  1º leilão ')).toBe('1_leilao')
  })
})
