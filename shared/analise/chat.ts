// Núcleo do chat "Pergunte sobre este imóvel" (F14, analise.md §7; B6). O mesmo para o imóvel do
// catálogo (`/api/imoveis/:id/chat`) e para o edital enviado na F8 (`/api/analises/:id/chat`).
//
// - O Haiku 5.5 recebe os documentos (custom content com `citations.enabled` e `cache_control`), o
//   glossário resumido (no sistema, em cache), as últimas trocas da conversa e a pergunta.
// - Tudo o que vai ao modelo é texto mascarado: os documentos já vêm de `textos/{sha256}.json`, e a
//   pergunta e o histórico passam por `mascararPII` aqui (a pessoa pode digitar um CPF).
//   `conferirSemPii` bloqueia a chamada se algo escapar.
// - A resposta sai em streaming, frase a frase: cada frase completa passa pelo filtro de termos
//   proibidos (nada de "recomendamos", "compre", "vale a pena"; AGENTS.md regra 6) antes de sair. A
//   frase reprovada some e, no fim, entra um aviso fixo. As citações saem depois do pedaço que
//   sustentam, com `inicio`/`fim` no texto que a pessoa viu.
// - "O edital não informa" = resposta sem nenhuma citação (pedido #78 g).
import type Anthropic from '@anthropic-ai/sdk'
import type { CitacaoDoChat, PapelDoChat } from '../contratos/chat'
import type { Citacao, ImovelBruto } from '../contratos/dominio'
import type { CustoDeChamada } from '../db/analises'
import { conferirSemPii, custoDaResposta, MODELOS_DE_IA, type UsoDaApi } from './ia'
import { citacaoDoContrato, type CitacaoDaApi, type MapaDoPedido } from './parser'
import { blocosDosDocumentos, instrucaoDoImovel, type DocumentoDaAnalise } from './pedidos'
import { mascararPII } from './pii'
import { PROMPT_CHAT } from './prompts/chat.v1'
import { temTermoProibido } from './riscos'

export { FRASE_NAO_INFORMA, VERSAO_CHAT } from './prompts/chat.v1'

/** Modelo do chat (analise.md §7). */
export const MODELO_DO_CHAT = MODELOS_DE_IA.haiku
/** Teto de tokens da resposta (6 frases curtas cabem com folga). */
export const MAXIMO_DE_TOKENS_DA_RESPOSTA = 1_200
/** Quantas mensagens anteriores vão como contexto (3 trocas). */
export const MENSAGENS_DO_HISTORICO = 6

/** Entra no lugar das frases reprovadas pelo filtro (sem termo proibido, sem citação). */
export const AVISO_SEM_RECOMENDACAO =
  'Não damos opinião sobre arrematar ou não este imóvel: mostramos o que os documentos dizem para você decidir.'

export interface MensagemAnterior {
  papel: PapelDoChat
  texto: string
}

export interface EntradaDoChat {
  /** Documentos com o texto JÁ MASCARADO (de `textos/{sha256}.json`). */
  documentos: DocumentoDaAnalise[]
  /** Dados públicos do imóvel do catálogo (vazio no upload). */
  contexto: Partial<ImovelBruto>
  /** Mensagens anteriores da conversa, da mais antiga para a mais nova. */
  historico: MensagemAnterior[]
  pergunta: string
}

export interface PedidoDoChat {
  params: Anthropic.MessageCreateParamsStreaming
  mapa: MapaDoPedido
}

/** Mascara um texto digitado pela pessoa (pergunta ou histórico) antes de ir ao modelo. */
export function mascararTexto(texto: string): string {
  return mascararPII([texto]).paginas[0] ?? ''
}

/** As últimas trocas, começando por uma pergunta e alternando os papéis (exigência da API). */
export function historicoParaOModelo(historico: MensagemAnterior[]): MensagemAnterior[] {
  const recentes = historico.slice(-MENSAGENS_DO_HISTORICO)
  while (recentes[0] && recentes[0].papel !== 'usuario') recentes.shift()
  const alternadas: MensagemAnterior[] = []
  for (const mensagem of recentes) {
    if (alternadas.at(-1)?.papel === mensagem.papel) alternadas.pop()
    alternadas.push(mensagem)
  }
  // Termina numa resposta: a pergunta atual vem depois.
  if (alternadas.at(-1)?.papel === 'usuario') alternadas.pop()
  return alternadas
}

/**
 * Pedido à Messages API com streaming. Os documentos vão na primeira mensagem (o prefixo sistema +
 * documentos fica em cache entre as perguntas); depois o histórico e a pergunta, mascarados.
 */
