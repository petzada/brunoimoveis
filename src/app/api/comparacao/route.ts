// GET /api/comparacao?ids=a,b,c,d&perfil= (contratos.md §7, F10): até 4 imóveis lado a lado.
import { comUsuario } from '@/lib/sessao'
import { comparacaoRota } from '@/componentes/app/servidor/favoritos'

export const GET = comUsuario(comparacaoRota)
