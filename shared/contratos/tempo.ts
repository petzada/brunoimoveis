// Convenções de tempo. No banco: ISO 8601 em UTC (contratos.md). Exibição: America/Sao_Paulo.
export const MINUTO_MS = 60_000
export const HORA_MS = 60 * MINUTO_MS
export const DIA_MS = 24 * HORA_MS

export const FUSO_DE_EXIBICAO = 'America/Sao_Paulo'
/** São Paulo não tem horário de verão desde 2019: UTC−3 fixo (usado pelo agendador do motor). */
export const DESLOCAMENTO_DE_SAO_PAULO_MS = -3 * HORA_MS

/** Instante em ISO 8601 UTC, como vai para o banco. */
export function iso(data: Date | number = Date.now()): string {
  return new Date(data).toISOString()
}
