// Custo das chamadas de IA (adaptado do Garimpo, D20). Regras puras: converte uso em dólares.
// A frente B grava o custo de cada chamada em `analise.custo_usd` e compara o total do dia com a
// premissa `custo_ia_alerta_usd_dia` (analise.md §7). Mudar um preço aqui muda só as contas novas.
//
// Fontes (conferidas em 2026-12-12 na tabela de preços da Anthropic; por milhão de tokens):
// - Claude Haiku 5.5 (`claude-haiku-5-5`), pedidos até 100 mil tokens: entrada US$ 0,10, leitura do
//   cache US$ 0,01, saída US$ 0,50. Acima de 100 mil tokens o preço é cinco vezes maior.
// - Claude Sonnet 5.5 (`claude-sonnet-5-5`): entrada US$ 2,00, leitura do cache US$ 0,10, saída
//   US$ 10,00.
// - Batch API: 50% de desconto sobre entrada e saída (modo `lote`, analise.md §3).
// - Jev (D39) pelo OpenRouter: o custo vem na resposta (`usage.cost`); não há tabela aqui.

export const MODELOS_DE_IA = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
} as const
export type ModeloDeIA = keyof typeof MODELOS_DE_IA

export interface TabelaDePreco {
  /** Dólares por milhão de tokens de entrada sem cache. */
  entrada: number
  /** Dólares por milhão de tokens de entrada lidos do cache. */
  entradaEmCache: number
  /** Dólares por milhão de tokens de saída. */
  saida: number
}

export const PRECOS: Record<ModeloDeIA, TabelaDePreco> = {
  haiku: { entrada: 0.1, entradaEmCache: 0.01, saida: 0.5 },
  sonnet: { entrada: 2, entradaEmCache: 0.1, saida: 10 },
}

/** Pedidos do Haiku acima deste tamanho custam `MULTIPLICADOR_HAIKU_LONGO` vezes mais. */
export const LIMITE_HAIKU_CURTO = 100_000
export const MULTIPLICADOR_HAIKU_LONGO = 5
/** Desconto da Batch API (fração do preço normal). */
export const FATOR_BATCH = 0.5

export interface UsoDoModelo {
  tokensEntrada: number
  tokensSaida: number
  /** Tokens de entrada lidos do cache (já incluídos em `tokensEntrada`). */
  tokensEmCache?: number
}

/** Custo estimado de um uso, em dólares. */
export function custoEmDolares(
  modelo: ModeloDeIA,
  uso: UsoDoModelo,
  opcoes: { lote?: boolean } = {},
): number {
  const preco = PRECOS[modelo]
  const multiplicador =
    (modelo === 'haiku' && uso.tokensEntrada > LIMITE_HAIKU_CURTO ? MULTIPLICADOR_HAIKU_LONGO : 1) *
    (opcoes.lote ? FATOR_BATCH : 1)
  const emCache = Math.min(uso.tokensEmCache ?? 0, uso.tokensEntrada)
  const semCache = uso.tokensEntrada - emCache
  return (
    ((semCache * preco.entrada + emCache * preco.entradaEmCache + uso.tokensSaida * preco.saida) *
      multiplicador) /
    1_000_000
  )
}

/** Soma dois usos. */
export function somarUso(a: UsoDoModelo, b: UsoDoModelo): UsoDoModelo {
  return {
    tokensEntrada: a.tokensEntrada + b.tokensEntrada,
    tokensSaida: a.tokensSaida + b.tokensSaida,
    tokensEmCache: (a.tokensEmCache ?? 0) + (b.tokensEmCache ?? 0),
  }
}

export const USO_ZERO: UsoDoModelo = { tokensEntrada: 0, tokensSaida: 0, tokensEmCache: 0 }

/** O custo do dia passou do limite? (premissa `custo_ia_alerta_usd_dia`) */
export function custoPassouDoLimite(custoDoDiaUsd: number, limiteUsd: number): boolean {
  return limiteUsd > 0 && custoDoDiaUsd > limiteUsd
}
