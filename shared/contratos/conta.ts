// Papéis (D35) e identificação do usuário. Fonte única: mudar aqui é tarefa serial.
export const PAPEIS = ['usuario', 'especialista', 'fundador'] as const
/**
 * - `fundador`: tudo.
 * - `especialista` (Bruno): premissas, revisões de campos, glossário, convites e lista de espera.
 *   Não vê pagamentos nem o perfil financeiro dos usuários.
 * - `usuario`: o produto.
 */
export type Papel = (typeof PAPEIS)[number]

const ORDEM: Record<Papel, number> = { usuario: 0, especialista: 1, fundador: 2 }

/** O papel `tem` alcança o nível `exigido`? (fundador ⊃ especialista ⊃ usuario) */
export function papelAlcanca(tem: Papel, exigido: Papel): boolean {
  return ORDEM[tem] >= ORDEM[exigido]
}

export function ehPapel(valor: unknown): valor is Papel {
  return typeof valor === 'string' && (PAPEIS as readonly string[]).includes(valor)
}

/** Promessa ao titular (operacao.md §4, textos legais): a conta some em até 24 h depois do pedido. */
export const PRAZO_MAXIMO_DA_EXCLUSAO_MS = 24 * 60 * 60 * 1000
/** De quanto em quanto tempo a manutenção apaga as contas vencidas (motor/src/registro.ts). */
export const INTERVALO_DA_EXCLUSAO_MS = 15 * 60 * 1000
/**
 * Prazo entre o pedido e `apagar_em` (quando a manutenção pode apagar; entrar antes disso cancela).
 * Com a manutenção das contas a cada 15 min, a remoção acontece até 24 h depois do pedido.
 */
export const PRAZO_EXCLUSAO_MS = PRAZO_MAXIMO_DA_EXCLUSAO_MS - INTERVALO_DA_EXCLUSAO_MS
