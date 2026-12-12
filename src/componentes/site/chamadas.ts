// Chamadas do site público às rotas da web, pelos contratos de docs/specs:
// - lista de espera (frente H): POST /api/lista-espera `{ email, aceiteVersao }` → `{ criado, desde }`
//   (contratos.md §7, notificacoes.md §4);
// - login (Better Auth, T0): POST /api/auth/sign-in/magic-link e /api/auth/sign-in/social.
// Cada função devolve um resultado com tipo (nunca lança): a tela escolhe o estado por ele.

/**
 * Versão do texto de aceite LGPD gravada com a inscrição. O texto definitivo da política é da
 * frente G (fatia 5); até lá vale esta data. Pedido serial: mover a constante para `shared/`.
 */
export const VERSAO_ACEITE_LISTA = '2026-12-12'

/**
 * Para onde o Better Auth manda de volta quando a entrada falha (ele acrescenta `&error=`): a própria
 * /entrar, dizendo por qual caminho a pessoa tentou e guardando o destino depois do login.
 */
export function voltaDoErro(via: 'link' | 'google', volta: string): string {
  return `/entrar?${new URLSearchParams({ via, volta })}`
}

/** Código que `shared/auth` usa quando o e-mail não tem convite (ERRO_SEM_CONVITE). */
export const CODIGO_SEM_CONVITE = 'SEM_CONVITE'

export type RespostaLista =
  | { tipo: 'criado' }
  | { tipo: 'ja_inscrito'; desde: string | null }
  | { tipo: 'email_invalido' }
  | { tipo: 'muitas_tentativas' }
  | { tipo: 'falha_servidor' }
  | { tipo: 'sem_rede' }

async function lerJson(resposta: Response): Promise<Record<string, unknown>> {
  try {
    const corpo: unknown = await resposta.json()
    return corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export async function entrarNaLista(email: string): Promise<RespostaLista> {
  let resposta: Response
  try {
    resposta = await fetch('/api/lista-espera', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, aceiteVersao: VERSAO_ACEITE_LISTA }),
    })
  } catch {
    return { tipo: 'sem_rede' }
  }
  if (resposta.status === 429) return { tipo: 'muitas_tentativas' }
  if (resposta.status === 400 || resposta.status === 422) return { tipo: 'email_invalido' }
  if (!resposta.ok) return { tipo: 'falha_servidor' }
  const corpo = await lerJson(resposta)
  if (corpo.criado === false) {
    return { tipo: 'ja_inscrito', desde: typeof corpo.desde === 'string' ? corpo.desde : null }
  }
  return { tipo: 'criado' }
}

export type RespostaLink =
  | { tipo: 'enviado' }
  | { tipo: 'sem_convite' }
  | { tipo: 'email_invalido' }
  | { tipo: 'muitas_tentativas' }
  | { tipo: 'falha_servidor' }
  | { tipo: 'sem_rede' }

export async function pedirLinkMagico(email: string, volta: string): Promise<RespostaLink> {
  let resposta: Response
  try {
    resposta = await fetch('/api/auth/sign-in/magic-link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        callbackURL: volta,
        errorCallbackURL: voltaDoErro('link', volta),
      }),
    })
  } catch {
    return { tipo: 'sem_rede' }
  }
  if (resposta.ok) return { tipo: 'enviado' }
  const corpo = await lerJson(resposta)
  if (corpo.code === CODIGO_SEM_CONVITE) return { tipo: 'sem_convite' }
  if (resposta.status === 429) return { tipo: 'muitas_tentativas' }
  if (resposta.status === 400) return { tipo: 'email_invalido' }
  return { tipo: 'falha_servidor' }
}

export type RespostaGoogle = { tipo: 'redirecionar'; url: string } | { tipo: 'falhou' }

export async function entrarComGoogle(volta: string): Promise<RespostaGoogle> {
  try {
    const resposta = await fetch('/api/auth/sign-in/social', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'google',
        callbackURL: volta,
        errorCallbackURL: voltaDoErro('google', volta),
      }),
    })
    if (!resposta.ok) return { tipo: 'falhou' }
    const corpo = await lerJson(resposta)
    return typeof corpo.url === 'string'
      ? { tipo: 'redirecionar', url: corpo.url }
      : { tipo: 'falhou' }
  } catch {
    return { tipo: 'falhou' }
  }
}

// Memória no aparelho (nunca na URL): o último e-mail que pediu link, para a tela "link expirado"
// oferecer o reenvio, e o e-mail levado de /entrar para a lista de espera.
const CHAVE_ULTIMO_EMAIL = 'leiloes:entrar:email'
const CHAVE_EMAIL_PARA_LISTA = 'leiloes:lista:email'

function guardar(armazem: () => Storage, chave: string, valor: string | null) {
  try {
    if (valor) armazem().setItem(chave, valor)
    else armazem().removeItem(chave)
  } catch {
    // Navegação privada ou armazenamento desligado: segue sem lembrar.
  }
}

function ler(armazem: () => Storage, chave: string): string | null {
  try {
    return armazem().getItem(chave)
  } catch {
    return null
  }
}

export const lembrarUltimoEmail = (email: string) =>
  guardar(() => localStorage, CHAVE_ULTIMO_EMAIL, email)
export const ultimoEmail = () => ler(() => localStorage, CHAVE_ULTIMO_EMAIL)

export const levarEmailParaLista = (email: string | null) =>
  guardar(() => sessionStorage, CHAVE_EMAIL_PARA_LISTA, email)
export function retirarEmailParaLista(): string | null {
  const email = ler(() => sessionStorage, CHAVE_EMAIL_PARA_LISTA)
  if (email) guardar(() => sessionStorage, CHAVE_EMAIL_PARA_LISTA, null)
  return email
}
