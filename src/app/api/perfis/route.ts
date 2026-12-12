// GET/POST /api/perfis (contratos.md §7): lista e cria perfis (cota por plano).
import { comUsuario } from '@/lib/sessao'
import { criarPerfilRota, listarPerfisRota } from '@/componentes/app/servidor/rotas'

export const GET = comUsuario(listarPerfisRota)
export const POST = comUsuario(criarPerfilRota)
