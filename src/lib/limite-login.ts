// Limite do pedido de link mágico (operacao.md §5), antes do Better Auth. Duas chaves no binding
// `LIMITE_LOGIN` (5 por minuto cada):
// - o IP (`cf-connecting-ip`, que o cliente não forja): segura quem pede muitos links;
// - o e-mail pedido: segura quem pede links para a mesma pessoa a partir de muitos IPs (encher a
//   caixa de alguém e gastar o envio da MillionSend). Revisão de segurança Z.4.
// O corpo é lido de uma cópia do pedido: o original segue intacto para o Better Auth.

export interface LimiteDoBinding {
  limit(opcoes: { key: string }): Promise<{ success: boolean }>
}

export const CAMINHO_DO_LINK_MAGICO = '/sign-in/magic-link'

async function emailDoPedido(requisicao: Request): Promise<string | null> {
  try {
    const corpo = (await requisicao.clone().json()) as { email?: unknown }
    if (typeof corpo?.email !== 'string') return null
    const email = corpo.email.trim().toLowerCase()
    return email ? email.slice(0, 320) : null
  } catch {
    return null
  }
}

/** As chaves do limite para o pedido (vazio se não é o pedido do link mágico). */
export async function chavesDoLimiteDoLogin(requisicao: Request): Promise<string[]> {
  const { pathname } = new URL(requisicao.url)
  if (requisicao.method !== 'POST' || !pathname.endsWith(CAMINHO_DO_LINK_MAGICO)) return []
  const ip = requisicao.headers.get('cf-connecting-ip') ?? 'local'
  const email = await emailDoPedido(requisicao)
  return email ? [`login:${ip}`, `login-email:${email}`] : [`login:${ip}`]
}

/** 429 se alguma chave passou do limite; `null` se o pedido pode seguir. Sem binding, segue. */
export async function recusaDoLimiteDoLogin(
  requisicao: Request,
  limite: LimiteDoBinding | undefined,
): Promise<Response | null> {
  if (!limite) return null
  for (const chave of await chavesDoLimiteDoLogin(requisicao)) {
    if (!(await limite.limit({ key: chave })).success) {
      return Response.json(
        { code: 'MUITAS_TENTATIVAS', message: 'Muitas tentativas. Espere um minuto.' },
        { status: 429, headers: { 'Cache-Control': 'no-store' } },
      )
    }
  }
  return null
}
