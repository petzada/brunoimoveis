// PUT /api/interno/flags/:chave (F13, D44): liga ou desliga a flag (e o escopo). Só o fundador (D35):
// especialista → 403.
import { comPapel } from '@/lib/sessao'
import { soFundador } from '@/componentes/interno/servidor/http'
import { alterarFlagRota, type ContextoComChave } from '@/componentes/interno/servidor/rotas-painel'

export const PUT = comPapel<ContextoComChave>('especialista', soFundador(alterarFlagRota))
