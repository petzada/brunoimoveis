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

  it('caractere de controle ou barra invertida que o navegador apagaria não leva a outro site', () => {
    // O navegador tira TAB, CR e LF do endereço: "/\t/site" viraria "//site".
    expect(destinoSeguro('/\t/malicioso.invalid')).toBe('/inicio')
    expect(destinoSeguro('/\n/malicioso.invalid')).toBe('/inicio')
    expect(destinoSeguro('/\r/malicioso.invalid')).toBe('/inicio')
    expect(destinoSeguro('/x\\..\\..\\/malicioso.invalid')).toBe('/inicio')
    expect(destinoSeguro('/imovel/imv_1?perfil=prf_1#ficha')).toBe(
      '/imovel/imv_1?perfil=prf_1#ficha',
    )
  })
})
