// Formatação para as telas do app (DESIGN.md › Voz): dinheiro R$ 1.234 (no card, abreviado: R$ 312
// mil), datas 11/12/2026, áreas 68 m². Funções puras, usadas no servidor e no navegador.
import type { Modalidade, TipoImovel } from '@shared/contratos/dominio'
import type { Objetivo } from '@shared/contratos/regras'

const FUSO = 'America/Sao_Paulo'

const reaisInteiros = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const decimal1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/** `R$ 198.000` (sem centavos: os números da ficha são estimativas). */
export function moeda(centavos: number): string {
  const reais = Math.round(centavos / 100)
  const sinal = reais < 0 ? '−' : ''
  return `${sinal}R$ ${reaisInteiros.format(Math.abs(reais))}`
}

/** `R$ 41 mil`, `R$ 1,2 mi`, `R$ 950` (card, pino, resumo). */
export function moedaCurta(centavos: number): string {
  const reais = Math.round(centavos / 100)
  const sinal = reais < 0 ? '−' : ''
  const absoluto = Math.abs(reais)
  if (absoluto >= 1_000_000) return `${sinal}R$ ${decimal1.format(absoluto / 1_000_000)} mi`
  if (absoluto >= 10_000)
    return `${sinal}R$ ${reaisInteiros.format(Math.round(absoluto / 1000))} mil`
  if (absoluto >= 1_000) return `${sinal}R$ ${decimal1.format(absoluto / 1000)} mil`
  return `${sinal}R$ ${reaisInteiros.format(absoluto)}`
}

/** `27%` a partir de 0.27. */
export function porcentagem(fracao: number, casas = 0): string {
  const formato = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas })
  return `${formato.format(fracao * 100)}%`
}

/** `68 m²`. */
export function area(m2: number): string {
  return `${reaisInteiros.format(Math.round(m2))} m²`
}

function partesDaData(iso: string): { dia: string; mes: string; ano: string } | null {
  const data = new Date(iso)
  if (Number.isNaN(data.getTime())) return null
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(data)
  const de = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? ''
  return { dia: de('day'), mes: de('month'), ano: de('year') }
}

/** `18/12` (ano corrente implícito no card). */
export function diaMes(iso: string): string {
  const partes = partesDaData(iso)
  return partes ? `${partes.dia}/${partes.mes}` : ''
}

/** `05/12/2026`. */
export function dataCompleta(iso: string): string {
  const partes = partesDaData(iso)
  return partes ? `${partes.dia}/${partes.mes}/${partes.ano}` : ''
}

/** `13/12 às 14h05` (horário de São Paulo). */
export function diaEHora(iso: string): string {
  const data = new Date(iso)
  if (Number.isNaN(data.getTime())) return ''
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(data)
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? ''
  return `${p('day')}/${p('month')} às ${p('hour')}h${p('minute')}`
}

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']

/** `{ mes: 'DEZ', dia: '22' }` para o calendário da ficha. */
export function calendario(iso: string): { mes: string; dia: string } | null {
  const partes = partesDaData(iso)
  if (!partes) return null
  return { mes: MESES[Number(partes.mes) - 1] ?? '', dia: String(Number(partes.dia)) }
}

const NOME_DO_TIPO: Record<TipoImovel, string> = {
  apartamento: 'Apartamento',
  casa: 'Casa',
  terreno: 'Terreno',
  comercial: 'Imóvel comercial',
  rural: 'Imóvel rural',
  outro: 'Imóvel',
}

export function nomeDoTipo(tipo: string): string {
  return NOME_DO_TIPO[tipo as TipoImovel] ?? 'Imóvel'
}

/** `Apartamento, 2 quartos`; `Casa, 1 quarto`; `Terreno`. */
export function tituloDoImovel(tipo: string, quartos?: number | null): string {
  const nome = nomeDoTipo(tipo)
  if (!quartos) return nome
  return `${nome}, ${quartos} ${quartos === 1 ? 'quarto' : 'quartos'}`
}

