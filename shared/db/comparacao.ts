// Dados da comparação lado a lado (F10; preparo da fatia 4). Quem usa: `GET /api/comparacao` (I2).
//
// Junta, para até 4 imóveis: o catálogo (`global`), a última análise concluída (`global`), a
// compatibilidade gravada do perfil escolhido (`doUsuario(...).compatibilidades`, que só enxerga os
// perfis do usuário) e se cada um está nos favoritos dele. Perfil de outro usuário não vaza nada: a
// comparação sai sem compatibilidade.
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { MAXIMO_NA_COMPARACAO, type DadosDaComparacao } from '../contratos/favoritos'
import { analiseDaLinha, compatibilidadeDaLinha, imovelDaLinha } from './conversores'
import { doUsuario, global } from './dono'
import { quaisSaoFavoritos } from './favoritos'
import { analise, compatibilidade, imovel, perfilFinanceiro } from './schema'

/**
 * O perfil da comparação: o pedido, se for do usuário; sem pedido, o primeiro perfil dele (o mais
 * antigo, como o feed). `null` se o pedido não é dele ou se ele não tem perfil.
 */
export async function perfilDaComparacao(
  d1: D1Database,
  usuarioId: string,
  perfilId?: string,
): Promise<string | null> {
  const escopo = doUsuario(d1, usuarioId)
  if (perfilId) {
    const dele = await escopo.primeiro(perfilFinanceiro, eq(perfilFinanceiro.id, perfilId))
    return dele?.id ?? null
  }
  const [primeiro] = await escopo
    .selecionar(perfilFinanceiro)
    .orderBy(asc(perfilFinanceiro.criadoEm), asc(perfilFinanceiro.id))
    .limit(1)
  return primeiro?.id ?? null
}

/**
 * Os dados dos imóveis pedidos, na ordem pedida (ids repetidos contam uma vez; no máximo
 * `MAXIMO_NA_COMPARACAO`, o resto lança). Imóvel que não está no catálogo vai para `naoEncontrados`.
 * Imóvel encerrado continua (a tela marca; interface.md §2).
 */
export async function dadosDaComparacao(
  d1: D1Database,
  usuarioId: string,
  pedido: { imovelIds: string[]; perfilId?: string },
): Promise<DadosDaComparacao> {
  const ids = [...new Set(pedido.imovelIds)]
  if (ids.length > MAXIMO_NA_COMPARACAO) {
    throw new Error(`comparação com mais de ${MAXIMO_NA_COMPARACAO} imóveis`)
  }
  const perfilId = await perfilDaComparacao(d1, usuarioId, pedido.perfilId)
  if (ids.length === 0) return { perfilId, itens: [], naoEncontrados: [] }

  const escopoGlobal = global(d1)
  const imoveis = new Map(
    (await escopoGlobal.selecionar(imovel, inArray(imovel.id, ids))).map((l) => [l.id, l]),
  )
  const idsDeAnalise = [...imoveis.values()]
    .map((linha) => linha.analiseId)
    .filter((id): id is string => !!id)
  const analises = new Map(
    idsDeAnalise.length
      ? (await escopoGlobal.selecionar(analise, inArray(analise.id, idsDeAnalise))).map((l) => [
          l.id,
          l,
        ])
      : [],
  )
  const compatibilidades = new Map(
    perfilId
      ? (
          await doUsuario(d1, usuarioId).compatibilidades(
            and(eq(compatibilidade.perfilId, perfilId), inArray(compatibilidade.imovelId, ids)),
          )
        ).map((l) => [l.imovelId, l])
      : [],
  )
  const favoritos = await quaisSaoFavoritos(d1, usuarioId, ids)

  const itens: DadosDaComparacao['itens'] = []
  const naoEncontrados: string[] = []
  for (const id of ids) {
    const linha = imoveis.get(id)
    if (!linha) {
      naoEncontrados.push(id)
      continue
    }
    const linhaAnalise = linha.analiseId ? analises.get(linha.analiseId) : undefined
    const linhaCompat = compatibilidades.get(id)
    itens.push({
      imovel: imovelDaLinha(linha),
      endereco: linha.endereco,
      linkOficial: linha.linkOficial,
      compatibilidade: linhaCompat ? compatibilidadeDaLinha(linhaCompat) : null,
      analise: linhaAnalise ? analiseDaLinha(linhaAnalise) : null,
      favorito: favoritos.has(id),
    })
  }
  return { perfilId, itens, naoEncontrados }
}
