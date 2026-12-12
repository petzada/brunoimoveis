// /api/imoveis/:id/chat (F14, frente B; contratos.md §7): GET = a conversa e a cota; POST = pergunta,
// respondida em stream NDJSON (`EventoDoChat`). A lógica está em `shared/analise/http/chat.ts`.
import { tratarConversa, tratarPergunta } from '@shared/analise/http/chat'
import { limitador } from '@/lib/limite'
import { comUsuario } from '@/lib/sessao'

type Contexto = { params: Promise<{ id: string }> }

/** 20 perguntas por minuto por conta (o binding `LIMITE_CHAT` vale em produção). */
const limiteEmMemoria = limitador(20, 60_000)

export const GET = comUsuario<Contexto>(async (requisicao, sessao, { params }) =>
  tratarConversa(requisicao, sessao, { tipo: 'imovel', id: (await params).id }),
)

export const POST = comUsuario<Contexto>(async (requisicao, sessao, { params }) =>
  tratarPergunta(
    requisicao,
    sessao,
    { tipo: 'imovel', id: (await params).id },
    { limite: limiteEmMemoria },
  ),
)
