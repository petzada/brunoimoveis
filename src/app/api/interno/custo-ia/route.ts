// GET /api/interno/custo-ia?dia=AAAA-MM-DD (F13, analise.md §8): custo de IA de um dia de São Paulo
// (padrão: hoje). Só especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import { custoIaRota } from '@/componentes/interno/servidor/rotas'

export const GET = comPapel('especialista', custoIaRota)
