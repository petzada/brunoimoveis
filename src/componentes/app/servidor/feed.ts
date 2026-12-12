// Feed "cabe no seu bolso" (F5, contratos.md §7 `/api/feed`). Lê a compatibilidade que o motor
// gravou (frente H) para o perfil do usuário — pela porta `doUsuario()`, que só enxerga os perfis
// dele — e cruza com o catálogo (`global`). Os filtros de imóvel viram subconsulta no SQL; a contagem
// das abas (`contarCompatibilidades`) e a página ordenada (`paginaDeCompatibilidades`) também saem
// do SQL (pedido serial #42), sem trazer o `financeiro` de todas as linhas para a memória.
import { and, eq, inArray, ne, sql, type SQL } from 'drizzle-orm'
import type { TipoImovel } from '@shared/contratos/dominio'
import {
  RESULTADOS_COMPATIBILIDADE,
  type PerfilFinanceiro,
  type ResultadoCompatibilidade,
  type ResultadoFinanceiro,
} from '@shared/contratos/regras'
import { buscarPorTexto } from '@shared/db/busca'
import { doUsuario, global, type Linha } from '@shared/db/dono'
import { quaisSaoFavoritos } from '@shared/db/favoritos'
import { carregarPremissas } from '@shared/db/premissas'
import { analise, compatibilidade, imovel } from '@shared/db/schema'
import { cidadeComparavel } from '@shared/notificacoes/compatibilidade'
import { etapaDoLeilao, textoDaEtapa, tituloDoImovel } from '../formato'
import type { SessaoDoApp } from './http'

export const ORDENS = ['folga', 'nota'] as const
export type OrdemDoFeed = (typeof ORDENS)[number]

export const TAMANHO_DA_PAGINA = 20
const LIMITE_DA_BUSCA = 80

export interface FiltrosDoFeed {
  resultado: ResultadoCompatibilidade
  tipos: TipoImovel[]
  financiamento: boolean
  desocupado: boolean
  busca: string
  ordem: OrdemDoFeed
  cursor: number
  limite: number
}

export const FILTROS_PADRAO: FiltrosDoFeed = {
  resultado: 'cabe',
  tipos: [],
  financiamento: false,
  desocupado: false,
  busca: '',
  ordem: 'folga',
  cursor: 0,
  limite: TAMANHO_DA_PAGINA,
}

const TIPOS_DO_FILTRO: readonly TipoImovel[] = ['apartamento', 'casa', 'terreno', 'comercial']

/** Filtros a partir da URL (`?resultado=&tipo=&financiamento=1&desocupado=1&busca=&ordem=&cursor=`). */
export function filtrosDaUrl(parametros: URLSearchParams): FiltrosDoFeed {
  const resultado = parametros.get('resultado')
  const ordem = parametros.get('ordem')
  const cursor = Number(parametros.get('cursor') ?? 0)
  const tipos = parametros
    .getAll('tipo')
    .flatMap((valor) => valor.split(','))
    .filter((tipo): tipo is TipoImovel => (TIPOS_DO_FILTRO as string[]).includes(tipo))
  return {
    resultado: (RESULTADOS_COMPATIBILIDADE as readonly string[]).includes(resultado ?? '')
      ? (resultado as ResultadoCompatibilidade)
      : 'cabe',
    tipos: [...new Set(tipos)],
    financiamento: parametros.get('financiamento') === '1',
    desocupado: parametros.get('desocupado') === '1',
    busca: (parametros.get('busca') ?? '').slice(0, 80),
    ordem: (ORDENS as readonly string[]).includes(ordem ?? '') ? (ordem as OrdemDoFeed) : 'folga',
    cursor: Number.isInteger(cursor) && cursor > 0 ? cursor : 0,
    limite: TAMANHO_DA_PAGINA,
  }
}

export function temFiltroDeImovel(filtros: FiltrosDoFeed): boolean {
  return (
    filtros.tipos.length > 0 ||
    filtros.financiamento ||
    filtros.desocupado ||
    !!filtros.busca.trim()
  )
}

/** O que o card do feed mostra (mockup fatia1-feed-ficha, "Lista"). */
export interface CardDoFeed {
  id: string
  titulo: string
  bairro: string | null
  cidade: string
  resultado: ResultadoCompatibilidade
  /** A análise do edital ainda está rodando: os números usam custos médios. */
  analisePendente: boolean
  precisaTerCentavos: number
  /** Quanto falta no dinheiro disponível para caber (só em apertado/não cabe). */
  faltaCentavos: number | null
  retorno: { tipo: 'margem' | 'yield' | 'economia'; valor: number } | null
  motivo: { codigo: string; texto: string } | null
  etapa: string
  quartos: number | null
  vagas: number | null
  areaM2: number | null
  semCoordenada: boolean
  /** Está nos favoritos do usuário (o coração do card). */
  favorito: boolean
}

