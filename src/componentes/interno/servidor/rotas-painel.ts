// Tratadores das rotas `/api/interno/*` da fatia 5 (frente I3, contratos.md §7): premissas, regras de
// modalidade, glossário, convites, lista de espera, flags, custos, métricas e reprocessar. Os
// `route.ts` embrulham com `comPapel('especialista', …)` (401 sem login, 404 para quem não é da
// equipe, 403 para mutação de outra origem) e, nas rotas só do fundador, com `soFundador` (403 para
// o especialista). Os testes chamam daqui, com sessões sintéticas.
import { CHAVE_GLOSSARIO } from '@shared/contratos/conteudo'
import { DIA_MS } from '@shared/contratos/tempo'
import { modalidadeSchema } from '@shared/contratos/dominio'
import {
  ehChaveFlag,
  paginaDoPainelSchema,
  pedidoDeConvitesSchema,
  pedidoDeFlagSchema,
  pedidoDePremissaSchema,
  pedidoDeRegraModalidadeSchema,
  pedidoDeReprocessarSchema,
  pedidoDeTermoSchema,
  periodoDoPainelSchema,
  SITUACOES_NA_LISTA,
  type PeriodoDoPainel,
} from '@shared/contratos/painel'
import {
  custosDeIa,
  listaDeEspera,
  listarConvites,
  listarGlossario,
  listarPremissas,
  listarRegrasModalidade,
  metricasDoPainel,
  resumoDosConvites,
} from '@shared/db/painel'
import { listarFlags } from '@shared/flags'
import { emailSchema } from '@shared/notificacoes/lista-espera'
import { z } from 'zod'
import { hojeEmSaoPaulo } from './fila'
import { ErroDoPainel, json, lerCorpo, responder, validar, type SessaoDoPainel } from './http'
import {
  alterarFlag,
  alterarPremissa,
  alterarRegraModalidade,
  convidarEmails,
  removerTermo,
  reprocessarAnalises,
  salvarTermo,
} from './painel'

type Tratador<C = unknown> = (
  requisicao: Request,
  sessao: SessaoDoPainel,
  contexto: C,
) => Promise<Response>

export type ContextoComChave = { params: Promise<{ chave: string }> }
export type ContextoComModalidade = { params: Promise<{ modalidade: string }> }

/** Período padrão de custos e métricas: os últimos 30 dias de São Paulo, hoje incluído. */
export const DIAS_DO_PERIODO_PADRAO = 30
/** Período máximo (o SQL agrega linha a linha; um ano cobre o painel). */
export const DIAS_MAXIMOS_DO_PERIODO = 366

function parametros(requisicao: Request): Record<string, string> {
  return Object.fromEntries(new URL(requisicao.url).searchParams)
}

async function parametroDoCaminho<K extends string>(
  contexto: { params: Promise<Record<K, string>> },
  nome: K,
): Promise<string> {
  const valor = (await contexto.params)[nome]
  return typeof valor === 'string' ? valor : ''
}

/** `?de=&ate=` (dias de São Paulo); sem os dois, os últimos 30 dias. */
export function periodoDosParametros(
  bruto: Record<string, string>,
  agora: Date = new Date(),
): PeriodoDoPainel {
  if (!bruto.de && !bruto.ate) {
    const ate = hojeEmSaoPaulo(agora)
    const de = new Date(Date.parse(`${ate}T00:00:00Z`) - (DIAS_DO_PERIODO_PADRAO - 1) * DIA_MS)
    return { de: de.toISOString().slice(0, 10), ate }
  }
  const periodo = validar(periodoDoPainelSchema, { de: bruto.de, ate: bruto.ate })
  const dias = (Date.parse(periodo.ate) - Date.parse(periodo.de)) / DIA_MS + 1
  if (dias > DIAS_MAXIMOS_DO_PERIODO) {
    throw new ErroDoPainel(400, `Escolha um período de até ${DIAS_MAXIMOS_DO_PERIODO} dias.`, {
      de: 'periodo_longo',
    })
  }
  return periodo
}

// Premissas -------------------------------------------------------------------------------------

/** GET /api/interno/premissas */
export const listarPremissasRota: Tratador = (_requisicao, sessao) =>
  responder(async () => json(await listarPremissas(sessao.ambiente.DB)))

/** PUT /api/interno/premissas/:chave → premissa gravada + recálculo de todos os perfis. */
export const alterarPremissaRota: Tratador<ContextoComChave> = (requisicao, sessao, contexto) =>
  responder(async () => {
    const chave = await parametroDoCaminho(contexto, 'chave')
    const pedido = await lerCorpo(requisicao, pedidoDePremissaSchema)
    return json(await alterarPremissa(sessao, chave, pedido))
  })

// Regras de modalidade --------------------------------------------------------------------------

/** GET /api/interno/regras-modalidade */
export const listarRegrasRota: Tratador = (_requisicao, sessao) =>
  responder(async () => json(await listarRegrasModalidade(sessao.ambiente.DB)))

