// Rotas do Better Auth (`/api/auth/*`): link mágico, Google, sessão, sair.
// O pedido do link mágico passa também pelo limite por IP do binding `LIMITE_LOGIN` (operacao.md §5).
import { toNextJsHandler } from 'better-auth/next-js'
import { ambiente } from '@/lib/ambiente'
import { obterAuth } from '@/lib/auth'

async function tratar(requisicao: Request): Promise<Response> {
  const { pathname } = new URL(requisicao.url)
  if (requisicao.method === 'POST' && pathname.endsWith('/sign-in/magic-link')) {
    const limite = ambiente().LIMITE_LOGIN
    const ip = requisicao.headers.get('cf-connecting-ip') ?? 'local'
    if (limite && !(await limite.limit({ key: `login:${ip}` })).success) {
      return Response.json(
        { code: 'MUITAS_TENTATIVAS', message: 'Muitas tentativas. Espere um minuto.' },
        { status: 429 },
      )
    }
  }
  return toNextJsHandler(obterAuth()).POST(requisicao)
}

export async function GET(requisicao: Request) {
  return toNextJsHandler(obterAuth()).GET(requisicao)
}

export const POST = tratar
