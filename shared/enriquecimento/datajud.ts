// Cliente da API pública do DataJud (CNJ), D.3 (mercado.md §3 e §5, D43).
//
// `POST {base}/api_publica_{tribunal}/_search`, com `Authorization: APIKey {DATAJUD_API_KEY}` (a
// chave pública do CNJ, guardada como segredo) e a busca pelo número (os 20 dígitos). Nunca por nome
// ou CPF. A base vem de `enderecoDoServico(env, 'datajud')`: produção no oficial; local e testes no
// simulador.
//
// Resultado (`ConsultaDatajud`), separando o que é do processo do que é do tribunal:
// - 200 com hits → `encontrado` (classe, último movimento e data, do grau com o movimento mais novo);
// - 200 sem hits → `nao_encontrado` (inexistente ou sigiloso: o tribunal respondeu);
// - 5xx, 429, tempo esgotado, rede, corpo fora do formato, alias que o DataJud não conhece (404) ou
//   número sem tribunal no DataJud → `tribunal_indisponivel`, que **não** é processo inexistente: a
//   gravação mantém a última resposta boa e a rotina tenta de novo.
import type { AmbienteComum } from '../contratos/ambiente'
import {
  digitosDoNumeroCnj,
  enderecoDoServico,
  numeroCnjCanonico,
  respostaDatajudSchema,
  type ConsultaDatajud,
  type RespostaDatajud,
} from '../contratos/mercado'
import { tribunalDoNumeroCnj } from './cnj'

/** Tempo máximo de uma consulta. O tribunal lento conta como indisponível e volta na próxima rodada. */
export const TEMPO_LIMITE_DATAJUD_MS = 15_000

export interface DependenciasDoDatajud {
  ambiente: Pick<
    AmbienteComum,
    'AMBIENTE' | 'DATAJUD_BASE_URL' | 'OPENCAGE_BASE_URL' | 'DATAJUD_API_KEY'
  >
  /** `fetch` (o do simulador em memória nos testes). */
  fetch?: typeof fetch
  tempoLimiteMs?: number
}

const indisponivel = (tribunal: string | null, erro: string): ConsultaDatajud => ({
  situacao: 'tribunal_indisponivel',
  tribunal,
  erro: erro.slice(0, 500),
})

/** Data do DataJud em ISO 8601 com fuso (o contrato exige); `null` se não der para ler. */
export function dataIsoDoDatajud(texto: string | undefined | null): string | null {
  if (!texto) return null
  const limpo = texto.trim()
  // Sem fuso, o DataJud manda horário de Brasília (ex.: `2023-05-10T10:22:33`).
  const comFuso = /([zZ]|[+-]\d{2}:?\d{2})$/.test(limpo)
    ? limpo
    : /^\d{4}-\d{2}-\d{2}$/.test(limpo)
      ? `${limpo}T00:00:00-03:00`
      : `${limpo}-03:00`
  const data = new Date(comFuso)
  return Number.isNaN(data.getTime()) ? null : data.toISOString()
}

/**
 * O processo como a ficha mostra, a partir da resposta do `_search`. Com mais de um hit (um por grau
 * ou sistema), vale o que tem o movimento mais novo; os movimentos podem vir fora de ordem.
 */
export function resumirResposta(tribunal: string, resposta: RespostaDatajud): ConsultaDatajud {
  const hits = resposta.hits.hits
  if (hits.length === 0) return { situacao: 'nao_encontrado', tribunal }
  let melhor: { classe: string | null; movimento: string | null; em: string | null } | null = null
  for (const hit of hits) {
    const fonte = hit._source
    let movimento: string | null = null
    let em: string | null = null
    for (const item of fonte.movimentos ?? []) {
      const quando = dataIsoDoDatajud(item.dataHora)
      if (quando && (!em || quando > em)) {
        em = quando
        movimento = item.nome.trim() || null
      }
    }
    const candidato = { classe: fonte.classe?.nome?.trim() || null, movimento, em }
    if (!melhor || (candidato.em ?? '') > (melhor.em ?? '')) melhor = candidato
  }
  return {
    situacao: 'encontrado',
    tribunal,
    classe: melhor!.classe,
    ultimoMovimento: melhor!.movimento ? melhor!.movimento.slice(0, 300) : null,
    ultimoMovimentoEm: melhor!.em,
  }
}

/**
 * Começo do `erro` de `tribunal_indisponivel` quando o DataJud recusa a chave (401/403): o CNJ troca a
 * chave pública de tempos em tempos. O enriquecimento alerta a equipe (`datajud_chave`).
 */
export const MOTIVO_CHAVE_RECUSADA = 'chave do DataJud recusada'

/**
 * Consulta um processo no DataJud pelo número CNJ (com ou sem máscara). Não lança por erro do
 * tribunal (vira `tribunal_indisponivel`); lança só por configuração (sem `DATAJUD_API_KEY`, base
 * local vazia) ou número que não é CNJ, que são erros de quem chama.
 */
export async function consultarDatajud(
  numero: string,
  dependencias: DependenciasDoDatajud,
): Promise<ConsultaDatajud> {
  const canonico = numeroCnjCanonico(numero)
  if (!canonico) throw new Error('consultarDatajud: o número não está no padrão CNJ')
  const chave = dependencias.ambiente.DATAJUD_API_KEY
  if (!chave) throw new Error('DATAJUD_API_KEY ausente: configure a chave pública do CNJ')
  const base = enderecoDoServico(dependencias.ambiente, 'datajud')

  const tribunal = tribunalDoNumeroCnj(canonico)
  if (!tribunal) return indisponivel(null, 'segmento J.TR sem índice no DataJud')

  const buscar = dependencias.fetch ?? fetch
  let resposta: Response
  try {
    resposta = await buscar(`${base}/api_publica_${tribunal}/_search`, {
      method: 'POST',
      headers: { authorization: `APIKey ${chave}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        query: { match: { numeroProcesso: digitosDoNumeroCnj(canonico) } },
      }),
      signal: AbortSignal.timeout(dependencias.tempoLimiteMs ?? TEMPO_LIMITE_DATAJUD_MS),
    })
  } catch (erro) {
    const nome = erro instanceof Error ? erro.name : ''
    return indisponivel(
      tribunal,
      nome === 'TimeoutError' || nome === 'AbortError'
        ? 'tempo esgotado'
        : `falha de rede: ${erro instanceof Error ? erro.message : String(erro)}`,
    )
  }

  if (resposta.status === 404) {
    await resposta.body?.cancel()
    return indisponivel(tribunal, 'índice do tribunal não encontrado no DataJud (404)')
  }
  if (!resposta.ok) {
    await resposta.body?.cancel()
    const motivo =
      resposta.status === 401 || resposta.status === 403
        ? MOTIVO_CHAVE_RECUSADA
        : resposta.status === 429
          ? 'limite de consultas do DataJud'
          : 'tribunal fora do ar'
    return indisponivel(tribunal, `${motivo} (HTTP ${resposta.status})`)
  }

  let corpo: unknown
  try {
    corpo = await resposta.json()
  } catch {
    return indisponivel(tribunal, 'resposta do DataJud não é JSON')
  }
  const lida = respostaDatajudSchema.safeParse(corpo)
  if (!lida.success) return indisponivel(tribunal, 'resposta do DataJud fora do formato esperado')
  return resumirResposta(tribunal, lida.data)
}
