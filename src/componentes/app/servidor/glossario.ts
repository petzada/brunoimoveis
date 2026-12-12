// Glossário público (contratos.md §7 `GET /api/glossario`): só os termos publicados, em ordem
// alfabética. Sem sessão; os rascunhos ficam no painel da I3 (`/api/interno/glossario`).
import type { D1Database } from '@cloudflare/workers-types'
import type { TermoGlossario } from '@shared/contratos/conteudo'
import { listarGlossario } from '@shared/db/painel'
import { json } from './http'

/** Cache do glossário público: os termos mudam pouco (painel da I3), 5 min basta. */
export const CACHE_DO_GLOSSARIO = 'public, max-age=300, s-maxage=300'

/** `GET /api/glossario` (público) → `TermoGlossario[]` publicados, em ordem alfabética. */
export async function glossarioRota(d1: D1Database): Promise<Response> {
  try {
    const termos: TermoGlossario[] = await listarGlossario(d1, { soPublicados: true })
    return Response.json(termos, { headers: { 'Cache-Control': CACHE_DO_GLOSSARIO } })
  } catch (erro) {
    console.error('erro no glossário', erro instanceof Error ? erro.message : String(erro))
    return json({ erro: 'Algo deu errado do nosso lado. Tente de novo em instantes.' }, 500)
  }
}
