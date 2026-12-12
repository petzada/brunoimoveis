// GET /api/analises/:id (F8, frente B; contratos.md §7): a situação do upload (`SituacaoDoUpload`),
// só para o dono. A lógica está em `shared/analise/http/upload.ts`.
import { tratarSituacao } from '@shared/analise/http/upload'
import { comUsuario } from '@/lib/sessao'

type Contexto = { params: Promise<{ id: string }> }

export const GET = comUsuario<Contexto>(async (requisicao, sessao, { params }) =>
  tratarSituacao(requisicao, sessao, (await params).id),
)
