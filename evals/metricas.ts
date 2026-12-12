// Métricas das suites (analise.md §9), puras para poderem ser testadas sem IA.
import { CAMPOS_CATEGORICOS, CHAVES_CAMPO, type CamposAnalise, type ChaveCampo } from '../shared/contratos/analise'
import { tipoConferido } from '../shared/analise/campos'
import { valorNoTrecho } from '../shared/analise/conferencia'
import type { DecisaoDoJev } from './caso'

const ehCategorico = (chave: string) => (CAMPOS_CATEGORICOS as readonly string[]).includes(chave)
const ehLista = (chave: string) => chave === 'processos_citados' || chave === 'onus_matricula'
const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const fracaoDe = (acertos: number, total: number) => (total === 0 ? 1 : acertos / total)

/** Valor final como a ficha vê ("nao_informado" de enum conta como não informado). */
const valorFinal = (campos: CamposAnalise, chave: ChaveCampo) => {
  const valor = campos[chave].valor
  return valor === 'nao_informado' ? null : valor
}

/** Acerto nos campos de valor (texto, números, datas): igualdade exata. */
export function acertoDosValores(campos: CamposAnalise, esperado: Record<string, unknown>): number {
  const chaves = CHAVES_CAMPO.filter((c) => !ehCategorico(c) && !ehLista(c) && c in esperado)
  return fracaoDe(chaves.filter((c) => igual(valorFinal(campos, c), esperado[c])).length, chaves.length)
}

/** Acurácia nos categóricos. */
export function acertoDosCategoricos(campos: CamposAnalise, esperado: Record<string, unknown>): number {
  const chaves = CAMPOS_CATEGORICOS.filter((c) => c in esperado)
  return fracaoDe(chaves.filter((c) => igual(valorFinal(campos, c), esperado[c])).length, chaves.length)
}

/** F1 das listas (processos, ônus): item igual = mesmo tipo/número e mesma situação. */
export function f1DasListas(campos: CamposAnalise, esperado: Record<string, unknown>): number {
  let verdadeiros = 0
  let previstos = 0
  let reais = 0
  for (const chave of ['processos_citados', 'onus_matricula'] as const) {
    const chaveDoItem = (item: Record<string, unknown>) =>
      chave === 'processos_citados' ? String(item.numero) : `${String(item.tipo)}|${String(item.baixado)}`
    const previstosDaChave = ((campos[chave].valor ?? []) as unknown as Record<string, unknown>[]).map(chaveDoItem)
    const reaisDaChave = ((esperado[chave] ?? []) as Record<string, unknown>[]).map(chaveDoItem)
    previstos += previstosDaChave.length
    reais += reaisDaChave.length
    verdadeiros += previstosDaChave.filter((item) => reaisDaChave.includes(item)).length
  }
  if (previstos === 0 && reais === 0) return 1
  const precisao = fracaoDe(verdadeiros, previstos)
  const recall = fracaoDe(verdadeiros, reais)
  return precisao + recall === 0 ? 0 : (2 * precisao * recall) / (precisao + recall)
}

/** % de campos informados com citação cujo trecho contém o valor (números e datas conferidos). */
export function citacoesComValor(campos: CamposAnalise): number {
  const informados = CHAVES_CAMPO.filter((c) => campos[c].status !== 'nao_informado')
  const bons = informados.filter((chave) => {
    const campo = campos[chave]
    if (campo.citacoes.length === 0) return false
    const tipo = tipoConferido(chave)
    if (!tipo) return true
    return campo.citacoes.some((citacao) =>
      valorNoTrecho(tipo, campo.valor as number | string, citacao.trecho),
    )
  })
  return fracaoDe(bons.length, informados.length)
}

/** % de campos `nao_verificado` (meta ≤ 5%). */
export function taxaNaoVerificado(campos: CamposAnalise): number {
  return CHAVES_CAMPO.filter((c) => campos[c].status === 'nao_verificado').length / CHAVES_CAMPO.length
}

/**
 * Jev: detecção = erros categóricos do Haiku em que o Jev discordou (ou ficou abaixo do limiar);
 * falso alarme = acertos do Haiku em que o Jev discordou (ou ficou abaixo do limiar).
 */
export function desempenhoDoJev(
  extraido: Partial<Record<ChaveCampo, unknown>>,
  esperado: Record<string, unknown>,
  decisoes: DecisaoDoJev[],
  limiar: number,
): { erros: number; detectados: number; acertos: number; alarmes: number } {
  const resultado = { erros: 0, detectados: 0, acertos: 0, alarmes: 0 }
  for (const decisao of decisoes) {
    const disse = extraido[decisao.campo as ChaveCampo]
    if (!(decisao.campo in esperado) || disse === null || disse === 'nao_informado') continue
    const contestou = decisao.escolha !== disse || decisao.probabilidade < limiar
    if (igual(disse, esperado[decisao.campo])) {
      resultado.acertos++
      if (contestou) resultado.alarmes++
    } else {
      resultado.erros++
      if (contestou) resultado.detectados++
    }
  }
  return resultado
}

/** Recall dos riscos anotados. */
export function recallDosRiscos(codigos: string[], anotados: string[]): number {
  return fracaoDe(anotados.filter((codigo) => codigos.includes(codigo)).length, anotados.length)
}