/** PUT /api/interno/regras-modalidade/:modalidade (revisor = quem pediu). */
export const alterarRegraRota: Tratador<ContextoComModalidade> = (requisicao, sessao, contexto) =>
  responder(async () => {
    const modalidade = modalidadeSchema.safeParse(await parametroDoCaminho(contexto, 'modalidade'))
    if (!modalidade.success) throw new ErroDoPainel(404, 'Não encontramos essa modalidade.')
    const pedido = await lerCorpo(requisicao, pedidoDeRegraModalidadeSchema)
    return json(await alterarRegraModalidade(sessao, modalidade.data, pedido))
  })

// Glossário -------------------------------------------------------------------------------------

/** GET /api/interno/glossario (todos, com rascunhos) */
export const listarGlossarioRota: Tratador = (_requisicao, sessao) =>
  responder(async () => json(await listarGlossario(sessao.ambiente.DB)))

/** POST /api/interno/glossario: cria ou troca o termo. */
export const salvarTermoRota: Tratador = (requisicao, sessao) =>
  responder(async () =>
    json(await salvarTermo(sessao, await lerCorpo(requisicao, pedidoDeTermoSchema))),
  )

/** DELETE /api/interno/glossario/:chave → `{ apagado }` (idempotente). */
export const apagarTermoRota: Tratador<ContextoComChave> = (_requisicao, sessao, contexto) =>
  responder(async () => {
    const chave = await parametroDoCaminho(contexto, 'chave')
    if (!CHAVE_GLOSSARIO.test(chave) || chave.length > 80) {
      throw new ErroDoPainel(404, 'Não encontramos esse termo.')
    }
    return json({ apagado: await removerTermo(sessao, chave) })
  })

// Convites e lista de espera ---------------------------------------------------------------------

/** GET /api/interno/convites?depoisDe=&limite= → `{ convites, resumo, proximo }` */
export const listarConvitesRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const pagina = validar(paginaDoPainelSchema, parametros(requisicao))
    const [convites, resumo] = await Promise.all([
      listarConvites(sessao.ambiente.DB, pagina),
      resumoDosConvites(sessao.ambiente.DB),
    ])
    const proximo = convites.length === pagina.limite ? (convites.at(-1)?.id ?? null) : null
    return json({ convites, resumo, proximo })
  })

/** E-mails do pedido de convite, validados e normalizados (minúsculas) um a um. */
const emailsDoConviteSchema = pedidoDeConvitesSchema.transform((pedido, ctx) => {
  const emails: string[] = []
  pedido.emails.forEach((bruto, i) => {
    const email = emailSchema.safeParse(bruto)
    if (email.success) emails.push(email.data)
    else ctx.addIssue({ code: 'custom', path: ['emails', i], message: `E-mail inválido: ${bruto}` })
  })
  return emails
})

/** POST /api/interno/convites `{ emails }` → `{ resultados }` (mais de um e-mail: só fundador). */
export const convidarRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const emails = await lerCorpo(requisicao, emailsDoConviteSchema)
    return json({ resultados: await convidarEmails(sessao, emails) })
  })

const filtroDaListaSchema = paginaDoPainelSchema.extend({
  situacao: z.enum(SITUACOES_NA_LISTA, { error: 'Situação inválida.' }).optional(),
})

/** GET /api/interno/lista-espera?situacao=&depoisDe=&limite= → `InscricaoNaLista[]` */
export const listaDeEsperaRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const filtro = validar(filtroDaListaSchema, parametros(requisicao))
    return json(await listaDeEspera(sessao.ambiente.DB, filtro))
  })

// Flags (só fundador) ---------------------------------------------------------------------------

/** GET /api/interno/flags */
export const listarFlagsRota: Tratador = (_requisicao, sessao) =>
  responder(async () => json(await listarFlags(sessao.ambiente.DB)))

/** PUT /api/interno/flags/:chave */
export const alterarFlagRota: Tratador<ContextoComChave> = (requisicao, sessao, contexto) =>
  responder(async () => {
    const chave = await parametroDoCaminho(contexto, 'chave')
    if (!ehChaveFlag(chave)) throw new ErroDoPainel(404, 'Não encontramos essa flag.')
    const pedido = await lerCorpo(requisicao, pedidoDeFlagSchema)
    return json(await alterarFlag(sessao, chave, pedido))
  })

// Custos e métricas -----------------------------------------------------------------------------

/** GET /api/interno/custos?de=&ate= → `CustosDeIa` */
export const custosRota: Tratador = (requisicao, sessao) =>
  responder(async () =>
    json(await custosDeIa(sessao.ambiente.DB, periodoDosParametros(parametros(requisicao)))),
  )

/** GET /api/interno/metricas?de=&ate= → `MetricasDoPainel` */
export const metricasRota: Tratador = (requisicao, sessao) =>
  responder(async () =>
    json(await metricasDoPainel(sessao.ambiente.DB, periodoDosParametros(parametros(requisicao)))),
  )

// Reprocessar (só fundador) ---------------------------------------------------------------------

const cursorSchema = z.object({ depoisDe: z.string().trim().min(1).max(64).optional() })

/** POST /api/interno/reprocessar?depoisDe= `PedidoDeReprocessar` → `ResultadoDoReprocessar` */
export const reprocessarRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const { depoisDe } = validar(cursorSchema, parametros(requisicao))
    const pedido = await lerCorpo(requisicao, pedidoDeReprocessarSchema)
    return json(await reprocessarAnalises(sessao, pedido, { depoisDe }))
  })
