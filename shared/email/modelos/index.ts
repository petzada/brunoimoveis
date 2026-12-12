// Modelos de e-mail (frente H, H3; notificacoes.md §3), em react-email com a identidade do DESIGN.md.
// `montarEmail(modelo, dados, contexto)` desenha o e-mail de uma `MensagemSaida` da fila `notificar`.
// Fora da fila: `emailDeLogin` (o link mágico do Better Auth), `emailDeContaApagada` (manutenção) e
// `paginaDeDescadastro` (a rota pública `/api/descadastro`).
//
// Português simples, sem recomendação de compra, com o aviso legal no rodapé. Sem imagem, pixel ou
// script: nenhum rastreador nosso. Textos provisórios em `./textos.ts` (a frente G entrega os finais).
import { render } from '@react-email/render'
import type { ReactElement } from 'react'
import type { EmailParaEnviar } from '../../contratos/email'
import { cabecalhosDeDescadastro } from '../../contratos/notificacoes'
import type { ModeloMensagem } from '../../contratos/portas'
import { DIAS_DE_RETENCAO_DO_UPLOAD } from '../../contratos/upload'
import { VALIDADE_DO_LINK_MIN } from '../link-magico'
import { assuntoDoAlerta, EmailDeAlerta, type VarianteDoAlerta } from './alerta'
import {
  dadosDaAnaliseProntaSchema,
  dadosDaListaDeEsperaSchema,
  dadosDoAlertaSchema,
  dadosDoLoginSchema,
} from './dados'
import { PaginaDeDescadastro, type EstadoDaPaginaDeDescadastro } from './descadastro'
import {
  EmailDaListaDeEspera,
  EmailDeAnalisePronta,
  EmailDeContaApagada,
  EmailDeConvite,
  EmailDeLogin,
} from './simples'
import {
  ANALISE_PRONTA,
  CONTA_APAGADA,
  CONVITE,
  LISTA_ESPERA,
  LOGIN,
} from './textos'
import { dataEmSaoPaulo, semBarraNoFim } from './util'

export { AVISO_LEGAL } from './textos'
export { dataEmSaoPaulo, emailMascarado } from './util'
export {
  dadosDoAlertaSchema,
  imovelDoAlertaSchema,
  type DadosDoAlerta,
  type ImovelDoAlerta,
} from './dados'
export {
  ACOES_DO_DESCADASTRO,
  type AcaoDoDescadastro,
  type EstadoDaPaginaDeDescadastro,
} from './descadastro'

export interface EmailMontado {
  assunto: string
  texto: string
  html: string
  /** Cabeçalhos extras (alertas e resumos: `List-Unsubscribe` + `List-Unsubscribe-Post`). */
  cabecalhos?: Record<string, string>
}

export interface ContextoDoModelo {
  /** `URL_BASE` do Worker. */
  urlBase: string
}

/** Modelos que `montarEmail` sabe desenhar. `isca_a`/`isca_b` são do M1 (D14). */
export const MODELOS_PRONTOS = [
  'lista_espera',
  'convite',
  'login',
  'alerta_imediato',
  'resumo_diario',
  'resumo_semanal',
  'analise_pronta',
] as const satisfies ModeloMensagem[]
export type ModeloPronto = (typeof MODELOS_PRONTOS)[number]

export function modeloPronto(modelo: ModeloMensagem): modelo is ModeloPronto {
  return (MODELOS_PRONTOS as readonly string[]).includes(modelo)
}

/** Modelos de alerta e resumo: levam o descadastro de um clique e respeitam as preferências. */
export const MODELOS_DE_ALERTA = ['alerta_imediato', 'resumo_diario', 'resumo_semanal'] as const
export type ModeloDeAlerta = (typeof MODELOS_DE_ALERTA)[number]

export function ehModeloDeAlerta(modelo: ModeloMensagem): modelo is ModeloDeAlerta {
  return (MODELOS_DE_ALERTA as readonly string[]).includes(modelo)
}

const VARIANTE: Record<ModeloDeAlerta, VarianteDoAlerta> = {
  alerta_imediato: 'imediato',
  resumo_diario: 'diario',
  resumo_semanal: 'semanal',
}

