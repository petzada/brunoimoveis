// Simulador da API da Anthropic (Messages, Citations e Message Batches), para a frente B testar
// extração, transcrição, riscos e lotes sem chamar a API real (AGENTS.md regra 8). Respostas
// DETERMINÍSTICAS: o mesmo pedido, na mesma ordem, dá a mesma resposta.
//
// Rotas (prefixo `/anthropic`; o cliente usa `baseURL = <simulador>/anthropic`):
// - `POST /v1/messages`: uma mensagem. Com `stream: true` (chat F14, fatia 4), a mesma resposta sai
//   em eventos SSE como na API real: `message_start`, por bloco `content_block_start` + pedaços
//   `text_delta` + um `citations_delta` por citação + `content_block_stop`, `message_delta` (com o
//   `stop_reason` e o uso) e `message_stop`. O roteiro pode cortar o stream no meio com um evento
//   `error` (`erroNoStream`), para testar a falha depois de já ter mostrado texto.
// - `POST /v1/messages/batches`, `GET /v1/messages/batches[/<id>]`, `GET …/<id>/results` (JSONL),
//   `POST …/<id>/cancel`. O lote nasce `in_progress` e termina na primeira consulta (`retrieve`).
//
// O que responde, em ordem:
// 1. O primeiro ROTEIRO que casar com o pedido (`RoteiroAnthropic`): texto com citações montadas a
//    partir dos documentos do próprio pedido, `stop_reason` escolhido ou um erro HTTP.
// 2. Sem roteiro:
//    - documento com `citations.enabled`: um bloco de texto por bloco citável (até 3 por documento),
//      cada um com a citação dele (`content_block_location`, `char_location` ou `page_location`);
//    - PDF ou imagem sem citações (transcrição): `TRANSCRIÇÃO SIMULADA <hash>`;
//    - o resto: `Resposta simulada de <modelo> (<hash>).`
//
// Uso de tokens: ~4 caracteres por token (base64 de PDF/imagem: ~3 bytes por token). Cache: o
// prefixo até o último `cache_control` (ordem `tools` → `system` → `messages`) é escrito no cache na
// primeira vez (`cache_creation_input_tokens`) e lido nas seguintes (`cache_read_input_tokens`);
// `input_tokens` conta só o que ficou fora do cache, como na API real.
import type { KvSimples } from './simulador'

// Roteiros -----------------------------------------------------------------------------------------

/** Citação de um roteiro, resolvida contra os documentos do pedido (o `cited_text` vem de lá). */
export interface CitacaoDoRoteiro {
  /** Índice do documento no pedido (0-based, na ordem em que aparecem nas mensagens). */
  documento: number
  /** Documento de conteúdo próprio (`source.type = 'content'`): bloco inicial, 0-based. */
  bloco?: number
  /** Bloco final exclusivo (padrão: `bloco + 1`). */
  blocoFim?: number
  /** Documento PDF: página (1-based). */
  pagina?: number
  /** Documento de texto: trecho a citar (precisa existir no texto). */
  trecho?: string
}

export interface BlocoDoRoteiro {
  texto: string
  citacoes?: CitacaoDoRoteiro[]
}

export interface RoteiroAnthropic {
  quando?: {
    /** O texto do pedido (sistema + mensagens + documentos de texto) contém isto. */
    contem?: string
    modelo?: string
    /** O pedido tem um documento PDF / uma imagem (transcrição). */
    temPdf?: boolean
    temImagem?: boolean
    /** Só dentro de um lote: o `custom_id` do pedido. */
    customId?: string
    /** O pedido pediu streaming (`stream: true`). */
    stream?: boolean
  }
  resposta?: { blocos: BlocoDoRoteiro[]; stopReason?: 'end_turn' | 'max_tokens' | 'refusal' }
  /** Responde com erro HTTP (ex.: 429 `rate_limit_error`, 529 `overloaded_error`). */
  erro?: { status: number; tipo: string; mensagem?: string }
  /**
   * Só com `stream: true`: a resposta começa (200) e, depois de `depoisDeBlocos` blocos completos
   * (padrão 1), sai um evento `error` (padrão `overloaded_error`) e o stream acaba sem
   * `message_stop`. O SDK lança `APIError` no meio da leitura.
   */
  erroNoStream?: { depoisDeBlocos?: number; tipo?: string; mensagem?: string }
}

