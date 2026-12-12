// Conta do usuário (contratos.md §7 `/api/conta`; interface.md `/conta`; operacao.md §4 LGPD). Os
// tratadores recebem a sessão já conferida (`comUsuario`, que também barra pedido de outra origem)
// e falam só com a camada de dados com dono (`shared/db/notificacoes.ts`) e com `shared/conta`.
//
// Apagar a conta só MARCA a exclusão (`PRAZO_EXCLUSAO_MS`) e derruba as sessões (`apagarConta`); a
// manutenção da frente H (a cada 15 min) apaga de fato, em até 24 h do pedido. Entrar de novo antes disso cancela o pedido
// (pedido #17). O pedido precisa da confirmação digitada (`{ confirmacao: 'APAGAR' }`, como no
// mockup da fatia 5): um DELETE solto, sem corpo, não apaga ninguém.
import type { D1Database } from '@cloudflare/workers-types'
import { apagarConta } from '@shared/conta'
import {
  pedidoDeApagarContaSchema,
  pedidoDeContaSchema,
  type ContaMarcadaParaExclusao,
  type DadosDaConta,
  type PedidoDeConta,
} from '@shared/contratos/notificacoes'
import { atualizarConta, dadosDaConta, preferenciasDoUsuario } from '@shared/db/notificacoes'
import { flagLigada } from '@shared/flags'
import { avisarExclusaoPedida } from '@shared/notificacoes/conta'
import { erroComCodigo, json, lerCorpo, naoEncontrado, responder, type SessaoDoApp } from './http'

type Tratador = (requisicao: Request, sessao: SessaoDoApp, contexto: unknown) => Promise<Response>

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
 * `DELETE /api/conta` `{ confirmacao: 'APAGAR' }` → `{ apagarEm }`. Marca a conta para exclusão (some
 * em até 24 h), derruba todas as sessões (no D1 e os cookies deste navegador), põe na fila o e-mail
 * `conta_exclusao_pedida` e não adia em pedido repetido.
 */
export const apagarContaRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    await lerCorpo(requisicao, pedidoDeApagarContaSchema)
    const { DB } = sessao.ambiente
    const conta = await dadosDaConta(DB, sessao.usuarioId)
    if (!conta) throw naoEncontrado('Não encontramos a sua conta.')
    const marcada = await apagarConta(DB, sessao.usuarioId)
    // E-mail "recebemos o pedido" (pedido #86): um por pedido, melhor esforço.
    await avisarExclusaoPedida(sessao.ambiente, {
      usuarioId: sessao.usuarioId,
      email: conta.email,
      apagarEm: marcada.apagarEm,
    })
    const resposta = json(marcada satisfies ContaMarcadaParaExclusao)
    for (const cookie of cookiesVencidos()) resposta.headers.append('Set-Cookie', cookie)
    return resposta
  })
