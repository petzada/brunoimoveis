// Rotas do painel interno (frente I3: /api/interno/revisoes, /fila, /custo-ia) contra o D1 do
// Miniflare, com dados sintéticos (D38). O papel (D35) e a mesma origem são testados nos `route.ts`
// (src/app/api/interno/autorizacao.test.ts); aqui, o que cada tratador faz.
import type { D1Database } from '@cloudflare/workers-types'
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { camposVazios, type Analise } from '@shared/contratos/analise'
import { novoId } from '@shared/contratos/ids'
import {
  adicionarAoLote,
  analiseDoImovel,
  criarAnalise,
  gravarResultadoDaAnalise,
  loteMontando,
  marcarAnaliseFalhou,
  registrarCustoIa,
} from '@shared/db/analises'
import { gravarDocumento, ligarDocumentoAoImovel } from '@shared/db/documentos'
import { doUsuario, global } from '@shared/db/dono'
import { abrirRevisoes } from '@shared/db/revisoes'
import { analise, campoRevisao, imovel } from '@shared/db/schema'
import { criarUsuarioDeTeste, testarIsolamento } from '@shared/db/testes/isolamento'
import { hojeEmSaoPaulo } from './fila'
import type { SessaoDoPainel } from './http'
import {
  corrigirRevisaoRota,
  custoIaRota,
  filaRota,
  listarRevisoesRota,
  verRevisaoRota,
} from './rotas'

const d1 = env.DB

async function corpo<T = Record<string, unknown>>(resposta: Response): Promise<T> {
  return (await resposta.json()) as T
}

function pedido(caminho: string, metodo = 'GET', dados?: unknown): Request {
  return new Request(`http://localhost:3000${caminho}`, {
    method: metodo,
    headers: dados === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: dados === undefined ? undefined : JSON.stringify(dados),
  })
}

const comId = (id: string) => ({ params: Promise.resolve({ id }) })

/** Sessão de um especialista sintético com a fila de compatibilidade espionada. */
function sessaoDe(usuarioId: string, { filaFalha = false } = {}) {
  const enviados: unknown[] = []
  const naoUsada = { send: vi.fn(), sendBatch: vi.fn() } as never
  const sessao: SessaoDoPainel = {
    usuarioId,
    usuario: { papel: 'especialista' },
    ambiente: {
      DB: d1,
      FILA_ANALISE: naoUsada,
      FILA_NOTIFICAR: naoUsada,
      FILA_COMPATIBILIDADE: {
        send: vi.fn(async (mensagem: unknown) => {
          if (filaFalha) throw new Error('fila fora do ar')
          enviados.push(mensagem)
        }),
        sendBatch: vi.fn(),
      } as unknown as SessaoDoPainel['ambiente']['FILA_COMPATIBILIDADE'],
    },
  }
  return { sessao, enviados }
}

let sequencia = 0

async function novoImovel(d1: D1Database): Promise<string> {
  sequencia += 1
  const id = novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: `teste-${id}`,
    modalidade: 'leilao_sfi',
    uf: 'SP',
    cidade: 'São Paulo',
    bairro: 'Bairro Teste',
    endereco: `Rua Sintética, ${sequencia}`,
    tipo: 'apartamento',
    quartos: 2,
    dataLeilao1: '2026-12-16T13:00:00.000Z',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  return id
}

function resultado(id: string, imovelId: string | null, documentoId: string): Analise {
  const campos = camposVazios('haiku')
  campos.ocupacao = {
    valor: 'ocupado',
    status: 'nao_verificado',
    citacoes: [{ documentoId, pagina: 4, trecho: 'imóvel ocupado por terceiros' }],
    origem: 'sonnet',
    confiancaJev: 0.62,
  }
  return {
    id,
    imovelId,
    documentoIds: [documentoId],
    campos,
    riscos: [],
    resumo: 'Resumo sintético.',
    versaoPrompt: 'extracao.v1',
    modelos: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    custoUsd: 0.02,
    status: 'concluida',
    criadaEm: new Date().toISOString(),
  }
}

