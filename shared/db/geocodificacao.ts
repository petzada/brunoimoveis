// Geocodificação dos imóveis (preparo da fatia 3; coleta.md §7, D40). Catálogo global.
//
// Fluxo (frente A, A5):
// 1. lote offline (`ferramentas/geocodificacao/`, R + geocodebr): lê `imoveisSemCoordenada` (ou o
//    SQL equivalente pelo wrangler), geocodifica e grava com `gravarGeocodificacoes` (ou SQL
//    equivalente: as mesmas colunas, `geo_fonte = 'geocodebr'`);
// 2. fallback online (fila `geocodificar`, OpenCage): `imoveisParaFallback` diz quem ainda precisa
//    (sem coordenada ou abaixo de `logradouro`, e nunca tentado); o consumidor grava com
//    `gravarGeocodificacao` (fonte `opencage`) ou, sem resultado, `registrarFallbackSemResultado`;
//    `consultasDeFallbackDesde` conta o uso do dia (limite `LIMITE_DIARIO_OPENCAGE`).
// A coordenada nova muda o distrito, e o distrito muda o valor de mercado: quem grava enfileira
// `compatibilidade` para o imóvel (frente A). O fallback online enfileira na hora; o lote offline não
// alcança a fila e grava `geo_em`: a rotina das 05:00 pede a compatibilidade dos gravados por ele
// desde a rotina anterior (`geocodificadosPeloLoteDesde`, pedido #71 a).
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, eq, gt, gte, inArray, isNull, notInArray, or, type SQL } from 'drizzle-orm'
import geohash from 'ngeohash'
import {
  PRECISOES_GEO_BOAS,
  resultadoGeocodificacaoSchema,
  type ResultadoGeocodificacao,
} from '../contratos/mercado'
import { global } from './dono'
import { imovel } from './schema'

/** O que a geocodificação precisa de cada imóvel. */
export interface ImovelParaGeocodificar {
  id: string
  uf: string
  cidade: string
  bairro: string | null
  endereco: string | null
  enderecoNormalizado: string | null
  cep: string | null
  /** Precisão atual (nula se ainda sem coordenada). */
  geoPrecisao: string | null
}

const CAMPOS = {
  id: imovel.id,
  uf: imovel.uf,
  cidade: imovel.cidade,
  bairro: imovel.bairro,
  endereco: imovel.endereco,
  enderecoNormalizado: imovel.enderecoNormalizado,
  cep: imovel.cep,
  geoPrecisao: imovel.geoPrecisao,
}

interface Pagina {
  /** Padrão 500. */
  limite?: number
  /** Id do último imóvel da página anterior (paginação por id). */
  depoisDe?: string
  /** Só estas UFs. */
  ufs?: string[]
}

async function pagina(d1: D1Database, filtro: SQL, opcoes: Pagina) {
  const condicoes: SQL[] = [eq(imovel.status, 'ativo'), filtro]
  if (opcoes.ufs?.length) condicoes.push(inArray(imovel.uf, opcoes.ufs))
  if (opcoes.depoisDe) condicoes.push(gt(imovel.id, opcoes.depoisDe))
  return (await global(d1)
    .selecionarCampos(CAMPOS, imovel, and(...condicoes))
    .orderBy(asc(imovel.id))
    .limit(Math.min(Math.max(opcoes.limite ?? 500, 1), 5000))) as ImovelParaGeocodificar[]
}

/** Imóveis ativos sem coordenada (entrada do lote offline). */
export function imoveisSemCoordenada(
  d1: D1Database,
  opcoes: Pagina = {},
): Promise<ImovelParaGeocodificar[]> {
  return pagina(d1, isNull(imovel.lat), opcoes)
}

/**
 * Imóveis ativos que vão para o fallback online: sem coordenada ou com precisão abaixo de
 * `logradouro`, e cujo fallback nunca foi tentado (`geo_fallback_em` nulo: o resultado é guardado
 * para sempre, coleta.md §7).
 */
export function imoveisParaFallback(
  d1: D1Database,
  opcoes: Pagina = {},
): Promise<ImovelParaGeocodificar[]> {
  return pagina(
    d1,
    and(
      isNull(imovel.geoFallbackEm),
      or(
        isNull(imovel.lat),
        isNull(imovel.geoPrecisao),
        notInArray(imovel.geoPrecisao, [...PRECISOES_GEO_BOAS]),
      ),
    )!,
    opcoes,
  )
}

