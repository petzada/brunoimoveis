// Conversas do chat F14 (analise.md §7; preparo da fatia 4). Quem usa: o núcleo do chat da frente B
// (`shared/analise/chat.ts`, pelas rotas `/api/imoveis/:id/chat` e `/api/analises/:id/chat`) e a aba
// Pergunte da I2 (pela resposta do `GET`).
//
// `chat_mensagem` é por usuário (👤): toda leitura e escrita passa por `doUsuario`. A conversa é
// (usuário, imóvel do catálogo) ou (usuário, análise de upload dele); a cota de perguntas fica em
// `shared/cotas` (`consumirCota(d1, usuarioId, 'chat')` antes de chamar o modelo).
import type { D1Database } from '@cloudflare/workers-types'
import { and, desc, eq, lt } from 'drizzle-orm'
import {
  citacaoDoChatSchema,
  type AlvoDoChat,
  type CitacaoDoChat,
  type MensagemDoChat,
  type PapelDoChat,
} from '../contratos/chat'
import { novoId } from '../contratos/ids'
import { analisePorId } from './analises'
import { documentosDoImovel, documentosPorIds, type LinhaDocumento } from './documentos'
import { doUsuario, global, type Linha } from './dono'
import { analise, chatMensagem, imovel } from './schema'

/** Mensagens por página no histórico (padrão) e no máximo. */
export const MENSAGENS_POR_PAGINA = 50
const MAXIMO_POR_PAGINA = 200

function daConversa(alvo: AlvoDoChat) {
  return alvo.tipo === 'imovel'
    ? eq(chatMensagem.imovelId, alvo.imovelId)
    : eq(chatMensagem.analiseId, alvo.analiseId)
}

function mensagemDaLinha(linha: Linha<typeof chatMensagem>): MensagemDoChat {
  return {
    id: linha.id,
    papel: linha.papel as PapelDoChat,
    texto: linha.texto,
    citacoes: linha.citacoes ?? [],
    criadoEm: linha.criadoEm,
  }
}

/**
 * O fim da conversa (as `limite` mensagens mais novas), da mais antiga para a mais nova. Para a
 * página anterior, passe o `id` da mensagem mais antiga em `antesDe`. Só as mensagens do usuário.
 */
export async function mensagensDoChat(
  d1: D1Database,
  usuarioId: string,
  alvo: AlvoDoChat,
  opcoes: { limite?: number; antesDe?: string } = {},
): Promise<MensagemDoChat[]> {
  const limite = Math.min(
    Math.max(Math.trunc(opcoes.limite ?? MENSAGENS_POR_PAGINA), 1),
    MAXIMO_POR_PAGINA,
  )
  const onde = opcoes.antesDe
    ? and(daConversa(alvo), lt(chatMensagem.id, opcoes.antesDe))
    : daConversa(alvo)
  const linhas = await doUsuario(d1, usuarioId)
    .selecionar(chatMensagem, onde)
    .orderBy(desc(chatMensagem.id))
    .limit(limite)
  return linhas.reverse().map(mensagemDaLinha)
}

/**
 * Confere que o alvo existe e que o usuário pode conversar sobre ele: imóvel do catálogo, ou
 * análise de upload do próprio usuário. Análise do catálogo ou de outro usuário dá `false`.
 */
export async function alvoDoChatExiste(
  d1: D1Database,
  usuarioId: string,
  alvo: AlvoDoChat,
): Promise<boolean> {
  if (alvo.tipo === 'imovel') {
    return (await global(d1).contar(imovel, eq(imovel.id, alvo.imovelId))) > 0
  }
  return (await doUsuario(d1, usuarioId).contar(analise, eq(analise.id, alvo.analiseId))) > 0
}

/**
 * Os documentos que o chat lê (custom content com cache): os do catálogo ligados ao imóvel (com o
 * papel) ou os da análise de upload do usuário, na ordem da análise. `null` se o alvo não existe
 * para esse usuário. Quem chama filtra `textoStatus = 'pronto'` e lê `textoR2Key` no R2; sem
 * nenhum pronto, responde `sem_documentos`.
 */
export async function documentosDoChat(
  d1: D1Database,
  usuarioId: string,
  alvo: AlvoDoChat,
): Promise<LinhaDocumento[] | null> {
  if (alvo.tipo === 'imovel') {
    if (!(await alvoDoChatExiste(d1, usuarioId, alvo))) return null
    return (await documentosDoImovel(d1, alvo.imovelId)).map((item) => item.documento)
  }
  const linha = await analisePorId(d1, usuarioId, alvo.analiseId)
  if (!linha) return null
  return documentosPorIds(d1, usuarioId, linha.documentoIds)
}

export interface RespostaParaGravar {
  texto: string
  citacoes: CitacaoDoChat[]
  tokensEntrada?: number | null
  tokensSaida?: number | null
}

/**
 * Grava a pergunta e a resposta juntas (lote atômico), no fim do stream: se o modelo falhar no
 * meio, nada fica gravado. As citações são validadas pelo contrato e precisam caber no texto.
 * Devolve as duas mensagens, ou `null` se o alvo não existe para esse usuário (análise de outro).
 */
export async function gravarTrocaDoChat(
  d1: D1Database,
  usuarioId: string,
  alvo: AlvoDoChat,
  troca: { pergunta: string; resposta: RespostaParaGravar },
  agora: Date = new Date(),
): Promise<{ pergunta: MensagemDoChat; resposta: MensagemDoChat } | null> {
  const citacoes = troca.resposta.citacoes.map((c) => citacaoDoChatSchema.parse(c))
  if (citacoes.some((c) => c.fim > troca.resposta.texto.length)) {
    throw new Error('citação fora do texto da resposta')
  }
  if (!(await alvoDoChatExiste(d1, usuarioId, alvo))) return null
  const conversa =
    alvo.tipo === 'imovel'
      ? { imovelId: alvo.imovelId, analiseId: null }
      : { imovelId: null, analiseId: alvo.analiseId }
  // A resposta nasce 1 ms depois: os ids (ULID) e `criado_em` ordenam a troca.
  const instante = agora.getTime()
  const pergunta = {
    id: novoId('msg', instante),
    ...conversa,
    papel: 'usuario' as const,
    texto: troca.pergunta,
    citacoes: [],
    criadoEm: new Date(instante).toISOString(),
  }
  const resposta = {
    id: novoId('msg', instante + 1),
    ...conversa,
    papel: 'assistente' as const,
    texto: troca.resposta.texto,
    citacoes,
    tokensEntrada: troca.resposta.tokensEntrada ?? null,
    tokensSaida: troca.resposta.tokensSaida ?? null,
    criadoEm: new Date(instante + 1).toISOString(),
  }
  const escopo = doUsuario(d1, usuarioId)
  await escopo.lote([
    escopo.inserir(chatMensagem, pergunta),
    escopo.inserir(chatMensagem, resposta),
  ])
  return {
    pergunta: mensagemDaLinha({
      ...pergunta,
      usuarioId,
      documentoId: null,
      tokensEntrada: null,
      tokensSaida: null,
    }),
    resposta: mensagemDaLinha({ ...resposta, usuarioId, documentoId: null }),
  }
}
