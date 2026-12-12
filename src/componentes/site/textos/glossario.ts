// Glossário público `/glossario` e `/glossario/[termo]` (frente I1, fatia 5; F7, interface.md §1).
// Funções puras sobre os termos publicados: índice A–Z e busca sem acento. A leitura do banco fica em
// `glossario-dados.ts`. A tela aguarda o mockup `fatia5-conta-perfis-glossario-painel.html` (D31).
import type { TermoGlossario } from '@shared/contratos/conteudo'

export const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

/** Sem acento e em minúsculas, para comparar ("Imissão" e "imissao" são iguais). */
export function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Letra do índice de um termo: a inicial sem acento; número ou símbolo vai para `#`. */
export function letraDoTermo(termo: string): string {
  const inicial = semAcento(termo.trim()).charAt(0).toUpperCase()
  return LETRAS.includes(inicial) ? inicial : '#'
}

export interface LetraDoIndice {
  letra: string
  /** Termos da letra, na ordem em que vieram (o banco já ordena). Vazio = letra apagada. */
  termos: TermoGlossario[]
}

/** As 26 letras (e `#` no fim, só se houver termo fora de A–Z), cada uma com os seus termos. */
export function indiceAlfabetico(termos: readonly TermoGlossario[]): LetraDoIndice[] {
  const porLetra = new Map<string, TermoGlossario[]>(LETRAS.map((letra) => [letra, []]))
  for (const termo of termos) {
    const letra = letraDoTermo(termo.termo)
    if (!porLetra.has(letra)) porLetra.set(letra, [])
    porLetra.get(letra)!.push(termo)
  }
  return [...porLetra].map(([letra, lista]) => ({ letra, termos: lista }))
}

/**
 * Busca sem acento e sem diferenciar maiúsculas, no nome do termo e na explicação curta. Os que batem
 * no nome vêm antes. Consulta vazia devolve tudo.
 */
export function buscarNoGlossario(
  termos: readonly TermoGlossario[],
  consulta: string,
): TermoGlossario[] {
  const alvo = semAcento(consulta).replace(/\s+/g, ' ').trim()
  if (!alvo) return [...termos]
  const noNome: TermoGlossario[] = []
  const noCurto: TermoGlossario[] = []
  for (const termo of termos) {
    if (semAcento(termo.termo).includes(alvo)) noNome.push(termo)
    else if (semAcento(termo.curto).includes(alvo)) noCurto.push(termo)
  }
  return [...noNome, ...noCurto]
}