/** Imóvel do catálogo com matrícula, análise concluída e uma revisão aberta de `ocupacao`. */
async function catalogoComRevisao() {
  const imovelId = await novoImovel(d1)
  const { documento } = await gravarDocumento(d1, null, {
    tipo: 'matricula',
    origem: 'coleta',
    urlOrigem: 'https://exemplo.invalid/matricula.pdf',
    sha256: (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '').slice(0, 64),
    paginas: 6,
  })
  await ligarDocumentoAoImovel(d1, { imovelId, documentoId: documento.id, papel: 'matricula' })
  const analiseId = await criarAnalise(d1, null, {
    imovelId,
    documentoIds: [documento.id],
    versaoPrompt: 'extracao.v1',
  })
  await gravarResultadoDaAnalise(d1, null, resultado(analiseId, imovelId, documento.id))
  await abrirRevisoes(d1, analiseId, [
    { campo: 'ocupacao', motivo: 'divergencia_jev', valorSugerido: 'ocupado' },
  ])
  const revisao = await global(d1).primeiro(campoRevisao, eq(campoRevisao.analiseId, analiseId))
  return { imovelId, analiseId, documentoId: documento.id, revisaoId: revisao!.id }
}

describe('GET /api/interno/revisoes', () => {
  it('lista as abertas com o imóvel e pagina por cursor', async () => {
    const especialista = await criarUsuarioDeTeste(d1, 'esp', 'especialista')
    const { sessao } = sessaoDe(especialista)
    const a = await catalogoComRevisao()
    const b = await catalogoComRevisao()

    const primeira = await listarRevisoesRota(pedido('/api/interno/revisoes?limite=1'), sessao, {})
    expect(primeira.status).toBe(200)
    expect(primeira.headers.get('Cache-Control')).toBe('no-store')
    const pagina1 = await corpo<{
      revisoes: Record<string, unknown>[]
      proximoCursor: string | null
      totais: { revisados: number }
    }>(primeira)
    expect(pagina1.revisoes).toHaveLength(1)
    expect(pagina1.revisoes[0]).toMatchObject({
      id: a.revisaoId,
      analiseId: a.analiseId,
      campo: 'ocupacao',
      motivo: 'divergencia_jev',
      valorSugerido: 'ocupado',
      statusAtual: 'nao_verificado',
      imovel: {
        id: a.imovelId,
        bairro: 'Bairro Teste',
        tipo: 'apartamento',
        quartos: 2,
        dataLeilao1: '2026-12-16T13:00:00.000Z',
      },
    })
    expect(pagina1.proximoCursor).toBe(a.revisaoId)
    expect(pagina1.totais).toEqual({ revisados: expect.any(Number) })

    const segunda = await corpo<{ revisoes: { id: string }[]; totais?: unknown }>(
      await listarRevisoesRota(
        pedido(`/api/interno/revisoes?depoisDe=${pagina1.proximoCursor}`),
        sessao,
        {},
      ),
    )
    expect(segunda.revisoes.map((r) => r.id)).toContain(b.revisaoId)
    expect(segunda.revisoes.map((r) => r.id)).not.toContain(a.revisaoId)
    expect(segunda.totais).toBeUndefined()
  })

  it('recusa limite fora de 1 a 200', async () => {
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'lim', 'especialista'))
    for (const limite of ['0', '201', 'abc']) {
      const resposta = await listarRevisoesRota(
        pedido(`/api/interno/revisoes?limite=${limite}`),
        sessao,
        {},
      )
      expect(resposta.status).toBe(400)
    }
  })
})

