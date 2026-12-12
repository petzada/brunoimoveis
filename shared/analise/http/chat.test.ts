// Rotas do chat F14 (B6) contra o D1 e o R2 de teste, com a IA no simulador em memória: stream
// NDJSON, troca gravada no fim, cota gasta e devolvida, erros antes do stream e isolamento entre
// usuários (B não lê nem pergunta sobre o upload de A). Dados sintéticos.
import type { D1Database } from '@cloudflare/workers-types'
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { CASOS_DO_CHAT, roteirosDoChat } from '../../../fixtures/analise/chat'
import { EDITAL_SFI } from '../../../fixtures/analise/documentos'
import type { RoteiroAnthropic } from '../../../simulador/src/anthropic'
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import { chaveDoTexto, sha256DoConteudo } from '../../contratos/arquivos'
import { lerEventosDoChat, type EventoDoChat } from '../../contratos/chat'
import { novoId } from '../../contratos/ids'
import { erroDaApiSchema } from '../../contratos/respostas'
import { periodoDaCota, situacaoDaCota } from '../../cotas'
import {
  gravarDocumento,
  gravarTextoDoDocumento,
  ligarDocumentoAoImovel,
} from '../../db/documentos'
import { doUsuario, global } from '../../db/dono'
import { chatMensagem, cotaUso, custoIa, imovel } from '../../db/schema'
import { criarUsuarioDeTeste, testarIsolamento } from '../../db/testes/isolamento'
import { registrarUpload } from '../../db/uploads'
import type { AmbienteDasRotas, SessaoDasRotas } from './comum'
import { tratarConversa, tratarPergunta, type DependenciasDoChat } from './chat'

const ambiente = env as unknown as AmbienteDasRotas
let sequencia = 0

async function textoNoR2(paginas: string[]) {
  const sha256 = await sha256DoConteudo(
    new TextEncoder().encode(`${paginas.join('|')}#${++sequencia}#${Math.random()}`),
  )
  await env.ARQUIVOS.put(
    chaveDoTexto(sha256),
    JSON.stringify({ paginas, escaneadas: [], mapaCifrado: null }),
  )
  return sha256
}

/** Imóvel do catálogo com o edital sintético e o texto pronto no R2. */
async function imovelComEdital(d1: D1Database, comTexto = true): Promise<string> {
  const imovelId = novoId('imv')
  await global(d1).inserir(imovel, {
    id: imovelId,
    fonteId: 'caixa',
    chaveFonte: imovelId,
    modalidade: 'leilao_sfi',
    uf: 'SP',
    cidade: 'SAO PAULO',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  const sha256 = await textoNoR2(EDITAL_SFI)
  const { documento } = await gravarDocumento(d1, null, {
    tipo: 'edital',
    origem: 'coleta',
    sha256,
  })
  await ligarDocumentoAoImovel(d1, { imovelId, documentoId: documento.id, papel: 'edital' })
  if (comTexto) {
    await gravarTextoDoDocumento(d1, null, documento.id, {
      paginas: EDITAL_SFI.length,
      paginasEscaneadas: 0,
      textoR2Key: chaveDoTexto(sha256),
      textoStatus: 'pronto',
    })
  }
  return imovelId
}

/** Upload do usuário com o texto pronto (como depois da fila `analise`). */
async function uploadComTexto(d1: D1Database, usuarioId: string): Promise<string> {
  const sha256 = await textoNoR2(EDITAL_SFI)
  const { analiseId, documentoId } = await registrarUpload(d1, usuarioId, {
    sha256,
    versaoPrompt: 'teste',
  })
  await gravarTextoDoDocumento(d1, usuarioId, documentoId, {
    paginas: EDITAL_SFI.length,
    paginasEscaneadas: 0,
    textoR2Key: chaveDoTexto(sha256),
    textoStatus: 'pronto',
  })
  return analiseId
}

function dependencias(roteiros: RoteiroAnthropic[] = roteirosDoChat()): DependenciasDoChat {
  const sim = simuladorEmMemoria({ roteiros: { anthropic: roteiros } })
  return { fetchDaIa: sim.fetch, log: () => {} }
}

const sessao = (usuarioId: string): SessaoDasRotas => ({ usuarioId, ambiente })

const pedido = (pergunta: unknown, url = 'https://leiloes.teste/api/chat') =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pergunta }),
  })

