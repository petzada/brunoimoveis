// Editais SFI da Caixa (coleta.md §2.2, D36; spikes S1): endereços, leitura do resumo e da lista de
// imóveis, e a escolha do edital de cada imóvel. Funções puras: a rede e o banco ficam no
// indexador (`indexador-sfi.ts`).
import { BASE_CAIXA } from './caixa'
import { idCaixa13, semAcento } from './numeros'

/** Sufixo `SSAA` (série + ano) do primeiro ano coberto. Os outros são descobertos (virada de ano). */
export const SUFIXO_INICIAL = '0226'

/** Erros 404 seguidos que encerram a varredura de um sufixo. */
export const LIMITE_DE_404_SEGUIDOS = 5

/** `numero` da tabela `edital_caixa`: `NNNN` + `SSAA` (ex.: `00610226`). */
export function numeroDoEdital(sequencia: number, sufixo: string): string {
  if (!Number.isInteger(sequencia) || sequencia < 1 || sequencia > 9999) {
    throw new Error(`sequência de edital inválida: ${sequencia}`)
  }
  if (!/^\d{4}$/.test(sufixo)) throw new Error(`sufixo de edital inválido: ${sufixo}`)
  return `${String(sequencia).padStart(4, '0')}${sufixo}`
}

/** Partes de um `numero` (`00610226` → sequência 61, sufixo `0226`). */
export function partesDoNumero(numero: string): { sequencia: number; sufixo: string } {
  const casou = /^(\d{4})(\d{4})$/.exec(numero)
  if (!casou) throw new Error(`número de edital inválido: ${numero}`)
  return { sequencia: Number(casou[1]), sufixo: casou[2]! }
}

/** PDF do edital: `…/editais/EL{NNNN}{SSAA}CPARE.PDF`. */
export function urlDoEditalSfi(numero: string): string {
  partesDoNumero(numero)
  return `${BASE_CAIXA}/editais/EL${numero}CPARE.PDF`
}

/** Sufixo do ano seguinte na mesma série (`0226` → `0227`). Hipótese do spike S1 (`SS` série, `AA` ano). */
export function sufixoDoAnoSeguinte(sufixo: string): string {
  if (!/^\d{4}$/.test(sufixo)) throw new Error(`sufixo de edital inválido: ${sufixo}`)
  const ano = (Number(sufixo.slice(2)) + 1) % 100
  return `${sufixo.slice(0, 2)}${String(ano).padStart(2, '0')}`
}

/** Ordem cronológica dos números (ano, série, sequência): para "o mais recente" e o desempate. */
export function ordemDoNumero(numero: string): number {
  const { sequencia, sufixo } = partesDoNumero(numero)
  return Number(sufixo.slice(2)) * 1e8 + Number(sufixo.slice(0, 2)) * 1e4 + sequencia
}

/** Sufixos que a próxima virada de ano deve testar: o do ano seguinte de cada série, no ano mais novo. */
export function sufixosDaViradaDeAno(conhecidos: readonly string[]): string[] {
  const maisNovoPorSerie = new Map<string, string>()
  for (const sufixo of conhecidos) {
    const serie = sufixo.slice(0, 2)
    const atual = maisNovoPorSerie.get(serie)
    if (!atual || Number(sufixo.slice(2)) > Number(atual.slice(2))) {
      maisNovoPorSerie.set(serie, sufixo)
    }
  }
  return [...maisNovoPorSerie.values()]
    .map(sufixoDoAnoSeguinte)
    .filter((sufixo) => !conhecidos.includes(sufixo))
}

/** O que o indexador lê de cada edital (colunas de `edital_caixa`). */
export interface EditalLido {
  /** `NNNN` + `SSAA`, quando o texto traz (confere com o da URL). */
  numero: string | null
  leiloeiro: string | null
  siteLeiloeiro: string | null
  /** ISO 8601 com o fuso de Brasília (`2027-01-19T10:00:00-03:00`). */
  dataLeilao1: string | null
  dataLeilao2: string | null
  /** IDs de 13 dígitos (os de 8 dígitos já completados com zeros), sem repetição e em ordem. */
  idsImoveis: string[]
}

