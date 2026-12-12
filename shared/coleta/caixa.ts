// Coletor da Caixa (coleta.md §2.1, spikes S1): o CSV público por UF, uma requisição por UF, com
// o robots.txt lido antes. Os editais SFI (§2.2) são do indexador (A3); a matrícula entra como
// documento esperado e é baixada pela fila `documentos` (A2).
import type { ImovelBruto, Modalidade } from '../contratos/dominio'
import type { Coletor, ContextoColeta } from '../contratos/portas'
import {
  centavosDeDecimalBr,
  dataBr,
  fracaoDePercentual,
  idCaixa13,
  semAcento,
  simOuNao,
} from './numeros'
import { criarLeitorDeRobots, permitidoPeloRobots, type LeitorDeRobots } from './robots'

export const BASE_CAIXA = 'https://venda-imoveis.caixa.gov.br'
export const COMITENTE_CAIXA = 'Caixa Econômica Federal'

export const urlDoCsv = (uf: string) => `${BASE_CAIXA}/listaweb/Lista_imoveis_${uf}.csv`
export const urlDaMatricula = (uf: string, id13: string) =>
  `${BASE_CAIXA}/editais/matricula/${uf}/${id13}.pdf`
const urlDoDetalhe = (id: string) => `${BASE_CAIXA}/sistema/detalhe-imovel.asp?hdnimovel=${id}`

/** Colunas do CSV pelo cabeçalho sem acento e em minúsculas (a ordem pode mudar sem quebrar). */
const COLUNAS = {
  id: /^n.? do imovel$/,
  uf: /^uf$/,
  cidade: /^cidade$/,
  bairro: /^bairro$/,
  endereco: /^endereco$/,
  preco: /^preco$/,
  avaliacao: /^valor de avaliacao$/,
  desconto: /^desconto$/,
  financiamento: /^financiamento$/,
  descricao: /^descricao$/,
  modalidade: /^modalidade de venda$/,
  link: /^link de acesso$/,
} as const
export type ColunaCsvCaixa = keyof typeof COLUNAS
export type LinhaCsvCaixa = Record<ColunaCsvCaixa, string>

export class FormatoInesperado extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'FormatoInesperado'
  }
}

/** Mapa dos bytes 0x80–0x9F do windows-1252 (o resto coincide com o Latin-1). */
export const CP1252_80_9F = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f' + '\u0090‘’“”•–—˜™š›œ\u009džŸ'

/** Decodifica o CSV (windows-1252). Usa o `TextDecoder` do runtime e, se faltar, a tabela acima. */
export function decodificarCsv(bytes: ArrayBuffer | Uint8Array): string {
  const dados = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  try {
    return new TextDecoder('windows-1252').decode(dados)
  } catch {
    let texto = ''
    for (const byte of dados) {
      texto += byte >= 0x80 && byte <= 0x9f ? CP1252_80_9F[byte - 0x80] : String.fromCharCode(byte)
    }
    return texto
  }
}

/** Separa uma linha por `;`, respeitando aspas (o CSV atual não usa, mas pode passar a usar). */
function campos(linha: string): string[] {
  const saida: string[] = []
  let atual = ''
  let entreAspas = false
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i]
    // Aspas só abrem no começo do campo (o CSV da Caixa não usa aspas: uma `"` solta no meio de uma
    // descrição, como `Sala 2"`, não pode engolir os `;` seguintes e desalinhar as colunas).
    if (c === '"' && (entreAspas || atual.trim() === '')) {
      if (entreAspas && linha[i + 1] === '"') {
        atual += '"'
        i++
      } else entreAspas = !entreAspas
    } else if (c === ';' && !entreAspas) {
      saida.push(atual)
      atual = ''
    } else atual += c
  }
  saida.push(atual)
  return saida.map((campo) => campo.trim())
}

const chaveDoCabecalho = (texto: string) =>
  semAcento(texto).toLowerCase().replace(/\s+/g, ' ').trim()

export interface CsvCaixa {
  /** Data de geração da linha de título (`aaaa-mm-dd`), se houver. */
  dataGeracao: string | null
  linhas: LinhaCsvCaixa[]
}

