// Favoritos e comparação (F10; contratos.md §7 `/api/favoritos` e `/api/comparacao`). Os tratadores
// recebem a sessão já conferida (`comUsuario`) e falam só com a camada de dados com dono
// (`shared/db/favoritos.ts` e `shared/db/comparacao.ts`). O teto do plano vem de `LIMITES`
// (`shared/assinatura`) pelo plano efetivo (`shared/cotas`; no beta fechado, todos são Investidor).
//
// A comparação usa a compatibilidade gravada pelo motor (os números do feed e do card), sem os
// ajustes do usuário naquele imóvel: decisão aberta #78 (f) em docs/pedidos-seriais.md.
import { LIMITES } from '@shared/assinatura'
import {
  MAXIMO_NA_COMPARACAO,
  pedidoDeComparacaoSchema,
  pedidoDeFavoritoSchema,
  type DadosDaComparacao,
  type ListaDeFavoritos,
  type ResultadoDoFavoritar,
} from '@shared/contratos/favoritos'
import { planoEfetivo } from '@shared/cotas'
import { dadosDaComparacao } from '@shared/db/comparacao'
import {
  adicionarFavorito,
  contarFavoritos,
  favoritosDoUsuario,
  removerFavorito,
} from '@shared/db/favoritos'
import { rastrear } from '@shared/rastreio'
import { erroComCodigo, json, lerCorpo, responder, validar, type SessaoDoApp } from './http'

/** Favoritos por página no `GET /api/favoritos` (o padrão de `favoritosDoUsuario`). */
export const FAVORITOS_POR_PAGINA = 100

type Tratador = (requisicao: Request, sessao: SessaoDoApp, contexto: unknown) => Promise<Response>

function deslocamentoDaUrl(parametros: URLSearchParams): number {
  const bruto = parametros.get('deslocamento')
  if (bruto === null || bruto === '') return 0
  if (!/^\d{1,6}$/.test(bruto)) {
    throw erroComCodigo('pedido_invalido', 'Não entendemos a página pedida.', {
      detalhes: { deslocamento: 'Use um número inteiro a partir de 0.' },
    })
  }
  return Number(bruto)
}

/** `GET /api/favoritos?deslocamento=` → `ListaDeFavoritos` (mais recente primeiro). */
export const listarFavoritosRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const { DB } = sessao.ambiente
    const deslocamento = deslocamentoDaUrl(new URL(requisicao.url).searchParams)
    const [itens, total, plano] = await Promise.all([
      favoritosDoUsuario(DB, sessao.usuarioId, { limite: FAVORITOS_POR_PAGINA, deslocamento }),
      contarFavoritos(DB, sessao.usuarioId),
      planoEfetivo(DB, sessao.usuarioId),
    ])
    const lista: ListaDeFavoritos = { itens, total, limite: LIMITES[plano].favoritos }
    return json(lista)
  })

/**
 * `POST /api/favoritos` `{ imovelId }` → `{ resultado, total }`. Idempotente: favoritar de novo
 * devolve `ja_era`. Teto do plano atingido → 403 `limite_de_favoritos`; imóvel fora do catálogo →
 * 404 `nao_encontrado`.
 */
export const favoritarRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const { DB } = sessao.ambiente
    const { imovelId } = await lerCorpo(requisicao, pedidoDeFavoritoSchema)
    const plano = await planoEfetivo(DB, sessao.usuarioId)
    const limite = LIMITES[plano].favoritos
    const { resultado, total } = await adicionarFavorito(DB, sessao.usuarioId, imovelId, {
      limite,
    })
    if (resultado === 'imovel_inexistente') {
      throw erroComCodigo(
        'nao_encontrado',
        'Não encontramos esse imóvel. Ele pode ter saído do catálogo.',
      )
    }
    if (resultado === 'limite') {
      throw erroComCodigo(
        'limite_de_favoritos',
        `Seu plano guarda até ${limite} favoritos. Tire um da lista para guardar este.`,
      )
    }
    if (resultado === 'adicionado') {
      await rastrear(DB, 'favorito_adicionado', { imovelId }, sessao.usuarioId).catch(
        () => undefined,
      )
    }
    const corpo: { resultado: ResultadoDoFavoritar; total: number } = { resultado, total }
    return json(corpo)
  })

/**
 * `DELETE /api/favoritos` com `?imovelId=` ou corpo `{ imovelId }` → `{ removido }`. Idempotente:
 * tirar o que não estava devolve `removido: false`.
 */
export const desfavoritarRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const naUrl = new URL(requisicao.url).searchParams.get('imovelId')
    const { imovelId } =
      naUrl !== null
        ? validar({ imovelId: naUrl }, pedidoDeFavoritoSchema)
        : await lerCorpo(requisicao, pedidoDeFavoritoSchema)
    const removido = await removerFavorito(sessao.ambiente.DB, sessao.usuarioId, imovelId)
    return json({ removido })
  })

/**
 * `GET /api/comparacao?ids=a,b,c,d&perfil=` → `DadosDaComparacao`. Plano sem comparação → 403
 * `comparacao_indisponivel`. `perfil` de outra pessoa → 404 (como o feed); sem `perfil`, o primeiro
 * perfil do usuário.
 */
export const comparacaoRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const { DB } = sessao.ambiente
    const parametros = new URL(requisicao.url).searchParams
    const plano = await planoEfetivo(DB, sessao.usuarioId)
    const maximo = Math.min(LIMITES[plano].comparacao, MAXIMO_NA_COMPARACAO)
    if (maximo <= 0) {
      throw erroComCodigo(
        'comparacao_indisponivel',
        'A comparação lado a lado não faz parte do seu plano.',
      )
    }
    const pedido = validar(
      { ids: parametros.get('ids') ?? '', perfil: parametros.get('perfil') || undefined },
      pedidoDeComparacaoSchema,
    )
    if (pedido.ids.length > maximo) {
      throw erroComCodigo('pedido_invalido', `Compare até ${maximo} imóveis.`, {
        detalhes: { ids: `Compare até ${maximo} imóveis.` },
      })
    }
    const dados: DadosDaComparacao = await dadosDaComparacao(DB, sessao.usuarioId, {
      imovelIds: pedido.ids,
      perfilId: pedido.perfil,
    })
    if (pedido.perfil && dados.perfilId !== pedido.perfil) {
      throw erroComCodigo('nao_encontrado', 'Não encontramos esse perfil.')
    }
    await rastrear(
      DB,
      'comparacao_aberta',
      { quantos: dados.itens.length },
      sessao.usuarioId,
    ).catch(() => undefined)
    return json(dados)
  })
