import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DESTINO, ORIGEM, gerarTokens } from './tokens.mjs'

describe('tokens do design', () => {
  it('src/app/tokens.css está em dia com docs/telas/tokens.css (rode node scripts/tokens.mjs)', () => {
    const esperado = gerarTokens(readFileSync(ORIGEM, 'utf8')).replace(/\r\n/g, '\n')
    expect(readFileSync(DESTINO, 'utf8').replace(/\r\n/g, '\n')).toBe(esperado)
  })
})
