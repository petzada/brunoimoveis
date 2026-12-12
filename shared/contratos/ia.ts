// Para onde vão as chamadas de IA (operacao.md §1). Regra 8 do AGENTS.md: nenhum teste chama a API
// real. Em produção, sempre os provedores reais; no local, o simulador (`pnpm dev:simulador`), a não
// ser com `IA_REAL=1`; nos testes, o `ANTHROPIC_BASE_URL`/`OPENROUTER_BASE_URL` fictício do
// vitest.config.mts, com o `fetch` do simulador em memória (`simulador/src/memoria.ts`).
// Fonte única: mudar aqui é tarefa serial.
import type { AmbienteComum } from './ambiente'

export type ProvedorDeIa = 'anthropic' | 'openrouter'

/** Para que foi a chamada (`custo_ia.operacao`). */
export const OPERACOES_DE_IA = [
  'transcricao', // página escaneada (Haiku)
  'extracao', // campos com citação (Haiku, lote ou imediato)
  'reextracao', // campo divergente (Sonnet)
  'jev', // verificador categórico (OpenRouter)
  'riscos', // riscos e resumo (Sonnet)
  'chat', // F14
] as const
export type OperacaoDeIa = (typeof OPERACOES_DE_IA)[number]

/** Endereço oficial de cada provedor (o que o SDK usa sem `baseURL`). */
export const ENDERECO_OFICIAL_DA_IA: Record<ProvedorDeIa, string> = {
  anthropic: 'https://api.anthropic.com',
  openrouter: 'https://openrouter.ai/api/v1',
}

type AmbienteDaIa = Pick<
  AmbienteComum,
  'AMBIENTE' | 'IA_REAL' | 'ANTHROPIC_BASE_URL' | 'OPENROUTER_BASE_URL'
>

/** A IA é a real? Produção sempre; local só com `IA_REAL=1`. */
export function iaReal(ambiente: Pick<AmbienteComum, 'AMBIENTE' | 'IA_REAL'>): boolean {
  return ambiente.AMBIENTE !== 'local' || ambiente.IA_REAL === '1'
}

/**
 * `baseURL` do cliente (`new Anthropic({ baseURL })`, `new OpenAI({ baseURL })`).
 *
 * - IA real: o endereço oficial, ignorando qualquer `*_BASE_URL` (um `.dev.vars` esquecido
 *   apontando para o simulador não engana a produção).
 * - Local sem `IA_REAL=1`: o `*_BASE_URL` (simulador). Se faltar, lança: melhor falhar do que gastar
 *   dinheiro ou mandar documento para fora sem querer.
 */
export function enderecoDaIa(ambiente: AmbienteDaIa, provedor: ProvedorDeIa): string {
  if (iaReal(ambiente)) return ENDERECO_OFICIAL_DA_IA[provedor]
  const local =
    provedor === 'anthropic' ? ambiente.ANTHROPIC_BASE_URL : ambiente.OPENROUTER_BASE_URL
  if (!local) {
    const variavel = provedor === 'anthropic' ? 'ANTHROPIC_BASE_URL' : 'OPENROUTER_BASE_URL'
    throw new Error(
      `${variavel} vazio no ambiente local: aponte para o simulador (veja .dev.vars.example) ou use IA_REAL=1.`,
    )
  }
  return local
}
