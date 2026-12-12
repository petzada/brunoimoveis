// Mapa do feed (F5; contratos.md §7 `/api/mapa`; mockup aprovado fatia1-feed-ficha › Feed, "Mapa").
// Os pinos usam o mesmo filtro do feed (perfil, aba e filtros de imóvel), pela porta `doUsuario()`,
// que só enxerga os perfis do usuário. O resto do imóvel vem ao tocar no pino (`cardDoMapa`).
import { and, eq } from 'drizzle-orm'
import { caixaDoMapaSchema, type CaixaDoMapa, type PinDoMapa } from '@shared/contratos/mercado'
import type { PerfilFinanceiro } from '@shared/contratos/regras'
import { doUsuario } from '@shared/db/dono'
import { carregarPremissas } from '@shared/db/premissas'
import { compatibilidade } from '@shared/db/schema'
import { cards, subconsultaDeImoveis, type CardDoFeed, type FiltrosDoFeed } from './feed'
import { ErroDoApp, type SessaoDoApp } from './http'

/** Pinos por página (a camada de dados aceita até 2000). */
export const PINOS_POR_PAGINA = 1000

export interface PedidoDoMapa {
  caixa?: CaixaDoMapa
  /** Cursor: o último id da página anterior. */
  depoisDe?: string
  limite: number
}

export interface MapaDoFeed {
  pins: PinDoMapa[]
  /** Último id da página, quando pode haver mais; `null` no fim. */
  proximo: string | null
  /** Quantos da mesma aba ficam fora do mapa por falta de endereço exato (só na 1ª página). */
  semCoordenada: number | null
}

/** `?bbox=oeste,sul,leste,norte&depoisDe=&limite=` (o resto dos filtros é o do feed). */
export function pedidoDoMapaDaUrl(parametros: URLSearchParams): PedidoDoMapa {
  const pedido: PedidoDoMapa = { limite: PINOS_POR_PAGINA }
  const bbox = parametros.get('bbox')
  if (bbox) {
    const caixa = caixaDoMapaSchema.safeParse(bbox)
    if (!caixa.success) throw new ErroDoApp(400, 'Área do mapa inválida. Recarregue a página.')
    pedido.caixa = caixa.data
  }
  const depoisDe = parametros.get('depoisDe')
  if (depoisDe) {
    if (!/^[\w-]{1,64}$/.test(depoisDe)) throw new ErroDoApp(400, 'Página do mapa inválida.')
    pedido.depoisDe = depoisDe
  }
  const limite = Number(parametros.get('limite'))
  if (Number.isInteger(limite) && limite > 0) pedido.limite = Math.min(limite, PINOS_POR_PAGINA)
  return pedido
}

/** Pinos da aba do feed (mesmos filtros), paginados pelo id do imóvel. */
export async function carregarMapa(
  sessao: SessaoDoApp,
  perfil: PerfilFinanceiro,
  filtros: FiltrosDoFeed,
  pedido: PedidoDoMapa,
): Promise<MapaDoFeed> {
  const filtroDeImovel = await subconsultaDeImoveis(sessao, filtros)
  if (!filtroDeImovel) return { pins: [], proximo: null, semCoordenada: 0 }
  const escopo = doUsuario(sessao.ambiente.DB, sessao.usuarioId)
  const onde = and(
    eq(compatibilidade.perfilId, perfil.id),
    eq(compatibilidade.resultado, filtros.resultado),
    filtroDeImovel,
  )
  const [pins, semCoordenada] = await Promise.all([
    escopo.pinsDoMapa(onde, {
      caixa: pedido.caixa,
      depoisDe: pedido.depoisDe,
      limite: pedido.limite,
    }),
    pedido.depoisDe ? Promise.resolve(null) : escopo.contarSemCoordenada(onde),
  ])
  const ultimo = pins.at(-1)
  return {
    pins,
    proximo: pins.length === pedido.limite && ultimo ? ultimo.id : null,
    semCoordenada,
  }
}

/**
 * O card do pino tocado: o mesmo card do feed (mesmos números), pela compatibilidade gravada do
 * perfil. Imóvel sem compatibilidade neste perfil → `null` (404 na rota).
 */
export async function cardDoMapa(
  sessao: SessaoDoApp,
  perfil: PerfilFinanceiro,
  imovelId: string,
  agora: Date = new Date(),
): Promise<CardDoFeed | null> {
  const { DB } = sessao.ambiente
  const [linhas, premissas] = await Promise.all([
    doUsuario(DB, sessao.usuarioId).compatibilidades(
      and(eq(compatibilidade.perfilId, perfil.id), eq(compatibilidade.imovelId, imovelId)),
    ),
    carregarPremissas(DB),
  ])
  if (linhas.length === 0) return null
  const [card] = await cards(
    sessao,
    perfil,
    linhas.slice(0, 1),
    premissas.numeros.reserva_seguranca,
    agora,
  )
  return card ?? null
}
