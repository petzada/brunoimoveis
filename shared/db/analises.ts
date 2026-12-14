// Análises, lotes da Batch API e custo de IA (preparo da fatia 2; analise.md §3–8). Quem usa: a
// fila `analise` e a rotina dos lotes (B), a ficha (I2: abas Riscos e Documentos, selos) e o painel
// (I3: fila e lotes).
//
// `analise` é mista: `usuarioId = null` é o catálogo; preenchido é o upload (F8) daquele usuário.
// Toda função recebe o dono e passa pela camada com dono (`./dono.ts`).
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, sql, sum } from 'drizzle-orm'
import {
  analiseSchema,
  MAXIMO_DE_PEDIDOS_POR_LOTE,
  type Analise,
  type EtapaDoLote,
} from '../contratos/analise'
import type { ImovelBruto } from '../contratos/dominio'
import type { OperacaoDeIa, ProvedorDeIa } from '../contratos/ia'
import { novoId } from '../contratos/ids'
import { DESLOCAMENTO_DE_SAO_PAULO_MS, DIA_MS } from '../contratos/tempo'
import { abrirBanco } from './banco'
import { analiseDaLinha } from './conversores'
import { doUsuario, global, type Linha } from './dono'
import { analise, campoRevisao, custoIa, imovel, loteAnalise } from './schema'

export type LinhaAnalise = Linha<typeof analise>

const LIMITE_DO_ERRO = 500

// Análise ----------------------------------------------------------------------------------------

export interface NovaAnalise {
  imovelId: string | null
  documentoIds: string[]
  versaoPrompt: string
  modelos?: string[]
  /** Padrão: um id novo (`ana_…`). */
  id?: string
}

/** Cria a análise `pendente` (antes de extrair e mandar ao modelo). Devolve o id. */
export async function criarAnalise(
  d1: D1Database,
  usuarioId: string | null,
  nova: NovaAnalise,
): Promise<string> {
  const id = nova.id ?? novoId('ana')
  const linha = {
    id,
    imovelId: nova.imovelId,
    documentoIds: nova.documentoIds,
    versaoPrompt: nova.versaoPrompt,
    modelos: nova.modelos ?? [],
    status: 'pendente' as const,
  }
  if (usuarioId) await doUsuario(d1, usuarioId).inserir(analise, linha)
  else await global(d1).inserir(analise, linha)
  return id
}

/** A linha da análise, se for do dono. */
export async function analisePorId(
  d1: D1Database,
  usuarioId: string | null,
  id: string,
): Promise<LinhaAnalise | null> {
  const onde = eq(analise.id, id)
  return usuarioId
    ? doUsuario(d1, usuarioId).primeiro(analise, onde)
    : global(d1).primeiro(analise, onde)
}

/**
 * Grava o resultado da análise (validado pelo `analiseSchema`; lança se não casar). Concluída e do
 * catálogo: aponta `imovel.analise_id` para ela, no mesmo lote atômico. Devolve `false` se a
 * análise não existe para esse dono.
 */
export async function gravarResultadoDaAnalise(
  d1: D1Database,
  usuarioId: string | null,
  resultado: Analise,
  agora: Date = new Date(),
): Promise<boolean> {
  const valida = analiseSchema.parse(resultado) as Analise
  const concluida = valida.status === 'concluida'
  const valores = {
    imovelId: valida.imovelId,
    documentoIds: valida.documentoIds,
    campos: valida.campos,
    riscos: valida.riscos,
    resumo: valida.resumo,
    versaoPrompt: valida.versaoPrompt,
    modelos: valida.modelos,
    custoUsd: valida.custoUsd,
    status: valida.status,
    erro: null,
    concluidaEm: concluida ? agora.toISOString() : null,
    paginasSemTexto: valida.paginasSemTexto?.length ? valida.paginasSemTexto : null,
  }
  const onde = eq(analise.id, valida.id)
  if (usuarioId) {
    const alteradas = await doUsuario(d1, usuarioId)
      .atualizar(analise, valores, onde)
      .returning({ id: analise.id })
    return alteradas.length > 0
  }
  const escopo = global(d1)
  const gravar = escopo.atualizar(analise, valores, onde).returning({ id: analise.id })
  if (!concluida || !valida.imovelId) return (await gravar).length > 0
  const [alteradas] = await escopo.lote([
    gravar,
    // Só aponta se a análise existe no catálogo (a primeira consulta do lote acabou de gravá-la).
    escopo.atualizar(
      imovel,
      { analiseId: valida.id },
      and(
        eq(imovel.id, valida.imovelId),
        sql`exists (select 1 from analise where analise.id = ${valida.id} and analise.usuario_id is null)`,
      )!,
    ),
  ])
  return (alteradas as unknown[]).length > 0
}

