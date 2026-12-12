// Favoritos (F10; preparo da fatia 4). Quem usa: `/api/favoritos` (I2), o coração da ficha e do
// card, e a comparação (`./comparacao.ts`).
//
// `favorito` é por usuário (👤): PK (usuario_id, imovel_id). Tudo filtrado pelo dono. O teto do
// plano (`LIMITES[plano].favoritos`; Grátis 5, `null` = ilimitados) vem de quem chama, que já sabe o
// plano (`planoEfetivo` de `shared/cotas`).
import type { D1Database } from '@cloudflare/workers-types'
import { desc, eq, inArray, sql } from 'drizzle-orm'
import type { FavoritoDoUsuario, ResultadoDoFavoritar } from '../contratos/favoritos'
import { abrirBanco } from './banco'
import { imovelDaLinha } from './conversores'
import { doUsuario, global } from './dono'
import { favorito, imovel } from './schema'

/** Ids por `IN (...)`: o D1 aceita no máximo 100 variáveis por instrução (sobra para o dono). */
const IDS_POR_INSTRUCAO = 90

/**
 * Adiciona o imóvel aos favoritos do usuário. Idempotente (`ja_era` se já estava). Com `limite`, a
 * inserção só acontece se o usuário tiver menos que isso, na mesma instrução (dois cliques ao mesmo
 * tempo não furam o teto). Devolve também o total de favoritos depois.
 */
export async function adicionarFavorito(
  d1: D1Database,
  usuarioId: string,
  imovelId: string,
  opcoes: { limite: number | null },
  agora: Date = new Date(),
): Promise<{ resultado: ResultadoDoFavoritar; total: number }> {
  const escopo = doUsuario(d1, usuarioId)
  if ((await global(d1).contar(imovel, eq(imovel.id, imovelId))) === 0) {
    return { resultado: 'imovel_inexistente', total: await escopo.contar(favorito) }
  }
  let inseriu: boolean
  if (opcoes.limite === null) {
    const linhas = await escopo
      .inserir(favorito, { imovelId, criadoEm: agora.toISOString() })
      .onConflictDoNothing()
      .returning()
    inseriu = linhas.length > 0
  } else {
    // Só dentro de shared/db: o dono vai como parâmetro nas duas pontas (linha e contagem).
    const resultado = await abrirBanco(d1).run(sql`
      insert into favorito (usuario_id, imovel_id, criado_em)
      select ${usuarioId}, ${imovelId}, ${agora.toISOString()}
      where (select count(*) from favorito where usuario_id = ${usuarioId}) < ${opcoes.limite}
      on conflict do nothing`)
    inseriu = (resultado.meta.changes ?? 0) > 0
  }
  const total = await escopo.contar(favorito)
  if (inseriu) return { resultado: 'adicionado', total }
  const jaEra = (await escopo.contar(favorito, eq(favorito.imovelId, imovelId))) > 0
  return { resultado: jaEra ? 'ja_era' : 'limite', total }
}

/** Tira o imóvel dos favoritos do usuário. Idempotente: `false` se não estava. */
export async function removerFavorito(
  d1: D1Database,
  usuarioId: string,
  imovelId: string,
): Promise<boolean> {
  const linhas = await doUsuario(d1, usuarioId)
    .apagar(favorito, eq(favorito.imovelId, imovelId))
    .returning({ imovelId: favorito.imovelId })
  return linhas.length > 0
}

export async function contarFavoritos(d1: D1Database, usuarioId: string): Promise<number> {
  return doUsuario(d1, usuarioId).contar(favorito)
}

/** Quais destes imóveis estão nos favoritos do usuário (coração no feed, na ficha e na comparação). */
export async function quaisSaoFavoritos(
  d1: D1Database,
  usuarioId: string,
  imovelIds: string[],
): Promise<Set<string>> {
  const unicos = [...new Set(imovelIds)]
  const favoritos = new Set<string>()
  const escopo = doUsuario(d1, usuarioId)
  for (let i = 0; i < unicos.length; i += IDS_POR_INSTRUCAO) {
    const linhas = await escopo.selecionarCampos(
      { imovelId: favorito.imovelId },
      favorito,
      inArray(favorito.imovelId, unicos.slice(i, i + IDS_POR_INSTRUCAO)),
    )
    for (const linha of linhas) favoritos.add(linha.imovelId)
  }
  return favoritos
}

/**
 * Os favoritos do usuário com o imóvel do catálogo, do mais recente para o mais antigo
 * (`/favoritos`). Paginado por `deslocamento` (padrão: os 100 primeiros; máximo 500 por página).
 */
export async function favoritosDoUsuario(
  d1: D1Database,
  usuarioId: string,
  opcoes: { limite?: number; deslocamento?: number } = {},
): Promise<FavoritoDoUsuario[]> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 100), 1), 500)
  const linhas = await doUsuario(d1, usuarioId)
    .selecionar(favorito)
    .orderBy(desc(favorito.criadoEm), desc(favorito.imovelId))
    .limit(limite)
    .offset(Math.max(Math.trunc(opcoes.deslocamento ?? 0), 0))
  const ids = linhas.map((linha) => linha.imovelId)
  const imoveis = new Map<string, typeof imovel.$inferSelect>()
  for (let i = 0; i < ids.length; i += IDS_POR_INSTRUCAO) {
    for (const linha of await global(d1).selecionar(
      imovel,
      inArray(imovel.id, ids.slice(i, i + IDS_POR_INSTRUCAO)),
    )) {
      imoveis.set(linha.id, linha)
    }
  }
  return linhas.flatMap((linha) => {
    const doCatalogo = imoveis.get(linha.imovelId)
    if (!doCatalogo) return []
    return [
      {
        imovelId: linha.imovelId,
        criadoEm: linha.criadoEm,
        imovel: imovelDaLinha(doCatalogo),
        endereco: doCatalogo.endereco,
        linkOficial: doCatalogo.linkOficial,
      },
    ]
  })
}