/** Atalho: uma linha `chave: valor` citando um bloco de um documento (o formato da extração). */
export function linhaCitada(texto: string, documento: number, bloco: number): BlocoDoRoteiro {
  return { texto, citacoes: [{ documento, bloco }] }
}

// Tipos do pedido (só o que o simulador lê) -----------------------------------------------------------

type Json = Record<string, unknown>

interface Documento {
  indice: number
  fonte: 'content' | 'text' | 'pdf' | 'outro'
  titulo: string | null
  citacoes: boolean
  /** Blocos citáveis: blocos do conteúdo próprio, ou o texto inteiro, ou uma "página" por PDF. */
  blocos: string[]
}

interface PedidoLido {
  modelo: string
  stream: boolean
  textoCompleto: string
  documentos: Documento[]
  temPdf: boolean
  temImagem: boolean
  tokensTotais: number
  /** Tokens do prefixo marcado com `cache_control` (0 se não há) e a chave dele. */
  prefixoEmCache: { tokens: number; chave: string } | null
}

const ehObjeto = (valor: unknown): valor is Json =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

export function hashCurto(valor: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < valor.length; i++) {
    hash ^= valor.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function tokensDe(texto: string, binario = false): number {
  return texto.length === 0 ? 0 : Math.ceil(texto.length / (binario ? 3 : 4))
}

function blocosDoConteudo(conteudo: unknown): unknown[] {
  if (typeof conteudo === 'string') return [{ type: 'text', text: conteudo }]
  return Array.isArray(conteudo) ? conteudo : []
}

/** Lê o pedido do jeito que a API lê: documentos na ordem em que aparecem nas mensagens. */
export function lerPedido(corpo: Json): PedidoLido {
  const textos: string[] = []
  const documentos: Documento[] = []
  let temPdf = false
  let temImagem = false
  let tokens = 0
  let ultimoCache = -1
  const partes: string[] = []

  const somar = (parte: unknown, texto: string, binario = false) => {
    tokens += tokensDe(texto, binario)
    partes.push(JSON.stringify(parte))
    if (ehObjeto(parte) && parte.cache_control) ultimoCache = partes.length
  }

  for (const ferramenta of Array.isArray(corpo.tools) ? corpo.tools : []) {
    somar(ferramenta, JSON.stringify(ferramenta))
  }
  for (const bloco of blocosDoConteudo(corpo.system)) {
    const texto = ehObjeto(bloco) && typeof bloco.text === 'string' ? bloco.text : ''
    textos.push(texto)
    somar(bloco, texto)
  }
  for (const mensagem of Array.isArray(corpo.messages) ? corpo.messages : []) {
    if (!ehObjeto(mensagem)) continue
    for (const bloco of blocosDoConteudo(mensagem.content)) {
      if (!ehObjeto(bloco)) continue
      if (bloco.type === 'text' && typeof bloco.text === 'string') {
        textos.push(bloco.text)
        somar(bloco, bloco.text)
      } else if (bloco.type === 'image') {
        temImagem = true
        const fonte = ehObjeto(bloco.source) ? bloco.source : {}
        somar(bloco, String(fonte.data ?? fonte.url ?? ''), true)
      } else if (bloco.type === 'document') {
        const fonte = ehObjeto(bloco.source) ? bloco.source : {}
        const citacoes = ehObjeto(bloco.citations) && bloco.citations.enabled === true
        const titulo = typeof bloco.title === 'string' ? bloco.title : null
        let doc: Documento
        if (fonte.type === 'content') {
          const blocos = blocosDoConteudo(fonte.content).map((b) =>
            ehObjeto(b) && typeof b.text === 'string' ? b.text : '',
          )
          doc = { indice: documentos.length, fonte: 'content', titulo, citacoes, blocos }
          textos.push(...blocos)
          somar(bloco, blocos.join('\n'))
        } else if (fonte.type === 'text' && typeof fonte.data === 'string') {
          doc = { indice: documentos.length, fonte: 'text', titulo, citacoes, blocos: [fonte.data] }
          textos.push(fonte.data)
          somar(bloco, fonte.data)
        } else if (fonte.media_type === 'application/pdf' || fonte.type === 'file') {
          temPdf = true
          const dados = String(fonte.data ?? fonte.file_id ?? fonte.url ?? '')
          doc = {
            indice: documentos.length,
            fonte: 'pdf',
            titulo,
            citacoes,
            blocos: [`Página simulada 1 do PDF ${hashCurto(dados)}.`],
          }
          somar(bloco, dados, true)
        } else {
          doc = { indice: documentos.length, fonte: 'outro', titulo, citacoes, blocos: [] }
          somar(bloco, '')
        }
        documentos.push(doc)
      } else {
        somar(bloco, JSON.stringify(bloco))
      }
    }
  }

  const prefixoEmCache =
    ultimoCache > 0
      ? {
          tokens: partes.slice(0, ultimoCache).reduce((total, parte) => total + tokensDe(parte), 0),
          chave: hashCurto(`${String(corpo.model)}|${partes.slice(0, ultimoCache).join('|')}`),
        }
      : null
  return {
    modelo: String(corpo.model ?? ''),
    stream: corpo.stream === true,
    textoCompleto: textos.join('\n'),
    documentos,
    temPdf,
    temImagem,
    tokensTotais: tokens,
    prefixoEmCache: prefixoEmCache && {
      ...prefixoEmCache,
      tokens: Math.min(prefixoEmCache.tokens, tokens),
    },
  }
}

// Respostas ----------------------------------------------------------------------------------------

export interface ErroDaApi {
  status: number
  corpo: { type: 'error'; error: { type: string; message: string }; request_id: string }
}

function erroDaApi(status: number, tipo: string, mensagem: string): ErroDaApi {
  return {
    status,
    corpo: { type: 'error', error: { type: tipo, message: mensagem }, request_id: 'req_simulado' },
  }
}

function citacaoResolvida(pedido: PedidoLido, citacao: CitacaoDoRoteiro): Json | ErroDaApi {
  const doc = pedido.documentos[citacao.documento]
  if (!doc)
    return erroDaApi(
      400,
      'invalid_request_error',
      `roteiro cita o documento ${citacao.documento}, que não está no pedido`,
    )
  if (!doc.citacoes)
    return erroDaApi(400, 'invalid_request_error', `documento ${doc.indice} sem citations.enabled`)
  const base = { document_index: doc.indice, document_title: doc.titulo, file_id: null }
  if (doc.fonte === 'content') {
    const inicio = citacao.bloco ?? 0
    const fim = citacao.blocoFim ?? inicio + 1
    if (inicio < 0 || fim <= inicio || fim > doc.blocos.length) {
      return erroDaApi(
        400,
        'invalid_request_error',
        `bloco ${inicio}–${fim} fora do documento ${doc.indice}`,
      )
    }
    return {
      type: 'content_block_location',
      cited_text: doc.blocos.slice(inicio, fim).join(''),
      start_block_index: inicio,
      end_block_index: fim,
      ...base,
    }
  }
  if (doc.fonte === 'pdf') {
    const pagina = citacao.pagina ?? 1
    return {
      type: 'page_location',
      cited_text: citacao.trecho ?? doc.blocos[0] ?? '',
      start_page_number: pagina,
      end_page_number: pagina + 1,
      ...base,
    }
  }
  const texto = doc.blocos[0] ?? ''
  const trecho = citacao.trecho ?? texto
  const inicio = texto.indexOf(trecho)
  if (inicio < 0)
    return erroDaApi(400, 'invalid_request_error', 'trecho do roteiro não está no documento')
  return {
    type: 'char_location',
    cited_text: trecho,
    start_char_index: inicio,
    end_char_index: inicio + trecho.length,
    ...base,
  }
}

function blocosPadrao(pedido: PedidoLido, hash: string): BlocoDoRoteiro[] {
  const citaveis = pedido.documentos.filter((doc) => doc.citacoes && doc.blocos.length > 0)
  if (citaveis.length > 0) {
    const blocos: BlocoDoRoteiro[] = [{ texto: 'Resposta simulada com citações.\n' }]
    for (const doc of citaveis) {
      doc.blocos.slice(0, 3).forEach((_, bloco) => {
        blocos.push({
          texto: `Trecho ${doc.indice}.${bloco}.`,
          citacoes: [
            doc.fonte === 'pdf'
              ? { documento: doc.indice, pagina: 1 }
              : { documento: doc.indice, bloco },
          ],
        })
      })
    }
    return blocos
  }
  if (pedido.temPdf || pedido.temImagem) return [{ texto: `TRANSCRIÇÃO SIMULADA ${hash}` }]
  return [{ texto: `Resposta simulada de ${pedido.modelo} (${hash}).` }]
}

function casa(roteiro: RoteiroAnthropic, pedido: PedidoLido, customId?: string): boolean {
  const quando = roteiro.quando ?? {}
  if (quando.contem !== undefined && !pedido.textoCompleto.includes(quando.contem)) return false
  if (quando.modelo !== undefined && quando.modelo !== pedido.modelo) return false
  if (quando.temPdf !== undefined && quando.temPdf !== pedido.temPdf) return false
  if (quando.temImagem !== undefined && quando.temImagem !== pedido.temImagem) return false
  if (quando.customId !== undefined && quando.customId !== customId) return false
  if (quando.stream !== undefined && quando.stream !== pedido.stream) return false
  return true
}

function validar(corpo: Json): ErroDaApi | null {
  if (typeof corpo.model !== 'string' || !corpo.model.startsWith('claude-')) {
    return erroDaApi(400, 'invalid_request_error', 'model: informe um modelo Claude')
  }
  if (typeof corpo.max_tokens !== 'number' || corpo.max_tokens < 1) {
    return erroDaApi(400, 'invalid_request_error', 'max_tokens: obrigatório')
  }
  if (!Array.isArray(corpo.messages) || corpo.messages.length === 0) {
    return erroDaApi(400, 'invalid_request_error', 'messages: obrigatório')
  }
  if (corpo.stream !== undefined && typeof corpo.stream !== 'boolean') {
    return erroDaApi(400, 'invalid_request_error', 'stream: precisa ser booleano')
  }
  const formato = ehObjeto(corpo.output_config) ? corpo.output_config.format : undefined
  if (formato && JSON.stringify(corpo.messages).includes('"citations":{"enabled":true')) {
    return erroDaApi(
      400,
      'invalid_request_error',
      'citations não combinam com output_config.format',
    )
  }
  return null
}

export interface ContextoAnthropic {
  kv: KvSimples
  /** Lista de roteiros vigente. */
  roteiros: RoteiroAnthropic[]
  /** Número sequencial para ids (`msg_sim_<n>`). */
  proximoNumero(): Promise<number>
}

/** Monta a mensagem (ou o erro) de um pedido. `lote`: veio da Batch API. */
export async function responderMensagem(
  corpo: Json,
  contexto: ContextoAnthropic,
  opcoes: { lote?: boolean; customId?: string } = {},
): Promise<{ status: 200; mensagem: Json; roteiro?: RoteiroAnthropic } | ErroDaApi> {
  const invalido = validar(corpo)
  if (invalido) return invalido
  if (opcoes.lote && corpo.stream === true) {
    return erroDaApi(400, 'invalid_request_error', 'stream: não vale dentro de um lote')
  }
  const pedido = lerPedido(corpo)
  const hash = hashCurto(JSON.stringify(corpo))
  const roteiro = contexto.roteiros.find((r) => casa(r, pedido, opcoes.customId))
  if (roteiro?.erro) {
    return erroDaApi(
      roteiro.erro.status,
      roteiro.erro.tipo,
      roteiro.erro.mensagem ?? 'erro simulado',
    )
  }
  const blocos = roteiro?.resposta?.blocos ?? blocosPadrao(pedido, hash)

  const conteudo: Json[] = []
  for (const bloco of blocos) {
    let citacoes: Json[] | null = null
    if (bloco.citacoes?.length) {
      citacoes = []
      for (const citacao of bloco.citacoes) {
        const resolvida = citacaoResolvida(pedido, citacao)
        if ('corpo' in resolvida && 'status' in resolvida) return resolvida as ErroDaApi
        citacoes.push(resolvida as Json)
      }
    }
    conteudo.push({ type: 'text', text: bloco.texto, citations: citacoes })
  }

  let lidosDoCache = 0
  let escritosNoCache = 0
  if (pedido.prefixoEmCache && pedido.prefixoEmCache.tokens > 0) {
    const chave = `anthropic:cache:${pedido.prefixoEmCache.chave}`
    if (await contexto.kv.get(chave)) lidosDoCache = pedido.prefixoEmCache.tokens
    else {
      escritosNoCache = pedido.prefixoEmCache.tokens
      await contexto.kv.put(chave, '1')
    }
  }
  const saida = conteudo.reduce((total, b) => total + tokensDe(String(b.text)), 0)
  const numero = await contexto.proximoNumero()
  return {
    status: 200,
    roteiro,
    mensagem: {
      id: `msg_sim_${String(numero).padStart(6, '0')}`,
      type: 'message',
      role: 'assistant',
      model: pedido.modelo,
      content: conteudo,
      stop_reason: roteiro?.resposta?.stopReason ?? 'end_turn',
      stop_sequence: null,
      stop_details:
        roteiro?.resposta?.stopReason === 'refusal'
          ? { type: 'refusal', category: null, explanation: 'recusa simulada' }
          : null,
      usage: {
        input_tokens: pedido.tokensTotais - lidosDoCache - escritosNoCache,
        output_tokens: Math.min(saida, Number(corpo.max_tokens)),
        cache_creation_input_tokens: escritosNoCache,
        cache_read_input_tokens: lidosDoCache,
        cache_creation: null,
        inference_geo: null,
        output_tokens_details: null,
        server_tool_use: null,
        service_tier: opcoes.lote ? 'batch' : 'standard',
        speed: null,
      },
    },
  }
}

// Streaming (SSE) ----------------------------------------------------------------------------------

/** Pedaços determinísticos do texto (~24 caracteres, cortando em espaço quando dá). */
export function pedacosDoTexto(texto: string, tamanho = 24): string[] {
  const pedacos: string[] = []
  let resto = texto
  while (resto.length > tamanho) {
    const espaco = resto.lastIndexOf(' ', tamanho)
    const corte = espaco > 0 ? espaco + 1 : tamanho
    pedacos.push(resto.slice(0, corte))
    resto = resto.slice(corte)
  }
  if (resto || pedacos.length === 0) pedacos.push(resto)
  return pedacos
}

/** Os eventos SSE da mensagem pronta, na ordem da API real. */
export function eventosDoStream(
  mensagem: Json,
  erroNoStream?: RoteiroAnthropic['erroNoStream'],
): { evento: string; dados: Json }[] {
  const uso = mensagem.usage as Record<string, unknown>
  const blocos = mensagem.content as Json[]
  const eventos: { evento: string; dados: Json }[] = [
    {
      evento: 'message_start',
      dados: {
        type: 'message_start',
        message: {
          ...mensagem,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          stop_details: null,
          usage: { ...uso, output_tokens: 1 },
        },
      },
    },
  ]
  const corteEm = erroNoStream ? Math.max(0, erroNoStream.depoisDeBlocos ?? 1) : Infinity
  for (const [indice, bloco] of blocos.entries()) {
    if (indice >= corteEm) break
    eventos.push({
      evento: 'content_block_start',
      dados: {
        type: 'content_block_start',
        index: indice,
        content_block: { type: 'text', text: '' },
      },
    })
    for (const pedaco of pedacosDoTexto(String(bloco.text ?? ''))) {
      eventos.push({
        evento: 'content_block_delta',
        dados: {
          type: 'content_block_delta',
          index: indice,
          delta: { type: 'text_delta', text: pedaco },
        },
      })
    }
    for (const citacao of (bloco.citations as Json[] | null) ?? []) {
      eventos.push({
        evento: 'content_block_delta',
        dados: {
          type: 'content_block_delta',
          index: indice,
          delta: { type: 'citations_delta', citation: citacao },
        },
      })
    }
    eventos.push({
      evento: 'content_block_stop',
      dados: { type: 'content_block_stop', index: indice },
    })
  }
  if (erroNoStream) {
    eventos.push({
      evento: 'error',
      dados: {
        type: 'error',
        error: {
          type: erroNoStream.tipo ?? 'overloaded_error',
          message: erroNoStream.mensagem ?? 'erro simulado no meio do stream',
        },
      },
    })
    return eventos
  }
  eventos.push(
    {
      evento: 'message_delta',
      dados: {
        type: 'message_delta',
        delta: {
          stop_reason: mensagem.stop_reason,
          stop_sequence: null,
          stop_details: mensagem.stop_details ?? null,
        },
        usage: {
          input_tokens: uso.input_tokens,
          output_tokens: uso.output_tokens,
          cache_creation_input_tokens: uso.cache_creation_input_tokens,
          cache_read_input_tokens: uso.cache_read_input_tokens,
          server_tool_use: null,
        },
      },
    },
    { evento: 'message_stop', dados: { type: 'message_stop' } },
  )
  return eventos
}

function respostaEmStream(
  mensagem: Json,
  erroNoStream?: RoteiroAnthropic['erroNoStream'],
): Response {
  const texto = eventosDoStream(mensagem, erroNoStream)
    .map(({ evento, dados }) => `event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`)
    .join('')
  return new Response(texto, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      'request-id': 'req_simulado',
    },
  })
}

