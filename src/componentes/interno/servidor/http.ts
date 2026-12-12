// Respostas das rotas de API do painel interno (frente I3). As rotas são finas: `route.ts` embrulha o
// tratador com `comPapel('especialista', …)` (sessão + papel + mesma origem, src/lib/sessao.ts) e o
// tratador recebe só o que precisa da sessão, para os testes chamarem direto com o D1 do Miniflare.
import type { AmbienteComum } from '@shared/contratos/ambiente'
import {
  CorpoGrandeDemais,
  lerJsonComLimite,
  MENSAGEM_DE_CORPO_GRANDE,
} from '@shared/contratos/corpo-json'
import type { Papel } from '@shared/contratos/conta'
import { z } from 'zod'

/** O pedaço da sessão que os tratadores do painel usam (o `Sessao` de src/lib/sessao.ts satisfaz). */
export interface SessaoDoPainel {
  usuarioId: string
  usuario: { papel: Papel }
  ambiente: Pick<AmbienteComum, 'DB' | 'FILA_COMPATIBILIDADE' | 'FILA_NOTIFICAR' | 'FILA_ANALISE'>
}

export type ContextoComId = { params: Promise<{ id: string }> }

const NAO_ARMAZENAR = { 'Cache-Control': 'no-store' }

/** Erro com status HTTP e mensagem em português para a equipe. */
export class ErroDoPainel extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
    readonly detalhes?: Record<string, string>,
  ) {
    super(mensagem)
  }
}

export function json(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: NAO_ARMAZENAR })
}

/** Valida um objeto (corpo ou parâmetros da URL); erro vira 400 com a mensagem do primeiro campo. */
export function validar<S extends z.ZodType>(schema: S, bruto: unknown): z.output<S> {
  const resultado = schema.safeParse(bruto)
  if (resultado.success) return resultado.data
  const detalhes: Record<string, string> = {}
  for (const problema of resultado.error.issues) {
    const campo = problema.path.join('.') || 'corpo'
    detalhes[campo] ??= problema.message
  }
  const primeira = resultado.error.issues[0]?.message ?? 'Confira os dados.'
  throw new ErroDoPainel(400, primeira, detalhes)
}

/** Lê o corpo JSON (até 64 KiB; acima, 413) e valida. */
export async function lerCorpo<S extends z.ZodType>(
  requisicao: Request,
  schema: S,
): Promise<z.output<S>> {
  let bruto: unknown
  try {
    bruto = await lerJsonComLimite(requisicao)
  } catch (erro) {
    if (erro instanceof CorpoGrandeDemais) throw new ErroDoPainel(413, MENSAGEM_DE_CORPO_GRANDE)
    throw new ErroDoPainel(400, 'Não entendemos o pedido. Recarregue a página e tente de novo.')
  }
  return validar(schema, bruto)
}

export const MENSAGEM_SO_FUNDADOR = 'Só o fundador pode fazer isso.'

/** 403 para quem não é fundador (flags, reprocessar e convites em massa: D35, operacao.md §5). */
export function exigirFundador(sessao: Pick<SessaoDoPainel, 'usuario'>): void {
  if (sessao.usuario.papel !== 'fundador') throw new ErroDoPainel(403, MENSAGEM_SO_FUNDADOR)
}

/**
 * Embrulha um tratador que só o fundador usa. Vai dentro de `comPapel('especialista', …)`: quem não
 * é da equipe recebe 404 (não revela a rota); o especialista, que já vê o painel, recebe 403.
 */
export function soFundador<S extends Pick<SessaoDoPainel, 'usuario'>, C>(
  tratador: (requisicao: Request, sessao: S, contexto: C) => Promise<Response>,
) {
  return async (requisicao: Request, sessao: S, contexto: C): Promise<Response> => {
    if (sessao.usuario.papel !== 'fundador') {
      return json({ erro: MENSAGEM_SO_FUNDADOR }, 403)
    }
    return tratador(requisicao, sessao, contexto)
  }
}

/** Executa o tratador e traduz `ErroDoPainel` em resposta; o resto vira 500 sem detalhe interno. */
export async function responder(acao: () => Promise<Response>): Promise<Response> {
  try {
    return await acao()
  } catch (erro) {
    if (erro instanceof ErroDoPainel) {
      return json({ erro: erro.message, detalhes: erro.detalhes }, erro.status)
    }
    console.error('erro na rota do painel', erro instanceof Error ? erro.message : String(erro))
    return json({ erro: 'Algo deu errado do nosso lado. Tente de novo em instantes.' }, 500)
  }
}
