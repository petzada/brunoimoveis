import { describe, expect, it } from 'vitest'
import { emailDoLinkMagico } from './link-magico'

describe('e-mail do link mágico (provisório)', () => {
  it('leva o link e a validade, sem HTML próprio', () => {
    const email = emailDoLinkMagico(
      'a@exemplo.invalid',
      'http://localhost:3000/api/auth/magic-link/verify?token=x',
    )
    expect(email.para).toBe('a@exemplo.invalid')
    expect(email.texto).toContain('http://localhost:3000/api/auth/magic-link/verify?token=x')
    expect(email.texto).toContain('15 minutos')
    expect(email.html).toBeUndefined()
  })
})
