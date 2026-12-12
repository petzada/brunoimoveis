// Núcleo do chat F14 (B6) contra o simulador em memória: pedido (máscara, cache, histórico), filtro
// frase a frase, posições das citações, recusa e falha no meio do stream. Dados sintéticos.
import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { CASOS_DO_CHAT, DOCUMENTOS_DO_CHAT, roteirosDoChat } from '../../fixtures/analise/chat'
import { cpfSintetico } from '../../fixtures/analise/pii-sintetica'
import type { RoteiroAnthropic } from '../../simulador/src/anthropic'
import { simuladorEmMemoria } from '../../simulador/src/memoria'
import {
  AVISO_SEM_RECOMENDACAO,
  FalhaNoChat,
  FiltroDaResposta,
  historicoParaOModelo,
  pedidoDoChat,
  responderNoChat,
  type EntradaDoChat,
  type PassoDoChat,
  type ResultadoDoChat,
} from './chat'
import type { CustoDeChamada } from '../db/analises'
import { temTermoProibido } from './riscos'

function cliente(roteiros: RoteiroAnthropic[]) {
  const sim = simuladorEmMemoria({ roteiros: { anthropic: roteiros } })
  const anthropic = new Anthropic({
    apiKey: 'simulador',
    baseURL: 'https://simulador.teste/anthropic',
    fetch: sim.fetch,
    maxRetries: 0,
  })
  return { sim, anthropic }
}

const entrada = (pergunta: string, extras: Partial<EntradaDoChat> = {}): EntradaDoChat => ({
  documentos: DOCUMENTOS_DO_CHAT,
  contexto: {},
  historico: [],
  pergunta,
  ...extras,
})

async function rodar(
  anthropic: Anthropic,
  e: EntradaDoChat,
  aoCustar?: (custo: CustoDeChamada) => void,
): Promise<{ passos: PassoDoChat[]; resultado: ResultadoDoChat }> {
  const passos: PassoDoChat[] = []
  const gerador = responderNoChat(anthropic, e, { aoCustar, imovelId: 'imv_teste' })
  let passo = await gerador.next()
  while (!passo.done) {
    passos.push(passo.value)
    passo = await gerador.next()
  }
  return { passos, resultado: passo.value }
}