/** Marca a análise como `falhou`, com o motivo (sem dado pessoal; cortado em 500 caracteres). */
export async function marcarAnaliseFalhou(
  d1: D1Database,
  usuarioId: string | null,
  id: string,
  erro: string,
): Promise<boolean> {
  const valores = { status: 'falhou' as const, erro: erro.slice(0, LIMITE_DO_ERRO) }
  const onde = eq(analise.id, id)
  const alteradas = usuarioId
    ? await doUsuario(d1, usuarioId).atualizar(analise, valores, onde).returning({ id: analise.id })
    : await global(d1).atualizar(analise, valores, onde).returning({ id: analise.id })
  return alteradas.length > 0
}

/** Estado da análise de um imóvel do catálogo, para a ficha (I2: abas e selos). */
export interface AnaliseDoImovel {
  /** A última concluída (`imovel.analise_id`), já no formato do contrato. */
  concluida: Analise | null
  concluidaEm: string | null
  /** Uma análise mais nova ainda rodando (`pendente`/`em_lote`), se houver. */
  emAndamento: { id: string; status: 'pendente' | 'em_lote'; criadaEm: string } | null
  /** A análise mais nova falhou (e não há outra rodando). */
  ultimaFalhou: boolean
}

export async function analiseDoImovel(d1: D1Database, imovelId: string): Promise<AnaliseDoImovel> {
  const escopo = global(d1)
  const doImovel = await escopo.primeiro(imovel, eq(imovel.id, imovelId))
  const linhaConcluida = doImovel?.analiseId
    ? await escopo.primeiro(analise, eq(analise.id, doImovel.analiseId))
    : null
  const [maisNova] = await escopo
    .selecionar(analise, eq(analise.imovelId, imovelId))
    .orderBy(desc(analise.criadaEm), desc(analise.id))
    .limit(1)
  const rodando =
    maisNova && (maisNova.status === 'pendente' || maisNova.status === 'em_lote')
      ? {
          id: maisNova.id,
          status: maisNova.status as 'pendente' | 'em_lote',
          criadaEm: maisNova.criadaEm,
        }
      : null
  return {
    concluida: linhaConcluida ? analiseDaLinha(linhaConcluida) : null,
    concluidaEm: linhaConcluida?.concluidaEm ?? null,
    emAndamento: rodando,
    ultimaFalhou: maisNova?.status === 'falhou',
  }
}

/** Ids por `IN (...)`: o D1 aceita no máximo 100 variáveis por instrução. */
const IDS_POR_INSTRUCAO = 90

/**
 * Análises do catálogo por id (as de um lote, até `MAXIMO_DE_PEDIDOS_POR_LOTE`): em blocos,
 * por causa do limite de 100 variáveis do D1.
 */
export async function analisesDoCatalogo(d1: D1Database, ids: string[]): Promise<LinhaAnalise[]> {
  const unicos = [...new Set(ids)]
  if (unicos.length === 0) return []
  const escopo = global(d1)
  const linhas: LinhaAnalise[] = []
  for (let i = 0; i < unicos.length; i += IDS_POR_INSTRUCAO) {
    linhas.push(
      ...(await escopo.selecionar(
        analise,
        inArray(analise.id, unicos.slice(i, i + IDS_POR_INSTRUCAO)),
      )),
    )
  }
  return linhas
}

/**
 * Uma análise do catálogo do imóvel para o mesmo conjunto de documentos que ainda está rodando, ou
 * já concluída na mesma versão de prompt (a fila `analise` repete mensagens).
 */
