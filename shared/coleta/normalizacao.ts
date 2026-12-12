// Normalização do `ImovelBruto` para as colunas de `imovel` (coleta.md §2.1 e §5). O que a fonte
// não traz em campo próprio (tipo, áreas, quartos, vagas) sai da descrição por regex; se não casar,
// fica nulo e a análise da matrícula preenche depois.
import type { ImovelBruto, TipoImovel } from '../contratos/dominio'
import { numeroPositivo, semAcento } from './numeros'

export interface DadosDaDescricao {
  tipo: TipoImovel
  areaPrivativaM2: number | null
  areaTotalM2: number | null
  quartos: number | null
  vagas: number | null
}

/** Primeira palavra da descrição (sem acento, minúscula) → tipo do contrato. */
const TIPOS_POR_ROTULO: [RegExp, TipoImovel][] = [
  [/^(apartamento|apto|flat|kitnet|cobertura)\b/, 'apartamento'],
  [/^(casa|sobrado)\b/, 'casa'],
  [/^(terreno|lote|gleba urbana)\b/, 'terreno'],
  [/^(gleba|imovel rural|sitio|chacara|fazenda)\b/, 'rural'],
  [/^(predio|comercial|galpao|sala|loja|edificio|escritorio|armazem)\b/, 'comercial'],
]

/** Tipo pelo começo da descrição (`"Apartamento, 55.18 de área total…"`). Sem casar: `outro`. */
export function tipoDaDescricao(descricao: string | undefined): TipoImovel {
  const rotulo = semAcento(descricao ?? '')
    .trim()
    .toLowerCase()
  for (const [padrao, tipo] of TIPOS_POR_ROTULO) if (padrao.test(rotulo)) return tipo
  return 'outro'
}

/**
 * Tipo, áreas, quartos e vagas a partir da descrição (coleta.md §2.1):
 * `(\d+[.,]?\d*) de área (privativa|total)`, `(\d+) qto`, `(\d+) vaga`. Área `0.00` conta como não
 * informada. Em terreno e imóvel rural sem área total, a área do terreno faz o papel dela.
 */
export function dadosDaDescricao(descricao: string | undefined): DadosDaDescricao {
  const texto = semAcento(descricao ?? '').toLowerCase()
  const area = (qual: string) =>
    numeroPositivo(new RegExp(`(\\d+(?:[.,]\\d+)?) de area ${qual}`).exec(texto)?.[1])
  const inteiro = (padrao: RegExp) => {
    const casou = padrao.exec(texto)
    return casou ? Number(casou[1]) : null
  }
  const tipo = tipoDaDescricao(descricao)
  let areaTotalM2 = area('total')
  if (areaTotalM2 === null && (tipo === 'terreno' || tipo === 'rural')) {
    areaTotalM2 = area('do terreno')
  }
  return {
    tipo,
    areaPrivativaM2: area('privativa'),
    areaTotalM2,
    quartos: inteiro(/(\d+) qto/),
    vagas: inteiro(/(\d+) vaga/),
  }
}

const TIPOS_DE_LOGRADOURO: Record<string, string> = {
  RUA: 'R.',
  R: 'R.',
  AVENIDA: 'AV.',
  AV: 'AV.',
  ALAMEDA: 'AL.',
  AL: 'AL.',
  TRAVESSA: 'TV.',
  TRAV: 'TV.',
  TV: 'TV.',
  PRACA: 'PC.',
  PCA: 'PC.',
  PC: 'PC.',
  RODOVIA: 'ROD.',
  ROD: 'ROD.',
  ESTRADA: 'ESTR.',
  ESTR: 'ESTR.',
  EST: 'ESTR.',
}

const COMPLEMENTOS: Record<string, string> = {
  APARTAMENTO: 'AP.',
  APTO: 'AP.',
  APT: 'AP.',
  AP: 'AP.',
  BLOCO: 'BL.',
  BL: 'BL.',
}

/**
 * Endereço para comparar entre fontes (coleta.md §5): caixa alta, sem acento, abreviações
 * padronizadas (`R.`, `AV.`, `AP.`, `BL.`…), número separado, sem milhar nem zeros à esquerda, sem vírgulas.
 * `"Rua Geraldo P. de Brito, N. 454, Apto 03, BL 4"` → `"R. GERALDO P. DE BRITO 454 AP. 3 BL. 4"`.
 */
