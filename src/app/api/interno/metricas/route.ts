// GET /api/interno/metricas?de=&ate= (F13, PRD 7.3): métricas agregadas do período. Especialista e
// fundador (D35).
import { comPapel } from '@/lib/sessao'
import { metricasRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', metricasRota)
