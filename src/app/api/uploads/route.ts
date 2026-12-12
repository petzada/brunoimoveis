// /api/uploads (F8, frente B; contratos.md §7): POST = PDF ou link do edital, com a declaração de
// direito de uso → `UploadAceito`; GET = os uploads do usuário. Lógica em
// `shared/analise/http/upload.ts`.
import { tratarUpload, tratarUploads } from '@shared/analise/http/upload'
import { limitador } from '@/lib/limite'
import { comUsuario } from '@/lib/sessao'

/** 5 envios por minuto por conta (o binding `LIMITE_UPLOAD` vale em produção). */
const limiteEmMemoria = limitador(5, 60_000)

export const GET = comUsuario(async (requisicao, sessao) => tratarUploads(requisicao, sessao))

export const POST = comUsuario(async (requisicao, sessao) =>
  tratarUpload(requisicao, sessao, { limite: limiteEmMemoria }),
)
