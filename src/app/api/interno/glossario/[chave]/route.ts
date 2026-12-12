// DELETE /api/interno/glossario/:chave (F13): apaga o termo → `{ apagado }`. Especialista e fundador
// (D35).
import { comPapel } from '@/lib/sessao'
import { apagarTermoRota, type ContextoComChave } from '@/componentes/interno/servidor/rotas-painel'

export const DELETE = comPapel<ContextoComChave>('especialista', apagarTermoRota)
