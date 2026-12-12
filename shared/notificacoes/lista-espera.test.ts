// Lista de espera (H4, notificacoes.md §4) e convites (`convidar`). A fila `notificar` é observada,
// e nenhum e-mail sai daqui (quem envia é o motor).
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { podeCriarConta } from '../auth'
import { VERSAO_ACEITE_LISTA } from '../contratos/aceite'
import type { MensagemSaida } from '../contratos/portas'
import { global } from '../db/dono'
import { convite, listaEspera, rastreioEvento } from '../db/schema'
import { gravarFlag } from '../flags'
import { convidar } from './convites'
import { inscreverNaListaDeEspera, normalizarEmail } from './lista-espera'

function ambienteComFila() {
  const enviadas: MensagemSaida[] = []
  const send = vi.fn(async (msg: MensagemSaida) => {
    enviadas.push(msg)
  })
  return { ambiente: { DB: env.DB, FILA_NOTIFICAR: { send } } as never, enviadas, send }
}

let contador = 0
const emailNovo = () => `pessoa.${++contador}@exemplo.invalid`

describe('lista de espera', () => {
  it('inscreve em minúsculas, grava o aceite e enfileira a confirmação', async () => {
    const { ambiente, enviadas } = ambienteComFila()
    const email = emailNovo()
    const agora = new Date('2026-12-12T15:00:00.000Z')
    const eventosAntes = await global(env.DB).contar(
      rastreioEvento,
      eq(rastreioEvento.nome, 'lista_espera_inscrito'),
    )

    const resultado = await inscreverNaListaDeEspera(
      ambiente,
      { email: `  ${email.toUpperCase()} `, aceiteVersao: VERSAO_ACEITE_LISTA },
      agora,
    )

    expect(resultado).toEqual({ criado: true, desde: agora.toISOString() })
    const linha = await global(env.DB).primeiro(listaEspera, eq(listaEspera.email, email))
    expect(linha).toMatchObject({
      email,
      aceiteVersao: VERSAO_ACEITE_LISTA,
      aceiteEm: agora.toISOString(),
      convidadoEm: null,
    })
    expect(enviadas).toEqual([
      {
        destino: email,
        modelo: 'lista_espera',
        dados: { destinoTipo: 'lista_espera', destinoId: linha!.id, desde: agora.toISOString() },
        chaveIdempotencia: `lista_espera:${linha!.id}`,
      },
    ])
    // Evento anônimo, sem o e-mail.
    const eventos = await global(env.DB).selecionar(
      rastreioEvento,
      eq(rastreioEvento.nome, 'lista_espera_inscrito'),
    )
    expect(eventos).toHaveLength(eventosAntes + 1)
    expect(JSON.stringify(eventos)).not.toContain(email)
  })

  it('repetir o e-mail devolve "na lista desde" sem gravar nem enviar de novo', async () => {
    const { ambiente, send } = ambienteComFila()
    const email = emailNovo()
    const primeira = await inscreverNaListaDeEspera(
      ambiente,
      { email, aceiteVersao: 'v1' },
      new Date('2026-12-01T10:00:00.000Z'),
    )
    const repetida = await inscreverNaListaDeEspera(
      ambiente,
      { email: email.toUpperCase(), aceiteVersao: 'v2' },
      new Date('2026-12-12T10:00:00.000Z'),
    )

    expect(repetida).toEqual({ criado: false, desde: primeira.desde })
    expect(send).toHaveBeenCalledTimes(1)
    expect(await global(env.DB).contar(listaEspera, eq(listaEspera.email, email))).toBe(1)
    expect(await global(env.DB).primeiro(listaEspera, eq(listaEspera.email, email))).toMatchObject({
      aceiteVersao: 'v1',
    })
  })

  it('recusa e-mail inválido e aceite sem versão', async () => {
    const { ambiente, send } = ambienteComFila()
    for (const entrada of [
      { email: 'ana@gmail', aceiteVersao: 'v1' },
      { email: '', aceiteVersao: 'v1' },
      { email: emailNovo(), aceiteVersao: '  ' },
      { email: emailNovo() } as never,
    ]) {
      await expect(inscreverNaListaDeEspera(ambiente, entrada)).rejects.toBeInstanceOf(z.ZodError)
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('se a fila falha, a inscrição volta atrás', async () => {
    const email = emailNovo()
    const ambiente = {
      DB: env.DB,
      FILA_NOTIFICAR: { send: vi.fn(async () => Promise.reject(new Error('fila fora'))) },
    } as never
    await expect(inscreverNaListaDeEspera(ambiente, { email, aceiteVersao: 'v1' })).rejects.toThrow(
      'fila fora',
    )
    expect(await global(env.DB).contar(listaEspera, eq(listaEspera.email, email))).toBe(0)
  })

  it('normaliza o e-mail', () => {
    expect(normalizarEmail('  Ana@Exemplo.COM ')).toBe('ana@exemplo.com')
  })
})

describe('convidar', () => {
  it('cria o convite, marca a lista e enfileira o e-mail; a trava passa a aceitar o e-mail', async () => {
    const { ambiente, enviadas } = ambienteComFila()
    const email = emailNovo()
    await inscreverNaListaDeEspera(ambiente, { email, aceiteVersao: 'v1' })
    await gravarFlag(env.DB, 'trava_convite', { ligada: true }, 'usr_fundador')
    expect(await podeCriarConta(env, email)).toBe(false)

    const agora = new Date('2026-12-12T18:00:00.000Z')
    const resultado = await convidar(email.toUpperCase(), ambiente, 'usr_fundador', agora)

    expect(resultado.jaConvidado).toBe(false)
    expect(
      await global(env.DB).primeiro(convite, eq(convite.id, resultado.conviteId)),
    ).toMatchObject({ email, criadoPor: 'usr_fundador', usadoPor: null, expiraEm: null })
    expect(await global(env.DB).primeiro(listaEspera, eq(listaEspera.email, email))).toMatchObject({
      convidadoEm: agora.toISOString(),
    })
    expect(enviadas.at(-1)).toEqual({
      destino: email,
      modelo: 'convite',
      dados: { destinoTipo: 'convite', destinoId: resultado.conviteId },
      chaveIdempotencia: `convite:${resultado.conviteId}`,
    })
    expect(await podeCriarConta(env, email)).toBe(true)
  })

  it('convidar de novo não cria nem reenvia', async () => {
    const { ambiente, send } = ambienteComFila()
    const email = emailNovo()
    const primeiro = await convidar(email, ambiente)
    const segundo = await convidar(email, ambiente)
    expect(segundo).toEqual({ conviteId: primeiro.conviteId, jaConvidado: true })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('convida quem não está na lista e recusa e-mail inválido', async () => {
    const { ambiente } = ambienteComFila()
    expect((await convidar(emailNovo(), ambiente)).jaConvidado).toBe(false)
    await expect(convidar('sem-arroba', ambiente)).rejects.toBeInstanceOf(z.ZodError)
  })

  it('se a fila falha, o convite volta atrás', async () => {
    const email = emailNovo()
    const ambiente = {
      DB: env.DB,
      FILA_NOTIFICAR: { send: vi.fn(async () => Promise.reject(new Error('fila fora'))) },
    } as never
    await expect(convidar(email, ambiente)).rejects.toThrow('fila fora')
    expect(await global(env.DB).contar(convite, eq(convite.email, email))).toBe(0)
  })
})