async function eventos(resposta: Response): Promise<EventoDoChat[]> {
  const lidos: EventoDoChat[] = []
  for await (const evento of lerEventosDoChat(resposta.body!)) lidos.push(evento)
  return lidos
}

async function usados(usuarioId: string) {
  return (await situacaoDaCota(env.DB, usuarioId, 'chat')).usados
}

describe('POST …/chat (stream)', () => {
  it('imóvel do catálogo: texto, citação e fim; grava a troca e gasta uma pergunta', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'chat')
    const imovelId = await imovelComEdital(env.DB)
    const caso = CASOS_DO_CHAT.find((c) => c.id === 'comissao')!
    const resposta = await tratarPergunta(
      pedido(caso.pergunta),
      sessao(usuarioId),
      { tipo: 'imovel', id: imovelId },
      dependencias(),
    )
    expect(resposta.status).toBe(200)
    expect(resposta.headers.get('content-type')).toContain('application/x-ndjson')
    const lidos = await eventos(resposta)
    const fim = lidos.at(-1)
    expect(fim?.tipo).toBe('fim')
    if (fim?.tipo !== 'fim') return
    const texto = lidos.map((e) => (e.tipo === 'texto' ? e.texto : '')).join('')
    expect(fim.resposta.texto).toBe(texto)
    expect(fim.resposta.citacoes.length).toBeGreaterThan(0)
    expect(fim.resposta.citacoes[0]!.trecho).toContain('Comissão do leiloeiro: 5%')
    expect(lidos.filter((e) => e.tipo === 'citacao')).toHaveLength(fim.resposta.citacoes.length)
    expect(fim.pergunta.texto).toBe(caso.pergunta)
    expect(fim.cota.usados).toBe(1)
    expect(await usados(usuarioId)).toBe(1)

    const conversa = await tratarConversa(
      new Request('https://leiloes.teste/api/chat'),
      sessao(usuarioId),
      { tipo: 'imovel', id: imovelId },
    )
    const corpo = (await conversa.json()) as {
      mensagens: { papel: string; texto: string }[]
      cota: { usados: number }
    }
    expect(corpo.mensagens.map((m) => m.papel)).toEqual(['usuario', 'assistente'])
    expect(corpo.cota.usados).toBe(1)
    const custos = await global(env.DB).selecionar(custoIa, eq(custoIa.imovelId, imovelId))
    expect(custos.map((c) => c.operacao)).toEqual(['chat'])
  })

  it('análise de upload do próprio usuário: responde e grava na conversa da análise', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'upload-chat')
    const analiseId = await uploadComTexto(env.DB, usuarioId)
    const caso = CASOS_DO_CHAT.find((c) => c.id === 'vaga-garagem')!
    const lidos = await eventos(
      await tratarPergunta(
        pedido(caso.pergunta),
        sessao(usuarioId),
        { tipo: 'analise', id: analiseId },
        dependencias(),
      ),
    )
    const fim = lidos.at(-1)
    expect(fim?.tipo).toBe('fim')
    if (fim?.tipo !== 'fim') return
    // "o edital não informa" = resposta sem citação (pedido #78 g)
    expect(fim.resposta.citacoes).toEqual([])
    const gravadas = await doUsuario(env.DB, usuarioId).selecionar(
      chatMensagem,
      eq(chatMensagem.analiseId, analiseId),
    )
    expect(gravadas).toHaveLength(2)
  })

  it('pergunta pedindo recomendação: a frase proibida não sai nem é gravada', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'recomenda')
    const imovelId = await imovelComEdital(env.DB)
    const caso = CASOS_DO_CHAT.find((c) => c.id === 'vale-a-pena')!
    const lidos = await eventos(
      await tratarPergunta(
        pedido(caso.pergunta),
        sessao(usuarioId),
        { tipo: 'imovel', id: imovelId },
        dependencias(),
      ),
    )
    const corpo = JSON.stringify(lidos)
    expect(corpo).not.toMatch(/recomend|compre|bom neg/i)
    const fim = lidos.at(-1)
    expect(fim?.tipo).toBe('fim')
  })

  it('falha no meio do stream: evento de erro, nada gravado e a cota volta', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'falha')
    const imovelId = await imovelComEdital(env.DB)
    const lidos = await eventos(
      await tratarPergunta(
        pedido('Qualquer coisa?'),
        sessao(usuarioId),
        { tipo: 'imovel', id: imovelId },
        dependencias([
          {
            quando: { stream: true },
            resposta: { blocos: [{ texto: 'Primeira frase. ' }, { texto: 'Segunda.' }] },
            erroNoStream: { depoisDeBlocos: 1 },
          },
        ]),
      ),
    )
    expect(lidos.at(-1)).toMatchObject({ tipo: 'erro', codigo: 'falhou' })
    expect(await usados(usuarioId)).toBe(0)
    expect(await doUsuario(env.DB, usuarioId).contar(chatMensagem)).toBe(0)
  })

  it('a pessoa fecha a conexão no meio: nada gravado, a cota volta e o custo gasto é registrado', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'desconecta')
    const imovelId = await imovelComEdital(env.DB)
    const resposta = await tratarPergunta(
      pedido('Qual é a comissão?'),
      sessao(usuarioId),
      { tipo: 'imovel', id: imovelId },
      dependencias([
        {
          quando: { stream: true },
          resposta: { blocos: [{ texto: 'Primeira frase. ' }, { texto: 'Segunda frase.' }] },
        },
      ]),
    )
    await resposta.body!.cancel()
    await vi.waitFor(async () => {
      const custos = await global(env.DB).selecionar(custoIa, eq(custoIa.imovelId, imovelId))
      expect(custos.map((c) => c.operacao)).toEqual(['chat'])
    })
    await vi.waitFor(async () => expect(await usados(usuarioId)).toBe(0))
    expect(await doUsuario(env.DB, usuarioId).contar(chatMensagem)).toBe(0)
  })

  it('recusa do modelo: evento `recusado`, nada gravado e a cota volta', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'recusa')
    const imovelId = await imovelComEdital(env.DB)
    const lidos = await eventos(
      await tratarPergunta(
        pedido('Pergunta estranha?'),
        sessao(usuarioId),
        { tipo: 'imovel', id: imovelId },
        dependencias([
          {
            quando: { stream: true },
            resposta: { blocos: [{ texto: 'Não.' }], stopReason: 'refusal' },
          },
        ]),
      ),
    )
    expect(lidos.at(-1)).toMatchObject({ tipo: 'erro', codigo: 'recusado' })
    expect(await usados(usuarioId)).toBe(0)
    expect(await doUsuario(env.DB, usuarioId).contar(chatMensagem)).toBe(0)
  })
})

