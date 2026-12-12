// GET /api/interno/custos?de=&ate= (F13): custos de IA do período por dia, operação e modelo.
// Especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import { custosRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', custosRota)
