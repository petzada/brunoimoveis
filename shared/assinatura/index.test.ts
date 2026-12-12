import { describe, expect, it } from 'vitest'
import { LIMITES, PRECOS, planoDaAssinatura } from './index'

const agora = new Date('2026-12-14T12:00:00Z')

describe('planos', () => {
  it('limites e preços do PRD §5.2', () => {
    expect(LIMITES.investidor).toMatchObject({
      perfis: 3,
      uploadsPorMes: 50,
      perguntasPorMes: 300,
      comparacao: 4,
    })
    expect(LIMITES.gratis).toMatchObject({ perfis: 1, feedPorSemana: 5, favoritos: 5 })
    expect(PRECOS.iniciante.anual).toBe(38320)
    expect(PRECOS.investidor.anual).toBe(77600)
  })

  it('plano da assinatura', () => {
    expect(planoDaAssinatura(null, agora)).toBe('gratis')
    const ate = '2027-01-14T12:00:00.000Z'
    expect(planoDaAssinatura({ plano: 'iniciante', estado: 'ativa', periodoAte: ate }, agora)).toBe(
      'iniciante',
    )
    expect(
      planoDaAssinatura({ plano: 'investidor', estado: 'cancelada', periodoAte: ate }, agora),
    ).toBe('investidor')
    expect(
      planoDaAssinatura({ plano: 'investidor', estado: 'pendente', periodoAte: ate }, agora),
    ).toBe('gratis')
    expect(
      planoDaAssinatura(
        { plano: 'investidor', estado: 'ativa', periodoAte: '2026-12-01T00:00:00Z' },
        agora,
      ),
    ).toBe('gratis')
    expect(planoDaAssinatura({ plano: 'ouro', estado: 'ativa', periodoAte: ate }, agora)).toBe(
      'gratis',
    )
  })
})