export async function analiseExistente(
  d1: D1Database,
  imovelId: string,
  documentoIds: string[],
  versaoPrompt: string,
): Promise<{ id: string; status: string } | null> {
  const ids = JSON.stringify([...documentoIds].sort())
  const linhas = await global(d1).selecionar(analise, eq(analise.imovelId, imovelId))
  const mesma = linhas.find(
    (linha) =>
      JSON.stringify([...linha.documentoIds].sort()) === ids &&
      (linha.status === 'pendente' ||
        linha.status === 'em_lote' ||
        (linha.status === 'concluida' && linha.versaoPrompt === versaoPrompt)),
  )
  return mesma ? { id: mesma.id, status: mesma.status } : null
}

/** Análises do catálogo que falharam nos últimos `dias` (painel, I3: "Análises que falharam"). */
export async function analisesQueFalharam(
  d1: D1Database,
  {
    dias = 7,
    limite = 50,
    agora = new Date(),
  }: { dias?: number; limite?: number; agora?: Date } = {},
) {
  const desde = new Date(agora.getTime() - dias * DIA_MS).toISOString()
  return global(d1)
    .selecionarCampos(
      {
        id: analise.id,
        imovelId: analise.imovelId,
        erro: analise.erro,
        criadaEm: analise.criadaEm,
        versaoPrompt: analise.versaoPrompt,
      },
      analise,
      and(eq(analise.status, 'falhou'), gte(analise.criadaEm, desde)),
    )
    .orderBy(desc(analise.criadaEm), desc(analise.id))
    .limit(limite)
}

/**
 * Dados públicos do imóvel (CSV) que identificam o imóvel no edital (sem dado pessoal): o
 * `contexto` da `EntradaAnalise`.
 */
export async function contextoDoImovel(
  d1: D1Database,
  imovelId: string | null,
): Promise<Partial<ImovelBruto>> {
  if (!imovelId) return {}
  const linha = await global(d1).primeiro(imovel, eq(imovel.id, imovelId))
  if (!linha) return {}
  return {
    fonte: linha.fonteId as ImovelBruto['fonte'],
    chaveFonte: linha.chaveFonte,
    uf: linha.uf,
    cidade: linha.cidade,
    bairro: linha.bairro ?? undefined,
    endereco: linha.endereco ?? undefined,
    modalidade: linha.modalidade as ImovelBruto['modalidade'],
  }
}

// Lotes da Batch API ---------------------------------------------------------------------------------

export type LinhaLote = Linha<typeof loteAnalise>

/**
 * Um lote `montando` daquela etapa com espaço (menos de `MAXIMO_DE_PEDIDOS_POR_LOTE` itens), ou um
 * novo. Duas execuções ao mesmo tempo podem abrir dois lotes `montando`; não tem problema: a rotina
 * de 30 min envia todos.
 */
export async function loteMontando(d1: D1Database, etapa: EtapaDoLote): Promise<LinhaLote> {
  const escopo = global(d1)
  const aberto = await escopo.primeiro(
    loteAnalise,
    and(
      eq(loteAnalise.status, 'montando'),
      eq(loteAnalise.etapa, etapa),
      sql`json_array_length(${loteAnalise.itens}) < ${MAXIMO_DE_PEDIDOS_POR_LOTE}`,
    ),
  )
  if (aberto) return aberto
  const [novo] = await escopo
    .inserir(loteAnalise, { id: novoId('lot'), etapa, status: 'montando' })
    .returning()
  return novo!
}

/** Lotes que a rotina de 30 min manda para a fila `lote_analise`: montando com itens, e enviados. */
export async function lotesPendentes(d1: D1Database): Promise<LinhaLote[]> {
  return global(d1)
    .selecionar(
      loteAnalise,
      sql`(${loteAnalise.status} = 'montando' and json_array_length(${loteAnalise.itens}) > 0) or ${loteAnalise.status} = 'enviado'`,
    )
    .orderBy(asc(loteAnalise.criadoEm))
}

export async function lotePorId(d1: D1Database, id: string): Promise<LinhaLote | null> {
  return global(d1).primeiro(loteAnalise, eq(loteAnalise.id, id))
}

