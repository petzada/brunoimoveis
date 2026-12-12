// O simulador da IA conversa com os SDKs de verdade (Anthropic e OpenAI apontado para o OpenRouter),
// com o `fetch` do simulador em memória: é assim que a frente B testa sem chamar API real.
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { describe, expect, it } from 'vitest'
import { linhaCitada } from './anthropic'
import { simuladorEmMemoria } from './memoria'
import { htmlDoPainel, tratar } from './simulador'

const BASE = 'https://simulador.teste'

function clientes(sim: ReturnType<typeof simuladorEmMemoria>, chave = 'simulador') {
  return {
    anthropic: new Anthropic({
      apiKey: chave,
      baseURL: `${BASE}/anthropic`,
      fetch: sim.fetch,
      maxRetries: 0,
    }),
    openrouter: new OpenAI({
      apiKey: chave,
      baseURL: `${BASE}/openrouter/api/v1`,
      fetch: sim.fetch,
      maxRetries: 0,
    }),
  }
}

/** Edital sintético como custom content: um bloco de texto por página. */
function pedidoDeExtracao(
  sistema = 'Extraia os campos.',
): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: 'claude-haiku-5-5',
    max_tokens: 4000,
    system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'document',
            source: {
              type: 'content',
              content: [
                { type: 'text', text: 'Página 1: EDITAL DE LEILÃO Nº 0001/0226.' },
                { type: 'text', text: 'Página 2: O imóvel encontra-se ocupado.' },
                { type: 'text', text: 'Página 3: Lance mínimo de R$ 150.000,00.' },
              ],
            },
            title: 'edital',
            citations: { enabled: true },
            cache_control: { type: 'ephemeral' },
          },
          { type: 'text', text: 'Responda no formato chave: valor.' },
        ],
      },
    ],
  }
}

describe('simulador da Anthropic: Messages e Citations', () => {
  it('sem roteiro, cita cada bloco do documento e conta o cache', async () => {
    const sim = simuladorEmMemoria()
    const { anthropic } = clientes(sim)

    const primeira = await anthropic.messages.create(pedidoDeExtracao())
    const citados = primeira.content.filter((b) => b.type === 'text' && b.citations?.length)
    expect(citados).toHaveLength(3)
    const [citacao] = (citados[1] as Anthropic.TextBlock).citations!
    expect(citacao).toMatchObject({
      type: 'content_block_location',
      cited_text: 'Página 2: O imóvel encontra-se ocupado.',
      document_index: 0,
      document_title: 'edital',
      start_block_index: 1,
      end_block_index: 2,
    })
    expect(primeira.id).toBe('msg_sim_000001')
    expect(primeira.usage.cache_creation_input_tokens).toBeGreaterThan(0)
    expect(primeira.usage.cache_read_input_tokens).toBe(0)

    const segunda = await anthropic.messages.create(pedidoDeExtracao())
    expect(segunda.usage.cache_read_input_tokens).toBe(primeira.usage.cache_creation_input_tokens)
    expect(segunda.usage.cache_creation_input_tokens).toBe(0)
    expect(segunda.content).toEqual(primeira.content)
  })

  it('com roteiro, devolve as linhas pedidas com as citações resolvidas no pedido', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        anthropic: [
          {
            quando: { contem: 'EDITAL DE LEILÃO' },
            resposta: {
              blocos: [
                linhaCitada('ocupacao: ocupado\n', 0, 1),
                linhaCitada('lance_minimo_1: R$ 150.000,00\n', 0, 2),
                { texto: 'aceita_fgts: nao_informado\n' },
              ],
            },
          },
        ],
      },
    })
    const resposta = await clientes(sim).anthropic.messages.create(pedidoDeExtracao())
    const textos = resposta.content.map((b) => (b.type === 'text' ? b.text : ''))
    expect(textos).toEqual([
      'ocupacao: ocupado\n',
      'lance_minimo_1: R$ 150.000,00\n',
      'aceita_fgts: nao_informado\n',
    ])
    const lance = resposta.content[1] as Anthropic.TextBlock
    expect(lance.citations?.[0]?.cited_text).toBe('Página 3: Lance mínimo de R$ 150.000,00.')
    expect((resposta.content[2] as Anthropic.TextBlock).citations).toBeNull()
    // O teste confere o que foi enviado ao modelo.
    expect(sim.pedidos()[0]?.corpo).toContain('"citations":{"enabled":true}')
  })

  it('transcrição: PDF sem citações devolve texto determinístico', async () => {
    const sim = simuladorEmMemoria()
    const pedido: Anthropic.MessageCreateParamsNonStreaming = {
      model: 'claude-haiku-5-5',
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'document',
              source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0xLjQK' },
            },
            { type: 'text', text: 'Transcreva a página 2.' },
          ],
        },
      ],
    }
    const a = await clientes(sim).anthropic.messages.create(pedido)
    const b = await clientes(sim).anthropic.messages.create(pedido)
    const texto = (a.content[0] as Anthropic.TextBlock).text
    expect(texto).toMatch(/^TRANSCRIÇÃO SIMULADA [0-9a-f]{8}$/)
    expect((b.content[0] as Anthropic.TextBlock).text).toBe(texto)
  })

  it('erros: roteiro de 429 e chave errada', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        anthropic: [
          {
            quando: { modelo: 'claude-sonnet-5-5' },
            erro: { status: 429, tipo: 'rate_limit_error' },
          },
        ],
      },
    })
    await expect(
      clientes(sim).anthropic.messages.create({
        ...pedidoDeExtracao(),
        model: 'claude-sonnet-5-5',
      }),
    ).rejects.toBeInstanceOf(Anthropic.RateLimitError)
    await expect(
      clientes(sim, 'errada').anthropic.messages.create(pedidoDeExtracao()),
    ).rejects.toBeInstanceOf(Anthropic.AuthenticationError)
  })
})

