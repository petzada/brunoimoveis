// Conta do usuário (contratos.md §7 `/api/conta`; interface.md `/conta`; operacao.md §4 LGPD). Os
// tratadores recebem a sessão já conferida (`comUsuario`, que também barra pedido de outra origem)
// e falam só com a camada de dados com dono (`shared/db/notificacoes.ts`) e com `shared/conta`.
//
// Apagar a conta só MARCA a exclusão para daqui a 24 h e derruba as sessões (`apagarConta`); a
// manutenção diária da frente H apaga de fato. Entrar de novo antes disso cancela o pedido
// (pedido #17). O pedido precisa da confirmação digitada (`{ confirmacao: 'APAGAR' }`, como no
// mockup da fatia 5): um DELETE solto, sem corpo, não apaga ninguém.
import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { apagarConta } from '@shared/conta'
import {
  pedidoDeContaSchema,
  type DadosDaConta,
  type PedidoDeConta,
} from '@shared/contratos/notificacoes'
import { atualizarConta, dadosDaConta, preferenciasDoUsuario } from '@shared/db/notificacoes'
import { flagLigada } from '@shared/flags'
import { erroComCodigo, json, lerCorpo, naoEncontrado, responder, type SessaoDoApp } from './http'

type Tratador = (requisicao: Request, sessao: SessaoDoApp, contexto: unknown) => Promise<Response>

/** Palavra que a pessoa digita para confirmar a exclusão (mockup da fatia 5, "digite APAGAR"). */
export const CONFIRMACAO_DE_APAGAR = 'APAGAR'

/**
 * Corpo do `DELETE /api/conta`. STUB LOCAL: o contrato (`contratos.md §7`) ainda não tem o corpo da
 * confirmação; pedido serial #83 propõe mover para `shared/contratos/notificacoes.ts`.
 */
export const pedidoDeApagarContaSchema = z
  .object({
    confirmacao: z
      .string()
      .trim()
      .refine((valor) => valor.toUpperCase() === CONFIRMACAO_DE_APAGAR, {
        message: `Para confirmar, digite ${CONFIRMACAO_DE_APAGAR}.`,
      }),
  })
  .strict()

/** Resposta do `DELETE /api/conta`. */
export interface ContaMarcadaParaExclusao {
  /** ISO UTC a partir de quando a manutenção apaga a conta. */
  apagarEm: string
}

/**
 * Cookies do Better Auth que o navegador ainda guarda depois de as sessões serem apagadas no D1. A
 * sessão já não vale sem a linha em `sessao`; vencer os cookies só evita o navegador mandar um token
 * morto. Prefixo padrão (`shared/auth` não troca `cookiePrefix`); em HTTPS vêm com `__Secure-`.
 */
const COOKIES_DA_SESSAO = [
  'better-auth.session_token',
  'better-auth.session_data',
  'better-auth.dont_remember',
]

export function cookiesVencidos(): string[] {
  return COOKIES_DA_SESSAO.flatMap((nome) => [
    `${nome}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
    `__Secure-${nome}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  ])
}

/** `GET /api/conta` → `DadosDaConta` (nunca o token de descadastro). */
export const obterContaRota: Tratador = (_requisicao, sessao) =>
  responder(async () => {
    const dados = await dadosDaConta(sessao.ambiente.DB, sessao.usuarioId)
    if (!dados) throw naoEncontrado('Não encontramos a sua conta.')
    return json(dados satisfies DadosDaConta)
  })

/**
 * Confere o WhatsApp antes de gravar (a camada de dados lança se faltar o número; aqui vira 400
 * com mensagem para a pessoa):
 * - ligar exige a flag `whatsapp_alertas` (M1, notificacoes.md §5) e um número (no pedido ou gravado);
 * - tirar o número com o WhatsApp ligado exige desligar no mesmo pedido.
 */
async function conferirWhatsapp(
  d1: D1Database,
  usuarioId: string,
  pedido: PedidoDeConta,
): Promise<void> {
  const mudanca = pedido.preferencias
  if (!mudanca) return
  const atual = await preferenciasDoUsuario(d1, usuarioId)
  const ligado = mudanca.whatsappLigado ?? atual.whatsappLigado
  const numero = mudanca.whatsappE164 !== undefined ? mudanca.whatsappE164 : atual.whatsappE164

  if (mudanca.whatsappLigado === true && !atual.whatsappLigado) {
    if (!(await flagLigada(d1, 'whatsapp_alertas', usuarioId))) {
      throw erroComCodigo('pedido_invalido', 'Os alertas por WhatsApp chegam em breve.', {
        detalhes: { 'preferencias.whatsappLigado': 'Os alertas por WhatsApp chegam em breve.' },
      })
    }
  }
  if (ligado && !numero) {
    const mensagem = 'Informe o número do WhatsApp para receber os alertas por lá.'
    throw erroComCodigo('pedido_invalido', mensagem, {
      detalhes: { 'preferencias.whatsappE164': mensagem },
    })
  }
}

/**
 * `PUT /api/conta` `{ nome?, preferencias? }` → `DadosDaConta`. Corpo fora do contrato (campo
 * desconhecido, frequência estranha, número fora do E.164) → 400 `pedido_invalido`.
 */
export const atualizarContaRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const { DB } = sessao.ambiente
    const pedido = await lerCorpo(requisicao, pedidoDeContaSchema)
    await conferirWhatsapp(DB, sessao.usuarioId, pedido)
    const dados = await atualizarConta(DB, sessao.usuarioId, pedido)
    if (!dados) throw naoEncontrado('Não encontramos a sua conta.')
    return json(dados satisfies DadosDaConta)
  })

/**
 * `DELETE /api/conta` `{ confirmacao: 'APAGAR' }` → `{ apagarEm }`. Marca a conta para exclusão em
 * 24 h, derruba todas as sessões (no D1 e os cookies deste navegador) e não adia em pedido repetido.
 */
export const apagarContaRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    await lerCorpo(requisicao, pedidoDeApagarContaSchema)
    const { DB } = sessao.ambiente
    if (!(await dadosDaConta(DB, sessao.usuarioId))) {
      throw naoEncontrado('Não encontramos a sua conta.')
    }
    const marcada = await apagarConta(DB, sessao.usuarioId)
    const resposta = json(marcada satisfies ContaMarcadaParaExclusao)
    for (const cookie of cookiesVencidos()) resposta.headers.append('Set-Cookie', cookie)
    return resposta
  })
