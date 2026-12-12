// Respostas das rotas de API do app (frente I2). As rotas são finas: `route.ts` embrulha o
// tratador com `comUsuario` (sessão + mesma origem, src/lib/sessao.ts) e o tratador recebe só o que
// precisa da sessão, para os testes chamarem direto com o D1 do Miniflare.
import type { AmbienteComum } from '@shared/contratos/ambiente'
import { z } from 'zod'

/** O pedaço da sessão que os tratadores usam (o `Sessao` de src/lib/sessao.ts satisfaz). */
export interface SessaoDoApp {
  usuarioId: string
  ambiente: Pick<AmbienteComum, 'DB' | 'ARQUIVOS' | 'CHAVE_CIFRA_PERFIL' | 'FILA_COMPATIBILIDADE'>
}

export type ContextoComId = { params: Promise<{ id: string }> }

const NAO_ARMAZENAR = { 'Cache-Control': 'no-store' }

/** Erro com status HTTP e mensagem em português para a pessoa. */
export class ErroDoApp extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
    readonly detalhes?: Record<string, string>,
  ) {
    super(mensagem)
  }
}

export const naoEncontrado = (o = 'Não encontramos o que você pediu.') => new ErroDoApp(404, o)

export function json(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: NAO_ARMAZENAR })
}

/** Lê o corpo JSON e valida; erro de validação vira 400 com a mensagem do primeiro campo. */
export async function lerCorpo<S extends z.ZodType>(
  requisicao: Request,
  schema: S,
): Promise<z.output<S>> {
  let bruto: unknown
  try {
    bruto = await requisicao.json()
  } catch {
    throw new ErroDoApp(400, 'Não entendemos o pedido. Recarregue a página e tente de novo.')
  }
  const resultado = schema.safeParse(bruto)
  if (!resultado.success) {
    const detalhes: Record<string, string> = {}
    for (const problema of resultado.error.issues) {
      const campo = problema.path.join('.') || 'corpo'
      detalhes[campo] ??= problema.message
    }
    const primeira = resultado.error.issues[0]?.message ?? 'Confira os dados.'
    throw new ErroDoApp(400, primeira, detalhes)
  }
  return resultado.data
}

/** Executa o tratador e traduz `ErroDoApp` em resposta; o resto vira 500 sem detalhe interno. */
export async function responder(acao: () => Promise<Response>): Promise<Response> {
  try {
    return await acao()
  } catch (erro) {
    if (erro instanceof ErroDoApp) {
      return json({ erro: erro.message, detalhes: erro.detalhes }, erro.status)
    }
    console.error('erro na rota do app', erro instanceof Error ? erro.message : String(erro))
    return json({ erro: 'Algo deu errado do nosso lado. Tente de novo em instantes.' }, 500)
  }
}