export function pedidoDoChat(entrada: EntradaDoChat): PedidoDoChat {
  const { blocos, mapa } = blocosDosDocumentos(entrada.documentos, entrada.contexto.chaveFonte)
  const turnos = [
    ...historicoParaOModelo(entrada.historico),
    { papel: 'usuario' as const, texto: entrada.pergunta },
  ].map((turno) => ({ ...turno, texto: mascararTexto(turno.texto) }))
  const messages: Anthropic.MessageParam[] = turnos.map((turno, i) => {
    if (i === 0) {
      return {
        role: 'user',
        content: [
          ...blocos,
          {
            type: 'text',
            text: `${instrucaoDoImovel(entrada.contexto)}\n\nPergunta: ${turno.texto}`,
          },
        ],
      }
    }
    return {
      role: turno.papel === 'usuario' ? 'user' : 'assistant',
      content: turno.papel === 'usuario' ? `Pergunta: ${turno.texto}` : turno.texto,
    }
  })
  const params: Anthropic.MessageCreateParamsStreaming = {
    model: MODELO_DO_CHAT,
    max_tokens: MAXIMO_DE_TOKENS_DA_RESPOSTA,
    stream: true,
    system: [{ type: 'text', text: PROMPT_CHAT, cache_control: { type: 'ephemeral' } }],
    messages,
  }
  conferirSemPii(params)
  return { params, mapa }
}

// Filtro frase a frase -------------------------------------------------------------------------------

/**
 * Uma frase (pontuação final + o espaço que a segue) ou uma linha em branco fecham um pedaço. Uma
 * quebra de linha simples não fecha: "vale\na pena" precisa chegar inteiro ao filtro (a lista de
 * itens sem ponto sai junta, no fim do parágrafo).
 */
