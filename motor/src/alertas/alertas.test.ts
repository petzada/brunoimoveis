// Módulo `alertas` do motor (frente H): filas `compatibilidade` e `notificar`. Regras falsas do T0 e
// MillionSend simulada: nenhum serviço externo real.
import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { entreUsuarios, global } from '../../../shared/db/dono'
import { compatibilidade, notificacao } from '../../../shared/db/schema'
import { bancoDeTeste, criarUsuarioDeTeste } from '../../../shared/db/testes/isolamento'
import { mensagemDaListaDeEspera } from '../../../shared/notificacoes/lista-espera'
import { criarImoveis, criarPerfil } from '../../../shared/notificacoes/testes/dados'
import { avaliarCompatibilidadeFalsa } from '../../../shared/regras'
import type { ContextoDoMotor } from '../modulo'
import { CONSUMIDORES, MODULOS } from '../registro'
import { criarModulo, modulo } from './index'

function contexto(ambiente: AmbienteDoMotor = env): ContextoDoMotor {
  return { ambiente, execucao: createExecutionContext(), agora: Date.now() }
}
const ENTREGA = { id: 'm1', tentativa: 1 }

describe('módulo alertas', () => {
  it('está registrado como consumidor das filas compatibilidade e notificar', () => {
    expect(MODULOS.alertas).toBe(modulo)
    expect(CONSUMIDORES.compatibilidade).toBe('alertas')
    expect(CONSUMIDORES.notificar).toBe('alertas')
  })

  it('a fila compatibilidade grava o resultado das regras para o feed', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId, { cidades: [{ uf: 'SP', cidade: 'Campinas' }] })
    await criarImoveis(d1, [{ cidade: 'CAMPINAS' }, { cidade: 'CAMPINAS' }])
    vi.spyOn(console, 'log').mockImplementation(() => {})

    const alertas = criarModulo({ avaliar: avaliarCompatibilidadeFalsa })
    await alertas.consumir!('compatibilidade', { perfilId: perfil.id }, contexto(), ENTREGA)

    const linhas = await entreUsuarios(d1, 'teste: conferir').selecionar(
      compatibilidade,
      eq(compatibilidade.perfilId, perfil.id),
    )
    expect(linhas).toHaveLength(2)
  })

  it('com as regras ainda sem implementação, a mensagem falha (volta para a fila)', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId, { cidades: [{ uf: 'SP', cidade: 'Sorocaba' }] })
    await criarImoveis(d1, [{ cidade: 'SOROCABA' }])
    const avaliar = vi.fn(() => {
      throw new Error('não implementado')
    })
    await expect(
      criarModulo({ avaliar }).consumir!(
        'compatibilidade',
        { perfilId: perfil.id },
        contexto(),
        ENTREGA,
      ),
    ).rejects.toThrow(/não implementado/)
  })

  it('a fila notificar envia uma vez só, mesmo reprocessada', async () => {
    const pedir = vi.fn(async () => Response.json({ id: 'ms-1' }))
    const alertas = criarModulo({
      avaliar: avaliarCompatibilidadeFalsa,
      fetch: pedir as unknown as typeof fetch,
    })
    const ambiente = {
      ...env,
      MILLIONSEND_API_KEY: 'ms_chave_de_teste',
      EMAIL_REMETENTE: 'Leilões <leiloes@exemplo.invalid>',
    } as AmbienteDoMotor
    const msg = mensagemDaListaDeEspera({
      id: 'lst_motor',
      email: 'pessoa@exemplo.invalid',
      criadoEm: '2026-12-12T12:00:00.000Z',
    })

    await alertas.consumir!('notificar', msg, contexto(ambiente), ENTREGA)
    await alertas.consumir!('notificar', msg, contexto(ambiente), { id: 'm1', tentativa: 2 })

    expect(pedir).toHaveBeenCalledTimes(1)
    const linha = await global(env.DB).primeiro(
      notificacao,
      eq(notificacao.chaveIdempotencia, msg.chaveIdempotencia),
    )
    expect(linha).toMatchObject({ status: 'enviado', modelo: 'lista_espera', canal: 'email' })
  })
})
