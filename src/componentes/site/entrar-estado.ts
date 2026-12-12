// Estado inicial de /entrar a partir do que o Better Auth devolve na URL quando a entrada falha
// (`?via=link|google&error=CODIGO`). Os códigos vêm de better-auth (link mágico: INVALID_TOKEN para
// link vencido ou já usado) e de shared/auth (SEM_CONVITE, quando falta convite no beta fechado).
import { CODIGO_SEM_CONVITE } from './chamadas'

export type EstadoInicialEntrar =
  | { tipo: 'formulario'; aviso?: 'google' | 'link' }
  | { tipo: 'expirado' }
  | { tipo: 'sem_convite'; via: 'link' | 'google' }

const LINK_VENCIDO = new Set(['INVALID_TOKEN', 'EXPIRED_TOKEN'])

export function estadoInicialEntrar(parametros: {
  error?: string | null
  via?: string | null
}): EstadoInicialEntrar {
  const { error, via } = parametros
  if (!error) return { tipo: 'formulario' }
  const pelaConta = via === 'google' ? 'google' : 'link'
  if (error === CODIGO_SEM_CONVITE) return { tipo: 'sem_convite', via: pelaConta }
  if (pelaConta === 'google') return { tipo: 'formulario', aviso: 'google' }
  if (LINK_VENCIDO.has(error.toUpperCase())) return { tipo: 'expirado' }
  return { tipo: 'formulario', aviso: 'link' }
}
