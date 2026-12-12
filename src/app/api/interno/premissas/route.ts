// GET /api/interno/premissas (F13, contratos.md §7): premissas editáveis com fonte, quem mudou e
// quando. Especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import { listarPremissasRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', listarPremissasRota)
