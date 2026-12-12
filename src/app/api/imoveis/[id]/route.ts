// GET /api/imoveis/:id?perfil= (contratos.md §7): ficha com o financeiro (com os ajustes do usuário).
import { comUsuario } from '@/lib/sessao'
import type { ContextoComId } from '@/componentes/app/servidor/http'
import { fichaRota } from '@/componentes/app/servidor/rotas'

export const GET = comUsuario<ContextoComId>(fichaRota)
