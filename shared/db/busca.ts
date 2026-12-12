// Busca textual do catálogo (FTS5 `imovel_fts`, contratos.md §4). A tabela virtual fica fora do
// Drizzle, e o SQL direto no D1 só existe dentro de `shared/db` (lint): as frentes usam estas funções.
//
// - Frente A (coleta) chama `indexarNaBusca` ao gravar imóvel novo ou alterado (o mesmo
//   `hash_conteudo` que decide o `imovel_evento`) e `tirarDaBusca` se apagar um imóvel. Imóvel
//   encerrado continua indexado: o feed filtra pelo `status` em `imovel`.
// - Frente I2 (feed) chama `buscarPorTexto` e cruza os ids com a consulta do feed.
//
// Uma linha por imóvel. `imovel_id` é `UNINDEXED`, então trocar a linha de um imóvel lê a tabela toda:
// barato no volume do M0 (alguns milhares por UF), mas reindexe só o que mudou.
import type { D1Database } from '@cloudflare/workers-types'

export interface ImovelNaBusca {
  imovelId: string
  endereco?: string | null
  bairro?: string | null
  cidade: string
  descricao?: string | null
}

/** Itens por lote do D1 (cada item vira duas instruções). */
const POR_LOTE = 50

/** Grava (ou troca) as linhas de busca dos imóveis. Idempotente. */
export async function indexarNaBusca(d1: D1Database, itens: ImovelNaBusca[]): Promise<void> {
  for (let inicio = 0; inicio < itens.length; inicio += POR_LOTE) {
    const lote = itens.slice(inicio, inicio + POR_LOTE)
    await d1.batch(
      lote.flatMap((item) => [
        d1.prepare('delete from imovel_fts where imovel_id = ?').bind(item.imovelId),
        d1
          .prepare(
            'insert into imovel_fts (imovel_id, endereco, bairro, cidade, descricao) values (?, ?, ?, ?, ?)',
          )
          .bind(
            item.imovelId,
            item.endereco ?? null,
            item.bairro ?? null,
            item.cidade,
            item.descricao ?? null,
          ),
      ]),
    )
  }
}

/** Remove as linhas de busca dos imóveis. */
export async function tirarDaBusca(d1: D1Database, imovelIds: string[]): Promise<void> {
  for (let inicio = 0; inicio < imovelIds.length; inicio += POR_LOTE) {
    const lote = imovelIds.slice(inicio, inicio + POR_LOTE)
    await d1.batch(
      lote.map((id) => d1.prepare('delete from imovel_fts where imovel_id = ?').bind(id)),
    )
  }
}

/**
 * Transforma o que a pessoa digitou numa consulta FTS5 segura: cada palavra vira um prefixo entre
 * aspas (`"agua"*`) e todas precisam aparecer. Sem palavra nenhuma, `null`. Operadores do FTS5
 * (`OR`, `NEAR`, `-`, `:`) digitados pelo usuário viram texto comum.
 */
export function consultaDeBusca(termo: string): string | null {
  const palavras = termo.match(/[\p{L}\p{N}]+/gu) ?? []
  if (palavras.length === 0) return null
  return palavras
    .slice(0, 8)
    .map((palavra) => `"${palavra}"*`)
    .join(' ')
}

/**
 * Ids dos imóveis cujo endereço, bairro, cidade ou descrição casam com `termo` (sem acento e sem
 * caixa), do mais relevante para o menos. Termo vazio devolve lista vazia.
 */
export async function buscarPorTexto(
  d1: D1Database,
  termo: string,
  limite = 500,
): Promise<string[]> {
  const consulta = consultaDeBusca(termo)
  if (!consulta) return []
  const { results } = await d1
    .prepare('select imovel_id from imovel_fts where imovel_fts match ? order by rank limit ?')
    .bind(consulta, limite)
    .all<{ imovel_id: string }>()
  return results.map((linha) => linha.imovel_id)
}