describe('simulador da Anthropic: streaming (chat F14)', () => {
  const roteiroDoChat = {
    quando: { contem: 'Está ocupado?' },
    resposta: {
      blocos: [
        { texto: 'Segundo o edital, ' },
        linhaCitada('o imóvel encontra-se ocupado e a desocupação é do comprador.', 0, 1),
        { texto: ' Confira a matrícula antes do lance.' },
      ],
    },
  }

  function pedidoDoChat(): Anthropic.MessageCreateParamsNonStreaming {
    const base = pedidoDeExtracao('Responda só com base nos documentos.')
    const [documento] = base.messages[0]!.content as Anthropic.ContentBlockParam[]
    return {
      ...base,
      messages: [{ role: 'user', content: [documento!, { type: 'text', text: 'Está ocupado?' }] }],
    }
  }

  it('o stream monta a mesma mensagem que o pedido sem stream, com as citações', async () => {
    const semStream = await clientes(
      simuladorEmMemoria({ roteiros: { anthropic: [roteiroDoChat] } }),
    ).anthropic.messages.create(pedidoDoChat())

    const sim = simuladorEmMemoria({ roteiros: { anthropic: [roteiroDoChat] } })
    const stream = clientes(sim).anthropic.messages.stream(pedidoDoChat())
    const pedacos: string[] = []
    const citacoes: Anthropic.TextCitation[] = []
    stream.on('text', (pedaco) => pedacos.push(pedaco))
    stream.on('citation', (citacao) => citacoes.push(citacao))
    const final = await stream.finalMessage()

    expect(final.content).toEqual(
      semStream.content.map((bloco) => {
        const { citations, ...resto } = bloco as Anthropic.TextBlock
        return citations ? { ...resto, citations } : resto
      }),
    )
    expect(final.stop_reason).toBe('end_turn')
    expect(final.usage.output_tokens).toBe(semStream.usage.output_tokens)
    expect(pedacos.length).toBeGreaterThan(3)
    expect(pedacos.join('')).toBe(
      'Segundo o edital, o imóvel encontra-se ocupado e a desocupação é do comprador. Confira a matrícula antes do lance.',
    )
    expect(citacoes).toEqual([
      expect.objectContaining({
        type: 'content_block_location',
        cited_text: 'Página 2: O imóvel encontra-se ocupado.',
        document_index: 0,
        start_block_index: 1,
        end_block_index: 2,
      }),
    ])
    expect(JSON.parse(sim.pedidos().at(-1)!.corpo)).toMatchObject({ stream: true })
  })

  it('erro no meio do stream: o texto já chegou e o SDK lança', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        anthropic: [
          { ...roteiroDoChat, quando: { stream: true }, erroNoStream: { depoisDeBlocos: 1 } },
        ],
      },
    })
    const stream = clientes(sim).anthropic.messages.stream(pedidoDoChat())
    const pedacos: string[] = []
    stream.on('text', (pedaco) => pedacos.push(pedaco))
    await expect(stream.finalMessage()).rejects.toBeInstanceOf(Anthropic.APIError)
    expect(pedacos.join('')).toBe('Segundo o edital, ')
  })

  it('erro HTTP antes do stream e stream dentro de lote', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        anthropic: [{ quando: { stream: true }, erro: { status: 529, tipo: 'overloaded_error' } }],
      },
    })
    const { anthropic } = clientes(sim)
    await expect(anthropic.messages.stream(pedidoDoChat()).finalMessage()).rejects.toBeInstanceOf(
      Anthropic.APIError,
    )
    const lote = await anthropic.messages.batches.create({
      requests: [
        {
          custom_id: 'ana_stream',
          params: {
            ...pedidoDoChat(),
            stream: true,
          } as unknown as Anthropic.MessageCreateParamsNonStreaming,
        },
      ],
    })
    await anthropic.messages.batches.retrieve(lote.id)
    for await (const item of await anthropic.messages.batches.results(lote.id)) {
      expect(item.result.type).toBe('errored')
    }
  })
})

