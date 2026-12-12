// POST /api/interno/reprocessar?depoisDe= (F13): enfileira uma página de análises em lote. Custa
// dinheiro de IA: só o fundador (D35, pedido #82h); especialista → 403.
import { comPapel } from '@/lib/sessao'
import { soFundador } from '@/componentes/interno/servidor/http'
import { reprocessarRota } from '@/componentes/interno/servidor/rotas-painel'

export const POST = comPapel('especialista', soFundador(reprocessarRota))
