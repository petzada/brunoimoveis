// Modelos de e-mail (frente H, notificacoes.md §3). Nesta fatia: `lista_espera` (confirmação) e
// `convite` (beta), em texto com o HTML neutro do T0 (`htmlDoTexto`). Os modelos react-email com a
// identidade visual, e os de alerta, resumo, `login` e `analise_pronta`, chegam com H3.
// Português simples, sem recomendação de compra, com o aviso legal no rodapé. Nenhum dado pessoal
// além do que a pessoa já sabe (o próprio e-mail não é repetido no corpo).
import type { ModeloMensagem } from '../../contratos/portas'
import { FUSO_DE_EXIBICAO } from '../../contratos/tempo'
import { htmlDoTexto } from '../modelo-html'

export const AVISO_LEGAL =
  'Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.'

export interface EmailMontado {
  assunto: string
  texto: string
  html: string
}

export interface ContextoDoModelo {
  /** `URL_BASE` do Worker (sem barra no fim). */
  urlBase: string
}

/** Modelos que já existem (os demais lançam até H3). */
export const MODELOS_PRONTOS = ['lista_espera', 'convite'] as const satisfies ModeloMensagem[]
export type ModeloPronto = (typeof MODELOS_PRONTOS)[number]

export function modeloPronto(modelo: ModeloMensagem): modelo is ModeloPronto {
  return (MODELOS_PRONTOS as readonly string[]).includes(modelo)
}

/** Data em São Paulo, como "12/12/2026". */
export function dataEmSaoPaulo(instante: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO_DE_EXIBICAO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(instante))
}

function semBarraNoFim(url: string): string {
  return url.replace(/\/+$/, '')
}

function comRodape(linhas: string[]): string {
  return [...linhas, '', '--', AVISO_LEGAL].join('\n')
}

function montar(assunto: string, linhas: string[]): EmailMontado {
  const texto = comRodape(linhas)
  return { assunto, texto, html: htmlDoTexto(texto, { titulo: assunto }) }
}

/** Confirmação da lista de espera. `dados.desde`: ISO da inscrição. */
function listaEspera(dados: Record<string, unknown>, contexto: ContextoDoModelo): EmailMontado {
  const desde = typeof dados.desde === 'string' ? dados.desde : null
  return montar('Você está na lista de espera', [
    'Olá,',
    '',
    desde
      ? `Recebemos seu e-mail: você está na lista de espera desde ${dataEmSaoPaulo(desde)}.`
      : 'Recebemos seu e-mail: você está na lista de espera.',
    '',
    'Estamos abrindo o acesso aos poucos. Quando a sua vaga abrir, o convite chega neste mesmo endereço.',
    '',
    'Enquanto isso, o glossário explica os termos de leilão em português simples:',
    `${semBarraNoFim(contexto.urlBase)}/glossario`,
    '',
    'Não pediu para entrar na lista? Ignore este e-mail ou responda pedindo para sair.',
  ])
}

/** Convite para o beta, com o link de cadastro. */
function convite(_dados: Record<string, unknown>, contexto: ContextoDoModelo): EmailMontado {
  return montar('Sua vaga abriu: crie sua conta', [
    'Olá,',
    '',
    'A sua vaga no beta abriu. Crie sua conta com este e-mail pelo link abaixo:',
    `${semBarraNoFim(contexto.urlBase)}/entrar`,
    '',
    'Depois de entrar, diga quanto você tem e para que quer o imóvel. Mostramos os leilões de São Paulo que cabem no seu bolso, com todos os custos somados.',
    '',
    'Se você não esperava este convite, ignore este e-mail.',
  ])
}

/** Monta o e-mail do modelo. Modelo que ainda não existe lança (a mensagem vai para a DLQ). */
export function montarEmail(
  modelo: ModeloMensagem,
  dados: Record<string, unknown>,
  contexto: ContextoDoModelo,
): EmailMontado {
  switch (modelo) {
    case 'lista_espera':
      return listaEspera(dados, contexto)
    case 'convite':
      return convite(dados, contexto)
    default:
      throw new Error(`modelo de e-mail '${modelo}' ainda não existe (frente H, H3)`)
  }
}
