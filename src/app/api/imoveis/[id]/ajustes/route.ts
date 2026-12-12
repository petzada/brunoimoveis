// PUT /api/imoveis/:id/ajustes?perfil= (contratos.md §7): troca os ajustes do usuário naquele imóvel
// (corpo `{ ajustes }`; vazio = voltar ao padrão) e devolve a ficha recalculada.
import { comUsuario } from '@/lib/sessao'
import type { ContextoComId } from '@/componentes/app/servidor/http'
import { ajustesRota } from '@/componentes/app/servidor/rotas'

export const PUT = comUsuario<ContextoComId>(ajustesRota)