const MESES: Record<string, string> = {
  janeiro: '01',
  fevereiro: '02',
  marco: '03',
  abril: '04',
  maio: '05',
  junho: '06',
  julho: '07',
  agosto: '08',
  setembro: '09',
  outubro: '10',
  novembro: '11',
  dezembro: '12',
}

/** Uma linha por linha do texto, sem acento e com os espaços do layout colapsados. */
function linhasLimpas(texto: string): string[] {
  return texto.split(/\r?\n/).map((linha) => linha.replace(/\s+/g, ' ').trim())
}

function dataIso(
  dia: string,
  mes: string,
  ano: string,
  hora?: string,
  minuto?: string,
): string | null {
  const d = Number(dia)
  const m = Number(mes)
  if (d < 1 || d > 31 || m < 1 || m > 12) return null
  const hh = hora !== undefined ? hora.padStart(2, '0') : '00'
  const mm = minuto ?? '00'
  if (Number(hh) > 23 || Number(mm) > 59) return null
  return `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}T${hh}:${mm}:00-03:00`
}

/**
 * Data do 1º ou 2º leilão. Primeiro o item numerado ("1.1 – Data e Hora da Sessão do 1º Leilão
 * 19/01/2027 às 10:00h"); se faltar, o resumo ("1º LEILÃO - DATA e HORÁRIO: 19 de janeiro de 2027,
 * às 10:00h").
 */
function dataDoLeilao(texto: string, praca: 1 | 2): string | null {
  const numerico = new RegExp(
    `Sessao do ${praca}\\s*[oº°]?\\s*Leilao\\s*:?\\s*(\\d{1,2})/(\\d{1,2})/(\\d{4})(?:\\s*(?:as|a|,)?\\s*(\\d{1,2})\\s*[:h]\\s*(\\d{2}))?`,
    'i',
  ).exec(texto)
  if (numerico) {
    const [, dia, mes, ano, hora, minuto] = numerico
    return dataIso(dia!, mes!, ano!, hora, minuto)
  }
  const porExtenso = new RegExp(
    `${praca}\\s*[oº°]?\\s*LEILAO\\s*-\\s*DATA E HORARIO\\s*:\\s*(\\d{1,2})\\s+de\\s+([a-z]+)\\s+de\\s+(\\d{4})(?:\\s*,?\\s*(?:as)?\\s*(\\d{1,2})\\s*[:h]\\s*(\\d{2}))?`,
    'i',
  ).exec(texto)
  if (porExtenso) {
    const [, dia, nomeDoMes, ano, hora, minuto] = porExtenso
    const mes = MESES[nomeDoMes!.toLowerCase()]
    return mes ? dataIso(dia!, mes, ano!, hora, minuto) : null
  }
  return null
}

/** Tira do nome o que não é nome: CPF, números de inscrição, pontuação final. */
function limparNome(bruto: string): string | null {
  const nome = bruto
    .replace(/\bCPF\b.*$/i, '')
    .replace(/\bInscri[cç][aã]o\b.*$/i, '')
    .replace(/[\d./-]{5,}.*$/, '')
    .replace(/[\s.,;:–-]+$/, '')
    .trim()
  return nome.length >= 3 ? nome : null
}

function leiloeiroDoTexto(linhas: string[]): string | null {
  for (const linha of linhas) {
    const item = /^1\.4\s*[–-]\s*Leiloeiro(?:\s*\(a\))?\s+Oficial\s*:\s*(.+)$/i.exec(linha)
    if (item) return limparNome(item[1]!)
  }
  for (const linha of linhas) {
    const resumo = /^LEILOEIRO(?:\s*\(A\))?\s+OFICIAL\s*:\s*(.+)$/i.exec(linha)
    if (resumo) return limparNome(resumo[1]!)
  }
  return null
}

function limparSite(bruto: string): string | null {
  const site = bruto.replace(/[),;.]+$/, '').toLowerCase()
  return /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(site) ? site : null
}