describe('GET /api/interno/revisoes/:id', () => {
  it('mostra o campo atual, a confiança do Jev, as citações e os documentos', async () => {
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'ver', 'especialista'))
    const { revisaoId, analiseId, imovelId, documentoId } = await catalogoComRevisao()
    const resposta = await verRevisaoRota(
      pedido(`/api/interno/revisoes/${revisaoId}`),
      sessao,
      comId(revisaoId),
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toMatchObject({
      revisao: {
        id: revisaoId,
        campo: 'ocupacao',
        motivo: 'divergencia_jev',
        valorSugerido: 'ocupado',
        aberta: true,
        revisadoEm: null,
        campoConhecido: true,
      },
      campoAtual: {
        valor: 'ocupado',
        status: 'nao_verificado',
        origem: 'sonnet',
        confiancaJev: 0.62,
        citacoes: [{ documentoId, pagina: 4, trecho: 'imóvel ocupado por terceiros' }],
      },
      analise: { id: analiseId, status: 'concluida', versaoPrompt: 'extracao.v1' },
      imovel: { id: imovelId, tipo: 'apartamento' },
      documentos: [{ id: documentoId, papel: 'matricula', paginas: 6 }],
    })
  })

  it('404 para revisão que não existe', async () => {
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'n404', 'especialista'))
    const resposta = await verRevisaoRota(
      pedido('/api/interno/revisoes/rev_x'),
      sessao,
      comId('rev_x'),
    )
    expect(resposta.status).toBe(404)
  })
})

describe('POST /api/interno/revisoes/:id/correcao', () => {
  it('corrige o campo, registra quem revisou e pede o recálculo do imóvel', async () => {
    const especialista = await criarUsuarioDeTeste(d1, 'cor', 'especialista')
    const { sessao, enviados } = sessaoDe(especialista)
    const { revisaoId, analiseId, imovelId } = await catalogoComRevisao()

    const resposta = await corrigirRevisaoRota(
      pedido(`/api/interno/revisoes/${revisaoId}/correcao`, 'POST', { valor: 'desocupado' }),
      sessao,
      comId(revisaoId),
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toEqual({
      corrigida: true,
      analiseId,
      imovelId,
      recalculoEnfileirado: true,
    })
    expect(enviados).toEqual([{ imovelId }])

    const fechada = await global(d1).primeiro(campoRevisao, eq(campoRevisao.id, revisaoId))
    expect(fechada).toMatchObject({ valorCorrigido: 'desocupado', revisadoPor: especialista })
    expect(fechada?.revisadoEm).toEqual(expect.any(String))
    const campo = (await analiseDoImovel(d1, imovelId)).concluida?.campos.ocupacao
    expect(campo).toMatchObject({
      valor: 'desocupado',
      status: 'corrigido',
      origem: 'especialista',
    })
    expect(campo?.citacoes).toHaveLength(1)

    // Some da fila e aparece como revisada no detalhe.
    const fila = await corpo<{ revisoes: { id: string }[] }>(
      await listarRevisoesRota(pedido('/api/interno/revisoes?limite=200'), sessao, {}),
    )
    expect(fila.revisoes.map((r) => r.id)).not.toContain(revisaoId)
    const detalhe = await corpo<{ revisao: { aberta: boolean; revisadoPor: string } }>(
      await verRevisaoRota(pedido(`/api/interno/revisoes/${revisaoId}`), sessao, comId(revisaoId)),
    )
    expect(detalhe.revisao).toMatchObject({ aberta: false, revisadoPor: especialista })
  })

  it('confirma "não informado" com valor null', async () => {
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'nul', 'especialista'))
    const { revisaoId, imovelId } = await catalogoComRevisao()
    const resposta = await corrigirRevisaoRota(
      pedido(`/api/interno/revisoes/${revisaoId}/correcao`, 'POST', { valor: null }),
      sessao,
      comId(revisaoId),
    )
    expect(resposta.status).toBe(200)
    const campo = (await analiseDoImovel(d1, imovelId)).concluida?.campos.ocupacao
    expect(campo).toMatchObject({ valor: null, status: 'corrigido' })
  })

  it('400 sem valor ou com valor fora do campo; 409 na segunda correção; 404 sem revisão', async () => {
    const { sessao, enviados } = sessaoDe(await criarUsuarioDeTeste(d1, 'err', 'especialista'))
    const { revisaoId } = await catalogoComRevisao()
    const url = `/api/interno/revisoes/${revisaoId}/correcao`

    const semValor = await corrigirRevisaoRota(pedido(url, 'POST', {}), sessao, comId(revisaoId))
    expect(semValor.status).toBe(400)
    const corpoInvalido = await corrigirRevisaoRota(
      new Request(`http://localhost:3000${url}`, { method: 'POST', body: 'não é json' }),
      sessao,
      comId(revisaoId),
    )
    expect(corpoInvalido.status).toBe(400)
    const foraDoEnum = await corrigirRevisaoRota(
      pedido(url, 'POST', { valor: 'talvez' }),
      sessao,
      comId(revisaoId),
    )
    expect(foraDoEnum.status).toBe(400)
    expect(enviados).toEqual([])

    expect(
      (
        await corrigirRevisaoRota(
          pedido(url, 'POST', { valor: 'ocupado' }),
          sessao,
          comId(revisaoId),
        )
      ).status,
    ).toBe(200)
    const segunda = await corrigirRevisaoRota(
      pedido(url, 'POST', { valor: 'desocupado' }),
      sessao,
      comId(revisaoId),
    )
    expect(segunda.status).toBe(409)
    expect(enviados).toHaveLength(1)

    const inexistente = await corrigirRevisaoRota(
      pedido('/api/interno/revisoes/rev_x/correcao', 'POST', { valor: 'ocupado' }),
      sessao,
      comId('rev_x'),
    )
    expect(inexistente.status).toBe(404)
  })

  it('a correção vale mesmo se a fila de recálculo falhar (e avisa)', async () => {
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'ff', 'especialista'), {
      filaFalha: true,
    })
    const { revisaoId, imovelId } = await catalogoComRevisao()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const resposta = await corrigirRevisaoRota(
      pedido(`/api/interno/revisoes/${revisaoId}/correcao`, 'POST', { valor: 'desocupado' }),
      sessao,
      comId(revisaoId),
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toMatchObject({ corrigida: true, recalculoEnfileirado: false })
    const campo = (await analiseDoImovel(d1, imovelId)).concluida?.campos.ocupacao
    expect(campo?.status).toBe('corrigido')
  })
})

