import { describe, expect, it } from 'vitest'
import type { ItemDaComparacao } from '@shared/contratos/favoritos'
import { fazerAnalise, fazerImovel, risco } from '@shared/regras/testes/fabricas'
import { linhasDaComparacao } from './comparacao'

function item(
  id: string,
  necessario: number,
  margem: number,
  extra: Partial<ItemDaComparacao> = {},
): ItemDaComparacao {
  return {
    imovel: fazerImovel({ id, areaPrivativaM2: 60, precoCentavos: 18_000_000 }),
    endereco: null,
    linkOficial: 'https://exemplo.invalid',
    compatibilidade: {
      perfilId: 'prf_x',
      imovelId: id,
      resultado: 'cabe',
      nota: 50,
      motivos: [],
      financeiro: {
        itens: [],
        custoAquisicaoCentavos: necessario,
        custoTotalCentavos: necessario * 6,
        dinheiroNecessarioCentavos: necessario,
        margemLiquida: margem,
        lanceMaximoCentavos: 20_000_000,
        avisos: [],
      },
      calculadaEm: '2026-12-01T00:00:00Z',
    },
    analise: fazerAnalise({}, []),
    favorito: true,
    ...extra,
  }
}

const agora = new Date('2026-12-14T12:00:00Z')

describe('linhasDaComparacao', () => {
  it('marca o melhor de cada linha com ✓ e deixa o encerrado fora', () => {
    const encerrado = item('imv_c', 1_000_000, 0.5)
    encerrado.imovel = { ...encerrado.imovel, status: 'encerrado' }
    const linhas = linhasDaComparacao(
      [item('imv_a', 4_600_000, 0.31), item('imv_b', 5_800_000, 0.18), encerrado],
      'revender',
      agora,
      true,
    )
    const precisa = linhas.find((l) => l.rotulo === 'Precisa ter')!
    expect(precisa.celulas.map((c) => c.melhor)).toEqual([true, false, false])
    expect(precisa.celulas[0]!.texto).toBe('✓ R$ 46 mil')
    const margem = linhas.find((l) => l.rotulo === 'Margem')!
    expect(margem.celulas.map((c) => c.melhor)).toEqual([true, false, false])
    const data = linhas.find((l) => l.rotulo === 'Data')!
    expect(data.celulas[2]!.texto).toBe('encerrado')
  })

  it('riscos altos: o menor ganha e o texto diz qual é o primeiro', () => {
    const comRisco = item('imv_a', 4_600_000, 0.31, {
      analise: fazerAnalise({}, [risco('ocupado', 'alto', 'Imóvel ocupado')]),
    })
    const linhas = linhasDaComparacao([comRisco, item('imv_b', 5_800_000, 0.18)], 'revender', agora)
    const riscos = linhas.find((l) => l.rotulo === 'Riscos altos')!
    expect(riscos.celulas.map((c) => c.texto)).toEqual(['1 · imóvel ocupado', '✓ nenhum'])
  })

  it('valores iguais não têm "melhor"', () => {
    const linhas = linhasDaComparacao(
      [item('imv_a', 4_600_000, 0.2), item('imv_b', 4_600_000, 0.2)],
      'revender',
      agora,
    )
    expect(linhas[0]!.celulas.every((c) => !c.melhor)).toBe(true)
  })
})
