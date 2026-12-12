import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { novoId } from '../contratos/ids'
import type { PerfilFinanceiro } from '../contratos/regras'
import { doUsuario, entreUsuarios } from './dono'
import { chaveDoPerfil, linhaDoPerfil, perfilDaLinha } from './perfis'
import { perfilFinanceiro } from './schema'
import { bancoDeTeste, criarUsuarioDeTeste } from './testes/isolamento'

const chave = chaveDoPerfil(env)

function perfilSintetico(usuarioId: string): PerfilFinanceiro {
  return {
    id: novoId('prf'),
    usuarioId,
    nome: 'Revenda em SP',
    dinheiroDisponivelCentavos: 5_000_000_00,
    usaFinanciamento: true,
    rendaMensalCentavos: 1_234_567,
    usaFgts: false,
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo', bairros: ['Mooca'] }],
    tipos: ['apartamento'],
    aceitaOcupado: false,
    aceitaReforma: 'media',
    margemAlvo: 0.2,
  }
}

describe('perfil financeiro cifrado', () => {
  it('grava pela porta do usuário e lê de volta igual, sem valor em R$ aberto no banco', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = perfilSintetico(usuarioId)
    await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, await linhaDoPerfil(perfil, chave))

    const linha = await doUsuario(d1, usuarioId).primeiro(
      perfilFinanceiro,
      eq(perfilFinanceiro.id, perfil.id),
    )
    expect(linha?.dadosCifrados).toMatch(/^v1\./)
    expect(linha?.dadosCifrados).not.toContain('1234567')
    expect(await perfilDaLinha(linha!, chave)).toEqual(perfil)

    // O motor lê pela porta de rotina e chega ao mesmo perfil.
    const doMotor = await entreUsuarios(d1, 'teste: compatibilidade').selecionar(perfilFinanceiro)
    expect(await perfilDaLinha(doMotor[0]!, chave)).toEqual(perfil)
  })

  it('a cifra não abre em outra linha, com outra chave ou adulterada', async () => {
    const perfil = perfilSintetico('usr_sintetico')
    const linha = {
      ...(await linhaDoPerfil(perfil, chave)),
      usuarioId: perfil.usuarioId,
      criadoEm: new Date().toISOString(),
    } as Parameters<typeof perfilDaLinha>[0]

    await expect(perfilDaLinha({ ...linha, id: 'prf_outro' }, chave)).rejects.toThrow()
    await expect(perfilDaLinha({ ...linha, usuarioId: 'usr_outro' }, chave)).rejects.toThrow()
    const outraChave = btoa('x'.repeat(32))
    await expect(perfilDaLinha(linha, outraChave)).rejects.toThrow()
    const adulterada = `${linha.dadosCifrados.slice(0, -4)}AAAA`
    await expect(perfilDaLinha({ ...linha, dadosCifrados: adulterada }, chave)).rejects.toThrow()
  })

  it('valida o perfil e a chave', async () => {
    const invalido = { ...perfilSintetico('usr_x'), cidades: [] }
    await expect(linhaDoPerfil(invalido, chave)).rejects.toThrow()
    await expect(linhaDoPerfil(perfilSintetico('usr_x'), btoa('curta'))).rejects.toThrow(/32 bytes/)
    expect(() => chaveDoPerfil({})).toThrow(/CHAVE_CIFRA_PERFIL/)
  })
})
