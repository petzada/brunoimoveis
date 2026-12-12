import { describe, expect, it } from 'vitest'
import { novoId } from '../contratos/ids'
import { doUsuario } from '../db/dono'
import { sessao } from '../db/schema'
import { bancoDeTeste, criarUsuarioDeTeste } from '../db/testes/isolamento'
import { apagarConta, cancelarExclusao } from './index'

describe('apagarConta', () => {
  it('marca a exclusão para 24 h depois, derruba as sessões e não adia em pedido repetido', async () => {
    const d1 = bancoDeTeste()
    const a = await criarUsuarioDeTeste(d1, 'a')
    const b = await criarUsuarioDeTeste(d1, 'b')
    const agora = new Date().toISOString()
    for (const dono of [a, b]) {
      await doUsuario(d1, dono).inserir(sessao, {
        id: novoId('ses'),
        token: novoId('ses'),
        expiraEm: '2099-01-01T00:00:00.000Z',
        criadoEm: agora,
        atualizadoEm: agora,
      })
    }

    const marcada = await apagarConta(d1, a, new Date('2026-12-14T10:00:00Z'))
    expect(marcada.apagarEm).toBe('2026-12-15T10:00:00.000Z')
    expect(await doUsuario(d1, a).contar(sessao)).toBe(0)
    expect(await doUsuario(d1, b).contar(sessao)).toBe(1)
    expect((await doUsuario(d1, b).eu())?.apagarEm).toBeNull()

    const de_novo = await apagarConta(d1, a, new Date('2026-12-14T20:00:00Z'))
    expect(de_novo.apagarEm).toBe('2026-12-15T10:00:00.000Z')

    await cancelarExclusao(d1, a)
    expect((await doUsuario(d1, a).eu())?.apagarEm).toBeNull()
  })
})