export type EstadoDoFeed = 'pronto' | 'calculando' | 'catalogo_vazio'

export interface Feed {
  estado: EstadoDoFeed
  filtros: FiltrosDoFeed
  contagens: Record<ResultadoCompatibilidade, number>
  itens: CardDoFeed[]
  proximoCursor: number | null
  /** Nenhum "cabe": os 3 mais perto de caber (interface.md §2). */
  maisProximos: CardDoFeed[]
}

type LinhaCompat = Linha<typeof compatibilidade>

function retornoDoPerfil(
  objetivo: PerfilFinanceiro['objetivo'],
  financeiro: ResultadoFinanceiro,
): CardDoFeed['retorno'] {
  if (objetivo === 'revender' && financeiro.margemLiquida !== undefined) {
    return { tipo: 'margem', valor: financeiro.margemLiquida }
  }
  if (objetivo === 'alugar' && financeiro.yieldLiquidoAnual !== undefined) {
    return { tipo: 'yield', valor: financeiro.yieldLiquidoAnual }
  }
  if (objetivo === 'morar' && financeiro.economiaCentavos !== undefined) {
    return { tipo: 'economia', valor: financeiro.economiaCentavos }
  }
  return null
}

/**
 * Quanto a mais de dinheiro disponível faz o imóvel caber: `limite = dinheiro × (1 − reserva)`
 * (regras.md §8), então falta `necessário / (1 − reserva) − dinheiro`.
 */
export function faltaParaCaber(
  necessarioCentavos: number,
  dinheiroCentavos: number,
  reservaSeguranca: number,
): number {
  const fator = 1 - reservaSeguranca
  if (fator <= 0) return 0
  return Math.max(0, Math.ceil(necessarioCentavos / fator - dinheiroCentavos))
}

/** Filtros de imóvel do feed como subconsulta (`null` = a busca não achou nada). Mapa usa igual. */
export async function subconsultaDeImoveis(
  sessao: SessaoDoApp,
  filtros: FiltrosDoFeed,
): Promise<SQL | null> {
  const catalogo = global(sessao.ambiente.DB)
  const condicoes: SQL[] = [eq(imovel.status, 'ativo')]
  if (filtros.tipos.length > 0) condicoes.push(inArray(imovel.tipo, filtros.tipos))
  if (filtros.financiamento) condicoes.push(eq(imovel.aceitaFinanciamento, true))
  if (filtros.desocupado) {
    const desocupados = catalogo.selecionarCampos(
      { id: analise.id },
      analise,
      sql`json_extract(${analise.campos}, '$.ocupacao.valor') = 'desocupado'`,
    )
    condicoes.push(inArray(imovel.analiseId, desocupados))
  }
  if (filtros.busca.trim()) {
    // O D1 aceita até 100 parâmetros por consulta: os 80 mais relevantes bastam para "Buscar bairro".
    const ids = await buscarPorTexto(sessao.ambiente.DB, filtros.busca, LIMITE_DA_BUSCA)
    if (ids.length === 0) return null
    condicoes.push(inArray(imovel.id, ids))
  }
  const ids = catalogo.selecionarCampos({ id: imovel.id }, imovel, and(...condicoes))
  return inArray(compatibilidade.imovelId, ids)
}

/** Monta os cards (uma ida ao catálogo para os imóveis e outra para o estado das análises). */
export async function cards(
  sessao: SessaoDoApp,
  perfil: PerfilFinanceiro,
  linhas: LinhaCompat[],
  reserva: number,
  agora: Date,
): Promise<CardDoFeed[]> {
  if (linhas.length === 0) return []
  const catalogo = global(sessao.ambiente.DB)
  const ids = linhas.map((linha) => linha.imovelId)
  const [imoveis, favoritos] = await Promise.all([
    catalogo.selecionar(imovel, inArray(imovel.id, ids)),
    quaisSaoFavoritos(sessao.ambiente.DB, sessao.usuarioId, ids),
  ])
  const porId = new Map(imoveis.map((item) => [item.id, item]))
  const analiseIds = imoveis.map((item) => item.analiseId).filter((id): id is string => !!id)
  const analises = analiseIds.length
    ? await catalogo.selecionarCampos(
        { id: analise.id, status: analise.status },
        analise,
        inArray(analise.id, analiseIds),
      )
    : []
  const pendentes = new Set(
    analises.filter((a) => a.status === 'pendente' || a.status === 'em_lote').map((a) => a.id),
  )
  return linhas.flatMap((linha) => {
    const item = porId.get(linha.imovelId)
    if (!item) return []
    const financeiro = linha.financeiro as ResultadoFinanceiro
    const resultado = linha.resultado as ResultadoCompatibilidade
    const falta =
      resultado === 'cabe'
        ? null
        : faltaParaCaber(
            financeiro.dinheiroNecessarioCentavos,
            perfil.dinheiroDisponivelCentavos,
            reserva,
          )
    const motivo = linha.motivos[0]
    return [
      {
        id: item.id,
        titulo: tituloDoImovel(item.tipo, item.quartos),
        bairro: item.bairro,
        cidade: item.cidade,
        resultado,
        analisePendente: !!item.analiseId && pendentes.has(item.analiseId),
        precisaTerCentavos: financeiro.dinheiroNecessarioCentavos,
        faltaCentavos: falta && falta > 0 ? falta : null,
        retorno: retornoDoPerfil(perfil.objetivo, financeiro),
        motivo: motivo ? { codigo: motivo.codigo, texto: motivo.texto } : null,
        etapa: textoDaEtapa(etapaDoLeilao(item, agora)),
        quartos: item.quartos,
        vagas: item.vagas,
        areaM2: item.areaPrivativaM2 ?? item.areaTotalM2,
        semCoordenada: item.lat === null || item.lng === null,
        favorito: favoritos.has(item.id),
      },
    ]
  })
}

