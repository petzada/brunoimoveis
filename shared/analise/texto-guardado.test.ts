// Texto guardado no R2 (pedido #64): mascarado, com o mapa cifrado, e lido de volta sem extrair.
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { cpfSintetico } from '../../fixtures/analise/pii-sintetica'
import { chaveDoTexto } from '../contratos/arquivos'
import { decifrarMapa } from './pii'
import { guardarTexto, lerTextoGuardado, paginasSemTextoDoGuardado } from './texto-guardado'

describe('texto guardado', () => {
  it('guarda mascarado e lê de volta; páginas sem texto saem do guardado', async () => {
    const sha = 'e'.repeat(64)
    const cpf = cpfSintetico('111444777')
    const guardado = await guardarTexto(env.ARQUIVOS, env.CHAVE_CIFRA_PII, sha, [
      {
        numero: 1,
        texto: `Devedor fiduciante CPF ${cpf}. ${'texto '.repeat(50)}`,
        transcrita: false,
        escaneada: false,
      },
      { numero: 2, texto: '', transcrita: false, escaneada: true },
    ])
    expect(guardado).toMatchObject({ chave: chaveDoTexto(sha), paginas: 2, paginasEscaneadas: 1 })
    const lido = await lerTextoGuardado(env.ARQUIVOS, sha)
    expect(lido!.paginas[0]).toContain('[CPF_1]')
    expect(lido!.paginas[0]).not.toContain(cpf)
    expect(await decifrarMapa(lido!.mapaCifrado!, sha, env.CHAVE_CIFRA_PII)).toEqual({
      '[CPF_1]': cpf,
    })
    expect(paginasSemTextoDoGuardado(lido!)).toEqual([2])
    expect(await lerTextoGuardado(env.ARQUIVOS, 'f'.repeat(64))).toBeNull()
    await env.ARQUIVOS.delete(chaveDoTexto(sha))
  })
})
