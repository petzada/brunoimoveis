// GET/POST /api/interno/glossario (F13, F7): todos os termos (com rascunhos) / cria ou troca um termo.
// Especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import { listarGlossarioRota, salvarTermoRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', listarGlossarioRota)
export const POST = comPapel('especialista', salvarTermoRota)
