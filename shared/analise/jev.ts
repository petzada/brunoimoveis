// Verificador categórico Jev (D39, analise.md §5) pelo OpenRouter. *Choice* entre as opções do enum;
// o estado é `{ campo, pergunta_em_portugues, trechos_citados }` (trechos já mascarados). A
// probabilidade da escolha vem dos logprobs. O custo vem em `usage.cost`.
import type OpenAI from 'openai'
import type { VerificadorCategorico } from '../contratos/portas'
import type { CustoDeChamada } from '../db/analises'
import { CAMPOS } from './campos'
import { conferirSemPii, MODELO_JEV } from './ia'
import type { ChaveCampo } from '../contratos/analise'

/** Corta os trechos para o estado não crescer sem limite. */
const MAXIMO_POR_TRECHO = 2_000
const MAXIMO_DE_TRECHOS = 6

export class VerificadorJev implements VerificadorCategorico {
  constructor(
    private readonly cliente: OpenAI,
    private readonly aoCustar: (custo: CustoDeChamada) => void = () => {},
    private readonly modelo: string = MODELO_JEV,
  ) {}

  async verificar(
    campo: string,
    _valor: string,
    opcoes: string[],
    trechos: string[],
  ): Promise<{ escolha: string; probabilidade: number }> {
    // O valor do Haiku NÃO vai ao Jev: ele escolhe sem viés, e quem compara é o código.
    const estado = {
      campo,
      pergunta_em_portugues: CAMPOS[campo as ChaveCampo]?.pergunta ?? `Qual o valor de ${campo}?`,
      trechos_citados: trechos
        .slice(0, MAXIMO_DE_TRECHOS)
        .map((trecho) => trecho.slice(0, MAXIMO_POR_TRECHO)),
      opcoes,
    }
    const pedido = {
      model: this.modelo,
      messages: [
        {
          role: 'system' as const,
          content:
            'Escolha a opção que os trechos sustentam. Responda só com uma das opções, exatamente como escrita.',
        },
        { role: 'user' as const, content: JSON.stringify(estado) },
      ],
      logprobs: true,
      top_logprobs: Math.min(Math.max(opcoes.length, 1), 20),
      max_tokens: 16,
      temperature: 0,
    }
    conferirSemPii(pedido)
    const resposta = await this.cliente.chat.completions.create(pedido)
    const custo = (resposta.usage as { cost?: number } | undefined)?.cost ?? 0
    this.aoCustar({
      provedor: 'openrouter',
      modelo: this.modelo,
      operacao: 'jev',
      tokensEntrada: resposta.usage?.prompt_tokens ?? 0,
      tokensSaida: resposta.usage?.completion_tokens ?? 0,
      custoUsd: custo,
    })
    const escolhaBruta = (resposta.choices[0]?.message.content ?? '').trim()
    const escolha = opcoes.find((opcao) => opcao === escolhaBruta) ?? escolhaBruta
    return { escolha, probabilidade: probabilidadeDa(escolha, resposta) }
  }
}

/** Probabilidade da escolha pelos logprobs do primeiro token; sem logprobs, 0 (conservador). */
function probabilidadeDa(escolha: string, resposta: OpenAI.Chat.Completions.ChatCompletion): number {
  const primeiro = resposta.choices[0]?.logprobs?.content?.[0]
  if (!primeiro) return 0
  const daEscolha =
    primeiro.top_logprobs?.find((item) => item.token.trim() === escolha) ??
    (primeiro.token.trim() === escolha ? primeiro : undefined)
  if (!daEscolha) return 0
  return Math.min(1, Math.max(0, Math.exp(daEscolha.logprob)))
}
