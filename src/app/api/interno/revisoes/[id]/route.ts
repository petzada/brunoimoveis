// GET /api/interno/revisoes/:id (F13): uma revisão com o campo atual, as citações (trecho e página)
// e os documentos da análise. Só especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import type { ContextoComId } from '@/componentes/interno/servidor/http'
import { verRevisaoRota } from '@/componentes/interno/servidor/rotas'

export const GET = comPapel<ContextoComId>('especialista', verRevisaoRota)
