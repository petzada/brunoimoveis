// Parser da resposta com Citations (analise.md §4.1): junta o texto dos blocos e as citações de cada
// linha (a citação vem anexada ao bloco de texto que a gerou; uma linha pode ser partida em vários
// blocos e um bloco pode ter várias linhas). Devolve linhas `chave: valor` (ou `chave[]: item`) com
// as citações já no formato do contrato (`Citacao`: documento, página 1-based, trecho).
import type { Citacao } from '../contratos/dominio'

/** Bloco de texto da resposta da Messages API (só o que o parser lê). */
export interface BlocoDaResposta {
  type: string
  text?: string
  citations?: CitacaoDaApi[] | null
}

export interface CitacaoDaApi {
  type: string
  cited_text: string
  document_index: number
  start_block_index?: number
  end_block_index?: number
  start_page_number?: number
  start_char_index?: number
}

/**
 * Como os documentos foram enviados: `documentos[i]` é o documento de índice `i` no pedido, com o id
 * do contrato e a página (1-based) de cada bloco de conteúdo próprio (`paginas[bloco]`). O recorte de
 * documentos longos (§8) manda só algumas páginas, por isso o bloco não é a página.
 */
export interface MapaDoPedido {
  documentos: { id: string; paginas: number[] }[]
}

export interface LinhaCitada {
  chave: string
  /** `chave[]: item` (listas: processos, ônus, riscos). */
  lista: boolean
  valor: string
  citacoes: Citacao[]
}

/** Converte a citação da API para o contrato. `null` se não der para localizar o documento. */
export function citacaoDoContrato(citacao: CitacaoDaApi, mapa: MapaDoPedido): Citacao | null {
  const documento = mapa.documentos[citacao.document_index]
  if (!documento) return null
  let pagina = 1
  if (citacao.type === 'content_block_location' && citacao.start_block_index !== undefined) {
    pagina = documento.paginas[citacao.start_block_index] ?? citacao.start_block_index + 1
  } else if (citacao.type === 'page_location' && citacao.start_page_number !== undefined) {
    pagina = citacao.start_page_number
  }
  return { documentoId: documento.id, pagina, trecho: citacao.cited_text }
}

const mesmaCitacao = (a: Citacao, b: Citacao) =>
  a.documentoId === b.documentoId && a.pagina === b.pagina && a.trecho === b.trecho

/** Texto inteiro da resposta (para logs e respostas sem linhas). */
export function textoDaResposta(blocos: BlocoDaResposta[]): string {
  return blocos.map((bloco) => (bloco.type === 'text' ? (bloco.text ?? '') : '')).join('')
}

/**
 * Linhas da resposta com as citações de cada uma. Uma citação vale para toda linha que tenha algum
 * caractere do bloco citado.
 */
export function linhasComCitacoes(blocos: BlocoDaResposta[], mapa: MapaDoPedido): LinhaCitada[] {
  interface Pedaco {
    texto: string
    citacoes: Citacao[]
  }
  const linhas: Pedaco[] = [{ texto: '', citacoes: [] }]
  for (const bloco of blocos) {
    if (bloco.type !== 'text' || !bloco.text) continue
    const citacoes = (bloco.citations ?? [])
      .map((c) => citacaoDoContrato(c, mapa))
      .filter((c): c is Citacao => c !== null)
    const partes = bloco.text.split('\n')
    partes.forEach((parte, i) => {
      if (i > 0) linhas.push({ texto: '', citacoes: [] })
      const atual = linhas.at(-1)!
      atual.texto += parte
      // Um "\n" sozinho no fim do bloco não leva a citação para a linha seguinte.
      if (parte.trim() || (partes.length === 1 && citacoes.length)) {
        for (const citacao of citacoes) {
          if (!atual.citacoes.some((c) => mesmaCitacao(c, citacao))) atual.citacoes.push(citacao)
        }
      }
    })
  }

  const resultado: LinhaCitada[] = []
  for (const { texto, citacoes } of linhas) {
    const casada = texto
      .trim()
      .replace(/^[-*•]\s*/, '')
      .match(/^`?([a-z][a-z0-9_]*)(\[\])?`?\s*:\s*(.*)$/i)
    if (!casada) continue
    resultado.push({
      chave: casada[1]!.toLowerCase(),
      lista: casada[2] === '[]',
      valor: casada[3]!.trim(),
      citacoes,
    })
  }
  return resultado
}
