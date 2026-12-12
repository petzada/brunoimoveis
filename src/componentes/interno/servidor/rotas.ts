// Tratadores das rotas de API do painel interno (frente I3, contratos.md §7: `/api/interno/*`). Os
// `route.ts` só embrulham estes com `comPapel('especialista', …)`: especialista e fundador passam,
// os demais recebem 404; mutação de outra origem recebe 403 (src/lib/sessao.ts). Os testes chamam
// daqui, com a sessão de um especialista sintético.
import { z } from 'zod'
import { carregarCustoDoDia, carregarFila, hojeEmSaoPaulo } from './fila'
import { json, lerCorpo, responder, validar, type ContextoComId, type SessaoDoPainel } from './http'
import {
  corrigirRevisao,
  LIMITE_MAXIMO,
  LIMITE_PADRAO,
  listarRevisoes,
  verRevisao,
} from './revisoes'

type Tratador<C = unknown> = (
  requisicao: Request,
  sessao: SessaoDoPainel,
  contexto: C,
) => Promise<Response>

const paginaSchema = z.object({
  limite: z.coerce
    .number({ error: 'O limite precisa ser um número.' })
    .int('O limite precisa ser um número inteiro.')
    .min(1, 'O limite vai de 1 a 200.')
    .max(LIMITE_MAXIMO, 'O limite vai de 1 a 200.')
    .default(LIMITE_PADRAO),
  depoisDe: z.string().trim().min(1).max(64, 'Cursor inválido.').optional(),
})

const idSchema = z.string().trim().min(1).max(64)

/** O corpo da correção: `valor` é obrigatório (pode ser `null` = o documento não informa). */
const correcaoSchema = z
  .object({ valor: z.unknown() })
  .refine((corpo) => corpo.valor !== undefined, {
    message: 'Escolha o valor certo (ou "não informado").',
    path: ['valor'],
  })

const diaSchema = z.object({
  dia: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Dia no formato AAAA-MM-DD.')
    .refine((dia) => !Number.isNaN(Date.parse(`${dia}T00:00:00Z`)), 'Dia inválido.')
    .optional(),
})

function parametros(requisicao: Request): Record<string, string> {
  return Object.fromEntries(new URL(requisicao.url).searchParams)
}

async function idDe(contexto: ContextoComId): Promise<string> {
  const { id } = await contexto.params
  return validar(idSchema, id)
}

/** GET /api/interno/revisoes?limite=&depoisDe= */
export const listarRevisoesRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const pagina = validar(paginaSchema, parametros(requisicao))
    return json(await listarRevisoes(sessao.ambiente.DB, pagina))
  })

/** GET /api/interno/revisoes/:id */
export const verRevisaoRota: Tratador<ContextoComId> = (_requisicao, sessao, contexto) =>
  responder(async () => json(await verRevisao(sessao.ambiente.DB, await idDe(contexto))))

/** POST /api/interno/revisoes/:id/correcao `{ valor }` */
export const corrigirRevisaoRota: Tratador<ContextoComId> = (requisicao, sessao, contexto) =>
  responder(async () => {
    const id = await idDe(contexto)
    const { valor } = await lerCorpo(requisicao, correcaoSchema)
    return json(await corrigirRevisao(sessao, id, valor))
  })

/** GET /api/interno/fila */
export const filaRota: Tratador = (_requisicao, sessao) =>
  responder(async () => json(await carregarFila(sessao.ambiente.DB)))

/** GET /api/interno/custo-ia?dia=AAAA-MM-DD (padrão: hoje em São Paulo) */
export const custoIaRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const { dia } = validar(diaSchema, parametros(requisicao))
    return json(await carregarCustoDoDia(sessao.ambiente.DB, dia ?? hojeEmSaoPaulo()))
  })
