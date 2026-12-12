import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./ambiente', () => ({ ambiente: () => ({}) }))
vi.mock('./auth', () => ({ obterAuth: () => ({}) }))

const { destinoSeguro } = await import('./sessao')

describe('destino depois do login', () => {
  it('só caminho interno', () => {
    expect(destinoSeguro('/feed?x=1')).toBe('/feed?x=1')
    expect(destinoSeguro('//malicioso.invalid')).toBe('/inicio')
    expect(destinoSeguro('/\\malicioso.invalid')).toBe('/inicio')
    expect(destinoSeguro('https://malicioso.invalid')).toBe('/inicio')
    expect(destinoSeguro(null)).toBe('/inicio')
  })
})
