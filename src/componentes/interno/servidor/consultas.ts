// Consultas do painel que ainda não existem em `shared/db` (serial). STUB LOCAL: pedido serial #54 em
// docs/pedidos-seriais.md propõe movê-las para `shared/db/revisoes.ts` e `shared/db/analises.ts`.
// Tudo passa pela camada com dono (`global`): só o catálogo (`analise.usuario_id` nulo) aparece; o
// upload (F8) de um usuário nunca chega ao painel (pedido #53).
import type { D1Database } from '@cloudflare/workers-types'
import { and, desc, eq, gte, isNotNull, sql } from 'drizzle-orm'
import type { CampoExtraido } from '@shared/contratos/dominio'
import { DIA_MS } from '@shared/contratos/tempo'
import { global, type Linha } from '@shared/db/dono'
import { analise, campoRevisao, imovel, loteAnalise } from '@shared/db/schema'

export interface RevisaoDetalhada {
  revisao: Linha<typeof campoRevisao>
  analise: Pick<
    Linha<typeof analise>,
    'id' | 'imovelId' | 'documentoIds' | 'versaoPrompt' | 'modelos' | 'status'
  >
  campoAtual: CampoExtraido<unknown> | null
  imovel: Linha<typeof imovel> | null
}

/** Uma revisão (aberta ou fechada) de análise do catálogo; `null` se não existe ou é de upload. */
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

export type LinhaLote = Linha<typeof loteAnalise>

/** Os lotes mais novos (a tabela de lotes do painel). Sem `itens` (pode ter 500 ids). */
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

/** Análises do catálogo que falharam nos últimos `dias` (a lista "Análises que falharam"). */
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
