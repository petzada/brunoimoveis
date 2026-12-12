import { describe, expect, it } from 'vitest'
import { bancoDeTeste } from '../db/testes/isolamento'
import { flagLigada, gravarFlag, listarFlags } from './index'

describe('flags', () => {
  it('lê as flags das sementes', async () => {
    const d1 = bancoDeTeste()
    expect(await flagLigada(d1, 'trava_convite')).toBe(true)
    expect(await flagLigada(d1, 'whatsapp_alertas')).toBe(false)
    const todas = await listarFlags(d1)
    expect(todas.find((f) => f.chave === 'coletor_caixa')?.ligada).toBe(true)
  })

  it('grava e respeita o escopo por usuário', async () => {
    const d1 = bancoDeTeste()
    await gravarFlag(
      d1,
      'jev_verificador',
      { ligada: true, escopo: { usuarioIds: ['usr_a'] } },
      'usr_f',
    )
    expect(await flagLigada(d1, 'jev_verificador', 'usr_a')).toBe(true)
    expect(await flagLigada(d1, 'jev_verificador', 'usr_b')).toBe(false)
    expect(await flagLigada(d1, 'jev_verificador')).toBe(false)
    await gravarFlag(d1, 'jev_verificador', { ligada: false }, 'usr_f')
    expect(await flagLigada(d1, 'jev_verificador', 'usr_a')).toBe(false)
    const linha = (await listarFlags(d1)).find((f) => f.chave === 'jev_verificador')
    expect(linha).toMatchObject({ atualizadoPor: 'usr_f', escopo: { usuarioIds: ['usr_a'] } })
  })

  it('recusa chave fora do contrato', async () => {
    await expect(
      gravarFlag(bancoDeTeste(), 'nada' as never, { ligada: true }, 'x'),
    ).rejects.toThrow()
  })
})