/** HTML e texto do mesmo elemento (o texto vai junto para clientes sem HTML e para o filtro de spam). */
async function desenhar(
  assunto: string,
  elemento: ReactElement,
  cabecalhos?: Record<string, string>,
): Promise<EmailMontado> {
  const [html, texto] = await Promise.all([
    render(elemento),
    render(elemento, { plainText: true }),
  ])
  return cabecalhos ? { assunto, texto, html, cabecalhos } : { assunto, texto, html }
}

/**
 * Monta o e-mail do modelo. Modelo que ainda não existe (iscas, M1) ou dados fora do formato lançam
 * (a mensagem vai para a DLQ em vez de sair um e-mail quebrado).
 */
export async function montarEmail(
  modelo: ModeloMensagem,
  dados: Record<string, unknown>,
  contexto: ContextoDoModelo,
): Promise<EmailMontado> {
  const urlBase = semBarraNoFim(contexto.urlBase)
  switch (modelo) {
    case 'alerta_imediato':
    case 'resumo_diario':
    case 'resumo_semanal': {
      const lidos = dadosDoAlertaSchema.parse(dados)
      const variante = VARIANTE[modelo]
      return desenhar(
        assuntoDoAlerta(variante, lidos),
        EmailDeAlerta({ variante, dados: lidos, urlBase }),
        cabecalhosDeDescadastro(lidos.urlDescadastro),
      )
    }
    case 'login': {
      const { link } = dadosDoLoginSchema.parse(dados)
      return desenhar(LOGIN.assunto, EmailDeLogin({ link, minutos: VALIDADE_DO_LINK_MIN }))
    }
    case 'analise_pronta': {
      const { analiseId } = dadosDaAnaliseProntaSchema.parse(dados)
      return desenhar(
        ANALISE_PRONTA.assunto,
        EmailDeAnalisePronta({
          link: `${urlBase}/analises/${encodeURIComponent(analiseId)}`,
          diasDeRetencao: DIAS_DE_RETENCAO_DO_UPLOAD,
        }),
      )
    }
    case 'lista_espera': {
      const { desde } = dadosDaListaDeEsperaSchema.parse(dados)
      return desenhar(
        LISTA_ESPERA.assunto,
        EmailDaListaDeEspera({
          desde: desde ? dataEmSaoPaulo(desde) : null,
          glossario: `${urlBase}/glossario`,
        }),
      )
    }
    case 'convite':
      return desenhar(CONVITE.assunto, EmailDeConvite({ link: `${urlBase}/entrar` }))
    default:
      throw new Error(`modelo de e-mail '${modelo}' ainda não existe (M1)`)
  }
}

/**
 * E-mail do link mágico (modelo `login` definitivo). O envio é do Better Auth (`shared/auth`, serial):
 * o pedido serial #(H, fatia 5) troca o modelo provisório de `shared/email/link-magico.ts` por este.
 */
export async function emailDeLogin(para: string, link: string): Promise<EmailParaEnviar> {
  const { assunto, texto, html } = await montarEmail('login', { link }, { urlBase: '' })
  return { para, assunto, texto, html }
}

/**
 * Confirmação de conta apagada (LGPD), enviada pela manutenção depois de apagar a conta. Fora da fila
 * `notificar`: a conta já não existe e o e-mail não fica guardado em lugar nenhum.
 */
export async function emailDeContaApagada(
  para: string,
  chaveDeIdempotencia: string,
): Promise<EmailParaEnviar> {
  const { texto, html } = await desenhar(CONTA_APAGADA.assunto, EmailDeContaApagada())
  return { para, assunto: CONTA_APAGADA.assunto, texto, html, chaveDeIdempotencia }
}

/** HTML da página pública de descadastro (`/api/descadastro`). */
export async function paginaDeDescadastro(
  estado: EstadoDaPaginaDeDescadastro,
  contexto: ContextoDoModelo & { acaoDoFormulario: string },
): Promise<string> {
  return render(
    PaginaDeDescadastro({
      estado,
      acaoDoFormulario: contexto.acaoDoFormulario,
      urlBase: semBarraNoFim(contexto.urlBase),
    }),
  )
}
