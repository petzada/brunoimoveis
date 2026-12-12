// Regras de linguagem comuns aos testes do conteúdo da frente G (PRD 4.5, analise.md §6, D37).

/** Linguagem de recomendação de compra, proibida em todo texto do produto. */
export const LINGUAGEM_PROIBIDA =
  /recomend|\bcompre\b|bom neg[oó]cio|vale a pena|oportunidade imperd|garantid[oa] de lucro|lucro certo/i

/** Nomes de leiloeiros (D37: nunca exibimos a marca de leiloeiros). */
export const NOMES_DE_LEILOEIROS = /mega ?leil|fraz[aã]o|zukerman|pestana|sold ?leil/i

/** Sinais de dado pessoal que não pode ir para conteúdo versionado (D38). */
export const DADO_PESSOAL = /\d{3}\.\d{3}\.\d{3}-\d{2}|\bCPF:\s*\d/

/** Devolve os trechos de `texto` que casam com `padrao` (para a mensagem do teste). */
export function achados(texto: string, padrao: RegExp): string[] {
  const global = new RegExp(
    padrao.source,
    padrao.flags.includes('g') ? padrao.flags : `${padrao.flags}g`,
  )
  return [...texto.matchAll(global)].map((m) => m[0])
}
