import { describe, expect, it } from 'vitest'
import robotsCaixa from '../../fixtures/coleta/robots-caixa.sintetico.txt?raw'
import { lerRobots, permitidoPeloRobots, regrasDaResposta } from './robots'

describe('robots.txt', () => {
  it('o da Caixa libera o CSV e bloqueia o login', () => {
    const regras = lerRobots(robotsCaixa)
    expect(permitidoPeloRobots(regras, '/listaweb/Lista_imoveis_SP.csv')).toBe(true)
    expect(permitidoPeloRobots(regras, '/login')).toBe(false)
  })

  it('o grupo com o nosso nome vence o grupo *', () => {
    const regras = lerRobots(
      'User-agent: *\nDisallow:\n\nUser-agent: OutroBot\nUser-agent: LeiloesBot\nDisallow: /listaweb/\n',
    )
    expect(permitidoPeloRobots(regras, '/listaweb/Lista_imoveis_SP.csv')).toBe(false)
    expect(permitidoPeloRobots(regras, '/editais/x.pdf')).toBe(true)
  })

  it('regra mais longa vence; curingas * e $', () => {
    const regras = lerRobots(
      'User-agent: *\nDisallow: /\nAllow: /listaweb/\nDisallow: /*.asp$\n# comentário\n',
    )
    expect(permitidoPeloRobots(regras, '/listaweb/Lista_imoveis_SP.csv')).toBe(true)
    expect(permitidoPeloRobots(regras, '/sistema/detalhe.asp')).toBe(false)
    expect(permitidoPeloRobots(regras, '/editais/x.pdf')).toBe(false)
  })

  it('404 libera tudo; 5xx bloqueia tudo', async () => {
    const semRobots = await regrasDaResposta(new Response('', { status: 404 }))
    expect(permitidoPeloRobots(semRobots, '/listaweb/x.csv')).toBe(true)
    const inacessivel = await regrasDaResposta(new Response('', { status: 503 }))
    expect(permitidoPeloRobots(inacessivel, '/listaweb/x.csv')).toBe(false)
  })
})
