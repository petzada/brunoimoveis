// Alertas, resumos, preferências e descadastro (notificacoes.md §2; preparo da fatia 5, pedido #82).
// Quem usa: a frente H (rotina de alertas, modelos, `/api/descadastro`) e a I2 (`/api/conta`).
// Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'
import type { Papel } from './conta'
import { DESLOCAMENTO_DE_SAO_PAULO_MS } from './tempo'

// Preferências (`preferencia_notificacao`) -------------------------------------------------------

/** Frequência dos alertas por e-mail escolhida em `/conta`. */
export const FREQUENCIAS_DE_ALERTA = ['imediato', 'diario', 'semanal'] as const
export type FrequenciaDeAlerta = (typeof FREQUENCIAS_DE_ALERTA)[number]

/** Preferências como a conta mostra. O token de descadastro nunca sai para a tela. */
export interface PreferenciasDeAlerta {
  emailLigado: boolean
  /** M1 (notificacoes.md §5): fica `false` até o WhatsApp existir. */
  whatsappLigado: boolean
  frequencia: FrequenciaDeAlerta
  /** WhatsApp em E.164 (M1). */
  whatsappE164: string | null
  /** Quando a pessoa aceitou receber pelo WhatsApp (opt-in explícito, D9). */
  optinWhatsappEm: string | null
}

/** Padrão de quem ainda não escolheu (igual ao `default` da tabela). */
export const PREFERENCIAS_PADRAO: PreferenciasDeAlerta = {
  emailLigado: true,
  whatsappLigado: false,
  frequencia: 'diario',
  whatsappE164: null,
  optinWhatsappEm: null,
}

/** E.164: `+` e de 8 a 15 dígitos. */
export const E164 = /^\+[1-9]\d{7,14}$/

/**
 * Corpo do `PUT /api/conta` (parte das preferências): só os campos que mudam. Ligar o WhatsApp exige
 * o número (no mesmo pedido ou já gravado; a rota confere o gravado) e é M1 (flag `whatsapp_alertas`).
 */
export const alteracaoDePreferenciasSchema = z
  .object({
    emailLigado: z.boolean().optional(),
    whatsappLigado: z.boolean().optional(),
    frequencia: z.enum(FREQUENCIAS_DE_ALERTA).optional(),
    whatsappE164: z.string().trim().regex(E164).nullable().optional(),
  })
  .strict()
export type AlteracaoDePreferencias = z.infer<typeof alteracaoDePreferenciasSchema>

/** Corpo do `PUT /api/conta`: nome e/ou preferências (I2). */
export const pedidoDeContaSchema = z
  .object({
    nome: z.string().trim().min(1).max(120).optional(),
    preferencias: alteracaoDePreferenciasSchema.optional(),
  })
  .strict()
export type PedidoDeConta = z.infer<typeof pedidoDeContaSchema>

/** Resposta do `GET /api/conta` (e do `PUT`). */
export interface DadosDaConta {
  id: string
  nome: string
  email: string
  papel: Papel
  criadoEm: string
  /** Pedido de exclusão pendente (ISO UTC a partir de quando a manutenção apaga), ou `null`. */
  apagarEm: string | null
  preferencias: PreferenciasDeAlerta
}

/** Palavra que a pessoa digita para confirmar a exclusão da conta (pedido #84). */
export const CONFIRMACAO_DE_APAGAR = 'APAGAR'

/**
 * Corpo do `DELETE /api/conta` (pedido #84): `{ confirmacao: 'APAGAR' }`, sem diferenciar maiúsculas e
 * com espaços nas pontas ignorados. Sem corpo ou outra palavra → 400 `pedido_invalido`.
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
export type PedidoDeApagarConta = z.infer<typeof pedidoDeApagarContaSchema>

/** Resposta do `DELETE /api/conta`. */
export interface ContaMarcadaParaExclusao {
  /** ISO UTC a partir de quando a manutenção apaga a conta. */
  apagarEm: string
}

// Descadastro (`/api/descadastro?token=`) --------------------------------------------------------

/**
 * Token de descadastro: 32 bytes aleatórios em base64url (43 caracteres), gravado em
 * `preferencia_notificacao.descadastro_token` (único). Opaco, não é um token assinado: quem tem o
 * link desliga os e-mails daquele usuário e mais nada (pedido #82).
 */
