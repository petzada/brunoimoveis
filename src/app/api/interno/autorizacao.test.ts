// Autorização das rotas `/api/interno/*` (D35): sem login → 401; papel `usuario` → 404 (não revela
// que a rota existe); especialista e fundador passam, menos nas rotas só do fundador (flags e
// reprocessar), onde o especialista recebe 403; mutação vinda de outra origem → 403 (CSRF), antes
// até de olhar a sessão. O convite em massa (só fundador) depende do corpo: está no teste do tratador. Os tratadores são trocados por espiões: o que eles fazem está em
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

vi.mock('@/componentes/interno/servidor/rotas-painel', () => {
  const espiao = (nome: string) => async () => {
    chamadas.push(nome)
    return Response.json({ ok: nome })
  }
  return {
    listarPremissasRota: espiao('listarPremissas'),
    alterarPremissaRota: espiao('alterarPremissa'),
    listarRegrasRota: espiao('listarRegras'),
    alterarRegraRota: espiao('alterarRegra'),
    listarGlossarioRota: espiao('listarGlossario'),
    salvarTermoRota: espiao('salvarTermo'),
    apagarTermoRota: espiao('apagarTermo'),
    listarConvitesRota: espiao('listarConvites'),
    convidarRota: espiao('convidar'),
    listaDeEsperaRota: espiao('listaDeEspera'),
    listarFlagsRota: espiao('listarFlags'),
    alterarFlagRota: espiao('alterarFlag'),
    custosRota: espiao('custos'),
    metricasRota: espiao('metricas'),
    reprocessarRota: espiao('reprocessar'),
  }
})

const revisoes = await import('./revisoes/route')
const revisao = await import('./revisoes/[id]/route')
const correcao = await import('./revisoes/[id]/correcao/route')
const fila = await import('./fila/route')
const custoIa = await import('./custo-ia/route')
const premissas = await import('./premissas/route')
const premissa = await import('./premissas/[chave]/route')
const regras = await import('./regras-modalidade/route')
const regra = await import('./regras-modalidade/[modalidade]/route')
const glossario = await import('./glossario/route')
const termo = await import('./glossario/[chave]/route')
const convites = await import('./convites/route')
const listaEspera = await import('./lista-espera/route')
const flags = await import('./flags/route')
const flag = await import('./flags/[chave]/route')
const custos = await import('./custos/route')
const metricas = await import('./metricas/route')
const reprocessar = await import('./reprocessar/route')

type Manipulador = (requisicao: Request, contexto: never) => Promise<Response>

const contexto = {
  params: Promise.resolve({ id: 'rev_1', chave: 'x', modalidade: 'outra' }),
} as never

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE'

const ROTAS: {
  nome: string
  metodo: Metodo
  caminho: string
  rota: Manipulador
  soFundador?: boolean
}[] = [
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
  {
    nome: 'listarPremissas',
    metodo: 'GET',
    caminho: '/api/interno/premissas',
    rota: premissas.GET,
  },
  {
    nome: 'alterarPremissa',
    metodo: 'PUT',
    caminho: '/api/interno/premissas/x',
    rota: premissa.PUT,
  },
  {
    nome: 'listarRegras',
    metodo: 'GET',
    caminho: '/api/interno/regras-modalidade',
    rota: regras.GET,
  },
  {
    nome: 'alterarRegra',
    metodo: 'PUT',
    caminho: '/api/interno/regras-modalidade/outra',
    rota: regra.PUT,
  },
  {
    nome: 'listarGlossario',
    metodo: 'GET',
    caminho: '/api/interno/glossario',
    rota: glossario.GET,
  },
  { nome: 'salvarTermo', metodo: 'POST', caminho: '/api/interno/glossario', rota: glossario.POST },
  {
    nome: 'apagarTermo',
    metodo: 'DELETE',
    caminho: '/api/interno/glossario/x',
    rota: termo.DELETE,
  },
  { nome: 'listarConvites', metodo: 'GET', caminho: '/api/interno/convites', rota: convites.GET },
  { nome: 'convidar', metodo: 'POST', caminho: '/api/interno/convites', rota: convites.POST },
  {
    nome: 'listaDeEspera',
    metodo: 'GET',
    caminho: '/api/interno/lista-espera',
    rota: listaEspera.GET,
  },
  {
    nome: 'listarFlags',
    metodo: 'GET',
    caminho: '/api/interno/flags',
    rota: flags.GET,
    soFundador: true,
  },
  {
    nome: 'alterarFlag',
    metodo: 'PUT',
    caminho: '/api/interno/flags/x',
    rota: flag.PUT,
    soFundador: true,
  },
  { nome: 'custos', metodo: 'GET', caminho: '/api/interno/custos', rota: custos.GET },
  { nome: 'metricas', metodo: 'GET', caminho: '/api/interno/metricas', rota: metricas.GET },
  {
    nome: 'reprocessar',
    metodo: 'POST',
    caminho: '/api/interno/reprocessar',
    rota: reprocessar.POST,
    soFundador: true,
  },
]

function pedido(metodo: string, caminho: string, cabecalhos: Record<string, string> = {}) {
  return new Request(`http://localhost:3000${caminho}`, {
    method: metodo,
    headers: { 'sec-fetch-site': 'same-origin', ...cabecalhos },
    body: metodo === 'POST' || metodo === 'PUT' ? JSON.stringify({ valor: 'ocupado' }) : undefined,
  })
}

beforeEach(() => {
  chamadas.length = 0
  sessaoFalsa.papel = null
})

describe.each(ROTAS)('$metodo $caminho', ({ nome, metodo, caminho, rota, soFundador }) => {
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

  it.each(soFundador ? ['fundador'] : ['especialista', 'fundador'])(
    'papel %s passa',
    async (papel) => {
      sessaoFalsa.papel = papel
      const resposta = await rota(pedido(metodo, caminho), contexto)
      expect(resposta.status).toBe(200)
      expect(chamadas).toEqual([nome])
    },
  )

  if (soFundador) {
    it('papel especialista → 403 (só o fundador)', async () => {
      sessaoFalsa.papel = 'especialista'
      const resposta = await rota(pedido(metodo, caminho), contexto)
      expect(resposta.status).toBe(403)
      expect(resposta.headers.get('Cache-Control')).toBe('no-store')
      expect(chamadas).toEqual([])
    })
  }

  if (metodo !== 'GET') {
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
        method: metodo,
        headers: { origin: 'https://malicioso.invalid' },
        body: '{}',
      })
      expect((await rota(requisicao, contexto)).status).toBe(403)
      expect(chamadas).toEqual([])
    })
  }
})
