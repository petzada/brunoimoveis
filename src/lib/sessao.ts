// Guardas de sessão e papel (D35) no servidor. Toda página, rota de API e ação de servidor da área
// logada começa por uma destas funções: é delas que sai o `usuarioId` que a camada de dados exige
// (`doUsuario`). O layout NÃO protege rotas de API nem ações de servidor: cada uma chama a sua.
//
// Páginas e layouts (redirecionam):
// - `exigirUsuario()`: só login; sem sessão vai para `/entrar?volta=...`.
// - `exigirPapel('especialista')`: painel interno (especialista ou fundador); outros papéis → 404.
//
// Rotas de API (respondem JSON, nunca redirecionam): 401 sem login, 404 sem o papel, 403 para
// pedido que muda estado vindo de outra origem (CSRF, `./mesma-origem.ts`).
// - `comUsuario(rota)` e `comPapel('fundador', rota)`.
import 'server-only'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { papelDaSessao } from '@shared/auth'
import { papelAlcanca, type Papel } from '@shared/contratos/conta'
import { ambiente, type Ambiente } from './ambiente'
import { obterAuth } from './auth'
import { recusaDeOutraOrigem } from './mesma-origem'

export const ROTA_DE_LOGIN = '/entrar'
export const ROTA_INICIAL = '/inicio'

export interface Sessao {
  usuarioId: string
  usuario: { id: string; nome: string; email: string; imagem: string | null; papel: Papel }
  /** Conta marcada para exclusão (ISO), se houver. */
  apagarEm: string | null
  ambiente: Ambiente
}

async function lerSessao(cabecalhos: Headers): Promise<Sessao | null> {
  const resultado = await obterAuth().api.getSession({ headers: cabecalhos })
  if (!resultado) return null
  const { user } = resultado
  return {
    usuarioId: user.id,
    usuario: {
      id: user.id,
      nome: user.name,
      email: user.email,
      imagem: user.image ?? null,
      papel: papelDaSessao(user),
    },
    apagarEm: typeof user.apagarEm === 'string' ? user.apagarEm : null,
    ambiente: ambiente(),
  }
}

/** A sessão do pedido atual (uma leitura por pedido), ou `null`. */
export const sessaoAtual = cache(async (): Promise<Sessao | null> => lerSessao(await headers()))

/** Origem fictícia para interpretar o caminho como o navegador interpretaria. */
const ORIGEM_DE_CONFERENCIA = 'https://destino.invalid'

/**
 * Destino seguro de volta depois do login: só caminho interno. O navegador apaga tabulação e quebra
 * de linha do endereço e trata `\` como `/`: `/<TAB>/site.com` viraria `//site.com` (outro site).
 * Por isso qualquer caractere de controle ou `\` recusa, e o caminho só passa se, interpretado como
 * URL, continuar na mesma origem (revisão de segurança Z.4).
 */
export function destinoSeguro(volta: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex
  if (!volta || !volta.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(volta)) {
    return ROTA_INICIAL
  }
  try {
    const url = new URL(volta, ORIGEM_DE_CONFERENCIA)
    if (url.origin !== ORIGEM_DE_CONFERENCIA || volta.startsWith('//')) return ROTA_INICIAL
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return ROTA_INICIAL
  }
}

export async function exigirUsuario(volta?: string): Promise<Sessao> {
  const sessao = await sessaoAtual()
  if (!sessao) {
    const alvo = volta
      ? `${ROTA_DE_LOGIN}?volta=${encodeURIComponent(destinoSeguro(volta))}`
      : ROTA_DE_LOGIN
    redirect(alvo)
  }
  return sessao
}

export async function exigirPapel(minimo: Papel, volta?: string): Promise<Sessao> {
  const sessao = await exigirUsuario(volta)
  if (!papelAlcanca(sessao.usuario.papel, minimo)) notFound()
  return sessao
}

const NAO_ARMAZENAR = { 'Cache-Control': 'no-store' }

type Rota<C> = (requisicao: Request, sessao: Sessao, contexto: C) => Promise<Response>

/** Rota de API só para quem está logado. */
export function comUsuario<C = unknown>(rota: Rota<C>) {
  return async (requisicao: Request, contexto: C): Promise<Response> => {
    const recusa = recusaDeOutraOrigem(requisicao, ambiente().URL_BASE)
    if (recusa) return recusa
    const sessao = await lerSessao(requisicao.headers)
    if (!sessao) {
      return Response.json(
        { erro: 'Entre para continuar.' },
        { status: 401, headers: NAO_ARMAZENAR },
      )
    }
    return rota(requisicao, sessao, contexto)
  }
}

/** Rota de API só para quem tem o papel (404 para os demais, para não revelar que existe). */
export function comPapel<C = unknown>(minimo: Papel, rota: Rota<C>) {
  return comUsuario<C>(async (requisicao, sessao, contexto) => {
    if (!papelAlcanca(sessao.usuario.papel, minimo)) {
      return Response.json({ erro: 'Não encontrado.' }, { status: 404, headers: NAO_ARMAZENAR })
    }
    return rota(requisicao, sessao, contexto)
  })
}
