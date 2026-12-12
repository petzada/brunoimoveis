// PUT /api/interno/premissas/:chave (F13): grava a premissa (quem e quando) e enfileira o recálculo de
// compatibilidade de todos os perfis. Especialista e fundador (D35).
import { comPapel } from '@/lib/sessao'
import {
  alterarPremissaRota,
  type ContextoComChave,
} from '@/componentes/interno/servidor/rotas-painel'

export const PUT = comPapel<ContextoComChave>('especialista', alterarPremissaRota)
