// GET /api/interno/revisoes?limite=&depoisDe= (F13): revisões de campos abertas, das mais antigas
// para as mais novas, paginadas por cursor. Só especialista e fundador (D35); os demais recebem 404.
import { comPapel } from '@/lib/sessao'
import { listarRevisoesRota } from '@/componentes/interno/servidor/rotas'

export const GET = comPapel('especialista', listarRevisoesRota)
