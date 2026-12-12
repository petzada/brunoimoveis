// Abre o D1 com o Drizzle. Só os arquivos de `shared/db/` importam daqui: o resto do código chega ao
// banco por `doUsuario`, `global` ou `entreUsuarios`, de `./dono` (o lint barra o resto).
import type { D1Database } from '@cloudflare/workers-types'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'

export type Banco = DrizzleD1Database

export function abrirBanco(d1: D1Database): Banco {
  return drizzle(d1)
}
