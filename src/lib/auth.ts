import 'server-only'
import { criarAuth, type Auth } from '@shared/auth'
import { ambiente } from './ambiente'

let auth: Auth | undefined

/**
 * Login (Better Auth, `shared/auth`). A instância nasce no primeiro pedido porque depende do
 * ambiente do Worker. No `next dev`, `URL_BASE` do `.dev.vars` é `http://localhost:3000`.
 */
export function obterAuth(): Auth {
  auth ??= criarAuth(ambiente())
  return auth
}
