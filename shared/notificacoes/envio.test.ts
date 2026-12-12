// Envio da fila `notificar` com a MillionSend simulada (nenhum teste chama a API real) e a trava de
// idempotência (notificacoes.md §6: reprocessar a fila não duplica envio).
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { MensagemSaida } from '../contratos/portas'
import { global } from '../db/dono'
import { notificacao } from '../db/schema'
import { enviarNotificacao } from './envio'

const AMBIENTE = {
  ...env,
  MILLIONSEND_API_KEY: 'ms_chave_de_teste',
  EMAIL_REMETENTE: 'Leilões <leiloes@exemplo.invalid>',
}

let contador = 0
function mensagem(dados: Partial<MensagemSaida> = {}): MensagemSaida {
  contador += 1
  return {
    destino: `pessoa${contador}@exemplo.invalid`,
    modelo: 'convite',
    dados: { destinoTipo: 'convite', destinoId: `cnv_${contador}` },
    chaveIdempotencia: `convite:cnv_${contador}`,
    ...dados,
  }
}

function simular(resposta: () => Response) {
  return vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () =>
    resposta(),
  )
}

const linha = (chave: string) =>
  global(env.DB).primeiro(notificacao, eq(notificacao.chaveIdempotencia, chave))

describe('enviarNotificacao', () => {
  it('envia pelo provedor com a chave de idempotência e registra', async () => {
    const pedir = simular(() => Response.json({ id: 'ms-1' }))
    const msg = mensagem()

    expect(
      await enviarNotificacao(AMBIENTE, msg, { fetch: pedir as unknown as typeof fetch }),
    ).toBe('enviado')

    const [url, init] = pedir.mock.calls[0]!
    expect(url).toBe('https://millionsend.teste/emails')
    expect(init?.headers).toMatchObject({ 'Idempotency-Key': msg.chaveIdempotencia })
    const corpo = JSON.parse(init?.body as string) as Record<string, string>
    expect(corpo.to).toBe(msg.destino)
    expect(corpo.subject).toBe('Sua vaga abriu: crie sua conta')
    expect(corpo.text).toContain('http://localhost:3000/entrar')
    expect(await linha(msg.chaveIdempotencia)).toMatchObject({
      destinoTipo: 'convite',
      destinoId: msg.dados.destinoId,
      status: 'enviado',
      erro: null,
    })
  })

  it('reprocessar a mesma mensagem não envia de novo', async () => {
    const pedir = simular(() => Response.json({ id: 'ms-2' }))
    const msg = mensagem()
    const opcoes = { fetch: pedir as unknown as typeof fetch }

    await enviarNotificacao(AMBIENTE, msg, opcoes)
    expect(await enviarNotificacao(AMBIENTE, msg, opcoes)).toBe('repetido')
    expect(await enviarNotificacao(AMBIENTE, msg, opcoes)).toBe('repetido')

    expect(pedir).toHaveBeenCalledTimes(1)
    expect(
      await global(env.DB).contar(
        notificacao,
        eq(notificacao.chaveIdempotencia, msg.chaveIdempotencia),
      ),
    ).toBe(1)
  })

  it('falha temporária grava o erro e lança; a nova tentativa envia', async () => {
    const msg = mensagem()
    const fora = simular(() => new Response('fora do ar', { status: 503 }))
    await expect(
      enviarNotificacao(AMBIENTE, msg, { fetch: fora as unknown as typeof fetch }),
    ).rejects.toThrow()
    expect(await linha(msg.chaveIdempotencia)).toMatchObject({ status: 'falhou' })

    const ok = simular(() => Response.json({ id: 'ms-3' }))
    expect(await enviarNotificacao(AMBIENTE, msg, { fetch: ok as unknown as typeof fetch })).toBe(
      'enviado',
    )
    expect(await linha(msg.chaveIdempotencia)).toMatchObject({ status: 'enviado', erro: null })
  })

  it('destinatário suprimido não vira erro nem é tentado de novo', async () => {
    const msg = mensagem()
    const notifier = {
      canal: 'email' as const,
      enviar: vi.fn(async () => ({ id: 'x', status: 'suprimido' as const })),
    }
    expect(await enviarNotificacao(AMBIENTE, msg, { notifier })).toBe('suprimido')
    expect(await enviarNotificacao(AMBIENTE, msg, { notifier })).toBe('repetido')
    expect(notifier.enviar).toHaveBeenCalledTimes(1)
  })

  it('sem a configuração do e-mail, falha com mensagem clara', async () => {
    const msg = mensagem()
    await expect(enviarNotificacao(env, msg)).rejects.toThrow(/MILLIONSEND_API_KEY/)
  })

  it('modelo que ainda não existe e WhatsApp (M1) falham sem enviar', async () => {
    const pedir = simular(() => Response.json({ id: 'ms-4' }))
    const opcoes = { fetch: pedir as unknown as typeof fetch }
    await expect(
      enviarNotificacao(AMBIENTE, mensagem({ modelo: 'resumo_diario' }), opcoes),
    ).rejects.toThrow(/ainda não existe/)
    await expect(
      enviarNotificacao(AMBIENTE, mensagem({ destino: '+5511999999999' }), opcoes),
    ).rejects.toThrow(/WhatsApp/)
    expect(pedir).not.toHaveBeenCalled()
  })
})
