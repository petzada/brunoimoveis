// GET /api/mapa?perfil=&bbox=&depoisDe= (contratos.md §7): pinos leves do feed (mesmos filtros).
import { comUsuario } from '@/lib/sessao'
import { mapaRota } from '@/componentes/app/servidor/rotas'

export const GET = comUsuario(mapaRota)
