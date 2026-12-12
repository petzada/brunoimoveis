// `/api/descadastro?token=` (frente H, H2; contratos.md §7, notificacoes.md §2). Separado da rota
// para testar no runtime dos Workers sem o contexto do OpenNext. Pública: quem tem o link é o dono
// do token (opaco, 256 bits; pedido #82a); o token não revela nada sobre a conta.
//
// - `GET`: só a página de confirmação, sem mexer em nada. Antivírus e pré-visualizações de e-mail
//   abrem os links sozinhos (pedido #82b): desligar no GET desligaria alertas de quem não pediu.
//   Token fora do formato: 404 com "este link não vale mais".
// - `POST` com `List-Unsubscribe=One-Click` (RFC 8058, o botão "cancelar inscrição" do Gmail e do
//   Yahoo; os cabeçalhos vão em todo alerta): desliga e responde 200 sem corpo útil.
// - `POST` do formulário da página, campo `acao`: `parar` (padrão) desliga; `desfazer` religa;
//   `semanal` religa só com o resumo semanal. Responde a página do novo estado.
// - Token que não existe: 404 (página ou texto curto no one-click).
// - Banco fora no POST: 503 com a página "não deu certo agora" e o botão para tentar de novo.
import type { AmbienteDaWeb } from '@shared/contratos/ambiente'
import { tokenDeDescadastroSchema } from '@shared/contratos/notificacoes'
import { descadastrarPorToken, gravarPreferencias } from '@shared/db/notificacoes'
import {
  ACOES_DO_DESCADASTRO,
  paginaDeDescadastro,
  type AcaoDoDescadastro,
  type EstadoDaPaginaDeDescadastro,
} from '@shared/email/modelos'

export type AmbienteDoDescadastro = Pick<AmbienteDaWeb, 'DB' | 'URL_BASE'>

const CABECALHOS_DA_PAGINA = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  // O token está na URL: não vaza por Referer para os links da página.
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
}

function tokenDaUrl(requisicao: Request): string | null {
  const token = new URL(requisicao.url).searchParams.get('token')
  const lido = tokenDeDescadastroSchema.safeParse(token)
  return lido.success ? lido.data : null
}

async function pagina(
  estado: EstadoDaPaginaDeDescadastro,
  ambiente: AmbienteDoDescadastro,
  token: string | null,
  status: number,
): Promise<Response> {
  const html = await paginaDeDescadastro(estado, {
    urlBase: ambiente.URL_BASE,
    acaoDoFormulario: `/api/descadastro?token=${encodeURIComponent(token ?? '')}`,
  })
  return new Response(html, { status, headers: CABECALHOS_DA_PAGINA })
}

export async function tratarGetDoDescadastro(
  requisicao: Request,
  ambiente: AmbienteDoDescadastro,
): Promise<Response> {
  const token = tokenDaUrl(requisicao)
  if (!token) return pagina({ tipo: 'invalido' }, ambiente, null, 404)
  return pagina({ tipo: 'confirmar' }, ambiente, token, 200)
}

interface PedidoDoPost {
  umClique: boolean
  acao: AcaoDoDescadastro
}

async function lerPost(requisicao: Request): Promise<PedidoDoPost> {
  let campos: FormData | null = null
  try {
    campos = await requisicao.formData()
  } catch {
    // Corpo vazio ou em outro formato: vale como "parar" (o pedido conservador).
  }
  const umClique = campos?.get('List-Unsubscribe') === 'One-Click'
  const acao = campos?.get('acao')
  return {
    umClique,
    acao:
      !umClique &&
      typeof acao === 'string' &&
      (ACOES_DO_DESCADASTRO as readonly string[]).includes(acao)
        ? (acao as AcaoDoDescadastro)
        : 'parar',
  }
}

const TEXTO = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }

export async function tratarPostDoDescadastro(
  requisicao: Request,
  ambiente: AmbienteDoDescadastro,
  opcoes: { agora?: Date } = {},
): Promise<Response> {
  const token = tokenDaUrl(requisicao)
  const { umClique, acao } = await lerPost(requisicao)
  try {
    const dono = token ? await descadastrarPorToken(ambiente.DB, token) : null
    if (!dono) {
      return umClique
        ? new Response('link inválido', { status: 404, headers: TEXTO })
        : pagina({ tipo: 'invalido' }, ambiente, null, 404)
    }
    if (umClique) return new Response('ok', { status: 200, headers: TEXTO })

    if (acao === 'desfazer') {
      await gravarPreferencias(ambiente.DB, dono.usuarioId, { emailLigado: true }, opcoes.agora)
      return pagina({ tipo: 'religado' }, ambiente, token, 200)
    }
    if (acao === 'semanal') {
      await gravarPreferencias(
        ambiente.DB,
        dono.usuarioId,
        { emailLigado: true, frequencia: 'semanal' },
        opcoes.agora,
      )
      return pagina({ tipo: 'semanal' }, ambiente, token, 200)
    }
    return pagina({ tipo: 'feito' }, ambiente, token, 200)
  } catch (erro) {
    console.error('descadastro: falhou', { erro: erro instanceof Error ? erro.name : 'erro' })
    return umClique
      ? new Response('tente de novo', { status: 503, headers: TEXTO })
      : pagina({ tipo: 'erro' }, ambiente, token, 503)
  }
}
