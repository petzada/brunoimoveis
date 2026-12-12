// GET /api/interno/fila (F13): resumo da fila de análise, lotes da Batch API, análises que falharam
// e o custo de IA de hoje. Só especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import { filaRota } from '@/componentes/interno/servidor/rotas'

export const GET = comPapel('especialista', filaRota)