describe('simulador da Anthropic: Batch API', () => {
  it('cria em andamento, termina na consulta e entrega os resultados por custom_id', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        anthropic: [
          {
            quando: { customId: 'ana_ruim' },
            erro: { status: 400, tipo: 'invalid_request_error' },
          },
        ],
      },
    })
    const { anthropic } = clientes(sim)
    const lote = await anthropic.messages.batches.create({
      requests: [
        { custom_id: 'ana_boa', params: pedidoDeExtracao() },
        { custom_id: 'ana_ruim', params: pedidoDeExtracao() },
      ],
    })
    expect(lote.processing_status).toBe('in_progress')
    expect(lote.request_counts.processing).toBe(2)
    expect(lote.results_url).toBeNull()

    const consultado = await anthropic.messages.batches.retrieve(lote.id)
    expect(consultado.processing_status).toBe('ended')
    expect(consultado.request_counts).toMatchObject({ succeeded: 1, errored: 1, processing: 0 })

    const resultados = new Map<string, Anthropic.Messages.MessageBatchResult>()
    for await (const item of await anthropic.messages.batches.results(lote.id)) {
      resultados.set(item.custom_id, item.result)
    }
    const boa = resultados.get('ana_boa')
    expect(boa?.type).toBe('succeeded')
    if (boa?.type === 'succeeded') expect(boa.message.usage.service_tier).toBe('batch')
    expect(resultados.get('ana_ruim')?.type).toBe('errored')

    const lista = await anthropic.messages.batches.list()
    expect(lista.data.map((l) => l.id)).toContain(lote.id)
  })

  it('cancela o lote que ainda não terminou', async () => {
    const sim = simuladorEmMemoria()
    const { anthropic } = clientes(sim)
    const lote = await anthropic.messages.batches.create({
      requests: [{ custom_id: 'a', params: pedidoDeExtracao() }],
    })
    const cancelado = await anthropic.messages.batches.cancel(lote.id)
    expect(cancelado.request_counts.canceled).toBe(1)
  })
})

describe('simulador do OpenRouter (Jev)', () => {
  it('escolhe a primeira opção do pedido, com a probabilidade nos logprobs', async () => {
    const sim = simuladorEmMemoria()
    const resposta = await clientes(sim).openrouter.chat.completions.create({
      model: 'typesafe/jev-1.14',
      messages: [
        { role: 'user', content: 'Campo ocupacao.\nopções: ocupado | desocupado | nao_informado' },
      ],
      logprobs: true,
      top_logprobs: 3,
    })
    const escolha = resposta.choices[0]!
    expect(escolha.message.content).toBe('ocupado')
    expect(Math.exp(escolha.logprobs!.content![0]!.logprob)).toBeCloseTo(0.9)
    expect(escolha.logprobs!.content![0]!.top_logprobs).toHaveLength(3)
    expect((resposta.usage as { cost?: number }).cost).toBeGreaterThan(0)
  })

  it('segue o roteiro', async () => {
    const sim = simuladorEmMemoria({
      roteiros: {
        openrouter: [{ quando: { contem: 'ocupacao' }, escolha: 'desocupado', probabilidade: 0.6 }],
      },
    })
    const resposta = await clientes(sim).openrouter.chat.completions.create({
      model: 'typesafe/jev-1.14',
      messages: [
        { role: 'user', content: '{"campo":"ocupacao","opcoes":["ocupado","desocupado"]}' },
      ],
      logprobs: true,
    })
    expect(resposta.choices[0]!.message.content).toBe('desocupado')
    expect(Math.exp(resposta.choices[0]!.logprobs!.content![0]!.logprob)).toBeCloseTo(0.6)
  })
})

describe('roteiros e painel pelo HTTP', () => {
  it('grava roteiros por POST /roteiros e mostra as chamadas no painel', async () => {
    const sim = simuladorEmMemoria()
    await tratar(
      new Request(`${BASE}/roteiros`, {
        method: 'POST',
        body: JSON.stringify({ anthropic: [{ resposta: { blocos: [{ texto: 'oi' }] } }] }),
      }),
      sim.env,
    )
    expect((await sim.roteiros()).anthropic).toHaveLength(1)
    const resposta = await clientes(sim).anthropic.messages.create(pedidoDeExtracao())
    expect((resposta.content[0] as Anthropic.TextBlock).text).toBe('oi')
    const estado = JSON.parse((await sim.env.ESTADO.get('estado'))!)
    expect(htmlDoPainel(estado)).toContain('claude-haiku-5-5')
  })
})
