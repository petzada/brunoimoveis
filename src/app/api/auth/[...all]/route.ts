// Rotas do Better Auth (`/api/auth/*`): link mágico, Google, sessão, sair.
// O pedido do link mágico passa também pelo binding `LIMITE_LOGIN` (operacao.md §5), por IP e por
// e-mail pedido (`@/lib/limite-login`).
import { toNextJsHandler } from 'better-auth/next-js'
import { ambiente } from '@/lib/ambiente'
import { obterAuth } from '@/lib/auth'
import { recusaDoLimiteDoLogin } from '@/lib/limite-login'

async function tratar(requisicao: Request): Promise<Response> {
  const recusa = await recusaDoLimiteDoLogin(requisicao, ambiente().LIMITE_LOGIN)
  if (recusa) return recusa
  return toNextJsHandler(obterAuth()).POST(requisicao)
}

export async function GET(requisicao: Request) {
  return toNextJsHandler(obterAuth()).GET(requisicao)
}

export const POST = tratar
