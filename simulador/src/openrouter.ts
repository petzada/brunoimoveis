// Simulador do OpenRouter (formato de chat da OpenAI), para o verificador categórico Jev (D39, B3).
// Rota: `POST <prefixo>/chat/completions` (o cliente usa `baseURL = <simulador>/openrouter/api/v1`).
// Determinístico.
//
// Escolha devolvida:
// 1. o primeiro ROTEIRO que casar (`RoteiroOpenRouter`): `escolha` e `probabilidade`, ou um erro;
// 2. sem roteiro: a primeira opção listada no pedido, em `"opcoes": ["a", "b"]` (JSON) ou numa linha
//    `opções: a, b` / `opcoes: a | b`; sem opções, `sim`. Probabilidade 0,9.
// A probabilidade vai em `choices[0].logprobs.content[0]` (`logprob = ln(p)`), com as demais opções
// em `top_logprobs` dividindo o resto. O custo vem em `usage.cost`, como o OpenRouter informa.
import { hashCurto } from './anthropic'

type Json = Record<string, unknown>

export interface RoteiroOpenRouter {
  quando?: { contem?: string; modelo?: string }
  escolha?: string
  probabilidade?: number
  erro?: { status: number; mensagem?: string }
}

const ehObjeto = (valor: unknown): valor is Json =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

function textoDasMensagens(mensagens: unknown): string {
  if (!Array.isArray(mensagens)) return ''
  return mensagens
    .map((mensagem) => {
      if (!ehObjeto(mensagem)) return ''
      const conteudo = mensagem.content
      if (typeof conteudo === 'string') return conteudo
      if (Array.isArray(conteudo)) {
        return conteudo.map((parte) => (ehObjeto(parte) ? String(parte.text ?? '') : '')).join('\n')
      }
      return ''
    })
    .join('\n')
}

/** Opções listadas no pedido (ver o topo). */
export function opcoesDoPedido(texto: string): string[] {
  const emJson = texto.match(/"opcoes"\s*:\s*(\[[^\]]*\])/)
  if (emJson) {
    try {
      const lista = JSON.parse(emJson[1]!) as unknown
      if (Array.isArray(lista)) return lista.map(String).filter(Boolean)
    } catch {
      // segue para o formato em linha
    }
  }
  const emLinha = texto.match(/^\s*op(?:ç|c)(?:õ|o)es\s*:\s*(.+)$/im)
  if (emLinha) {
    return emLinha[1]!
      .split(/[|,]/)
      .map((opcao) => opcao.trim())
      .filter(Boolean)
  }
  return []
}

const json = (corpo: unknown, status = 200) => Response.json(corpo, { status })

export async function tratarOpenRouter(
  pedido: Request,
  caminho: string,
  roteiros: RoteiroOpenRouter[],
  numero: () => Promise<number>,
  agora: () => Date = () => new Date(),
): Promise<{ resposta: Response; chamada?: { modelo: string; entrada: number; saida: number } }> {
  if (pedido.method !== 'POST' || !caminho.endsWith('/chat/completions')) {
    return { resposta: json({ error: { code: 404, message: 'rota não simulada' } }, 404) }
  }
  let corpo: Json = {}
  try {
    const lido = (await pedido.json()) as unknown
    if (ehObjeto(lido)) corpo = lido
  } catch {
    // corpo vazio
  }
  const modelo = typeof corpo.model === 'string' ? corpo.model : ''
  if (!modelo || !Array.isArray(corpo.messages) || corpo.messages.length === 0) {
    return { resposta: json({ error: { code: 400, message: 'model e messages' } }, 400) }
  }
  const texto = textoDasMensagens(corpo.messages)
  const roteiro = roteiros.find(
    (r) =>
      (r.quando?.contem === undefined || texto.includes(r.quando.contem)) &&
      (r.quando?.modelo === undefined || r.quando.modelo === modelo),
  )
  if (roteiro?.erro) {
    return {
      resposta: json(
        { error: { code: roteiro.erro.status, message: roteiro.erro.mensagem ?? 'erro simulado' } },
        roteiro.erro.status,
      ),
    }
  }
  const opcoes = opcoesDoPedido(texto)
  const escolha = roteiro?.escolha ?? opcoes[0] ?? 'sim'
  const probabilidade = Math.min(Math.max(roteiro?.probabilidade ?? 0.9, 0.000001), 1)
  const outras = opcoes.filter((opcao) => opcao !== escolha)
  const resto = outras.length ? (1 - probabilidade) / outras.length : 0
  const entrada = Math.ceil(texto.length / 4)
  const saida = Math.max(1, Math.ceil(escolha.length / 4))
  const n = await numero()
  return {
    resposta: json({
      id: `gen-sim-${String(n).padStart(6, '0')}-${hashCurto(texto)}`,
      object: 'chat.completion',
      created: Math.floor(agora().getTime() / 1000),
      model: modelo,
      provider: 'simulador',
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: { role: 'assistant', content: escolha, refusal: null },
          logprobs: {
            content: [
              {
                token: escolha,
                logprob: Math.log(probabilidade),
                bytes: null,
                top_logprobs: [
                  { token: escolha, logprob: Math.log(probabilidade), bytes: null },
                  ...outras.map((opcao) => ({
                    token: opcao,
                    logprob: resto > 0 ? Math.log(resto) : -9999,
                    bytes: null,
                  })),
                ],
              },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: entrada,
        completion_tokens: saida,
        total_tokens: entrada + saida,
        // US$ 0,10 por milhão de tokens: número simulado, só para a conta de custo ter valor.
        cost: (entrada + saida) / 10_000_000,
      },
    }),
    chamada: { modelo, entrada, saida },
  }
}
