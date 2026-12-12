// Leitura do glossário público no D1 (frente I1, fatia 5): só termos publicados, pela camada de dados
// (`shared/db/painel.ts`, tabela global, sem dono). As páginas `/glossario` e `/glossario/[termo]`
// chamam com `ambiente().DB` quando o mockup for aprovado (D31). Rascunho nunca sai daqui.
import type { D1Database } from '@cloudflare/workers-types'
import { CHAVE_GLOSSARIO, type TermoGlossario } from '@shared/contratos/conteudo'
import { listarGlossario, termoDoGlossario } from '@shared/db/painel'

const ORDEM_PT = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/**
 * Termos publicados (os mesmos de `GET /api/glossario`, contratos.md §7), em ordem alfabética do
 * português. O banco ordena com `collate nocase`, que compara bytes: "Ágio" e "Ônus" iriam para depois
 * do "Z". Aqui reordena com o `Intl.Collator` (pedido serial para corrigir na camada de dados).
 */
export async function glossarioPublico(d1: D1Database): Promise<TermoGlossario[]> {
  const termos = await listarGlossario(d1, { soPublicados: true })
  return termos.sort((a, b) => ORDEM_PT.compare(a.termo, b.termo) || a.chave.localeCompare(b.chave))
}

/**
 * Um termo publicado pela chave da URL (`/glossario/[termo]`). Chave fora do formato, inexistente ou
 * em rascunho → `null` (a página responde 404 sem dizer qual dos casos).
 */
export async function termoPublico(d1: D1Database, chave: string): Promise<TermoGlossario | null> {
  if (!CHAVE_GLOSSARIO.test(chave)) return null
  return termoDoGlossario(d1, chave, { soPublicado: true })
}
