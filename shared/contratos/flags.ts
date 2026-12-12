// Flags (D44): tabela `flag` no D1, editável pelo fundador no painel. Fonte única: mudar aqui é
// tarefa serial. Leitura e gravação em `shared/flags`.
import { FONTES_COLETADAS, type FonteColetada } from './dominio'

export type ChaveFlag =
  | 'trava_convite'
  | 'jev_verificador'
  | `fotos_so_link_${FonteColetada}`
  | 'beta_fechado'
  | 'whatsapp_alertas'
  | `coletor_${FonteColetada}`
  | 'transcricao_llm'

export const CHAVES_FLAG: readonly ChaveFlag[] = [
  'trava_convite',
  'jev_verificador',
  ...FONTES_COLETADAS.map((fonte) => `fotos_so_link_${fonte}` as const),
  'beta_fechado',
  'whatsapp_alertas',
  ...FONTES_COLETADAS.map((fonte) => `coletor_${fonte}` as const),
  // Transcrição de páginas escaneadas pelo Claude Haiku (analise.md §2). Nasce desligada: a imagem
  // da página vai sem máscara (pedido #52, aguardando o fundador). Semente na migration 0006.
  'transcricao_llm',
]

/**
 * Flags acrescentadas depois da migration 0002 (que é congelada: `sqlDasSementes` gera só as dela):
 * chave → migration que semeia.
 */
export const FLAGS_DE_MIGRATIONS_POSTERIORES: Partial<Record<ChaveFlag, string>> = {
  transcricao_llm: '0006',
}

/** Flags iniciais ligadas (plano, T0 item 5); todas as outras nascem desligadas. */
export const FLAGS_LIGADAS_NO_INICIO: readonly ChaveFlag[] = [
  'trava_convite',
  'beta_fechado',
  'coletor_caixa',
]

/** Escopo opcional de uma flag (ex.: liberar só para alguns usuários). Sem escopo: vale para todos. */
export interface EscopoFlag {
  usuarioIds?: string[]
}
