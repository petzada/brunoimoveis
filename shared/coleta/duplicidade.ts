// Duplicidade entre fontes (coleta.md §5): a mesma matrícula + cartório, ou o mesmo endereço
// normalizado + área ±5%, é o mesmo imóvel. Vira um imóvel canônico, e a fonte com edital tem
// prioridade (leiloeiro > Caixa CSV). Dentro de uma mesma fonte, a chave da fonte já identifica.
import type { FonteId } from '../contratos/dominio'

/** O que basta para comparar dois imóveis de fontes diferentes. */
export interface ImovelComparavel {
  fonteId: FonteId
  enderecoNormalizado: string | null
  uf: string
  cidade: string
  areaPrivativaM2: number | null
  areaTotalM2: number | null
  /** Da análise da matrícula (frente B); a Caixa CSV não traz. */
  numeroMatricula?: string | null
  cartorio?: string | null
  /** A fonte tem edital próprio deste imóvel (lote de leiloeiro, ou SFI já associado). */
  temEdital?: boolean
}

/** Tolerância de área para considerar o mesmo imóvel. */
export const TOLERANCIA_DE_AREA = 0.05

const soDigitos = (texto: string | null | undefined) => (texto ?? '').replace(/\D/g, '')
const chaveDeTexto = (texto: string | null | undefined) =>
  (texto ?? '').toUpperCase().replace(/\s+/g, ' ').trim()

function areasBatem(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return false
  return Math.abs(a - b) <= TOLERANCIA_DE_AREA * Math.max(a, b)
}

/** Os dois registros são o mesmo imóvel? Só compara fontes diferentes. */
export function mesmoImovel(a: ImovelComparavel, b: ImovelComparavel): boolean {
  if (a.fonteId === b.fonteId) return false
  const matriculaA = soDigitos(a.numeroMatricula)
  const matriculaB = soDigitos(b.numeroMatricula)
  if (matriculaA && matriculaB && chaveDeTexto(a.cartorio) && chaveDeTexto(b.cartorio)) {
    return (
      Number(matriculaA) === Number(matriculaB) &&
      chaveDeTexto(a.cartorio) === chaveDeTexto(b.cartorio)
    )
  }
  if (!a.enderecoNormalizado || a.enderecoNormalizado !== b.enderecoNormalizado) return false
  if (a.uf !== b.uf || chaveDeTexto(a.cidade) !== chaveDeTexto(b.cidade)) return false
  return (
    areasBatem(a.areaPrivativaM2, b.areaPrivativaM2) || areasBatem(a.areaTotalM2, b.areaTotalM2)
  )
}

/** Prioridade da fonte para ser o canônico: maior vence. Edital próprio pesa mais que a fonte. */
export function prioridade(imovel: Pick<ImovelComparavel, 'fonteId' | 'temEdital'>): number {
  const daFonte: Record<FonteId, number> = { mega: 2, frazao: 2, caixa: 1, upload: 0 }
  return (imovel.temEdital ? 10 : 0) + daFonte[imovel.fonteId]
}

export type DecisaoDeDuplicidade<T> =
  | { tipo: 'novo' }
  /** Já existe um canônico melhor ou igual: este vira link alternativo dele. */
  | { tipo: 'alternativo_de'; canonico: T }
  /** Este é melhor que o existente: vira o canônico, e o existente passa a alternativo. */
  | { tipo: 'substitui'; anterior: T }

/**
 * Decide o que fazer com um imóvel que ainda não existe na própria fonte, dados os candidatos de
 * outras fontes (mesma UF e cidade). Empate de prioridade: fica o que já existia.
 */
export function decidirDuplicidade<T extends ImovelComparavel>(
  novo: ImovelComparavel,
  candidatos: T[],
): DecisaoDeDuplicidade<T> {
  const iguais = candidatos.filter((candidato) => mesmoImovel(novo, candidato))
  if (iguais.length === 0) return { tipo: 'novo' }
  const melhor = iguais.reduce((a, b) => (prioridade(b) > prioridade(a) ? b : a))
  return prioridade(novo) > prioridade(melhor)
    ? { tipo: 'substitui', anterior: melhor }
    : { tipo: 'alternativo_de', canonico: melhor }
}
