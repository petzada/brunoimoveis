// Módulo `alertas` do motor (frente H): filas `compatibilidade` e `notificar`. Regras falsas do T0 e
// MillionSend simulada: nenhum serviço externo real.
import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { doUsuario, entreUsuarios, global } from '../../../shared/db/dono'
import { compatibilidade, notificacao } from '../../../shared/db/schema'
import { bancoDeTeste, criarUsuarioDeTeste } from '../../../shared/db/testes/isolamento'
import type { MensagemSaida } from '../../../shared/contratos/portas'
import { cabecalhosDeDescadastro } from '../../../shared/contratos/notificacoes'
import {
  descadastrarPorToken,
  gravarPreferencias,
  registrarItensDeAlerta,
  tokenDeDescadastro,
} from '../../../shared/db/notificacoes'
import { mensagemDaListaDeEspera } from '../../../shared/notificacoes/lista-espera'
import { criarImoveis, criarPerfil } from '../../../shared/notificacoes/testes/dados'
import { avaliarCompatibilidadeFalsa } from '../../../shared/regras'
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import type { EmailRecebido } from '../../../simulador/src/simulador'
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

// 2026-12-14 (segunda) 10:15 em São Paulo.
const JANELA = Date.parse('2026-12-14T13:15:00.000Z')

/** Motor com a MillionSend do simulador em memória e a fila `notificar` observada. */
function montagem(roteiros: Parameters<typeof simuladorEmMemoria>[0] = {}) {
  const sim = simuladorEmMemoria(roteiros)
  const fila: MensagemSaida[] = []
  const ambiente = {
    ...env,
    MILLIONSEND_API_KEY: 'simulador',
    EMAIL_REMETENTE: 'Leilões <leiloes@exemplo.invalid>',
    MILLIONSEND_BASE_URL: 'https://simulador.teste/millionsend',
    FILA_NOTIFICAR: { send: vi.fn(async (m: MensagemSaida) => void fila.push(m)) },
  } as unknown as AmbienteDoMotor
  const alertas = criarModulo({ avaliar: avaliarCompatibilidadeFalsa, fetch: sim.fetch })
  const emails = async () =>
    (
      (await (await sim.fetch('https://simulador.teste/millionsend/emails')).json()) as {
        data: EmailRecebido[]
      }
    ).data
  return { sim, fila, ambiente, alertas, emails }
}

async function pessoaComNovidade() {
  const d1 = bancoDeTeste()
  const usuarioId = await criarUsuarioDeTeste(d1)
  await gravarPreferencias(d1, usuarioId, { frequencia: 'imediato' })
  const [imovelId] = await criarImoveis(d1, [{ bairro: 'CENTRO' }])
  await registrarItensDeAlerta(
    d1,
    usuarioId,
    [{ imovelId: imovelId!, motivo: 'novo' }],
    new Date(JANELA - 60_000),
  )
  return usuarioId
}

describe('rotina de alertas até o e-mail', () => {
  it('a rotina enfileira; o envio sai uma vez, com descadastro de um clique e Idempotency-Key', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const usuarioId = await pessoaComNovidade()
    const { fila, ambiente, alertas, emails } = montagem()

    await alertas.rotina!({ ...contexto(ambiente), agendadoPara: JANELA })
    const minhas = fila.filter((m) => m.dados.destinoId === usuarioId)
    expect(minhas).toHaveLength(1)
    const msg = minhas[0]!

    await alertas.consumir!('notificar', msg, contexto(ambiente), ENTREGA)
    await alertas.consumir!('notificar', msg, contexto(ambiente), { id: 'm1', tentativa: 2 })

    const recebidos = (await emails()).filter(
      (e) => e.chaveDeIdempotencia === msg.chaveIdempotencia,
    )
    expect(recebidos).toHaveLength(1)
    const url = `http://localhost:3000/api/descadastro?token=${await tokenDeDescadastro(env.DB, usuarioId)}`
    expect(recebidos[0]!.cabecalhos).toEqual(cabecalhosDeDescadastro(url))
    expect(recebidos[0]!.assunto).toBe('Novidades no seu perfil: 1 imóvel')
    expect(recebidos[0]!.html).toContain(url.replace(/&/g, '&amp;'))
    expect(recebidos[0]!.html).not.toMatch(/<img|<script/i)
    expect(
      await global(env.DB).primeiro(
        notificacao,
        eq(notificacao.chaveIdempotencia, msg.chaveIdempotencia),
      ),
    ).toMatchObject({
      status: 'enviado',
      modelo: 'alerta_imediato',
      destinoTipo: 'usuario',
      destinoId: usuarioId,
    })
  })

  it('descadastro depois de a mensagem entrar na fila: não envia', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const usuarioId = await pessoaComNovidade()
    const { fila, ambiente, alertas, emails } = montagem()
    await alertas.rotina!({ ...contexto(ambiente), agendadoPara: JANELA })
    const msg = fila.find((m) => m.dados.destinoId === usuarioId)!

    await descadastrarPorToken(env.DB, await tokenDeDescadastro(env.DB, usuarioId))
    await alertas.consumir!('notificar', msg, contexto(ambiente), ENTREGA)
    expect(await emails()).toEqual([])
  })

  it('suprimido no provedor não vira erro; temporário lança e a nova tentativa envia uma vez', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const suprimida = await pessoaComNovidade()
    const instavel = await pessoaComNovidade()
    const emailDe = async (u: string) => (await doUsuario(env.DB, u).eu())!.email
    const { fila, ambiente, alertas, emails } = montagem({
      roteiros: {
        millionsend: [
          { para: await emailDe(suprimida), falha: 'suprimido' },
          { para: await emailDe(instavel), falha: 'temporario', vezes: 1 },
        ],
      },
    })
    await alertas.rotina!({ ...contexto(ambiente), agendadoPara: JANELA })
    const msgDe = (u: string) => fila.find((m) => m.dados.destinoId === u)!

    await alertas.consumir!('notificar', msgDe(suprimida), contexto(ambiente), ENTREGA)
    expect(
      await global(env.DB).primeiro(
        notificacao,
        eq(notificacao.chaveIdempotencia, msgDe(suprimida).chaveIdempotencia),
      ),
    ).toMatchObject({ status: 'suprimido' })

    await expect(
      alertas.consumir!('notificar', msgDe(instavel), contexto(ambiente), ENTREGA),
    ).rejects.toThrow()
    await alertas.consumir!('notificar', msgDe(instavel), contexto(ambiente), {
      id: 'm1',
      tentativa: 2,
    })
    await alertas.consumir!('notificar', msgDe(instavel), contexto(ambiente), {
      id: 'm1',
      tentativa: 3,
    })
    const enviados = (await emails()).filter(
      (e) => e.chaveDeIdempotencia === msgDe(instavel).chaveIdempotencia,
    )
    expect(enviados).toHaveLength(1)
  })
})
