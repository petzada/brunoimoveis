// Modelos de e-mail da fatia 1 (lista de espera e convite).
import { describe, expect, it } from 'vitest'
import { AVISO_LEGAL, dataEmSaoPaulo, modeloPronto, montarEmail } from './index'

const CONTEXTO = { urlBase: 'https://leiloes.exemplo.invalid/' }

describe('modelos de e-mail', () => {
  it('lista de espera: data em São Paulo, link do glossário e aviso legal', () => {
    // 01:30 UTC do dia 13 ainda é dia 12 em São Paulo.
    const email = montarEmail('lista_espera', { desde: '2026-12-13T01:30:00.000Z' }, CONTEXTO)
    expect(email.assunto).toBe('Você está na lista de espera')
    expect(email.texto).toContain('desde 12/12/2026')
    expect(email.texto).toContain('https://leiloes.exemplo.invalid/glossario')
    expect(email.texto.trimEnd().endsWith(AVISO_LEGAL)).toBe(true)
    expect(email.html).toContain('<!doctype html>')
  })

  it('convite: link de cadastro, sem recomendação de compra', () => {
    const email = montarEmail('convite', {}, CONTEXTO)
    expect(email.texto).toContain('https://leiloes.exemplo.invalid/entrar')
    expect(email.texto).toContain(AVISO_LEGAL)
    expect(email.texto.toLowerCase()).not.toMatch(/recomendamos|compre /)
  })

  it('modelos ainda não feitos lançam', () => {
    expect(modeloPronto('convite')).toBe(true)
    expect(modeloPronto('alerta_imediato')).toBe(false)
    expect(() => montarEmail('alerta_imediato', {}, CONTEXTO)).toThrow(/H3/)
  })

  it('formata a data no fuso de São Paulo', () => {
    expect(dataEmSaoPaulo('2026-01-01T02:59:00.000Z')).toBe('31/12/2025')
  })
})
