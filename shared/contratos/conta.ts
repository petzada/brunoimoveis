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

/** Prazo entre o pedido de exclusão e a remoção pela manutenção (operacao.md §4: até 24 h). */
export const PRAZO_EXCLUSAO_MS = 24 * 60 * 60 * 1000
