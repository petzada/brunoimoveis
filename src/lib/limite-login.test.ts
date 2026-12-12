import { describe, expect, it } from 'vitest'
import { recusaDoLimiteDoLogin, type LimiteDoBinding } from './limite-login'

/** O binding `ratelimit` da Cloudflare simulado: `maximo` por chave. */
function bindingSimulado(maximo = 5): LimiteDoBinding {
  const contagem = new Map<string, number>()
  return {
    async limit({ key }) {
      const vezes = (contagem.get(key) ?? 0) + 1
      contagem.set(key, vezes)
      return { success: vezes <= maximo }
    },
  }
}

function pedirLink(email: string, ip: string): Request {
  return new Request('https://leiloes.exemplo.invalid/api/auth/sign-in/magic-link', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify({ email, callbackURL: '/inicio' }),
  })
}

describe('limite do link mágico (Z.4)', () => {
  it('o mesmo e-mail pedido de muitos IPs para no sexto pedido', async () => {
    const limite = bindingSimulado()
    const status: (number | null)[] = []
    for (let i = 1; i <= 6; i++) {
      const recusa = await recusaDoLimiteDoLogin(
        pedirLink('Alvo@Exemplo.invalid ', `198.51.100.${i}`),
        limite,
      )
      status.push(recusa?.status ?? null)
    }
    expect(status).toEqual([null, null, null, null, null, 429])
  })

  it('o mesmo IP com e-mails diferentes também para', async () => {
    const limite = bindingSimulado()
    const recusas = []
    for (let i = 1; i <= 6; i++) {
      recusas.push(
        await recusaDoLimiteDoLogin(pedirLink(`p${i}@exemplo.invalid`, '203.0.113.5'), limite),
      )
    }
    expect(recusas.slice(0, 5).every((r) => r === null)).toBe(true)
    expect(recusas[5]?.status).toBe(429)
  })

  it('o corpo continua legível para o Better Auth e outras rotas não contam', async () => {
    const limite = bindingSimulado(0)
    const pedido = pedirLink('alguem@exemplo.invalid', '203.0.113.6')
    expect(await recusaDoLimiteDoLogin(pedido, bindingSimulado())).toBeNull()
    expect(await pedido.json()).toMatchObject({ email: 'alguem@exemplo.invalid' })
    const sessao = new Request('https://leiloes.exemplo.invalid/api/auth/get-session')
    expect(await recusaDoLimiteDoLogin(sessao, limite)).toBeNull()
  })
})