// Batches ------------------------------------------------------------------------------------------

interface LoteGuardado {
  lote: Json
  /** Linhas do JSONL de resultados, já calculadas na criação. */
  resultados: Json[]
  terminado: boolean
}

const chaveDoLote = (id: string) => `anthropic:lote:${id}`
const LISTA_DE_LOTES = 'anthropic:lotes'

function contagens(resultados: Json[], terminado: boolean) {
  const conta = { processing: 0, succeeded: 0, errored: 0, canceled: 0, expired: 0 }
  for (const linha of resultados) {
    if (!terminado) conta.processing++
    else conta[(linha.result as { type: keyof typeof conta }).type]++
  }
  return conta
}

function loteVisivel(guardado: LoteGuardado, urlDosResultados: string): Json {
  return {
    ...guardado.lote,
    processing_status: guardado.terminado ? 'ended' : guardado.lote.processing_status,
    request_counts: contagens(guardado.resultados, guardado.terminado),
    results_url: guardado.terminado ? urlDosResultados : null,
  }
}

async function lerLote(kv: KvSimples, id: string): Promise<LoteGuardado | null> {
  const bruto = await kv.get(chaveDoLote(id))
  return bruto ? (JSON.parse(bruto) as LoteGuardado) : null
}

const json = (corpo: unknown, status = 200) => Response.json(corpo, { status })