export const TOKEN_DE_DESCADASTRO = /^[A-Za-z0-9_-]{43}$/
export const tokenDeDescadastroSchema = z.string().regex(TOKEN_DE_DESCADASTRO)

export function novoTokenDeDescadastro(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let binario = ''
  for (const byte of bytes) binario += String.fromCharCode(byte)
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Link de descadastro de um clique (vai no rodapé de todo e-mail de alerta e resumo). */
export function urlDeDescadastro(urlBase: string, token: string): string {
  return `${urlBase.replace(/\/+$/, '')}/api/descadastro?token=${encodeURIComponent(token)}`
}

/**
 * Cabeçalhos de descadastro com um clique (RFC 8058; Gmail e Yahoo exigem em envio em massa). O
 * cliente de e-mail faz `POST` na URL com o corpo `List-Unsubscribe=One-Click`: a rota
 * `/api/descadastro` aceita `GET` (o link do rodapé) e `POST` (este).
 */
export function cabecalhosDeDescadastro(url: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
}

/** Resposta da rota de descadastro (JSON; a página da H mostra a confirmação). */
export interface ResultadoDoDescadastro {
  /** `false` quando o token não existe (link velho ou adulterado): a rota responde 404. */
  descadastrado: boolean
}

// Itens de alerta (`alerta_item`) ---------------------------------------------------------------

/**
 * Por que o imóvel entra num alerta ou resumo (notificacoes.md §2). `novo` e `passou_a_caber` vêm da
 * compatibilidade (H1); os demais são mudanças nos favoritos (todos os planos).
 */
export const MOTIVOS_DE_ALERTA = [
  'novo',
  'passou_a_caber',
  'preco_caiu',
  'segunda_praca',
  'leilao_48h',
  'encerrado',
] as const
export type MotivoDeAlerta = (typeof MOTIVOS_DE_ALERTA)[number]

/**
 * Um imóvel a avisar. A chave de idempotência é `usuario:imovel:motivo:referencia` (PK da tabela):
 * o mesmo imóvel nunca vai duas vezes pelo mesmo motivo. `referencia` distingue repetições legítimas
 * do mesmo motivo (ex.: o id do `imovel_evento` de cada queda de preço); vazio = uma vez só.
 */
export interface NovoItemDeAlerta {
  imovelId: string
  motivo: MotivoDeAlerta
  referencia?: string
  /** Perfil que casou (para o e-mail mostrar "cabe no perfil X"); nulo nos favoritos. */
  perfilId?: string | null
}

export interface ItemDeAlerta extends Required<Omit<NovoItemDeAlerta, 'perfilId'>> {
  usuarioId: string
  perfilId: string | null
  registradoEm: string
  /** `notificacao.chave_idempotencia` da mensagem que levou o item; `null` = ainda pendente. */
  chaveMensagem: string | null
}

/** Máximo de imóveis por mensagem (notificacoes.md §2: alerta imediato e resumo semanal). */
export const MAXIMO_DE_IMOVEIS_POR_ALERTA = 5
/** Janela de agrupamento do alerta imediato (Investidor). */
export const JANELA_DO_ALERTA_IMEDIATO_MS = 15 * 60_000

/** Dia em São Paulo (`AAAA-MM-DD`) de um instante. */
export function diaEmSaoPaulo(agora: Date | number): string {
  return new Date(new Date(agora).getTime() + DESLOCAMENTO_DE_SAO_PAULO_MS)
    .toISOString()
    .slice(0, 10)
}

/**
 * Chave de idempotência de cada mensagem (vai para `notificacao.chave_idempotencia` e para o
 * `Idempotency-Key` do provedor). Resumos: uma por usuário e dia de São Paulo. Alerta imediato: uma
 * por usuário e janela de 15 min (o início da janela em ms).
 */
export function chaveDaMensagemDeAlerta(
  modelo: 'alerta_imediato' | 'resumo_diario' | 'resumo_semanal',
  usuarioId: string,
  agora: Date | number,
): string {
  if (modelo === 'alerta_imediato') {
    const janela =
      Math.floor(new Date(agora).getTime() / JANELA_DO_ALERTA_IMEDIATO_MS) *
      JANELA_DO_ALERTA_IMEDIATO_MS
    return `${modelo}:${usuarioId}:${janela}`
  }
  return `${modelo}:${usuarioId}:${diaEmSaoPaulo(agora)}`
}