export function normalizarEndereco(endereco: string): string {
  const texto = semAcento(endereco)
    .toUpperCase()
    .replace(/[,;]/g, ' ')
    .replace(/\bS\s*\/\s*N\b/g, ' SN ')
    // Separador de milhar no número (`1.000`) sai: `1000`.
    .replace(/\b(\d{1,3})\.(\d{3})\b/g, '$1$2')
    .replace(/\b(?:N[º°O]?|NUMERO|NUM)\s*\.?\s*(\d+)/g, ' $1 ')
    .replace(/[º°]/g, ' ')
  const tokens = texto.split(/\s+/).filter(Boolean)
  return tokens
    .map((token, posicao) => {
      const palavra = token.replace(/\.$/, '')
      if (posicao === 0 && TIPOS_DE_LOGRADOURO[palavra]) return TIPOS_DE_LOGRADOURO[palavra]
      if (COMPLEMENTOS[palavra]) return COMPLEMENTOS[palavra]
      if (/^\d+$/.test(palavra)) return String(Number(palavra))
      return token
    })
    .join(' ')
}

/** Colunas de `imovel` que a coleta escreve (as demais são de outras etapas: geo, edital, análise). */
export interface DadosDoImovel {
  fonteId: ImovelBruto['fonte']
  chaveFonte: string
  natureza: ImovelBruto['natureza']
  modalidade: ImovelBruto['modalidade']
  uf: string
  cidade: string
  bairro: string | null
  endereco: string
  enderecoNormalizado: string
  cep: string | null
  tipo: TipoImovel
  areaPrivativaM2: number | null
  areaTotalM2: number | null
  quartos: number | null
  vagas: number | null
  precoCentavos: number | null
  avaliacaoCentavos: number | null
  desconto: number | null
  aceitaFinanciamento: boolean | null
  comitente: string | null
  leiloeiro: string | null
  linkOficial: string
  /** Só quando a fonte traz (a Caixa não traz: as datas vêm do edital SFI, frente A3). */
  dataLeilao1?: string
  dataLeilao2?: string
  /** Texto livre da fonte: vai para a busca (`imovel_fts`), não para `imovel`. */
  descricao: string | null
}

/** `ImovelBruto` (saída do coletor) → colunas de `imovel`. */
export function normalizarImovel(bruto: ImovelBruto): DadosDoImovel {
  const descricao = dadosDaDescricao(bruto.descricao)
  return {
    fonteId: bruto.fonte,
    chaveFonte: bruto.chaveFonte,
    natureza: bruto.natureza,
    modalidade: bruto.modalidade,
    uf: bruto.uf,
    cidade: bruto.cidade,
    bairro: bruto.bairro || null,
    endereco: bruto.endereco,
    enderecoNormalizado: normalizarEndereco(bruto.endereco),
    cep: bruto.cep || null,
    ...descricao,
    precoCentavos: bruto.precoCentavos ?? null,
    avaliacaoCentavos: bruto.avaliacaoCentavos ?? null,
    desconto: bruto.descontoFracao ?? null,
    aceitaFinanciamento: bruto.aceitaFinanciamento ?? null,
    comitente: bruto.comitente || null,
    leiloeiro: bruto.leiloeiro || null,
    linkOficial: bruto.linkOficial,
    ...(bruto.dataLeilao1 ? { dataLeilao1: bruto.dataLeilao1 } : {}),
    ...(bruto.dataLeilao2 ? { dataLeilao2: bruto.dataLeilao2 } : {}),
    descricao: bruto.descricao || null,
  }
}

/**
 * Hash dos campos relevantes (coleta.md §5): SHA-256 do JSON com as chaves em ordem fixa. Mudou o
 * hash, mudou o imóvel.
 */
export async function hashConteudo(dados: DadosDoImovel): Promise<string> {
  const chaves = Object.keys(dados).sort() as (keyof DadosDoImovel)[]
  const canonico = JSON.stringify(chaves.map((chave) => [chave, dados[chave] ?? null]))
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonico))
  return [...new Uint8Array(resumo)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
