// Peças comuns das rotas da frente B (chat F14 e upload F8; contratos.md §7). As rotas em
// `src/app/api/**` são finas: checam a sessão (`comUsuario`) e chamam os tratadores daqui, que
// recebem só o `usuarioId` e o ambiente. Assim os testes rodam no runtime dos Workers com o D1 e o
// R2 do Miniflare, sem o contexto do Next.
import type { AmbienteDaWeb, LimiteDeTaxa } from '../../contratos/ambiente'
import {
  STATUS_DO_ERRO,
  type CodigoDeErro,
  type CotaDoRecurso,
  type ErroDaApi,
} from '../../contratos/respostas'
import { situacaoDaCota, type RecursoComCota } from '../../cotas'

/** O que os tratadores leem do ambiente da web. */
export type AmbienteDasRotas = Pick<
  AmbienteDaWeb,
  | 'DB'
  | 'ARQUIVOS'
  | 'FILA_ANALISE'
  | 'URL_BASE'
  | 'LIMITE_CHAT'
  | 'LIMITE_UPLOAD'
  | 'AMBIENTE'
  | 'IA_REAL'
  | 'ANTHROPIC_BASE_URL'
  | 'OPENROUTER_BASE_URL'
  | 'ANTHROPIC_API_KEY'
  | 'OPENROUTER_API_KEY'
  | 'TELEGRAM_BOT_TOKEN'
  | 'TELEGRAM_CHAT_ID'
  | 'TELEGRAM_BASE_URL'
>

/** O pedaço da sessão que os tratadores usam (o `Sessao` de src/lib/sessao.ts satisfaz). */
export interface SessaoDasRotas {
  usuarioId: string
  ambiente: AmbienteDasRotas
}

/** Teto em memória (src/lib/limite.ts), usado quando o binding de limite não existe (local). */
export interface LimitadorEmMemoria {
  permitir(chave: string): boolean
}

const NAO_ARMAZENAR = { 'Cache-Control': 'no-store' }

export function json(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: NAO_ARMAZENAR })
}

/** Resposta de erro do contrato (`ErroDaApi`), com o status do código. */
export function erroDaApi(
  codigo: CodigoDeErro,
  erro: string,
  extras: Pick<ErroDaApi, 'detalhes' | 'cota'> = {},
): Response {
  const corpo: ErroDaApi = { erro, codigo, ...extras }
  return json(corpo, STATUS_DO_ERRO[codigo])
}

export const MENSAGEM_DE_LIMITE = 'Muitos pedidos seguidos. Espere um minuto e tente de novo.'
export const MENSAGEM_NAO_ENCONTRADO = 'Não encontramos o que você pediu.'

/** Limite de taxa por usuário: o binding do Worker, ou o teto em memória sem ele. */
export async function dentroDoLimite(
  binding: LimiteDeTaxa | undefined,
  emMemoria: LimitadorEmMemoria | undefined,
  chave: string,
): Promise<boolean> {
  if (binding) return (await binding.limit({ key: chave })).success
  return emMemoria ? emMemoria.permitir(chave) : true
}

/** A cota do recurso no formato do contrato (sem o plano). */
export async function cotaDoRecurso(
  d1: AmbienteDasRotas['DB'],
  usuarioId: string,
  recurso: RecursoComCota,
  agora?: Date,
): Promise<CotaDoRecurso> {
  const { limite, usados, restantes } = await situacaoDaCota(d1, usuarioId, recurso, agora)
  return { limite, usados, restantes }
}

/** Mensagem curta do erro, sem dado pessoal, para o log. */
export const mensagemDoErro = (erro: unknown) =>
  (erro instanceof Error ? erro.message : String(erro)).slice(0, 300)