function siteDoTexto(linhas: string[]): string | null {
  for (const linha of linhas) {
    const item = /^1\.5\s*[–-]\s*Site do Leiloeiro\s*:\s*(\S+)/i.exec(linha)
    if (item) return limparSite(item[1]!)
  }
  for (const linha of linhas) {
    const local = /LOCAL DA SESS[ÃA]O DO LEIL[ÃA]O\s*:\s*No site\s+(\S+)/i.exec(linha)
    if (local) return limparSite(local[1]!)
  }
  return null
}

function numeroDoTexto(texto: string): string | null {
  const resumo =
    /LEIL[ÃA]O P[ÚU]BLICO\s+N\s*[º°o.]?\s*(\d{4})\s*\/\s*(\d{4})/i.exec(texto) ??
    /Edital [ÚU]nico\s*:\s*(\d{4})\s*\/\s*(\d{4})/i.exec(texto)
  return resumo ? `${resumo[1]}${resumo[2]}` : null
}

/** Valor em reais no formato do anexo (`1.545.000,00`). */
const VALOR = String.raw`\d{1,3}(?:\.\d{3})*,\d{2}`

/**
 * IDs dos imóveis. O de 13 dígitos em qualquer lugar (coleta.md §2.2, `\b\d{13}\b`) e, no Anexo II,
 * também o "Número do bem" de 8 dígitos (o CSV traz alguns IDs assim; coleta.md §8, "ID de 8
 * dígitos"). O de 8 só conta quando vem logo antes de um valor em reais, para não confundir com
 * IPTU ou matrícula. Na amostra real (editais 0040–0067/0226), isso leva a cobertura dos SFI de SP
 * de 98,4% para 99,96%.
 */
function idsDoTexto(paginas: readonly string[]): string[] {
  const ids = new Set<string>()
  const tudo = paginas.join('\n')
  for (const casou of tudo.matchAll(/\b\d{13}\b/g)) ids.add(casou[0])
  const inicioDoAnexo = paginas.findIndex((pagina) =>
    /Anexo II\s*[–-]\s*RELA[ÇC][ÃA]O DE IM[ÓO]VEIS/i.test(pagina),
  )
  const anexo = inicioDoAnexo >= 0 ? paginas.slice(inicioDoAnexo).join('\n') : tudo
  for (const casou of anexo.matchAll(
    new RegExp(String.raw`(?<![\d.,/-])\b(\d{8})\s+${VALOR}\b`, 'g'),
  )) {
    const id = idCaixa13(casou[1]!)
    if (id) ids.add(id)
  }
  return [...ids].sort()
}

/** Lê o resumo e a lista de imóveis do texto do edital (uma string por página). */
export function lerEditalSfi(paginas: readonly string[]): EditalLido {
  const primeiras = paginas.slice(0, 6).join('\n')
  const linhas = linhasLimpas(primeiras)
  const semAcentos = semAcento(linhas.join('\n'))
  return {
    numero: numeroDoTexto(linhas.join('\n')),
    leiloeiro: leiloeiroDoTexto(linhas),
    siteLeiloeiro: siteDoTexto(linhas),
    dataLeilao1: dataDoLeilao(semAcentos, 1),
    dataLeilao2: dataDoLeilao(semAcentos, 2),
    idsImoveis: idsDoTexto(paginas),
  }
}

/** Edital já indexado, como a associação precisa. */
export interface EditalIndexado {
  numero: string
  dataLeilao1: string | null
  idsImoveis: readonly string[]
}

/**
 * Edital de cada ID. Se o ID aparece em vários editais, vence o de 1º leilão mais recente
 * (coleta.md §2.2); sem data, o número mais novo.
 */
export function editalDeCadaImovel(editais: readonly EditalIndexado[]): Map<string, string> {
  const ordenados = [...editais].sort((a, b) => {
    const dataA = a.dataLeilao1 ? Date.parse(a.dataLeilao1) : -Infinity
    const dataB = b.dataLeilao1 ? Date.parse(b.dataLeilao1) : -Infinity
    if (dataA !== dataB) return dataA - dataB
    return ordemDoNumero(a.numero) - ordemDoNumero(b.numero)
  })
  const escolhido = new Map<string, string>()
  // Do mais antigo para o mais recente: o último a escrever vence.
  for (const edital of ordenados) {
    for (const id of edital.idsImoveis) escolhido.set(id, edital.numero)
  }
  return escolhido
}
