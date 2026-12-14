// Fila do especialista: campos `nao_verificado` que a análise mandou revisar (analise.md §4–5, D39)
// e a correção pelo painel (I3; roteiro do M0, item 12: "o Bruno corrige um campo → a ficha
// atualiza"). Preparo serial da fatia 2.
//
// Só análises do CATÁLOGO entram na fila: o especialista nunca vê o upload (F8) de um usuário. A
// análise de upload que não verifica um campo o deixa `nao_verificado`, sem revisão.
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm'
import {
  CHAVES_CAMPO,
  VALORES_ANALISE_SCHEMA,
  type ChaveCampo,
  type MotivoRevisao,
} from '../contratos/analise'
import type { CampoExtraido } from '../contratos/dominio'
import { novoId } from '../contratos/ids'
import { abrirBanco } from './banco'
import { global, type Linha } from './dono'
import { analise, campoRevisao, imovel } from './schema'

export type LinhaRevisao = Linha<typeof campoRevisao>

export interface PedidoDeRevisao {
  campo: ChaveCampo
  motivo: MotivoRevisao
  /** O que a IA propôs (o `valor` do campo), para o especialista conferir. */
  valorSugerido: unknown
}

/**
 * Abre revisões para campos de uma análise do catálogo. Idempotente: um campo que já tem revisão
 * aberta naquela análise não ganha outra (a fila `analise` repete mensagens). Lança se a análise não
 * for do catálogo. Devolve quantas foram abertas agora.
 */
export async function abrirRevisoes(
  d1: D1Database,
  analiseId: string,
  pedidos: PedidoDeRevisao[],
): Promise<number> {
  if (pedidos.length === 0) return 0
  const escopo = global(d1)
  if (!(await escopo.primeiro(analise, eq(analise.id, analiseId)))) {
    throw new Error('revisão só para análise do catálogo')
  }
  // Até 6 variáveis por linha e no máximo 100 por consulta no D1: em blocos (são até 33 campos).
  const linhas = pedidos.map((pedido) => ({
    id: novoId('rev'),
    analiseId,
    campo: pedido.campo,
    motivo: pedido.motivo,
    valorSugerido: pedido.valorSugerido ?? null,
  }))
  let abertas = 0
  for (let i = 0; i < linhas.length; i += REVISOES_POR_INSERT) {
    const inseridas = await escopo
      .inserir(campoRevisao, linhas.slice(i, i + REVISOES_POR_INSERT))
      .onConflictDoNothing()
      .returning()
    abertas += inseridas.length
  }
  return abertas
}

/** Linhas de `campo_revisao` por `insert` (limite de 100 variáveis do D1). */
const REVISOES_POR_INSERT = 12

export interface RevisaoDetalhada {
  revisao: LinhaRevisao
  analise: Pick<
    Linha<typeof analise>,
    'id' | 'imovelId' | 'documentoIds' | 'versaoPrompt' | 'modelos' | 'status'
  >
  campoAtual: CampoExtraido<unknown> | null
  imovel: Linha<typeof imovel> | null
}

/**
 * Uma revisão (aberta ou fechada) de análise do CATÁLOGO, com o campo atual e o imóvel (painel, I3).
 * `null` se não existe ou é de upload (F8): o especialista nunca vê o upload (pedido #53).
 */
export async function revisaoPorId(d1: D1Database, id: string): Promise<RevisaoDetalhada | null> {
  const escopo = global(d1)
  const revisao = await escopo.primeiro(campoRevisao, eq(campoRevisao.id, id))
  if (!revisao) return null
  // `global` só enxerga análise sem dono: a de upload volta `null`.
  const daAnalise = await escopo.primeiro(analise, eq(analise.id, revisao.analiseId))
  if (!daAnalise) return null
  const doImovel = daAnalise.imovelId
    ? await escopo.primeiro(imovel, eq(imovel.id, daAnalise.imovelId))
    : null
  const campos = daAnalise.campos as Record<string, CampoExtraido<unknown>> | null
  return {
    revisao,
    analise: {
      id: daAnalise.id,
      imovelId: daAnalise.imovelId,
      documentoIds: daAnalise.documentoIds,
      versaoPrompt: daAnalise.versaoPrompt,
      modelos: daAnalise.modelos,
      status: daAnalise.status,
    },
    campoAtual: campos?.[revisao.campo] ?? null,
    imovel: doImovel,
  }
}

/** Quantas revisões do catálogo já foram fechadas (contador "Revisados" do painel). */
export async function totalDeRevisoesFechadas(d1: D1Database): Promise<number> {
  return global(d1).contar(
    campoRevisao,
    and(
      isNotNull(campoRevisao.revisadoEm),
      sql`exists (select 1 from analise where analise.id = ${campoRevisao.analiseId} and analise.usuario_id is null)`,
    ),
  )
}

export interface RevisaoAberta {
  revisao: LinhaRevisao
  /** O campo como está hoje na análise (valor, status, citações). */
  campoAtual: CampoExtraido<unknown> | null
  imovel: {
    id: string
    uf: string
    cidade: string
    bairro: string | null
    endereco: string | null
    linkOficial: string
  } | null
}

/**
 * Revisões abertas, das mais antigas para as mais novas (o id é ULID: ordem de criação). Paginação
 * por cursor: passe o `revisao.id` da última recebida em `depoisDe`.
 */