/**
 * Há imóvel ativo em alguma cidade do perfil? A grafia do catálogo (CSV da Caixa: "SAO PAULO") difere
 * da do perfil ("São Paulo"): compara sem acento e sem caixa, como o job de compatibilidade.
 */
async function temImovelAtivo(sessao: SessaoDoApp, perfil: PerfilFinanceiro): Promise<boolean> {
  const ufs = [...new Set(perfil.cidades.map((cidade) => cidade.uf))]
  if (ufs.length === 0) return false
  const cidades = await global(sessao.ambiente.DB)
    .selecionarCampos(
      { uf: imovel.uf, cidade: imovel.cidade },
      imovel,
      and(eq(imovel.status, 'ativo'), inArray(imovel.uf, ufs)),
    )
    .groupBy(imovel.uf, imovel.cidade)
  return cidades.some((linha) =>
    perfil.cidades.some(
      (alvo) =>
        alvo.uf === linha.uf && cidadeComparavel(alvo.cidade) === cidadeComparavel(linha.cidade),
    ),
  )
}

/** O feed de um perfil do usuário (o perfil já foi conferido como dele). */
export async function carregarFeed(
  sessao: SessaoDoApp,
  perfil: PerfilFinanceiro,
  filtros: FiltrosDoFeed,
  agora: Date = new Date(),
): Promise<Feed> {
  const { DB } = sessao.ambiente
  const contagens: Record<ResultadoCompatibilidade, number> = { cabe: 0, apertado: 0, nao_cabe: 0 }
  const vazio: Feed = {
    estado: 'pronto',
    filtros,
    contagens,
    itens: [],
    proximoCursor: null,
    maisProximos: [],
  }

  const filtroDeImovel = await subconsultaDeImoveis(sessao, filtros)
  if (!filtroDeImovel) return vazio
  const escopo = doUsuario(DB, sessao.usuarioId)
  const doPerfil = and(eq(compatibilidade.perfilId, perfil.id), filtroDeImovel)!
  const [contadas, premissas] = await Promise.all([
    escopo.contarCompatibilidades(doPerfil),
    carregarPremissas(DB),
  ])
  Object.assign(contagens, contadas)
  const total = contagens.cabe + contagens.apertado + contagens.nao_cabe

  if (total === 0 && !temFiltroDeImovel(filtros)) {
    // Nada calculado para este perfil: ou o motor ainda não rodou, ou não há imóvel na cidade.
    return {
      ...vazio,
      estado: (await temImovelAtivo(sessao, perfil)) ? 'calculando' : 'catalogo_vazio',
    }
  }

  const reserva = premissas.numeros.reserva_seguranca
  const naAba = contagens[filtros.resultado]
  const proximoCursor =
    filtros.cursor + filtros.limite < naAba ? filtros.cursor + filtros.limite : null
  const [pagina, quaseCabem] = await Promise.all([
    escopo.paginaDeCompatibilidades(
      and(doPerfil, eq(compatibilidade.resultado, filtros.resultado)),
      {
        ordem: filtros.ordem,
        limite: filtros.limite,
        deslocamento: filtros.cursor,
      },
    ),
    filtros.resultado === 'cabe' && contagens.cabe === 0 && filtros.cursor === 0
      ? escopo.paginaDeCompatibilidades(and(doPerfil, ne(compatibilidade.resultado, 'cabe')), {
          ordem: 'folga',
          limite: 3,
        })
      : Promise.resolve([] as LinhaCompat[]),
  ])

  const [itens, maisProximos] = await Promise.all([
    cards(sessao, perfil, pagina, reserva, agora),
    cards(sessao, perfil, quaseCabem, reserva, agora),
  ])
  return { estado: 'pronto', filtros, contagens, itens, proximoCursor, maisProximos }
}
