// GET /api/imoveis/:id?perfil= (contratos.md §7): ficha com o financeiro (com os ajustes do usuário),
// mercado e processos. `&card=1`: só o card do feed (pino tocado no mapa).
import { comUsuario } from '@/lib/sessao'
import type { ContextoComId } from '@/componentes/app/servidor/http'
import { fichaRota } from '@/componentes/app/servidor/rotas'

export const GET = comUsuario<ContextoComId>(fichaRota)
