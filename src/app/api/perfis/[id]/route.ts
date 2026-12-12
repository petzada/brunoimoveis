// GET/PUT/DELETE /api/perfis/:id (contratos.md §7): só o dono.
import { comUsuario } from '@/lib/sessao'
import type { ContextoComId } from '@/componentes/app/servidor/http'
import {
  apagarPerfilRota,
  editarPerfilRota,
  obterPerfilRota,
} from '@/componentes/app/servidor/rotas'

export const GET = comUsuario<ContextoComId>(obterPerfilRota)
export const PUT = comUsuario<ContextoComId>(editarPerfilRota)
export const DELETE = comUsuario<ContextoComId>(apagarPerfilRota)
