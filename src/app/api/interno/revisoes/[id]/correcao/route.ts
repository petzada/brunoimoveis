// POST /api/interno/revisoes/:id/correcao `{ valor }` (F13): o especialista confirma ou corrige o
// campo (`corrigirCampo`) e o imóvel entra na fila `compatibilidade`. Só especialista e fundador
// (D35), só da mesma origem (CSRF, src/lib/mesma-origem.ts).
import { comPapel } from '@/lib/sessao'
import type { ContextoComId } from '@/componentes/interno/servidor/http'
import { corrigirRevisaoRota } from '@/componentes/interno/servidor/rotas'

export const POST = comPapel<ContextoComId>('especialista', corrigirRevisaoRota)
