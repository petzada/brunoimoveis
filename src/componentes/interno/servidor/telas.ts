// Leituras das telas do painel interno (frente I3, mockups fatia2-painel-revisao e fatia5). As páginas
// são componentes de servidor: leem por aqui e mandam as mudanças pelas rotas `/api/interno/*` (que
// conferem papel e origem). Nada aqui confere papel: o layout de `/interno` já exigiu especialista.
import 'server-only'
import type { D1Database } from '@cloudflare/workers-types'
import { and, eq, gte, inArray, isNull } from 'drizzle-orm'
import type { AmbienteComum } from '@shared/contratos/ambiente'
import { DIA_MS } from '@shared/contratos/tempo'
import { custoIaDoDia, limitesDoDiaEmSaoPaulo, resumoDaFila } from '@shared/db/analises'
import { entreUsuarios, global } from '@shared/db/dono'
import { metricasDoPainel } from '@shared/db/painel'
import { estadoDeSaude } from '@shared/db/saude'
import { listarFlags } from '@shared/flags'
import {
  analise,
  compatibilidade,
  imovel,
  perfilFinanceiro,
  premissa,
  usuario,
} from '@shared/db/schema'
import { hojeEmSaoPaulo } from './fila'

/** Ids por `IN (...)` (o D1 aceita no máximo 100 variáveis por instrução). */
const IDS_POR_INSTRUCAO = 90

/** Nome de quem mudou (premissa, regra, flag, revisão): o painel mostra "Bruno · 10/12". */
export async function nomesDosUsuarios(
  d1: D1Database,
  ids: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((id): id is string => Boolean(id)))]
  const nomes = new Map<string, string>()
  const escopo = entreUsuarios(d1, 'painel: mostrar o nome de quem mudou uma configuração')
  for (let i = 0; i < unicos.length; i += IDS_POR_INSTRUCAO) {
    const linhas = await escopo.selecionarCampos(
      { id: usuario.id, nome: usuario.nome },
      usuario,
      inArray(usuario.id, unicos.slice(i, i + IDS_POR_INSTRUCAO)),
    )
    for (const linha of linhas) nomes.set(linha.id, linha.nome)
  }
  return nomes
}

/** Quantos perfis o recálculo de uma premissa atinge ("Recalcula N perfis"). */
export async function totalDePerfis(d1: D1Database): Promise<number> {
  return entreUsuarios(d1, 'painel: contar os perfis que uma premissa recalcula').contar(
    perfilFinanceiro,
  )
}

/** Quantos perfis veem o imóvel (a correção de um campo recalcula esses: "recalcula 14 perfis"). */
export async function perfisQueVeemOImovel(d1: D1Database, imovelId: string): Promise<number> {
  return entreUsuarios(d1, 'painel: contar os perfis que uma correção de campo recalcula').contar(
    compatibilidade,
    eq(compatibilidade.imovelId, imovelId),
  )
}

/** Valor numérico de uma premissa (ex.: o alerta de custo de IA do dia). */
export async function numeroDaPremissa(d1: D1Database, chave: string): Promise<number | null> {
  const linha = await global(d1).primeiro(premissa, eq(premissa.chave, chave))
  const n = linha ? Number(linha.valor) : NaN
  return Number.isFinite(n) ? n : null
}

/** Contador do item "Revisões" na barra lateral. */
export async function revisoesEsperando(d1: D1Database): Promise<number> {
  return (await resumoDaFila(d1)).revisoesAbertas
}

export type EstadoDoColetor = 'coletando' | 'bloqueado' | 'erro' | 'desligado' | 'sem_coleta'

/**
 * Estado de um coletor pela flag `coletor_<fonte>` (D44) e pela última coleta (403/captcha =
 * bloqueado: a regra é parar, D37). `ativa` na tabela `fonte` só diz se a última resposta foi normal.
 */
export function estadoDoColetor(fonte: {
  ligada: boolean
  ultimaColetaEm: string | null
  ultimaColetaErro: string | null
}): EstadoDoColetor {
  if (fonte.ultimaColetaErro) {
    return /\b(403|302|captcha|perfdrive|bloque)/i.test(fonte.ultimaColetaErro)
      ? 'bloqueado'
      : 'erro'
  }
  if (!fonte.ligada) return 'desligado'
  if (!fonte.ultimaColetaEm) return 'sem_coleta'
  return 'coletando'
}

export interface SaudeDoPainel {
  agora: string
  estado: Awaited<ReturnType<typeof estadoDeSaude>>
  imoveisAtivos: number
  analisadasHoje: number
  revisoesAbertas: number
  analisesPorStatus: Record<string, number>
  custoHojeUsd: number
  alertaUsd: number | null
  /** Flag `coletor_<fonte>` de cada fonte. */
  coletorLigado: Record<string, boolean>
  /** Campos não verificados nos últimos 7 dias (`qualidadeIa` das métricas). */
  naoVerificados: { valor: number | null; meta: number | null }
}

export async function carregarSaude(
  ambiente: AmbienteComum,
  agora: Date = new Date(),
): Promise<SaudeDoPainel> {
  const d1 = ambiente.DB
  const hoje = hojeEmSaoPaulo(agora)
  const seteDiasAntes = new Date(Date.parse(`${hoje}T00:00:00Z`) - 6 * DIA_MS)
    .toISOString()
    .slice(0, 10)
  const banco = global(d1)
  const [estado, imoveisAtivos, analisadasHoje, resumo, custoHojeUsd, alertaUsd, metricas, flags] =
    await Promise.all([
      estadoDeSaude(ambiente),
      banco.contar(imovel, eq(imovel.status, 'ativo')),
      banco.contar(
        analise,
        and(
          isNull(analise.usuarioId),
          eq(analise.status, 'concluida'),
          gte(analise.concluidaEm, limitesDoDiaEmSaoPaulo(hoje).inicio),
        ),
      ),
      resumoDaFila(d1),
      custoIaDoDia(d1, hoje),
      numeroDaPremissa(d1, 'custo_ia_alerta_usd_dia'),
      metricasDoPainel(d1, { de: seteDiasAntes, ate: hoje }),
      listarFlags(d1),
    ])
  return {
    agora: agora.toISOString(),
    estado,
    imoveisAtivos,
    analisadasHoje,
    revisoesAbertas: resumo.revisoesAbertas,
    analisesPorStatus: resumo.analises,
    custoHojeUsd,
    alertaUsd,
    naoVerificados: { valor: metricas.qualidadeIa.valor, meta: metricas.qualidadeIa.meta },
    coletorLigado: Object.fromEntries(
      flags
        .filter((flag) => flag.chave.startsWith('coletor_'))
        .map((flag) => [flag.chave.slice('coletor_'.length), flag.ligada]),
    ),
  }
}