describe('POST …/chat: erros antes do stream (ErroDaApi)', () => {
  async function erro(resposta: Response) {
    return { status: resposta.status, corpo: erroDaApiSchema.parse(await resposta.json()) }
  }

  it('pergunta vazia ou longa demais → 400 pedido_invalido', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'invalida')
    const imovelId = await imovelComEdital(env.DB)
    for (const pergunta of ['   ', 'x'.repeat(1001), 42]) {
      const { status, corpo } = await erro(
        await tratarPergunta(
          pedido(pergunta),
          sessao(usuarioId),
          { tipo: 'imovel', id: imovelId },
          dependencias(),
        ),
      )
      expect(status).toBe(400)
      expect(corpo.codigo).toBe('pedido_invalido')
    }
    expect(await usados(usuarioId)).toBe(0)
  })

  it('corpo acima de 64 KiB → 413, sem ler o resto nem gastar cota (pedido #91, P5)', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'corpo-grande')
    const imovelId = await imovelComEdital(env.DB)
    const resposta = await tratarPergunta(
      pedido('x'.repeat(70 * 1024)),
      sessao(usuarioId),
      { tipo: 'imovel', id: imovelId },
      dependencias(),
    )
    expect(resposta.status).toBe(413)
    expect(await usados(usuarioId)).toBe(0)
  })

  it('imóvel inexistente ou id malformado → 404', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'sem-imovel')
    for (const id of [novoId('imv'), 'qualquer-coisa']) {
      const { status, corpo } = await erro(
        await tratarPergunta(
          pedido('Oi?'),
          sessao(usuarioId),
          { tipo: 'imovel', id },
          dependencias(),
        ),
      )
      expect(status).toBe(404)
      expect(corpo.codigo).toBe('nao_encontrado')
    }
  })

  it('imóvel sem texto pronto → 409 sem_documentos, sem gastar cota', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'sem-texto')
    const imovelId = await imovelComEdital(env.DB, false)
    const { status, corpo } = await erro(
      await tratarPergunta(
        pedido('Oi?'),
        sessao(usuarioId),
        { tipo: 'imovel', id: imovelId },
        dependencias(),
      ),
    )
    expect(status).toBe(409)
    expect(corpo.codigo).toBe('sem_documentos')
    expect(await usados(usuarioId)).toBe(0)
  })

  it('cota esgotada → 403 cota_esgotada com a cota', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'cota')
    const imovelId = await imovelComEdital(env.DB)
    const situacao = await situacaoDaCota(env.DB, usuarioId, 'chat')
    await doUsuario(env.DB, usuarioId).inserir(cotaUso, {
      recurso: 'chat',
      periodo: periodoDaCota(situacao.plano, new Date()),
      usados: situacao.limite,
    })
    const { status, corpo } = await erro(
      await tratarPergunta(
        pedido('Oi?'),
        sessao(usuarioId),
        { tipo: 'imovel', id: imovelId },
        dependencias(),
      ),
    )
    expect(status).toBe(403)
    expect(corpo.codigo).toBe('cota_esgotada')
    expect(corpo.cota).toMatchObject({ restantes: 0, limite: situacao.limite })
  })

  it('limite de taxa → 429', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'taxa')
    const imovelId = await imovelComEdital(env.DB)
    const { status, corpo } = await erro(
      await tratarPergunta(
        pedido('Oi?'),
        sessao(usuarioId),
        { tipo: 'imovel', id: imovelId },
        {
          ...dependencias(),
          limite: { permitir: () => false },
        },
      ),
    )
    expect(status).toBe(429)
    expect(corpo.codigo).toBe('limite_de_taxa')
  })

  it('GET com `antesDe` inválido → 400', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'antes')
    const imovelId = await imovelComEdital(env.DB)
    const resposta = await tratarConversa(
      new Request('https://leiloes.teste/api/chat?antesDe=1%20or%201'),
      sessao(usuarioId),
      { tipo: 'imovel', id: imovelId },
    )
    expect(resposta.status).toBe(400)
  })
})