describe('GET /api/interno/fila e /custo-ia', () => {
  it('resume a fila, lista lotes, falhas e o custo de IA de hoje', async () => {
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'fila', 'especialista'))
    const imovelId = await novoImovel(d1)
    const pendente = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: ['doc_a'],
      versaoPrompt: 'extracao.v1',
    })
    const lote = await loteMontando(d1, 'extracao')
    expect(await adicionarAoLote(d1, lote.id, [pendente])).toBe(true)
    const falhou = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: ['doc_b'],
      versaoPrompt: 'extracao.v1',
    })
    await marcarAnaliseFalhou(d1, null, falhou, 'PDF da matrícula vazio (0 páginas)')
    await registrarCustoIa(d1, [
      { provedor: 'anthropic', modelo: 'claude-haiku-5-5', operacao: 'extracao', custoUsd: 1.25 },
      { provedor: 'openrouter', modelo: 'typesafe/jev-1.14', operacao: 'jev', custoUsd: 0.5 },
    ])

    const resposta = await filaRota(pedido('/api/interno/fila'), sessao, {})
    expect(resposta.status).toBe(200)
    const dados = await corpo<{
      resumo: { analises: Record<string, number>; lotes: unknown[]; revisoesAbertas: number }
      lotes: { id: string; status: string; etapa: string; totalDeItens: number }[]
      falhas: { id: string; erro: string }[]
      custoIa: { dia: string; custoUsd: number }
    }>(resposta)
    expect(dados.resumo.analises.em_lote).toBeGreaterThanOrEqual(1)
    expect(dados.resumo.analises.falhou).toBeGreaterThanOrEqual(1)
    expect(dados.lotes).toContainEqual(
      expect.objectContaining({
        id: lote.id,
        status: 'montando',
        etapa: 'extracao',
        totalDeItens: 1,
      }),
    )
    expect(dados.lotes[0]).not.toHaveProperty('itens')
    expect(dados.falhas).toContainEqual(
      expect.objectContaining({ id: falhou, erro: 'PDF da matrícula vazio (0 páginas)' }),
    )
    expect(dados.custoIa.dia).toBe(hojeEmSaoPaulo())
    expect(dados.custoIa.custoUsd).toBeCloseTo(1.75)

    const custo = await corpo<{ dia: string; custoUsd: number }>(
      await custoIaRota(pedido('/api/interno/custo-ia'), sessao, {}),
    )
    expect(custo.custoUsd).toBeCloseTo(1.75)
    const outroDia = await corpo<{ dia: string; custoUsd: number }>(
      await custoIaRota(pedido('/api/interno/custo-ia?dia=2020-01-01'), sessao, {}),
    )
    expect(outroDia).toEqual({ dia: '2020-01-01', custoUsd: 0 })
    expect((await custoIaRota(pedido('/api/interno/custo-ia?dia=ontem'), sessao, {})).status).toBe(
      400,
    )
  })

  it('hoje em São Paulo vira o dia às 03h00 UTC', () => {
    expect(hojeEmSaoPaulo(new Date('2026-12-13T02:59:00.000Z'))).toBe('2026-12-12')
    expect(hojeEmSaoPaulo(new Date('2026-12-13T03:00:00.000Z'))).toBe('2026-12-13')
  })
})

