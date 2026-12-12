import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { doUsuario, global } from '../db/dono'
import { rastreioEvento } from '../db/schema'
import { bancoDeTeste, criarUsuarioDeTeste } from '../db/testes/isolamento'
import { rastrear } from './index'

describe('rastrear', () => {
  it('grava evento do usuário e evento anônimo, mascarando PII', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    await rastrear(d1, 'ficha_aberta', { imovelId: 'imv_1', resultado: 'cabe' }, usuarioId)
    await rastrear(d1, 'lista_espera_inscrito', { origem: 'site', email: 'ana@exemplo.com' })

    const meus = await doUsuario(d1, usuarioId).selecionar(rastreioEvento)
    expect(meus.map((e) => [e.nome, e.props])).toEqual([
      ['ficha_aberta', { imovelId: 'imv_1', resultado: 'cabe' }],
    ])
    const anonimos = await global(d1).selecionar(
      rastreioEvento,
      eq(rastreioEvento.nome, 'lista_espera_inscrito'),
    )
    expect(anonimos[0]?.props).toEqual({ origem: 'site', email: '[email]' })
  })

  it('não lança se o banco falhar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      rastrear(bancoDeTeste(), 'feed_visto', undefined, 'usr_que_nao_existe'),
    ).resolves.toBeUndefined()
  })
})
