// GET /api/interno/flags (F13, D44): todas as flags. Só o fundador (D35): especialista → 403.
import { comPapel } from '@/lib/sessao'
import { soFundador } from '@/componentes/interno/servidor/http'
import { listarFlagsRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', soFundador(listarFlagsRota))
