// GET /api/interno/regras-modalidade (F13): o texto de regras de cada modalidade, com fonte e revisor.
// Especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import { listarRegrasRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', listarRegrasRota)
