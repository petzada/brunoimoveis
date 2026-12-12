// Prova o caminho que as frentes da fatia 2 usam nos testes do pool `workers`: o endereço vem de
// `enderecoDaIa(env)` (vitest.config.mts) e o `fetch` do simulador em memória responde, sem rede.
import Anthropic from '@anthropic-ai/sdk'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { simuladorEmMemoria } from '../../simulador/src/memoria'
import type { AmbienteComum } from './ambiente'
import { enderecoDaIa } from './ia'

describe('IA simulada no pool workers', () => {
  it('o SDK da Anthropic fala com o simulador pelo endereço do ambiente de teste', async () => {
    const ambiente = env as unknown as AmbienteComum
    const sim = simuladorEmMemoria()
    const cliente = new Anthropic({
      apiKey: ambiente.ANTHROPIC_API_KEY ?? '',
      baseURL: enderecoDaIa(ambiente, 'anthropic'),
      fetch: sim.fetch,
      maxRetries: 0,
    })
    const resposta = await cliente.messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 100,
      messages: [{ role: 'user', content: 'Olá.' }],
    })
    expect(resposta.content[0]).toMatchObject({ type: 'text' })
    expect(sim.pedidos()[0]?.url).toBe('https://simulador.teste/anthropic/v1/messages')
  })
})