const FIM_DE_FRASE = /[.!?]+["')\]]*\s+|\n\s*\n/g

interface Trecho {
  brutoInicio: number
  brutoFim: number
  emitidoInicio: number
  mantido: boolean
}

/**
 * Recebe o texto bruto do modelo aos pedaços e devolve o texto que pode sair, frase a frase, sem as
 * frases com termo proibido. Guarda a correspondência bruto → emitido para posicionar as citações.
 */
export class FiltroDaResposta {
  private bruto = ''
  private decididoAte = 0
  private emitido = ''
  private readonly trechos: Trecho[] = []
  /** Alguma frase foi tirada. */
  filtrou = false

  get texto(): string {
    return this.emitido
  }

  get tamanhoBruto(): number {
    return this.bruto.length
  }

  get brutoDecidido(): number {
    return this.decididoAte
  }

  /** Soma um pedaço do modelo; devolve o texto que já pode sair (frases completas aprovadas). */
  somar(pedaco: string): string {
    this.bruto += pedaco
    let fim = this.decididoAte
    FIM_DE_FRASE.lastIndex = this.decididoAte
    for (
      let achado = FIM_DE_FRASE.exec(this.bruto);
      achado;
      achado = FIM_DE_FRASE.exec(this.bruto)
    ) {
      fim = achado.index + achado[0].length
    }
    return this.decidirAte(fim)
  }

  /** Fim do stream: decide o resto. */
  fechar(): string {
    return this.decidirAte(this.bruto.length)
  }

  /** Acrescenta um texto fixo (o aviso), já aprovado. */
  acrescentar(texto: string): string {
    const separador = this.emitido && !/\s$/.test(this.emitido) ? ' ' : ''
    this.emitido += separador + texto
    return separador + texto
  }

  /** Posição no texto emitido de uma posição do texto bruto já decidido. */
  posicao(bruto: number): number {
    for (const trecho of this.trechos) {
      if (bruto < trecho.brutoInicio || bruto > trecho.brutoFim) continue
      return trecho.mantido
        ? trecho.emitidoInicio + (bruto - trecho.brutoInicio)
        : trecho.emitidoInicio
    }
    return this.emitido.length
  }

  private decidirAte(fim: number): string {
    if (fim <= this.decididoAte) return ''
    const bloco = this.bruto.slice(this.decididoAte, fim)
    let saida = ''
    let cursor = this.decididoAte
    FIM_DE_FRASE.lastIndex = 0
    const frases: string[] = []
    let inicio = 0
    for (let achado = FIM_DE_FRASE.exec(bloco); achado; achado = FIM_DE_FRASE.exec(bloco)) {
      frases.push(bloco.slice(inicio, achado.index + achado[0].length))
      inicio = achado.index + achado[0].length
    }
    if (inicio < bloco.length) frases.push(bloco.slice(inicio))
    for (const frase of frases) {
      const mantido = !temTermoProibido(frase)
      if (!mantido) this.filtrou = true
      this.trechos.push({
        brutoInicio: cursor,
        brutoFim: cursor + frase.length,
        emitidoInicio: this.emitido.length,
        mantido,
      })
      if (mantido) {
        this.emitido += frase
        saida += frase
      }
      cursor += frase.length
    }
    this.decididoAte = fim
    return saida
  }
}

// Streaming ------------------------------------------------------------------------------------------

/** O que o núcleo produz enquanto o modelo responde (a rota converte em `EventoDoChat`). */
export type PassoDoChat =
  { tipo: 'texto'; texto: string } | { tipo: 'citacao'; citacao: CitacaoDoChat }

export interface ResultadoDoChat {
  texto: string
  citacoes: CitacaoDoChat[]
  /** O modelo recusou (`stop_reason: refusal`): nada é gravado e a cota volta. */
  recusada: boolean
  /** Alguma frase saiu pelo filtro de termos proibidos. */
  filtrada: boolean
  tokensEntrada: number | null
  tokensSaida: number | null
}

/** Erro do modelo no meio do stream; leva o custo do que já foi gasto. */
export class FalhaNoChat extends Error {
  constructor(
    mensagem: string,
    readonly custo: CustoDeChamada | null,
  ) {
    super(mensagem)
  }
}

interface CitacaoPendente {
  citacao: Citacao
  brutoInicio: number
  brutoFim: number
}

export interface OpcoesDoChat {
  /** Custo da chamada (uma vez, no fim ou na falha), para o `custo_ia`. */
  aoCustar?: (custo: CustoDeChamada) => void
  /** Ligações do custo (`custo_ia.imovel_id` / `analise_id`). */
  imovelId?: string | null
  analiseId?: string | null
}

/**
 * Pergunta ao modelo e produz o texto (frase a frase, filtrado) e as citações (depois do pedaço que
 * sustentam). Devolve o resultado para gravar. Lança `FalhaNoChat` se a API falhar.
 */
export async function* responderNoChat(
  anthropic: Anthropic,
  entrada: EntradaDoChat,
  opcoes: OpcoesDoChat = {},
): AsyncGenerator<PassoDoChat, ResultadoDoChat> {
  const { params, mapa } = pedidoDoChat(entrada)
  const filtro = new FiltroDaResposta()
  const citacoes: CitacaoDoChat[] = []
  const pendentes: CitacaoPendente[] = []
  let blocoInicio = 0
  let citacoesDoBloco: Citacao[] = []
  let uso = null as UsoDaApi | null
  let parada = null as string | null
  let custeado = false

  const custear = (): CustoDeChamada | null => {
    if (!uso || custeado) return null
    custeado = true
    const custo = custoDaResposta(params.model, uso, 'chat', {
      imovelId: opcoes.imovelId ?? null,
      analiseId: opcoes.analiseId ?? null,
    })
    opcoes.aoCustar?.(custo)
    return custo
  }

  /** As citações cujo pedaço já foi decidido saem, com as posições no texto emitido. */
  function* citacoesProntas(): Generator<PassoDoChat> {
    while (pendentes[0] && pendentes[0].brutoFim <= filtro.brutoDecidido) {
      const { citacao, brutoInicio, brutoFim } = pendentes.shift()!
      const inicio = filtro.posicao(brutoInicio)
      const fim = filtro.posicao(brutoFim)
      if (fim <= inicio) continue // o pedaço citado saiu pelo filtro
      const doChat: CitacaoDoChat = { ...citacao, inicio, fim }
      citacoes.push(doChat)
      yield { tipo: 'citacao', citacao: doChat }
    }
  }

  try {
    const stream = await anthropic.messages.create(params)
    for await (const evento of stream) {
      switch (evento.type) {
        case 'message_start':
          uso = { ...evento.message.usage }
          break
        case 'content_block_start':
          blocoInicio = filtro.tamanhoBruto
          citacoesDoBloco = []
          break
        case 'content_block_delta':
          if (evento.delta.type === 'text_delta') {
            const saida = filtro.somar(evento.delta.text)
            if (saida) yield { tipo: 'texto', texto: saida }
            yield* citacoesProntas()
          } else if (evento.delta.type === 'citations_delta') {
            const citacao = citacaoDoContrato(evento.delta.citation as CitacaoDaApi, mapa)
            if (citacao) citacoesDoBloco.push(citacao)
          }
          break
        case 'content_block_stop':
          for (const citacao of citacoesDoBloco) {
            pendentes.push({ citacao, brutoInicio: blocoInicio, brutoFim: filtro.tamanhoBruto })
          }
          citacoesDoBloco = []
          yield* citacoesProntas()
          break
        case 'message_delta':
          parada = evento.delta.stop_reason
          // O `message_delta` traz o total de tokens de saída; a entrada e o cache vêm do início.
          if (uso) uso = { ...uso, output_tokens: evento.usage.output_tokens }
          break
        default:
          break
      }
    }
  } catch (erro) {
    throw new FalhaNoChat(erro instanceof Error ? erro.message : String(erro), custear())
  } finally {
    // Também quando a pessoa desconecta (`gerador.return()` no meio): o que já foi gasto conta.
    custear()
  }

  const resto = filtro.fechar()
  if (resto) yield { tipo: 'texto', texto: resto }
  yield* citacoesProntas()
  if (filtro.filtrou || !filtro.texto.trim()) {
    const aviso = filtro.acrescentar(AVISO_SEM_RECOMENDACAO)
    yield { tipo: 'texto', texto: aviso }
  }
  return {
    texto: filtro.texto,
    citacoes,
    recusada: parada === 'refusal',
    filtrada: filtro.filtrou,
    tokensEntrada: uso
      ? uso.input_tokens +
        (uso.cache_read_input_tokens ?? 0) +
        (uso.cache_creation_input_tokens ?? 0)
      : null,
    tokensSaida: uso?.output_tokens ?? null,
  }
}
