// PUT /api/interno/regras-modalidade/:modalidade (F13): cria ou troca o texto; quem grava fica como
// revisor. Especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import {
  alterarRegraRota,
  type ContextoComModalidade,
} from '@/componentes/interno/servidor/rotas-painel'

export const PUT = comPapel<ContextoComModalidade>('especialista', alterarRegraRota)
