import { describe, expect, it } from 'vitest'
import robotsCaixa from '../../fixtures/coleta/robots-caixa.sintetico.txt?raw'
import { criarLeitorDeRobots, lerRobots, permitidoPeloRobots, regrasDaResposta } from './robots'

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

describe('criarLeitorDeRobots', () => {
  it('lê uma vez por origem e relê depois da validade; 5xx lança e não fica guardado', async () => {
    let relogio = 0
    const pedidos: string[] = []
    let status = 503
    const buscar = async (url: string) => {
      pedidos.push(url)
      return new Response('User-agent: *\nDisallow: /x\n', { status })
    }
    const ler = criarLeitorDeRobots({ validadeMs: 1000, agora: () => relogio })
    await expect(ler(buscar, 'https://a.teste/qualquer/coisa.pdf')).rejects.toThrow(
      'robots.txt de a.teste respondeu 503',
    )
    status = 200
    const regras = await ler(buscar, 'https://a.teste/outra')
    expect(permitidoPeloRobots(regras, '/x')).toBe(false)
    await ler(buscar, 'https://a.teste/')
    expect(pedidos).toEqual(['https://a.teste/robots.txt', 'https://a.teste/robots.txt'])
    relogio = 1000
    await ler(buscar, 'https://a.teste/')
    expect(pedidos).toHaveLength(3)
  })
})
