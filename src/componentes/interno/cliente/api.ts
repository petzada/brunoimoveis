// Chamada às rotas `/api/interno/*` a partir das telas do painel. As rotas respondem `{ erro }` em
// português para a equipe; aqui só se traduz a falta de rede.
export type RespostaDoPainel<T> =
  { ok: true; dados: T } | { ok: false; erro: string; status: number }

export async function chamarPainel<T>(
  url: string,
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
  corpo?: unknown,
): Promise<RespostaDoPainel<T>> {
  let resposta: Response
  try {
    resposta = await fetch(url, {
      method: metodo,
      headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
  } catch {
    return { ok: false, status: 0, erro: 'Sem conexão. Confira a internet e tente de novo.' }
  }
  let dados: unknown = null
  try {
    dados = await resposta.json()
  } catch {
    dados = null
  }
  if (resposta.ok) return { ok: true, dados: dados as T }
  const erro =
    dados && typeof dados === 'object' && 'erro' in dados && typeof dados.erro === 'string'
      ? dados.erro
      : 'Algo deu errado do nosso lado. Tente de novo em instantes.'
  return { ok: false, erro, status: resposta.status }
}
