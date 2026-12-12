// Clientes de IA da frente B e o custo de cada chamada (analise.md §8). O endereço vem de
// `enderecoDaIa` (contrato): produção usa as APIs reais; local e testes, o simulador. Nos testes, o
// `fetch` do simulador em memória entra por `fetchDaIa` (nada sai para a rede, AGENTS.md regra 8).
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import type { AmbienteComum } from '../contratos/ambiente'
import { enderecoDaIa, type OperacaoDeIa } from '../contratos/ia'
import { custoEmDolares, MODELOS_DE_IA, type ModeloDeIA } from '../custo'
import type { CustoDeChamada } from '../db/analises'
import { temCpf } from './pii'

export { MODELOS_DE_IA }

/** Jev (D39) pelo OpenRouter, versão fixada (analise.md §5). */
export const MODELO_JEV = 'typesafe/jev-1.14'

export interface ClientesDaIa {
  anthropic: Anthropic
  openrouter: OpenAI
}

export type AmbienteDaIa = Pick<
  AmbienteComum,
  | 'AMBIENTE'
  | 'IA_REAL'
  | 'ANTHROPIC_BASE_URL'
  | 'OPENROUTER_BASE_URL'
  | 'ANTHROPIC_API_KEY'
  | 'OPENROUTER_API_KEY'
>

export function clientesDaIa(
  ambiente: AmbienteDaIa,
  fetchDaIa: typeof fetch = (entrada, init) => fetch(entrada, init),
): ClientesDaIa {
  if (!ambiente.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY ausente')
  return {
    anthropic: new Anthropic({
      apiKey: ambiente.ANTHROPIC_API_KEY,
      baseURL: enderecoDaIa(ambiente, 'anthropic'),
      fetch: fetchDaIa,
      maxRetries: 2,
    }),
    openrouter: new OpenAI({
      apiKey: ambiente.OPENROUTER_API_KEY ?? 'sem-chave',
      baseURL: enderecoDaIa(ambiente, 'openrouter'),
      fetch: fetchDaIa,
      maxRetries: 2,
    }),
  }
}

/** Chave da tabela de preços (`shared/custo`) pelo id do modelo. */
export function chaveDoModelo(modelo: string): ModeloDeIA {
  return modelo.includes('sonnet') ? 'sonnet' : 'haiku'
}

/** Uso da Messages API (só o que o custo lê). */
export interface UsoDaApi {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
}

/** Custo de uma resposta da Anthropic, pronto para o `custo_ia`. */
export function custoDaResposta(
  modelo: string,
  uso: UsoDaApi,
  operacao: OperacaoDeIa,
  opcoes: { lote?: boolean; analiseId?: string | null; imovelId?: string | null } = {},
): CustoDeChamada {
  const emCache = uso.cache_read_input_tokens ?? 0
  const tokensEntrada = uso.input_tokens + emCache + (uso.cache_creation_input_tokens ?? 0)
  return {
    provedor: 'anthropic',
    modelo,
    operacao,
    analiseId: opcoes.analiseId ?? null,
    imovelId: opcoes.imovelId ?? null,
    lote: opcoes.lote ?? false,
    tokensEntrada,
    tokensSaida: uso.output_tokens,
    tokensEmCache: emCache,
    custoUsd: custoEmDolares(
      chaveDoModelo(modelo),
      { tokensEntrada, tokensSaida: uso.output_tokens, tokensEmCache: emCache },
      { lote: opcoes.lote },
    ),
  }
}

/**
 * Guarda final (AGENTS.md regra 6): o que vai ao LLM não pode ter CPF. Se a máscara deixou passar
 * algo, a chamada não sai.
 */
export function conferirSemPii(pedido: unknown): void {
  if (temCpf(JSON.stringify(pedido))) {
    throw new Error('pedido ao LLM com CPF sem máscara: chamada bloqueada')
  }
}