const NOME_DA_MODALIDADE: Record<Modalidade, string> = {
  leilao_sfi: 'Leilão',
  licitacao_aberta: 'Licitação aberta',
  venda_direta_online: 'Venda direta',
  venda_online: 'Venda online',
  leilao_1_praca: '1º leilão',
  leilao_2_praca: '2º leilão',
  leilao_judicial: 'Leilão judicial',
  outra: 'Leilão',
}

export function nomeDaModalidade(modalidade: string): string {
  return NOME_DA_MODALIDADE[modalidade as Modalidade] ?? 'Leilão'
}

/**
 * Data que vale agora para o imóvel, como o card mostra: `2º leilão · 18/12`, `1º leilão · 07/01`,
 * `Venda direta`. Leilão com as duas praças: depois da 1ª data, vale a 2ª (regras.md §2).
 */
export function etapaDoLeilao(
  imovel: { modalidade: string; dataLeilao1?: string | null; dataLeilao2?: string | null },
  agora: Date,
): { rotulo: string; data: string | null } {
  const { modalidade, dataLeilao1, dataLeilao2 } = imovel
  const temPracas = modalidade === 'leilao_sfi' || modalidade.startsWith('leilao_')
  if (temPracas && (dataLeilao1 || dataLeilao2)) {
    const primeiraPassou = dataLeilao1 ? new Date(dataLeilao1).getTime() < agora.getTime() : true
    if (dataLeilao2 && (primeiraPassou || modalidade === 'leilao_2_praca')) {
      return { rotulo: '2º leilão', data: dataLeilao2 }
    }
    if (dataLeilao1) return { rotulo: '1º leilão', data: dataLeilao1 }
  }
  const data = dataLeilao1 ?? dataLeilao2 ?? null
  return { rotulo: nomeDaModalidade(modalidade), data }
}

/** `2º leilão · 18/12` ou `Venda direta`. */
export function textoDaEtapa(etapa: { rotulo: string; data: string | null }): string {
  return etapa.data ? `${etapa.rotulo} · ${diaMes(etapa.data)}` : etapa.rotulo
}

const NOME_DO_OBJETIVO: Record<Objetivo, string> = {
  revender: 'Revender',
  alugar: 'Alugar',
  morar: 'Morar',
}

export function nomeDoObjetivo(objetivo: string): string {
  return NOME_DO_OBJETIVO[objetivo as Objetivo] ?? 'Revender'
}

/** Linha de resumo do perfil: `Revender · R$ 50 mil · São Paulo`. */
export function resumoDoPerfil(perfil: {
  objetivo: string
  dinheiroDisponivelCentavos: number
  cidades: { cidade: string; bairros?: string[] }[]
}): string {
  const cidade = perfil.cidades[0]
  const bairros = cidade?.bairros?.length ?? 0
  const onde = cidade
    ? bairros > 0
      ? `${cidade.cidade} (${bairros} ${bairros === 1 ? 'bairro' : 'bairros'})`
      : cidade.cidade
    : ''
  return [nomeDoObjetivo(perfil.objetivo), moedaCurta(perfil.dinheiroDisponivelCentavos), onde]
    .filter(Boolean)
    .join(' · ')
}

/** Número de imóveis no plural certo: `1 imóvel`, `23 imóveis`. */
export function imoveis(n: number): string {
  return `${reaisInteiros.format(n)} ${n === 1 ? 'imóvel' : 'imóveis'}`
}

/** Inteiro com separador de milhar (`1.204`). */
export function inteiro(n: number): string {
  return reaisInteiros.format(n)
}

/** Lê um valor em reais digitado (`50.000`, `50000`, `R$ 50.000,00`) e devolve centavos, ou null. */
export function lerReais(texto: string): number | null {
  const limpo = texto.replace(/[^\d,]/g, '')
  if (!limpo) return null
  const [inteiros, centavos = ''] = limpo.split(',')
  const reais = Number(inteiros || '0')
  if (!Number.isFinite(reais)) return null
  const fracao = Number((centavos + '00').slice(0, 2))
  return reais * 100 + fracao
}

/** `50.000` para o campo de valor (sem o prefixo, que o campo já mostra). */
export function reaisParaCampo(centavos: number): string {
  return reaisInteiros.format(Math.round(centavos / 100))
}
