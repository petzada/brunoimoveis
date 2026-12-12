// Chat "Pergunte sobre este imóvel" (F14; analise.md §7; preparo da fatia 4). A frente B responde
// (`POST /api/imoveis/:id/chat` e `POST /api/analises/:id/chat`, com streaming; núcleo em
// `shared/analise/chat.ts`) e a I2 mostra (aba Pergunte da ficha e da ficha de upload). Fonte única:
// mudar aqui é tarefa serial.
//
// Conversa = (usuário, imóvel do catálogo) ou (usuário, análise de upload). Não há tabela de
// conversa: as mensagens ficam em `chat_mensagem` (contratos.md §4), lidas e gravadas por
// `shared/db/chat.ts`.
import { z } from 'zod'
import { citacaoSchema, type Citacao } from './dominio'
import { ehIdCom } from './ids'
import { cotaDoRecursoSchema, type CotaDoRecurso } from './respostas'

export const PAPEIS_DO_CHAT = ['usuario', 'assistente'] as const
export type PapelDoChat = (typeof PAPEIS_DO_CHAT)[number]

/** Sobre o que é a conversa. */
export type AlvoDoChat =
  { tipo: 'imovel'; imovelId: string } | { tipo: 'analise'; analiseId: string }
export const alvoDoChatSchema = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('imovel'),
    imovelId: z.string().refine((id) => ehIdCom('imv', id), 'id de imóvel inválido'),
  }),
  z.object({
    tipo: z.literal('analise'),
    analiseId: z.string().refine((id) => ehIdCom('ana', id), 'id de análise inválido'),
  }),
]) satisfies z.ZodType<AlvoDoChat>

/** Tamanho máximo da pergunta, em caracteres (protege o custo e o prompt; ver pedido #78). */
export const TAMANHO_MAXIMO_DA_PERGUNTA = 1000

/** Corpo do `POST …/chat`. */
export interface PerguntaDoChat {
  pergunta: string
}
export const perguntaDoChatSchema = z.object({
  pergunta: z
    .string()
    .trim()
    .min(1, 'Escreva a sua pergunta.')
    .max(
      TAMANHO_MAXIMO_DA_PERGUNTA,
      `A pergunta pode ter até ${TAMANHO_MAXIMO_DA_PERGUNTA} letras.`,
    ),
}) satisfies z.ZodType<PerguntaDoChat, unknown>

/**
 * Citação de uma resposta: a `Citacao` do contrato (documento, página, trecho com placeholders de
 * PII) + o pedaço da resposta que ela sustenta, em posições de `texto` (`texto.slice(inicio, fim)`,
 * contando unidades UTF-16 como o `String` do JavaScript). É o que deixa a citação clicável no
 * lugar certo do texto (interface.md §2, "resposta com citações clicáveis").
 */
export interface CitacaoDoChat extends Citacao {
  inicio: number
  fim: number
}
export const citacaoDoChatSchema = citacaoSchema
  .extend({ inicio: z.number().int().nonnegative(), fim: z.number().int().nonnegative() })
  .refine((c) => c.fim >= c.inicio, 'fim antes do início') satisfies z.ZodType<CitacaoDoChat>

/** Uma mensagem da conversa. A pergunta do usuário não tem citações. */
export interface MensagemDoChat {
  id: string
  papel: PapelDoChat
  texto: string
  citacoes: CitacaoDoChat[]
  criadoEm: string
}
export const mensagemDoChatSchema = z.object({
  id: z.string().min(1),
  papel: z.enum(PAPEIS_DO_CHAT),
  texto: z.string(),
  citacoes: z.array(citacaoDoChatSchema),
  criadoEm: z.string(),
}) satisfies z.ZodType<MensagemDoChat>

/** Resposta do `GET …/chat`: a conversa até agora (mais antiga primeiro) e a cota de perguntas. */
export interface ConversaDoChat {
  mensagens: MensagemDoChat[]
  cota: CotaDoRecurso
}
export const conversaDoChatSchema = z.object({
  mensagens: z.array(mensagemDoChatSchema),
  cota: cotaDoRecursoSchema,
}) satisfies z.ZodType<ConversaDoChat>

// Streaming ----------------------------------------------------------------------------------------
//
// O `POST …/chat` responde 200 com `Content-Type: TIPO_DO_STREAM_DO_CHAT`: um `EventoDoChat` em JSON
// por linha (NDJSON). Erros antes de começar (cota esgotada, limite de taxa, imóvel inexistente,
// pergunta inválida, sem documentos) saem como `ErroDaApi` (JSON, `STATUS_DO_ERRO`), sem stream.
//
// Ordem: vários `texto` (pedaços a somar), com `citacao` depois do pedaço que ela sustenta (as
// posições são do texto acumulado); por fim exatamente um `fim` (a troca já gravada, com a cota
// atualizada) ou um `erro` (nada foi gravado e a cota foi devolvida).

export const TIPO_DO_STREAM_DO_CHAT = 'application/x-ndjson; charset=utf-8'

export const ERROS_DO_STREAM_DO_CHAT = [
  'falhou', // o modelo ou a rede falharam no meio
  'recusado', // o modelo recusou (`stop_reason: refusal`)
] as const
export type ErroDoStreamDoChat = (typeof ERROS_DO_STREAM_DO_CHAT)[number]

export type EventoDoChat =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'citacao'; citacao: CitacaoDoChat }
  | { tipo: 'fim'; pergunta: MensagemDoChat; resposta: MensagemDoChat; cota: CotaDoRecurso }
  | { tipo: 'erro'; codigo: ErroDoStreamDoChat; erro: string }

export const eventoDoChatSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('texto'), texto: z.string() }),
  z.object({ tipo: z.literal('citacao'), citacao: citacaoDoChatSchema }),
  z.object({
    tipo: z.literal('fim'),
    pergunta: mensagemDoChatSchema,
    resposta: mensagemDoChatSchema,
    cota: cotaDoRecursoSchema,
  }),
  z.object({
    tipo: z.literal('erro'),
    codigo: z.enum(ERROS_DO_STREAM_DO_CHAT),
    erro: z.string().min(1),
  }),
]) satisfies z.ZodType<EventoDoChat>

/** Uma linha do stream (JSON + `\n`). */
export function linhaDoEventoDoChat(evento: EventoDoChat): string {
  return `${JSON.stringify(eventoDoChatSchema.parse(evento))}\n`
}

/**
 * Lê o corpo do stream e devolve os eventos validados, na ordem. Linhas vazias são ignoradas;
 * linha que não casa com o schema lança (o servidor quebrou o contrato).
 */
export async function* lerEventosDoChat(
  corpo: ReadableStream<Uint8Array>,
): AsyncGenerator<EventoDoChat> {
  const leitor = corpo.getReader()
  const decodificador = new TextDecoder()
  let resto = ''
  try {
    for (;;) {
      const { value, done } = await leitor.read()
      resto += done ? decodificador.decode() : decodificador.decode(value, { stream: true })
      let quebra = resto.indexOf('\n')
      while (quebra >= 0) {
        const linha = resto.slice(0, quebra).trim()
        resto = resto.slice(quebra + 1)
        if (linha) yield eventoDoChatSchema.parse(JSON.parse(linha)) as EventoDoChat
        quebra = resto.indexOf('\n')
      }
      if (done) break
    }
    if (resto.trim()) yield eventoDoChatSchema.parse(JSON.parse(resto)) as EventoDoChat
  } finally {
    leitor.releaseLock()
  }
}