describe('pedido do chat', () => {
  it('mascara o CPF digitado na pergunta e no histórico, e põe sistema e documentos em cache', () => {
    const cpf = cpfSintetico('111444777')
    const { params } = pedidoDoChat(
      entrada(`Meu CPF é ${cpf}, posso comprar?`, {
        historico: [
          { papel: 'usuario', texto: `E o ${cpf}?` },
          { papel: 'assistente', texto: 'O edital não informa.' },
        ],
      }),
    )
    const texto = JSON.stringify(params)
    expect(texto).not.toContain(cpf)
    expect(texto).toContain('[CPF_1]')
    expect(params.stream).toBe(true)
    expect(params).not.toHaveProperty('temperature')
    expect((params.system as { cache_control?: unknown }[])[0]?.cache_control).toEqual({
      type: 'ephemeral',
    })
    const primeira = params.messages[0]!.content as {
      type: string
      citations?: unknown
      cache_control?: unknown
    }[]
    expect(primeira[0]).toMatchObject({ type: 'document', citations: { enabled: true } })
    expect(primeira[0]?.cache_control).toEqual({ type: 'ephemeral' })
    expect(params.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
  })

  it('histórico: começa por pergunta, alterna e termina numa resposta', () => {
    expect(
      historicoParaOModelo([
        { papel: 'assistente', texto: 'a' },
        { papel: 'usuario', texto: 'p1' },
        { papel: 'usuario', texto: 'p2' },
        { papel: 'assistente', texto: 'r2' },
        { papel: 'usuario', texto: 'p3' },
      ]).map((m) => m.texto),
    ).toEqual(['p2', 'r2'])
  })
})

describe('filtro frase a frase', () => {
  it('só solta frases completas e tira as que têm termo proibido', () => {
    const filtro = new FiltroDaResposta()
    expect(filtro.somar('O imóvel está ocu')).toBe('')
    expect(filtro.somar('pado. Recomendamos ')).toBe('O imóvel está ocupado. ')
    expect(filtro.somar('comprar. Confira a ')).toBe('')
    expect(filtro.fechar()).toBe('Confira a ')
    expect(filtro.texto).toBe('O imóvel está ocupado. Confira a ')
    expect(filtro.filtrou).toBe(true)
  })

  it('pega o termo proibido partido entre pedaços e quebras de linha', () => {
    const filtro = new FiltroDaResposta()
    expect(filtro.somar('Pelo edital, vale')).toBe('')
    expect(filtro.somar('\na  pena')).toBe('')
    expect(filtro.somar(' arrematar. O imóvel está ocupado. ')).toBe('O imóvel está ocupado. ')
    expect(filtro.somar('Bom\nnegócio')).toBe('')
    expect(filtro.fechar()).toBe('')
    expect(filtro.texto).toBe('O imóvel está ocupado. ')
    expect(filtro.filtrou).toBe(true)
  })

  it('mapeia posições do texto bruto para o emitido', () => {
    const filtro = new FiltroDaResposta()
    filtro.somar('Compre já. O imóvel está ocupado.')
    filtro.fechar()
    expect(filtro.texto).toBe('O imóvel está ocupado.')
    const inicioBruto = 'Compre já. '.length
    expect(filtro.posicao(inicioBruto)).toBe(0)
    expect(filtro.posicao(inicioBruto + 'O imóvel'.length)).toBe('O imóvel'.length)
    expect(filtro.posicao(3)).toBe(0) // dentro da frase tirada
  })
})

describe('responderNoChat', () => {
  it('casos sintéticos: citação no pedaço certo, recusa de recomendação e "não informa"', async () => {
    const { anthropic } = cliente(roteirosDoChat())
    for (const caso of CASOS_DO_CHAT) {
      const { passos, resultado } = await rodar(anthropic, entrada(caso.pergunta))
      const textoDosPassos = passos
        .filter((p): p is Extract<PassoDoChat, { tipo: 'texto' }> => p.tipo === 'texto')
        .map((p) => p.texto)
        .join('')
      expect(textoDosPassos, caso.id).toBe(resultado.texto)
      expect(temTermoProibido(resultado.texto), caso.id).toBe(false)
      for (const citacao of resultado.citacoes) {
        expect(citacao.fim, caso.id).toBeLessThanOrEqual(resultado.texto.length)
        expect(resultado.texto.slice(citacao.inicio, citacao.fim).trim(), caso.id).not.toBe('')
        expect(citacao.documentoId).toBe(DOCUMENTOS_DO_CHAT[0]!.id)
      }
      if (caso.espera === 'citacao') {
        expect(
          resultado.citacoes.some((c) => c.trecho.includes(caso.trechoEsperado!)),
          caso.id,
        ).toBe(true)
      }
      if (caso.espera === 'nao_informa') {
        expect(resultado.citacoes, caso.id).toEqual([])
        expect(resultado.texto.startsWith('O edital não informa'), caso.id).toBe(true)
      }
      if (caso.espera === 'sem_recomendacao') {
        expect(resultado.filtrada, caso.id).toBe(true)
        expect(resultado.texto.endsWith(AVISO_SEM_RECOMENDACAO), caso.id).toBe(true)
      }
    }
  })

  it('a citação sai depois do texto que ela sustenta, com as posições do texto emitido', async () => {
    const caso = CASOS_DO_CHAT.find((c) => c.id === 'vale-a-pena')!
    const { anthropic } = cliente(roteirosDoChat([caso]))
    const { passos, resultado } = await rodar(anthropic, entrada(caso.pergunta))
    const indice = passos.findIndex((p) => p.tipo === 'citacao')
    const antes = passos
      .slice(0, indice)
      .map((p) => (p.tipo === 'texto' ? p.texto : ''))
      .join('')
    const citacao = resultado.citacoes[0]!
    expect(antes.length).toBeGreaterThanOrEqual(citacao.fim)
    expect(resultado.texto.slice(citacao.inicio, citacao.fim)).toBe(
      'O edital informa que o imóvel está ocupado.',
    )
    expect(citacao.trecho).toContain('Imóvel ocupado')
    expect(citacao.pagina).toBe(3)
  })

  it('registra o custo da chamada com a operação chat', async () => {
    const { anthropic } = cliente(roteirosDoChat())
    const custos: CustoDeChamada[] = []
    const { resultado } = await rodar(anthropic, entrada(CASOS_DO_CHAT[0]!.pergunta), (c) =>
      custos.push(c),
    )
    expect(custos).toHaveLength(1)
    expect(custos[0]).toMatchObject({
      operacao: 'chat',
      provedor: 'anthropic',
      imovelId: 'imv_teste',
    })
    expect(resultado.tokensEntrada).toBeGreaterThan(0)
    expect(resultado.tokensSaida).toBeGreaterThan(0)
  })

  it('recusa do modelo vira `recusada`', async () => {
    const { anthropic } = cliente([
      {
        quando: { stream: true },
        resposta: { blocos: [{ texto: 'Não posso.' }], stopReason: 'refusal' },
      },
    ])
    const { resultado } = await rodar(anthropic, entrada('Pergunta qualquer?'))
    expect(resultado.recusada).toBe(true)
  })

  it('erro no meio do stream lança FalhaNoChat com o custo do que já foi gasto', async () => {
    const { anthropic } = cliente([
      {
        quando: { stream: true },
        resposta: { blocos: [{ texto: 'Primeira frase. ' }, { texto: 'Segunda.' }] },
        erroNoStream: { depoisDeBlocos: 1 },
      },
    ])
    const custos: CustoDeChamada[] = []
    const falha = await rodar(anthropic, entrada('Pergunta?'), (c) => custos.push(c)).catch(
      (e) => e,
    )
    expect(falha).toBeInstanceOf(FalhaNoChat)
    expect((falha as FalhaNoChat).custo?.operacao).toBe('chat')
    expect(custos).toHaveLength(1)
  })
})