/** Marca o lote como enviado (só se ainda estava montando). `false` se outro já enviou. */
export async function marcarLoteEnviado(
  d1: D1Database,
  id: string,
  batchId: string,
  agora: Date,
): Promise<boolean> {
  const alteradas = await global(d1)
    .atualizar(
      loteAnalise,
      { status: 'enviado', batchIdAnthropic: batchId, enviadoEm: agora.toISOString() },
      and(eq(loteAnalise.id, id), eq(loteAnalise.status, 'montando'))!,
    )
    .returning({ id: loteAnalise.id })
  return alteradas.length > 0
}

/** Fecha o lote (`concluido` ou `falhou`) com o custo total e o erro (sem dado pessoal). */
export async function concluirLote(
  d1: D1Database,
  id: string,
  resultado: { status: 'concluido' | 'falhou'; custoUsd: number; erro?: string | null },
  agora: Date,
): Promise<void> {
  await global(d1).atualizar(
    loteAnalise,
    {
      status: resultado.status,
      custoUsd: resultado.custoUsd,
      erro: resultado.erro?.slice(0, LIMITE_DO_ERRO) ?? null,
      concluidoEm: agora.toISOString(),
    },
    eq(loteAnalise.id, id),
  )
}

/** Os lotes mais novos (painel, I3), com `itens` (a tela mostra só a contagem). */
export async function lotesRecentes(d1: D1Database, limite = 20) {
  return global(d1)
    .selecionarCampos(
      {
        id: loteAnalise.id,
        etapa: loteAnalise.etapa,
        status: loteAnalise.status,
        criadoEm: loteAnalise.criadoEm,
        enviadoEm: loteAnalise.enviadoEm,
        concluidoEm: loteAnalise.concluidoEm,
        custoUsd: loteAnalise.custoUsd,
        erro: loteAnalise.erro,
        itens: loteAnalise.itens,
      },
      loteAnalise,
    )
    .orderBy(desc(loteAnalise.criadoEm), desc(loteAnalise.id))
    .limit(limite)
}

/**
 * Põe análises do catálogo num lote que ainda está `montando` (sem repetir id em `itens`) e as marca
 * `em_lote`. Atômico: se o lote já foi enviado, nada muda e devolve `false` (abra outro com
 * `loteMontando`).
 */
export async function adicionarAoLote(
  d1: D1Database,
  loteId: string,
  analiseIds: string[],
): Promise<boolean> {
  const ids = [...new Set(analiseIds)]
  if (ids.length === 0) return true
  // `IN (...)` com os ids: o D1 aceita no máximo 100 variáveis por instrução.
  if (ids.length > IDS_POR_INSTRUCAO) {
    throw new Error(`adicionarAoLote aceita até ${IDS_POR_INSTRUCAO} análises por chamada`)
  }
  const escopo = global(d1)
  const montando = and(eq(loteAnalise.id, loteId), eq(loteAnalise.status, 'montando'))!
  const [lote] = await escopo.lote([
    escopo
      .atualizar(
        loteAnalise,
        {
          itens:
            sql`(select json_group_array(value) from (select value from json_each(${loteAnalise.itens}) union select value from json_each(${JSON.stringify(ids)})))` as never,
        },
        montando,
      )
      .returning({ id: loteAnalise.id }),
    escopo.atualizar(
      analise,
      { loteId, status: 'em_lote' },
      and(
        inArray(analise.id, ids),
        sql`exists (select 1 from lote_analise where lote_analise.id = ${loteId} and lote_analise.status = 'montando')`,
      )!,
    ),
  ])
  return (lote as unknown[]).length > 0
}

/** Contagens para o painel (I3, "fila e lotes"): só o catálogo. */
export interface ResumoDaFila {
  analises: Record<string, number>
  lotes: { status: string; etapa: string; total: number }[]
  revisoesAbertas: number
}