/**
 * Lê o CSV: pula linhas em branco, guarda a data de geração da linha de título, acha o cabeçalho e
 * faz `trim` em todos os campos. Linhas vazias no meio ou no fim são ignoradas.
 */
export function lerCsvCaixa(texto: string): CsvCaixa {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/)
  let dataGeracao: string | null = null
  let indiceCabecalho = -1
  for (let i = 0; i < Math.min(linhas.length, 10); i++) {
    const partes = campos(linhas[i] ?? '')
    const chaves = partes.map(chaveDoCabecalho)
    if (chaves.some((chave) => COLUNAS.id.test(chave))) {
      indiceCabecalho = i
      break
    }
    const posicao = chaves.findIndex((chave) => chave.startsWith('data de geracao'))
    if (posicao >= 0) dataGeracao = dataBr(partes[posicao + 1] ?? '')
  }
  if (indiceCabecalho < 0) throw new FormatoInesperado('CSV da Caixa sem a linha de cabeçalho')

  const cabecalho = campos(linhas[indiceCabecalho]!).map(chaveDoCabecalho)
  const posicoes = {} as Record<ColunaCsvCaixa, number>
  for (const [coluna, padrao] of Object.entries(COLUNAS) as [ColunaCsvCaixa, RegExp][]) {
    const posicao = cabecalho.findIndex((chave) => padrao.test(chave))
    if (posicao < 0) throw new FormatoInesperado(`CSV da Caixa sem a coluna "${coluna}"`)
    posicoes[coluna] = posicao
  }

  const saida: LinhaCsvCaixa[] = []
  for (const linha of linhas.slice(indiceCabecalho + 1)) {
    if (!linha.trim()) continue
    const partes = campos(linha)
    if (partes.every((parte) => !parte)) continue
    const registro = {} as LinhaCsvCaixa
    for (const coluna of Object.keys(posicoes) as ColunaCsvCaixa[]) {
      registro[coluna] = partes[posicoes[coluna]] ?? ''
    }
    saida.push(registro)
  }
  return { dataGeracao, linhas: saida }
}

/** `Modalidade de venda` do CSV → modalidade do contrato (`outra` se aparecer uma nova). */
export function modalidadeDaCaixa(texto: string): Modalidade {
  const chave = semAcento(texto).toLowerCase().replace(/\s+/g, ' ').trim()
  if (chave.startsWith('leilao sfi')) return 'leilao_sfi'
  if (chave === 'licitacao aberta') return 'licitacao_aberta'
  if (chave === 'venda direta online') return 'venda_direta_online'
  if (chave === 'venda online') return 'venda_online'
  return 'outra'
}

/** Resultado de normalizar uma linha: o imóvel, ou o motivo de não ter conseguido. */
export type LinhaNormalizada = { ok: true; imovel: ImovelBruto } | { ok: false; motivo: string }

/** Linha do CSV → `ImovelBruto` (coleta.md §2.1). */
export function normalizarLinhaCaixa(linha: LinhaCsvCaixa, ufPedida: string): LinhaNormalizada {
  const id13 = idCaixa13(linha.id)
  if (!id13) return { ok: false, motivo: 'ID do imóvel inválido' }
  const uf = (linha.uf || ufPedida).toUpperCase()
  if (!/^[A-Z]{2}$/.test(uf)) return { ok: false, motivo: 'UF inválida' }
  if (!linha.cidade) return { ok: false, motivo: 'sem cidade' }

  // O link vai para um `href` que a pessoa clica: só `https` no domínio da Caixa. Qualquer outro
  // (esquema `javascript:`, outro domínio, texto quebrado) vira a página de detalhe montada pelo ID.
  let linkOficial = urlDoDetalhe(id13)
  try {
    if (linha.link) {
      const link = new URL(linha.link)
      if (link.protocol === 'https:' && link.host === new URL(BASE_CAIXA).host) {
        linkOficial = link.toString()
      }
    }
  } catch {
    // Link estranho: fica o da página de detalhe.
  }

  const opcional = <T>(valor: T | null | undefined) => (valor === null ? undefined : valor)
  return {
    ok: true,
    imovel: {
      fonte: 'caixa',
      chaveFonte: id13,
      uf,
      cidade: linha.cidade,
      bairro: linha.bairro || undefined,
      endereco: linha.endereco,
      descricao: linha.descricao || undefined,
      modalidade: modalidadeDaCaixa(linha.modalidade),
      precoCentavos: opcional(centavosDeDecimalBr(linha.preco)),
      avaliacaoCentavos: opcional(centavosDeDecimalBr(linha.avaliacao)),
      descontoFracao: opcional(fracaoDePercentual(linha.desconto)),
      aceitaFinanciamento: simOuNao(linha.financiamento),
      comitente: COMITENTE_CAIXA,
      linkOficial,
      documentos: [{ tipo: 'matricula', url: urlDaMatricula(uf, id13) }],
      fotos: [],
      natureza: 'extrajudicial',
    },
  }
}

