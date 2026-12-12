// GET /api/interno/lista-espera?situacao=&depoisDe=&limite= (F13, D30): inscrições na ordem de
// chegada, com a situação de cada uma. Especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import { listaDeEsperaRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', listaDeEsperaRota)
