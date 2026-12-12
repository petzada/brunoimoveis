import { describe, expect, it } from 'vitest'
import { ITENS, lerVars } from './credenciais.mjs'

describe('credenciais', () => {
  it('lê o formato do .dev.vars', () => {
    expect(lerVars('A="1"\n# x\nB = 2\r\nC=""')).toEqual({ A: '1', B: '2', C: '' })
  })

  it('lista os segredos de operacao.md §2', () => {
    const chaves = ITENS.map(([chave]) => chave)
    for (const chave of [
      'ANTHROPIC_API_KEY',
      'OPENROUTER_API_KEY',
      'SENTRY_DSN',
      'TELEGRAM_BOT_TOKEN',
    ]) {
      expect(chaves).toContain(chave)
    }
  })
})
