// GET /api/feed?perfil=&resultado=&tipo=&financiamento=&desocupado=&busca=&ordem=&cursor=
// (contratos.md §7): imóveis + compatibilidade do perfil.
import { comUsuario } from '@/lib/sessao'
import { feedRota } from '@/componentes/app/servidor/rotas'

export const GET = comUsuario(feedRota)