function valoresDaGeocodificacao(resultado: ResultadoGeocodificacao, agora: Date) {
  const valido = resultadoGeocodificacaoSchema.parse(resultado)
  return {
    lat: valido.lat,
    lng: valido.lng,
    geoPrecisao: valido.precisao,
    geoFonte: valido.fonte,
    geohash6: valido.geohash6 ?? geohash.encode(valido.lat, valido.lng, 6),
    geoEm: agora.toISOString(),
    // `undefined` não mexe no distrito; `null` apaga (fora de SP ou sem polígono).
    ...(valido.distrito !== undefined ? { distrito: valido.distrito } : {}),
    ...(valido.fonte === 'opencage' ? { geoFallbackEm: agora.toISOString() } : {}),
  }
}

/**
 * Grava a coordenada de um imóvel (lat, lng, precisão, fonte, geohash6 e, se vier, o distrito). Com
 * fonte `opencage`, marca também `geo_fallback_em`. Valida com `resultadoGeocodificacaoSchema`.
 * Quem decide se o resultado novo é melhor que o atual é quem chama. Devolve se o imóvel existia.
 */
export async function gravarGeocodificacao(
  d1: D1Database,
  imovelId: string,
  resultado: ResultadoGeocodificacao,
  agora: Date = new Date(),
): Promise<boolean> {
  const feito = await global(d1).atualizar(
    imovel,
    valoresDaGeocodificacao(resultado, agora),
    eq(imovel.id, imovelId),
  )
  return feito.meta.changes > 0
}

/** O mesmo que `gravarGeocodificacao` para muitos imóveis (lote offline), em lotes de 50 (cada lote é atômico). */
export async function gravarGeocodificacoes(
  d1: D1Database,
  itens: { imovelId: string; resultado: ResultadoGeocodificacao }[],
  agora: Date = new Date(),
): Promise<number> {
  const catalogo = global(d1)
  // Valida tudo antes de gravar qualquer coisa.
  const instrucoes = itens.map((item) =>
    catalogo.atualizar(
      imovel,
      valoresDaGeocodificacao(item.resultado, agora),
      eq(imovel.id, item.imovelId),
    ),
  )
  for (let i = 0; i < instrucoes.length; i += 50) {
    const [primeira, ...resto] = instrucoes.slice(i, i + 50)
    await catalogo.lote([primeira!, ...resto])
  }
  return instrucoes.length
}

/**
 * Ids dos imóveis geocodificados pelo lote offline (`geo_fonte = 'geocodebr'`) com `geo_em` depois de
 * `desde`, em ordem de id (paginação por `depoisDe`). Qualquer status: o recálculo de compatibilidade
 * decide o que fazer com cada um.
 */
export async function geocodificadosPeloLoteDesde(
  d1: D1Database,
  desde: Date,
  opcoes: { limite?: number; depoisDe?: string } = {},
): Promise<string[]> {
  const condicoes: SQL[] = [eq(imovel.geoFonte, 'geocodebr'), gt(imovel.geoEm, desde.toISOString())]
  if (opcoes.depoisDe) condicoes.push(gt(imovel.id, opcoes.depoisDe))
  const linhas = await global(d1)
    .selecionarCampos({ id: imovel.id }, imovel, and(...condicoes))
    .orderBy(asc(imovel.id))
    .limit(Math.min(Math.max(opcoes.limite ?? 500, 1), 5000))
  return linhas.map((linha) => linha.id)
}

/** O fallback online não achou o endereço: marca a tentativa para não gastar a cota de novo. */
export async function registrarFallbackSemResultado(
  d1: D1Database,
  imovelId: string,
  agora: Date = new Date(),
): Promise<void> {
  await global(d1).atualizar(
    imovel,
    { geoFallbackEm: agora.toISOString() },
    eq(imovel.id, imovelId),
  )
}

/** Quantas consultas ao fallback online (com ou sem resultado) foram feitas desde `desde`. */
export function consultasDeFallbackDesde(d1: D1Database, desde: Date): Promise<number> {
  return global(d1).contar(imovel, gte(imovel.geoFallbackEm, desde.toISOString()))
}