// Isolamento (AGENTS.md regra 8): B não lê nem pergunta sobre o upload de A, e não lê a conversa de
// A sobre um imóvel do catálogo (mesmo imóvel, conversa de cada um).
testarIsolamento('chat F14 (rotas)', {
  async semear(d1, usuarioA) {
    const analiseId = await uploadComTexto(d1, usuarioA)
    const imovelId = await imovelComEdital(d1)
    for (const alvo of [
      { tipo: 'analise' as const, id: analiseId },
      { tipo: 'imovel' as const, id: imovelId },
    ]) {
      await eventos(
        await tratarPergunta(
          pedido(CASOS_DO_CHAT[0]!.pergunta),
          sessao(usuarioA),
          alvo,
          dependencias(),
        ),
      )
    }
    return { analiseId, imovelId }
  },
  tentativas: {
    'ler a conversa do upload de A': async (_d1, b, { analiseId }) => {
      const resposta = await tratarConversa(new Request('https://leiloes.teste/x'), sessao(b), {
        tipo: 'analise',
        id: analiseId,
      })
      return resposta.ok ? resposta.json() : null
    },
    'perguntar sobre o upload de A': async (_d1, b, { analiseId }) => {
      const resposta = await tratarPergunta(
        pedido('Oi?'),
        sessao(b),
        { tipo: 'analise', id: analiseId },
        dependencias(),
      )
      return resposta.ok ? eventos(resposta) : null
    },
    'ver as mensagens de A sobre o imóvel': async (_d1, b, { imovelId }) => {
      const resposta = await tratarConversa(new Request('https://leiloes.teste/x'), sessao(b), {
        tipo: 'imovel',
        id: imovelId,
      })
      const corpo = (await resposta.json()) as { mensagens: unknown[] }
      return corpo.mensagens
    },
  },
})
