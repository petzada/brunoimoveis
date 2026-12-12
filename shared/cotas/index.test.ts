import { describe, expect, it } from 'vitest'
import { gravarFlag } from '../flags'
import { bancoDeTeste, criarUsuarioDeTeste, testarIsolamento } from '../db/testes/isolamento'
import { consumirCota, devolverCota, periodoDaCota, planoEfetivo, situacaoDaCota } from './index'

const agora = new Date('2026-12-14T12:00:00Z')

describe('cotas', () => {
  it('no beta fechado todo usuário é Investidor', async () => {
    const d1 = bancoDeTeste()
    const id = await criarUsuarioDeTeste(d1)
    expect(await planoEfetivo(d1, id, agora)).toBe('investidor')
    await gravarFlag(d1, 'beta_fechado', { ligada: false }, 'usr_f')
    expect(await planoEfetivo(d1, id, agora)).toBe('gratis')
  })

  it('o período é o mês em São Paulo; no grátis, o total', () => {
    expect(periodoDaCota('investidor', new Date('2027-01-01T02:00:00Z'))).toBe('2026-12')
    expect(periodoDaCota('gratis', agora)).toBe('total')
  })

  it('consome até o limite e devolve', async () => {
    const d1 = bancoDeTeste()
    const id = await criarUsuarioDeTeste(d1)
    await gravarFlag(d1, 'beta_fechado', { ligada: false }, 'usr_f')
    // Grátis: 3 perguntas no total.
    expect(await consumirCota(d1, id, 'chat', agora)).toBe(true)
    expect(await consumirCota(d1, id, 'chat', agora)).toBe(true)
    expect(await consumirCota(d1, id, 'chat', agora)).toBe(true)
    expect(await consumirCota(d1, id, 'chat', agora)).toBe(false)
    expect(await situacaoDaCota(d1, id, 'chat', agora)).toMatchObject({ usados: 3, restantes: 0 })
    await devolverCota(d1, id, 'chat', agora)
    expect(await situacaoDaCota(d1, id, 'chat', agora)).toMatchObject({ usados: 2, restantes: 1 })
  })
})

testarIsolamento<{ usuarioA: string }>('cotas', {
  async semear(d1, usuarioA) {
    await consumirCota(d1, usuarioA, 'upload', agora)
    return { usuarioA }
  },
  tentativas: {
    'ver a cota de A pela própria': async (d1, b) =>
      (await situacaoDaCota(d1, b, 'upload', agora)).usados,
    'devolver a cota de A': (d1, b) => devolverCota(d1, b, 'upload', agora).then(() => null),
  },
})