/** Trata as rotas `/v1/...` (o prefixo `/anthropic` já saiu de `caminho`). */
export async function tratarAnthropic(
  pedido: Request,
  caminho: string,
  prefixo: string,
  contexto: ContextoAnthropic,
  agora: () => Date = () => new Date(),
): Promise<{ resposta: Response; chamada?: { modelo: string; entrada: number; saida: number } }> {
  const url = new URL(pedido.url)
  const base = `${url.origin}${prefixo}`
  const corpo = async (): Promise<Json> => {
    try {
      const lido = (await pedido.json()) as unknown
      return ehObjeto(lido) ? lido : {}
    } catch {
      return {}
    }
  }
  const comErro = (erro: ErroDaApi) => ({ resposta: json(erro.corpo, erro.status) })

  if (pedido.method === 'POST' && caminho === '/v1/messages') {
    const corpoDoPedido = await corpo()
    const resultado = await responderMensagem(corpoDoPedido, contexto)
    if ('corpo' in resultado) return comErro(resultado)
    const uso = resultado.mensagem.usage as Record<string, number>
    return {
      resposta:
        corpoDoPedido.stream === true
          ? respostaEmStream(resultado.mensagem, resultado.roteiro?.erroNoStream)
          : json(resultado.mensagem),
      chamada: {
        modelo: String(resultado.mensagem.model),
        entrada:
          uso.input_tokens! + uso.cache_read_input_tokens! + uso.cache_creation_input_tokens!,
        saida: uso.output_tokens!,
      },
    }
  }

  if (pedido.method === 'POST' && caminho === '/v1/messages/batches') {
    const { requests } = await corpo()
    if (!Array.isArray(requests) || requests.length === 0) {
      return comErro(erroDaApi(400, 'invalid_request_error', 'requests: obrigatório'))
    }
    const ids = requests.map((r) => (ehObjeto(r) ? String(r.custom_id ?? '') : ''))
    if (ids.some((id) => !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) || new Set(ids).size !== ids.length) {
      return comErro(
        erroDaApi(400, 'invalid_request_error', 'custom_id ausente, inválido ou repetido'),
      )
    }
    const resultados: Json[] = []
    for (const req of requests as Json[]) {
      const params = ehObjeto(req.params) ? req.params : {}
      const resultado = await responderMensagem(params, contexto, {
        lote: true,
        customId: String(req.custom_id),
      })
      resultados.push({
        custom_id: req.custom_id,
        result:
          'mensagem' in resultado
            ? { type: 'succeeded', message: resultado.mensagem }
            : { type: 'errored', error: resultado.corpo },
      })
    }
    const numero = await contexto.proximoNumero()
    const criado = agora()
    const id = `msgbatch_sim_${String(numero).padStart(6, '0')}`
    const guardado: LoteGuardado = {
      lote: {
        id,
        type: 'message_batch',
        processing_status: 'in_progress',
        created_at: criado.toISOString(),
        expires_at: new Date(criado.getTime() + 24 * 3_600_000).toISOString(),
        ended_at: null,
        archived_at: null,
        cancel_initiated_at: null,
      },
      resultados,
      terminado: false,
    }
    await contexto.kv.put(chaveDoLote(id), JSON.stringify(guardado))
    const lista = JSON.parse((await contexto.kv.get(LISTA_DE_LOTES)) ?? '[]') as string[]
    await contexto.kv.put(LISTA_DE_LOTES, JSON.stringify([...lista, id].slice(-100)))
    return { resposta: json(loteVisivel(guardado, '')) }
  }

  if (pedido.method === 'GET' && caminho === '/v1/messages/batches') {
    const lista = JSON.parse((await contexto.kv.get(LISTA_DE_LOTES)) ?? '[]') as string[]
    const lotes: Json[] = []
    for (const id of [...lista].reverse()) {
      const guardado = await lerLote(contexto.kv, id)
      if (guardado) lotes.push(loteVisivel(guardado, `${base}/v1/messages/batches/${id}/results`))
    }
    return {
      resposta: json({
        data: lotes,
        has_more: false,
        first_id: lotes[0]?.id ?? null,
        last_id: lotes.at(-1)?.id ?? null,
      }),
    }
  }

  const rotaDoLote = caminho.match(/^\/v1\/messages\/batches\/([^/]+)(\/results|\/cancel)?$/)
  if (rotaDoLote) {
    const [, id, acao] = rotaDoLote as [string, string, string | undefined]
    const guardado = await lerLote(contexto.kv, id)
    if (!guardado) return comErro(erroDaApi(404, 'not_found_error', `lote ${id} não existe`))
    const urlDosResultados = `${base}/v1/messages/batches/${id}/results`

    if (pedido.method === 'GET' && !acao) {
      // O lote termina na primeira consulta: o teste vê `in_progress` na criação e `ended` depois.
      if (!guardado.terminado) {
        guardado.terminado = true
        guardado.lote.ended_at = agora().toISOString()
        await contexto.kv.put(chaveDoLote(id), JSON.stringify(guardado))
      }
      return { resposta: json(loteVisivel(guardado, urlDosResultados)) }
    }
    if (pedido.method === 'POST' && acao === '/cancel') {
      if (!guardado.terminado) {
        guardado.lote.cancel_initiated_at = agora().toISOString()
        guardado.lote.ended_at = guardado.lote.cancel_initiated_at
        guardado.resultados = guardado.resultados.map((linha) => ({
          custom_id: linha.custom_id,
          result: { type: 'canceled' },
        }))
        guardado.terminado = true
        await contexto.kv.put(chaveDoLote(id), JSON.stringify(guardado))
      }
      return { resposta: json(loteVisivel(guardado, urlDosResultados)) }
    }
    if (pedido.method === 'GET' && acao === '/results') {
      if (!guardado.terminado) {
        return comErro(erroDaApi(404, 'not_found_error', 'o lote ainda não terminou'))
      }
      const jsonl = guardado.resultados.map((linha) => JSON.stringify(linha)).join('\n') + '\n'
      return {
        resposta: new Response(jsonl, { headers: { 'content-type': 'application/binary' } }),
      }
    }
  }

  return comErro(
    erroDaApi(404, 'not_found_error', `rota não simulada: ${pedido.method} ${caminho}`),
  )
}