/** Robots.txt da Caixa: lido antes de tudo; sem permissão para o CSV, a coleta não acontece. */
export class RobotsNaoPermite extends Error {
  constructor(caminho: string) {
    super(`robots.txt não permite ${caminho}`)
    this.name = 'RobotsNaoPermite'
  }
}

export interface OpcoesDoColetorCaixa {
  /**
   * Chamado com a chave (ID13) de cada linha que tem ID válido mas não normalizou: o imóvel continua
   * na fonte, então a sincronização não pode encerrá-lo (coleta.md §5).
   */
  aoRejeitar?: (chaveFonte: string) => void
  /** Leitor de robots.txt da execução (o indexador de editais reaproveita a mesma leitura). */
  robots?: LeitorDeRobots
}

/** Coletor da Caixa para as UFs pedidas. Linhas que não normalizam vão para o log e são puladas. */
export function coletorCaixa(ufs: string[], opcoes: OpcoesDoColetorCaixa = {}): Coletor {
  return {
    fonte: 'caixa',
    async *listar(ctx: ContextoColeta) {
      // 5xx no robots.txt é falha passageira da fonte: volta para a fila (não é bloqueio nem "o
      // robots proíbe"; tratar como bloqueio desligaria o coletor por um erro do servidor).
      const lerRobots = opcoes.robots ?? criarLeitorDeRobots()
      const regras = await lerRobots(ctx.fetch, BASE_CAIXA).catch((erro: unknown) => {
        // Bloqueio (403, perfdrive) passa como veio; só o 5xx ganha o nome da fonte.
        if (
          erro instanceof Error &&
          erro.constructor === Error &&
          /^robots\.txt de /.test(erro.message)
        ) {
          throw new Error(erro.message.replace(/^robots\.txt de \S+/, 'robots.txt da Caixa'))
        }
        throw erro
      })
      for (const uf of ufs) {
        const url = urlDoCsv(uf)
        const caminho = new URL(url).pathname
        if (!permitidoPeloRobots(regras, caminho)) throw new RobotsNaoPermite(caminho)
        const resposta = await ctx.fetch(url)
        if (!resposta.ok) throw new Error(`CSV da Caixa (${uf}) respondeu ${resposta.status}`)
        const csv = lerCsvCaixa(decodificarCsv(await resposta.arrayBuffer()))
        ctx.log('csv_caixa_lido', { uf, linhas: csv.linhas.length, dataGeracao: csv.dataGeracao })
        let rejeitadas = 0
        for (const linha of csv.linhas) {
          const resultado = normalizarLinhaCaixa(linha, uf)
          if (resultado.ok) yield resultado.imovel
          else {
            rejeitadas++
            const id13 = idCaixa13(linha.id)
            if (id13) opcoes.aoRejeitar?.(id13)
            ctx.log('linha_caixa_rejeitada', { uf, motivo: resultado.motivo })
          }
        }
        if (rejeitadas > 0) ctx.log('csv_caixa_rejeitadas', { uf, rejeitadas })
      }
    },
  }
}
