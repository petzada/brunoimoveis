// Modelos de e-mail (frente H, H3; notificacoes.md §3), em react-email com a identidade do DESIGN.md.
// `montarEmail(modelo, dados, contexto)` desenha o e-mail de uma `MensagemSaida` da fila `notificar`.
// Fora da fila: `emailDeLogin` (o link mágico do Better Auth) e `paginaDeDescadastro` (a rota pública
// `/api/descadastro`).
//
// Textos da frente G (`docs/conteudo/emails.json`, via `./textos.ts`), português simples, sem
// recomendação de compra, com o aviso legal no rodapé. Sem imagem, pixel ou script: nenhum
// rastreador nosso (o rastreio da MillionSend fica desligado no domínio; `shared/email/millionsend.ts`).
import { render } from '@react-email/render'
import type { ReactElement } from 'react'
import type { EmailParaEnviar } from '../../contratos/email'
import { cabecalhosDeDescadastro } from '../../contratos/notificacoes'
import type { ModeloMensagem } from '../../contratos/portas'
import { VALIDADE_DO_LINK_MIN } from '../link-magico'
import { EmailDeAlerta, valoresDoAlerta } from './alerta'
import {
  dadosDaAnaliseProntaSchema,
  dadosDaExclusaoPedidaSchema,
  dadosDaListaDeEsperaSchema,
  dadosDoAlertaSchema,
  dadosDoLoginSchema,
} from './dados'
import { PaginaDeDescadastro, type EstadoDaPaginaDeDescadastro } from './descadastro'
import { preencherTexto } from '../../contratos/conteudo'
import { EmailDeTexto, type Valores } from './texto'
import { textoDoModelo } from './textos'
import { dataEmSaoPaulo, dataHoraEmSaoPaulo, diaEmSaoPauloCurto, semBarraNoFim } from './util'

export { AVISO_LEGAL, TEXTOS } from './textos'
export { dataEmSaoPaulo, emailMascarado, enderecoDoRemetente } from './util'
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
  /**
   * Endereço de contato citado nos e-mails da conta (`{{emailContato}}`): o do encarregado,
   * `EMAIL_DE_CONTATO` de `shared/contratos/legal.ts` (decisão do fundador, 14/12/2026).
   */
  emailContato?: string
  /** Relógio (testes). */
  agora?: Date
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
  'conta_exclusao_pedida',
  'conta_apagada',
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

/** HTML e texto do mesmo elemento (o texto vai junto para clientes sem HTML e para o filtro de spam). */
async function desenhar(
  assunto: string,
  elemento: ReactElement,
  cabecalhos?: Record<string, string>,
): Promise<EmailMontado> {
  const [html, texto] = await Promise.all([render(elemento), render(elemento, { plainText: true })])
  return cabecalhos ? { assunto, texto, html, cabecalhos } : { assunto, texto, html }
}

/** Variável do `emailContato` (e-mails da conta): sem endereço configurado, lança. */
function emailContato(contexto: ContextoDoModelo): string {
  if (!contexto.emailContato) throw new Error("falta o 'emailContato' no contexto do e-mail")
  return contexto.emailContato
}

/**
 * Monta o e-mail do modelo. Modelo que ainda não existe (iscas, M1), dados fora do formato ou
 * variável do texto sem valor lançam (a mensagem vai para a DLQ em vez de sair um e-mail quebrado).
 */
export async function montarEmail(
  modelo: ModeloMensagem,
  dados: Record<string, unknown>,
  contexto: ContextoDoModelo,
): Promise<EmailMontado> {
  const urlBase = semBarraNoFim(contexto.urlBase)
  const agora = contexto.agora ?? new Date()
  const transacional = { urlPrivacidade: `${urlBase}/privacidade` }
  const simples = (
    modeloDoTexto: Exclude<ModeloPronto, ModeloDeAlerta>,
    valores: Valores,
  ): Promise<EmailMontado> => {
    const texto = textoDoModelo(modeloDoTexto)
    const todos = { ...transacional, ...valores }
    return desenhar(preencherTexto(texto.assunto, todos), EmailDeTexto({ texto, valores: todos }))
  }
  switch (modelo) {
    case 'alerta_imediato':
    case 'resumo_diario':
    case 'resumo_semanal': {
      const lidos = dadosDoAlertaSchema.parse(dados)
      const valores = valoresDoAlerta(lidos, { urlBase, agora, dia: diaEmSaoPauloCurto })
      return desenhar(
        preencherTexto(textoDoModelo(modelo).assunto, valores),
        EmailDeAlerta({ modelo, dados: lidos, valores, urlBase }),
        cabecalhosDeDescadastro(lidos.urlDescadastro),
      )
    }
    case 'login': {
      const { link } = dadosDoLoginSchema.parse(dados)
      return simples('login', { urlLink: link, validadeMin: String(VALIDADE_DO_LINK_MIN) })
    }
    case 'analise_pronta': {
      const { analiseId, enviadoEm } = dadosDaAnaliseProntaSchema.parse(dados)
      return simples('analise_pronta', {
        dataEnvio: dataEmSaoPaulo(enviadoEm ?? agora),
        urlAnalise: `${urlBase}/analises/${encodeURIComponent(analiseId)}`,
      })
    }
    case 'lista_espera': {
      const { desde } = dadosDaListaDeEsperaSchema.parse(dados)
      return simples('lista_espera', {
        dataInscricao: dataEmSaoPaulo(desde ?? agora),
        urlGlossario: `${urlBase}/glossario`,
      })
    }
    case 'convite':
      return simples('convite', { urlEntrar: `${urlBase}/entrar` })
    case 'conta_exclusao_pedida': {
      const { apagarEm } = dadosDaExclusaoPedidaSchema.parse(dados)
      return simples('conta_exclusao_pedida', {
        dataExclusao: dataHoraEmSaoPaulo(apagarEm),
        urlEntrar: `${urlBase}/entrar`,
        emailContato: emailContato(contexto),
      })
    }
    case 'conta_apagada':
      return simples('conta_apagada', { emailContato: emailContato(contexto) })
    default:
      throw new Error(`modelo de e-mail '${modelo}' ainda não existe (M1)`)
  }
}

/**
 * E-mail do link mágico (modelo `login`). O envio é do Better Auth (`shared/auth`): a base dos links
 * do rodapé é a do próprio link mágico (o mesmo `URL_BASE`).
 */
export async function emailDeLogin(para: string, link: string): Promise<EmailParaEnviar> {
  const { assunto, texto, html } = await montarEmail(
    'login',
    { link },
    { urlBase: new URL(link).origin },
  )
  return { para, assunto, texto, html }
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