export async function revisoesAbertas(
  d1: D1Database,
  pagina: { limite?: number; depoisDe?: string } = {},
): Promise<RevisaoAberta[]> {
  const limite = Math.min(Math.max(pagina.limite ?? 50, 1), 200)
  const linhas = await abrirBanco(d1)
    .select({
      revisao: campoRevisao,
      campos: analise.campos,
      imovel: {
        id: imovel.id,
        uf: imovel.uf,
        cidade: imovel.cidade,
        bairro: imovel.bairro,
        endereco: imovel.endereco,
        linkOficial: imovel.linkOficial,
      },
    })
    .from(campoRevisao)
    .innerJoin(analise, and(eq(analise.id, campoRevisao.analiseId), isNull(analise.usuarioId)))
    .leftJoin(imovel, eq(imovel.id, analise.imovelId))
    .where(
      and(
        isNull(campoRevisao.revisadoEm),
        pagina.depoisDe ? gt(campoRevisao.id, pagina.depoisDe) : undefined,
      ),
    )
    .orderBy(asc(campoRevisao.id))
    .limit(limite)
  return linhas.map((linha) => ({
    revisao: linha.revisao,
    campoAtual:
      (linha.campos as Record<string, CampoExtraido<unknown>> | null)?.[linha.revisao.campo] ??
      null,
    imovel: linha.imovel?.id ? linha.imovel : null,
  }))
}

export type ResultadoDaCorrecao =
  | { ok: true; analiseId: string; imovelId: string | null }
  | { ok: false; motivo: 'nao_encontrada' | 'ja_revisada' | 'valor_invalido' | 'substituida' }

/**
 * O especialista fecha a revisão com o valor certo (pode ser o sugerido, ou `null` = o documento não
 * informa). No mesmo lote atômico: grava a revisão e troca o campo na análise para
 * `{ valor, status: 'corrigido', origem: 'especialista' }`, mantendo as citações. Duas correções ao
 * mesmo tempo: só a primeira vale.
 *
 * Depois de `ok`, quem chama enfileira `compatibilidade` com o `imovelId` (o custo pode mudar).
 */
export async function corrigirCampo(
  d1: D1Database,
  correcao: { revisaoId: string; valor: unknown; revisadoPor: string; agora?: Date },
): Promise<ResultadoDaCorrecao> {
  const escopo = global(d1)
  const revisao = await escopo.primeiro(campoRevisao, eq(campoRevisao.id, correcao.revisaoId))
  if (!revisao) return { ok: false, motivo: 'nao_encontrada' }
  const daAnalise = await escopo.primeiro(analise, eq(analise.id, revisao.analiseId))
  if (!daAnalise?.campos) return { ok: false, motivo: 'nao_encontrada' }
  if (revisao.revisadoEm) return { ok: false, motivo: 'ja_revisada' }
  // Pedido #69 (b): se a ficha do imóvel já aponta para outra análise (`imovel.analise_id`), corrigir
  // a antiga não muda nada. A revisão fecha sem valor e sem autor (`revisado_por` nulo = sistema).
  if (daAnalise.imovelId) {
    const doImovel = await escopo.primeiro(imovel, eq(imovel.id, daAnalise.imovelId))
    const maisNova = doImovel?.analiseId != null && doImovel.analiseId !== daAnalise.id
    if (maisNova) {
      await escopo.atualizar(
        campoRevisao,
        { revisadoEm: (correcao.agora ?? new Date()).toISOString() },
        and(eq(campoRevisao.id, revisao.id), isNull(campoRevisao.revisadoEm))!,
      )
      return { ok: false, motivo: 'substituida' }
    }
  }
  if (!(CHAVES_CAMPO as string[]).includes(revisao.campo)) {
    return { ok: false, motivo: 'valor_invalido' }
  }
  const campo = revisao.campo as ChaveCampo
  const valor = VALORES_ANALISE_SCHEMA[campo].nullable().safeParse(correcao.valor)
  if (!valor.success) return { ok: false, motivo: 'valor_invalido' }

  const revisadoEm = (correcao.agora ?? new Date()).toISOString()
  const caminho = `$.${campo}`
  const [fechadas] = await escopo.lote([
    escopo
      .atualizar(
        campoRevisao,
        { valorCorrigido: valor.data ?? null, revisadoPor: correcao.revisadoPor, revisadoEm },
        and(eq(campoRevisao.id, revisao.id), isNull(campoRevisao.revisadoEm))!,
      )
      .returning({ id: campoRevisao.id }),
    escopo.atualizar(
      analise,
      {
        campos:
          sql`json_set(${analise.campos}, ${`${caminho}.valor`}, json(${JSON.stringify(valor.data ?? null)}), ${`${caminho}.status`}, 'corrigido', ${`${caminho}.origem`}, 'especialista')` as never,
      },
      and(
        eq(analise.id, revisao.analiseId),
        sql`exists (select 1 from campo_revisao where campo_revisao.id = ${revisao.id} and campo_revisao.revisado_em = ${revisadoEm} and campo_revisao.revisado_por = ${correcao.revisadoPor})`,
      )!,
    ),
  ])
  if ((fechadas as unknown[]).length === 0) return { ok: false, motivo: 'ja_revisada' }
  return { ok: true, analiseId: revisao.analiseId, imovelId: daAnalise.imovelId }
}
