// `POST /api/lista-espera` no runtime dos Workers, com o D1 de teste e a fila observada.
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { limitador } from '@/lib/limite'
import { tratarListaDeEspera, type AmbienteDaListaDeEspera } from './tratar'

let contador = 0
const emailNovo = () => `rota.${++contador}@exemplo.invalid`

function ambiente(extra: Partial<AmbienteDaListaDeEspera> = {}) {
  const send = vi.fn(async () => {})
  return {
    ambiente: {
      DB: env.DB,
      URL_BASE: 'http://localhost:3000',
      FILA_NOTIFICAR: { send },
      ...extra,
    } as unknown as AmbienteDaListaDeEspera,
    send,
  }
}

function pedido(corpo: unknown, cabecalhos: Record<string, string> = {}): Request {
  return new Request('http://localhost:3000/api/lista-espera', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'same-origin',
      'cf-connecting-ip': '203.0.113.7',
      ...cabecalhos,
    },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  })
}

const semLimite = () => ({ limite: limitador(1_000, 60_000) })

describe('POST /api/lista-espera', () => {
  it('201 na primeira vez, 200 com "desde" ao repetir', async () => {
    const { ambiente: amb, send } = ambiente()
    const email = emailNovo()
    const agora = new Date('2026-12-12T15:00:00.000Z')

    const primeira = await tratarListaDeEspera(pedido({ email, aceiteVersao: '2026-12-12' }), amb, {
      ...semLimite(),
      agora,
    })
    expect(primeira.status).toBe(201)
    expect(primeira.headers.get('Cache-Control')).toBe('no-store')
    expect(await primeira.json()).toEqual({ criado: true, desde: agora.toISOString() })

    const repetida = await tratarListaDeEspera(
      pedido({ email: email.toUpperCase(), aceiteVersao: '2026-12-12' }),
      amb,
      semLimite(),
    )
    expect(repetida.status).toBe(200)
    expect(await repetida.json()).toEqual({ criado: false, desde: agora.toISOString() })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('400 com o campo para e-mail inválido, aceite ausente ou corpo que não é JSON', async () => {
    const { ambiente: amb, send } = ambiente()
    const invalido = await tratarListaDeEspera(
      pedido({ email: 'ana@gmail', aceiteVersao: 'v1' }),
      amb,
      semLimite(),
    )
    expect(invalido.status).toBe(400)
    expect(await invalido.json()).toEqual({ erro: 'E-mail inválido.', campo: 'email' })

    const semAceite = await tratarListaDeEspera(pedido({ email: emailNovo() }), amb, semLimite())
    expect(semAceite.status).toBe(400)
    expect(await semAceite.json()).toMatchObject({ campo: 'aceiteVersao' })

    const quebrado = await tratarListaDeEspera(pedido('{ não é json'), amb, semLimite())
    expect(quebrado.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it('413 para corpo acima de 64 KiB (pedido #91, P5)', async () => {
    const { ambiente: amb, send } = ambiente()
    const grande = await tratarListaDeEspera(
      pedido({ email: emailNovo(), aceiteVersao: '2026-12-12', lixo: 'a'.repeat(70 * 1024) }),
      amb,
      semLimite(),
    )
    expect(grande.status).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })

  it('429 a partir do sexto pedido no minuto pelo mesmo IP (limite em memória)', async () => {
    const { ambiente: amb } = ambiente()
    const limite = limitador(5, 60_000)
    const status: number[] = []
    for (let i = 0; i < 6; i++) {
      const resposta = await tratarListaDeEspera(
        pedido({ email: emailNovo(), aceiteVersao: 'v1' }),
        amb,
        { limite },
      )
      status.push(resposta.status)
    }
    expect(status).toEqual([201, 201, 201, 201, 201, 429])

    // Outro IP continua passando.
    const outro = await tratarListaDeEspera(
      pedido({ email: emailNovo(), aceiteVersao: 'v1' }, { 'cf-connecting-ip': '198.51.100.9' }),
      amb,
      { limite },
    )
    expect(outro.status).toBe(201)
  })

  it('usa o binding LIMITE_LISTA_ESPERA quando existe', async () => {
    const limit = vi.fn(async () => ({ success: false }))
    const { ambiente: amb, send } = ambiente({ LIMITE_LISTA_ESPERA: { limit } })
    const resposta = await tratarListaDeEspera(
      pedido({ email: emailNovo(), aceiteVersao: 'v1' }),
      amb,
      semLimite(),
    )
    expect(resposta.status).toBe(429)
    expect(limit).toHaveBeenCalledWith({ key: 'lista-espera:203.0.113.7' })
    expect(send).not.toHaveBeenCalled()
  })

  it('403 para pedido de outro site', async () => {
    const { ambiente: amb, send } = ambiente()
    const resposta = await tratarListaDeEspera(
      pedido({ email: emailNovo(), aceiteVersao: 'v1' }, { 'Sec-Fetch-Site': 'cross-site' }),
      amb,
      semLimite(),
    )
    expect(resposta.status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })
})