export async function resumoDaFila(d1: D1Database): Promise<ResumoDaFila> {
  const banco = abrirBanco(d1)
  const [porStatus, lotes, [revisoes]] = await banco.batch([
    banco
      .select({ status: analise.status, total: count() })
      .from(analise)
      .where(isNull(analise.usuarioId))
      .groupBy(analise.status),
    banco
      .select({ status: loteAnalise.status, etapa: loteAnalise.etapa, total: count() })
      .from(loteAnalise)
      .groupBy(loteAnalise.status, loteAnalise.etapa),
    banco
      .select({ total: count() })
      .from(campoRevisao)
      .innerJoin(analise, and(eq(analise.id, campoRevisao.analiseId), isNull(analise.usuarioId)))
      .where(isNull(campoRevisao.revisadoEm)),
  ])
  return {
    analises: Object.fromEntries(porStatus.map((linha) => [linha.status, linha.total])),
    lotes,
    revisoesAbertas: revisoes?.total ?? 0,
  }
}

// Custo de IA --------------------------------------------------------------------------------------

export interface CustoDeChamada {
  provedor: ProvedorDeIa
  modelo: string
  operacao: OperacaoDeIa
  analiseId?: string | null
  imovelId?: string | null
  /** Batch API. */
  lote?: boolean
  tokensEntrada?: number
  tokensSaida?: number
  tokensEmCache?: number
  /** `custoEmDolares` de `shared/custo` (Anthropic) ou `usage.cost` (OpenRouter). */
  custoUsd: number
  /** Padrão: agora. */
  em?: string
}

/**
 * Linhas de `custo_ia` por `insert`: o D1 aceita até 100 variáveis por consulta e cada linha usa
 * até 12 (pedido #60).
 */
export const LINHAS_DE_CUSTO_POR_INSERT = 8

/**
 * Registra o custo de uma ou mais chamadas (analise.md §8). Muitas linhas vão em blocos de
 * `LINHAS_DE_CUSTO_POR_INSERT`, num lote atômico do D1.
 */
export async function registrarCustoIa(
  d1: D1Database,
  chamadas: CustoDeChamada | CustoDeChamada[],
): Promise<void> {
  const lista = Array.isArray(chamadas) ? chamadas : [chamadas]
  if (lista.length === 0) return
  const escopo = global(d1)
  const linhas = lista.map((chamada) => ({
    id: novoId('cia'),
    ...chamada,
    lote: chamada.lote ?? false,
  }))
  const blocos = []
  for (let i = 0; i < linhas.length; i += LINHAS_DE_CUSTO_POR_INSERT) {
    blocos.push(escopo.inserir(custoIa, linhas.slice(i, i + LINHAS_DE_CUSTO_POR_INSERT)))
  }
  if (blocos.length === 1) await blocos[0]
  else await escopo.lote(blocos as unknown as Parameters<typeof escopo.lote>[0])
}

/** Início e fim (UTC, ISO) de um dia `AAAA-MM-DD` de São Paulo. */
export function limitesDoDiaEmSaoPaulo(dia: string): { inicio: string; fim: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error('dia no formato AAAA-MM-DD')
  const inicio = Date.parse(`${dia}T00:00:00.000Z`) - DESLOCAMENTO_DE_SAO_PAULO_MS
  return { inicio: new Date(inicio).toISOString(), fim: new Date(inicio + DIA_MS).toISOString() }
}

/** Custo de IA (US$) de um dia de São Paulo: o alerta `custo_ia_alerta_usd_dia` compara com isto. */
export async function custoIaDoDia(d1: D1Database, dia: string): Promise<number> {
  const { inicio, fim } = limitesDoDiaEmSaoPaulo(dia)
  const [linha] = await global(d1).selecionarCampos(
    { total: sum(custoIa.custoUsd) },
    custoIa,
    and(gte(custoIa.em, inicio), lt(custoIa.em, fim)),
  )
  return Number(linha?.total ?? 0)
}

/** Custo de IA (US$) acumulado de um imóvel. */
export async function custoIaDoImovel(d1: D1Database, imovelId: string): Promise<number> {
  const [linha] = await global(d1).selecionarCampos(
    { total: sum(custoIa.custoUsd) },
    custoIa,
    eq(custoIa.imovelId, imovelId),
  )
  return Number(linha?.total ?? 0)
}