// O painel nunca vê o upload (F8) de um usuário (pedido #53), nem por id direto.
testarIsolamento('painel interno: revisões de análise de upload', {
  async semear(d1, usuarioA) {
    const analiseId = await criarAnalise(d1, usuarioA, {
      imovelId: null,
      documentoIds: ['doc_upload'],
      versaoPrompt: 'extracao.v1',
    })
    await gravarResultadoDaAnalise(d1, usuarioA, resultado(analiseId, null, 'doc_upload'))
    // Revisão que não deveria existir (abrirRevisoes recusa upload): a trava fica nas rotas também.
    const revisaoId = novoId('rev')
    await global(d1).inserir(campoRevisao, {
      id: revisaoId,
      analiseId,
      campo: 'ocupacao',
      motivo: 'outro',
      valorSugerido: 'ocupado',
    })
    return { analiseId, revisaoId }
  },
  tentativas: {
    'ver a revisão na fila do painel': async (_d1, usuarioB, { revisaoId }) => {
      const { sessao } = sessaoDe(usuarioB)
      const fila = await corpo<{ revisoes: { id: string }[] }>(
        await listarRevisoesRota(pedido('/api/interno/revisoes?limite=200'), sessao, {}),
      )
      return fila.revisoes.filter((r) => r.id === revisaoId)
    },
    'abrir a revisão pelo id': async (_d1, usuarioB, { revisaoId }) => {
      const { sessao } = sessaoDe(usuarioB)
      const resposta = await verRevisaoRota(pedido('/x'), sessao, comId(revisaoId))
      return resposta.status === 404 ? null : await corpo(resposta)
    },
    'corrigir o campo da análise de upload': async (_d1, usuarioB, { revisaoId }) => {
      const { sessao, enviados } = sessaoDe(usuarioB)
      const resposta = await corrigirRevisaoRota(
        pedido('/x', 'POST', { valor: 'desocupado' }),
        sessao,
        comId(revisaoId),
      )
      expect(enviados).toEqual([])
      return resposta.status === 404 ? null : await corpo(resposta)
    },
  },
})

describe('upload fica fora do painel', () => {
  it('a análise de upload não muda depois da tentativa de correção', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'up')
    const analiseId = await criarAnalise(d1, usuario, {
      imovelId: null,
      documentoIds: ['doc_upload'],
      versaoPrompt: 'extracao.v1',
    })
    await gravarResultadoDaAnalise(d1, usuario, resultado(analiseId, null, 'doc_upload'))
    const revisaoId = novoId('rev')
    await global(d1).inserir(campoRevisao, {
      id: revisaoId,
      analiseId,
      campo: 'ocupacao',
      motivo: 'outro',
      valorSugerido: 'ocupado',
    })
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'esp2', 'especialista'))
    const resposta = await corrigirRevisaoRota(
      pedido('/x', 'POST', { valor: 'desocupado' }),
      sessao,
      comId(revisaoId),
    )
    expect(resposta.status).toBe(404)
    const linha = await doUsuario(d1, usuario).primeiro(analise, eq(analise.id, analiseId))
    expect(linha?.campos?.ocupacao).toMatchObject({ valor: 'ocupado', status: 'nao_verificado' })
  })
})
