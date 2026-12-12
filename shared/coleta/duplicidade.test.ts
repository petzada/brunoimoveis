import { describe, expect, it } from 'vitest'
import { decidirDuplicidade, mesmoImovel, prioridade, type ImovelComparavel } from './duplicidade'

const caixa: ImovelComparavel = {
  fonteId: 'caixa',
  enderecoNormalizado: 'R. DAS FLORES 10 AP. 3 BL. B',
  uf: 'SP',
  cidade: 'SAO PAULO',
  areaPrivativaM2: 50,
  areaTotalM2: 60,
}
const mega: ImovelComparavel & { id: string } = {
  ...caixa,
  id: 'imv_mega',
  fonteId: 'mega',
  areaPrivativaM2: 52,
  temEdital: true,
}

describe('duplicidade entre fontes', () => {
  it('mesmo endereço normalizado e área dentro de 5% é o mesmo imóvel', () => {
    expect(mesmoImovel(caixa, mega)).toBe(true)
    expect(mesmoImovel(caixa, { ...mega, areaPrivativaM2: 53, areaTotalM2: 70 })).toBe(false)
    expect(
      mesmoImovel(caixa, { ...mega, enderecoNormalizado: 'R. DAS FLORES 10 AP. 4 BL. B' }),
    ).toBe(false)
    expect(mesmoImovel(caixa, { ...mega, cidade: 'SANTOS' })).toBe(false)
  })

  it('mesma matrícula e cartório é o mesmo imóvel, mesmo com endereço diferente', () => {
    const a = { ...caixa, numeroMatricula: '012.345', cartorio: '5º RI de São Paulo' }
    const b = {
      ...mega,
      enderecoNormalizado: 'OUTRO',
      numeroMatricula: '12345',
      cartorio: '5º ri de são paulo',
    }
    expect(mesmoImovel(a, b)).toBe(true)
    expect(mesmoImovel(a, { ...b, numeroMatricula: '999' })).toBe(false)
  })

  it('nunca compara dentro da mesma fonte', () => {
    expect(mesmoImovel(caixa, { ...caixa })).toBe(false)
  })

  it('fonte com edital tem prioridade (leiloeiro > Caixa CSV)', () => {
    expect(prioridade(mega)).toBeGreaterThan(prioridade(caixa))
    expect(prioridade({ fonteId: 'caixa', temEdital: true })).toBeGreaterThan(
      prioridade({ fonteId: 'mega' }),
    )
    expect(decidirDuplicidade(caixa, [mega])).toEqual({ tipo: 'alternativo_de', canonico: mega })
    const caixaExistente = { ...caixa, id: 'imv_caixa' }
    expect(decidirDuplicidade(mega, [caixaExistente])).toEqual({
      tipo: 'substitui',
      anterior: caixaExistente,
    })
    expect(decidirDuplicidade(caixa, [{ ...mega, enderecoNormalizado: 'X' }])).toEqual({
      tipo: 'novo',
    })
  })
})
