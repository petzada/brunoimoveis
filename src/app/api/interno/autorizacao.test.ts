// Autorização das rotas `/api/interno/*` (D35): sem login → 401; papel `usuario` → 404 (não revela
// que a rota existe); especialista e fundador passam; mutação vinda de outra origem → 403 (CSRF),
// antes até de olhar a sessão. Os tratadores são trocados por espiões: o que eles fazem está em
// src/componentes/interno/servidor/rotas.workers.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/ambiente', () => ({ ambiente: () => ({ URL_BASE: 'http://localhost:3000' }) }))

const sessaoFalsa = vi.hoisted(() => ({ papel: null as string | null }))
vi.mock('@/lib/auth', () => ({
  obterAuth: () => ({
    api: {
      getSession: async () =>
        sessaoFalsa.papel === null
          ? null
          : {
              user: {
                id: 'usr_teste',
                name: 'Pessoa Teste',
                email: 'pessoa@teste.invalid',
                image: null,
                papel: sessaoFalsa.papel,
              },
            },
    },
  }),
}))

const chamadas = vi.hoisted(() => [] as string[])
vi.mock('@/componentes/interno/servidor/rotas', () => {
  const espiao = (nome: string) => async () => {
    chamadas.push(nome)
    return Response.json({ ok: nome })
  }
  return {
    listarRevisoesRota: espiao('listarRevisoes'),
    verRevisaoRota: espiao('verRevisao'),
    corrigirRevisaoRota: espiao('corrigirRevisao'),
    filaRota: espiao('fila'),
    custoIaRota: espiao('custoIa'),
  }
})

const revisoes = await import('./revisoes/route')
const revisao = await import('./revisoes/[id]/route')
const correcao = await import('./revisoes/[id]/correcao/route')
const fila = await import('./fila/route')
const custoIa = await import('./custo-ia/route')

type Manipulador = (requisicao: Request, contexto: never) => Promise<Response>

const contexto = { params: Promise.resolve({ id: 'rev_1' }) } as never

const ROTAS: { nome: string; metodo: 'GET' | 'POST'; caminho: string; rota: Manipulador }[] = [
  { nome: 'listarRevisoes', metodo: 'GET', caminho: '/api/interno/revisoes', rota: revisoes.GET },
  { nome: 'verRevisao', metodo: 'GET', caminho: '/api/interno/revisoes/rev_1', rota: revisao.GET },
  {
    nome: 'corrigirRevisao',
    metodo: 'POST',
    caminho: '/api/interno/revisoes/rev_1/correcao',
    rota: correcao.POST,
  },
  { nome: 'fila', metodo: 'GET', caminho: '/api/interno/fila', rota: fila.GET },
  { nome: 'custoIa', metodo: 'GET', caminho: '/api/interno/custo-ia', rota: custoIa.GET },
]

function pedido(metodo: string, caminho: string, cabecalhos: Record<string, string> = {}) {
  return new Request(`http://localhost:3000${caminho}`, {
    method: metodo,
    headers: { 'sec-fetch-site': 'same-origin', ...cabecalhos },
    body: metodo === 'POST' ? JSON.stringify({ valor: 'ocupado' }) : undefined,
  })
}

beforeEach(() => {
  chamadas.length = 0
  sessaoFalsa.papel = null
})

describe.each(ROTAS)('$metodo $caminho', ({ nome, metodo, caminho, rota }) => {
  it('sem login → 401', async () => {
    const resposta = await rota(pedido(metodo, caminho), contexto)
    expect(resposta.status).toBe(401)
    expect(chamadas).toEqual([])
  })

  it('papel usuario → 404', async () => {
    sessaoFalsa.papel = 'usuario'
    const resposta = await rota(pedido(metodo, caminho), contexto)
    expect(resposta.status).toBe(404)
    expect(resposta.headers.get('Cache-Control')).toBe('no-store')
    expect(chamadas).toEqual([])
  })

  it.each(['especialista', 'fundador'])('papel %s passa', async (papel) => {
    sessaoFalsa.papel = papel
    const resposta = await rota(pedido(metodo, caminho), contexto)
    expect(resposta.status).toBe(200)
    expect(chamadas).toEqual([nome])
  })

  if (metodo === 'POST') {
    it.each(['same-site', 'cross-site', 'none'])(
      'mutação com Sec-Fetch-Site %s → 403, mesmo para o fundador',
      async (site) => {
        sessaoFalsa.papel = 'fundador'
        const resposta = await rota(pedido(metodo, caminho, { 'sec-fetch-site': site }), contexto)
        expect(resposta.status).toBe(403)
        expect(chamadas).toEqual([])
      },
    )

    it('mutação com Origin de outro site (navegador sem Sec-Fetch-Site) → 403', async () => {
      sessaoFalsa.papel = 'fundador'
      const requisicao = new Request(`http://localhost:3000${caminho}`, {
        method: 'POST',
        headers: { origin: 'https://malicioso.invalid' },
        body: '{}',
      })
      expect((await rota(requisicao, contexto)).status).toBe(403)
      expect(chamadas).toEqual([])
    })
  }
})
