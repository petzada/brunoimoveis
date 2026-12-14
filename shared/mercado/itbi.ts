// Preço do m² em São Paulo a partir das guias de ITBI (D41, D43; mercado.md §1). Funções puras,
// usadas pelo script offline `ferramentas/itbi/carregar.ts` (que lê os xlsx convertidos em CSV,
// acha o distrito pela quadra fiscal e grava `preco_m2`).
//
// Passos (mercado.md §1.3 a §1.7):
// 1. `transacaoDaLinha`: uma linha da planilha → `TransacaoItbi` (colunas achadas pelo nome, que
//    muda um pouco entre os anos);
// 2. `classificar`: natureza `1.Compra e venda` → `mercado`; `4.Arrematação` e `17.Resolução da
//    alienação fiduciária` → `arrematacao`; proporção transmitida = 100%; uso `APARTAMENTO EM
//    CONDOMÍNIO` → `apartamento` e `RESIDÊNCIA` → `casa`; área construída > 15 m²; e a razão valor
//    declarado / valor venal de referência proporcional em [0,5; 3,0] (lógica do observatorio);
// 3. `calcularPrecosM2`: janela de 12 meses pela data da transação; aparar os percentis 5–95 de R$/m²
//    por distrito, tipo e natureza; mediana por (distrito, tipo, natureza) com `n ≥ 10`; abaixo disso,
//    junta os distritos da mesma subprefeitura; ainda abaixo → sem linha. Mais a linha do município
//    inteiro (`MUNICIPIO_INTEIRO`). O R$/m² sai em área privativa: ÷ `fator_area_privativa` (área
//    privativa ÷ área bruta do IPTU; 0,66 medido nos apartamentos da Caixa em 14/12/2026).
import {
  chaveDeLugar,
  MUNICIPIO_INTEIRO,
  type NaturezaPrecoM2,
  type PrecoM2,
} from '../contratos/mercado'
import type { TipoImovel } from '../contratos/dominio'

export const FONTE_ITBI_SP = 'itbi_sp'
export const MUNICIPIO_SAO_PAULO = 'SAO PAULO'

/** Mínimo de transações para publicar uma mediana (mercado.md §1.6). */
export const MINIMO_DE_TRANSACOES = 10
/** Razão valor declarado / venal de referência aceita (fora disso é atípico). */
export const RAZAO_MINIMA = 0.5
export const RAZAO_MAXIMA = 3.0
/** Percentis de R$/m² que ficam, por grupo. */
export const PERCENTIL_INFERIOR = 0.05
export const PERCENTIL_SUPERIOR = 0.95
/** Área construída mínima (m²). */
export const AREA_MINIMA_M2 = 15

export interface TransacaoItbi {
  /** SQL com 11 dígitos (setor 3, quadra 3, lote 4, dígito 1). */
  sql: string
  natureza: string
  valorDeclarado: number
  /** AAAA-MM-DD. */
  data: string
  valorVenalProporcional: number
  /** Em %, 0 a 100. */
  proporcao: number
  uso: string
  areaConstruida: number
}

/** Setor + quadra (6 dígitos) do SQL: a chave da quadra fiscal no GeoSampa. */
export function setorQuadraDoSql(sql: string): string | null {
  const digitos = sql.replace(/\D/g, '')
  if (digitos.length < 6 || digitos.length > 11) return null
  return digitos.padStart(11, '0').slice(0, 6)
}

// Leitura da planilha ----------------------------------------------------------------------------

type Coluna = keyof TransacaoItbi

/** Como reconhecer cada coluna pelo nome (sem acento, caixa alta). */
const COLUNAS: Record<Coluna, (nome: string) => boolean> = {
  sql: (nome) => nome.includes('CADASTRO') && nome.includes('SQL'),
  natureza: (nome) => nome.startsWith('NATUREZA DE TRANSACAO'),
  valorDeclarado: (nome) => nome.startsWith('VALOR DE TRANSACAO'),
  data: (nome) => nome.startsWith('DATA DE TRANSACAO'),
  valorVenalProporcional: (nome) =>
    nome.startsWith('VALOR VENAL DE REFERENCIA') && nome.includes('PROPORCIONAL'),
  proporcao: (nome) => nome.startsWith('PROPORCAO TRANSMITIDA'),
  uso: (nome) => nome.startsWith('DESCRICAO DO USO'),
  areaConstruida: (nome) => nome.startsWith('AREA CONSTRUIDA'),
}

export type IndicesDasColunas = Record<Coluna, number>

/** Posição de cada coluna no cabeçalho; `null` se faltar alguma (aba que não é de guias). */
export function indicesDasColunas(cabecalho: string[]): IndicesDasColunas | null {
  const nomes = cabecalho.map((nome) => chaveDeLugar(nome ?? ''))
  const indices: Partial<IndicesDasColunas> = {}
  for (const [coluna, casa] of Object.entries(COLUNAS) as [Coluna, (nome: string) => boolean][]) {
    const posicao = nomes.findIndex(casa)
    if (posicao < 0) return null
    indices[coluna] = posicao
  }
  return indices as IndicesDasColunas
}

/** Número da planilha (ponto decimal, como o conversor escreve; aceita vírgula decimal). */
export function numeroDaCelula(texto: string | undefined): number {
  if (!texto) return NaN
  const limpo = texto.trim()
  if (!limpo) return NaN
  const normal = /,\d{1,2}$/.test(limpo) ? limpo.replace(/\./g, '').replace(',', '.') : limpo
  return Number(normal)
}

export function transacaoDaLinha(
  linha: string[],
  indices: IndicesDasColunas,
): TransacaoItbi | null {
  const sql = (linha[indices.sql] ?? '').replace(/\D/g, '')
  const data = (linha[indices.data] ?? '').slice(0, 10)
  if (!sql || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return null
  return {
    sql: sql.padStart(11, '0'),
    natureza: (linha[indices.natureza] ?? '').trim(),
    valorDeclarado: numeroDaCelula(linha[indices.valorDeclarado]),
    data,
    valorVenalProporcional: numeroDaCelula(linha[indices.valorVenalProporcional]),
    proporcao: numeroDaCelula(linha[indices.proporcao]),
    uso: (linha[indices.uso] ?? '').trim(),
    areaConstruida: numeroDaCelula(linha[indices.areaConstruida]),
  }
}

// Classificação ----------------------------------------------------------------------------------

export function naturezaDoItbi(natureza: string): NaturezaPrecoM2 | null {
  const codigo = natureza.trim().match(/^(\d+)\s*\./)?.[1]
  if (codigo === '1') return 'mercado'
  if (codigo === '4' || codigo === '17') return 'arrematacao'
  return null
}

export function tipoDoUso(uso: string): TipoImovel | null {
  const nome = chaveDeLugar(uso)
  if (nome.startsWith('APARTAMENTO EM CONDOMINIO')) return 'apartamento'
  if (nome === 'RESIDENCIA') return 'casa'
  return null
}

/** Por que a transação ficou de fora (relatório do script). */
export type MotivoDescarte =
  'natureza' | 'proporcao' | 'uso' | 'area' | 'valor' | 'sem_venal' | 'razao'

export interface TransacaoClassificada {
  sql: string
  data: string
  tipo: TipoImovel
  natureza: NaturezaPrecoM2
  /** R$/m² da área construída do IPTU (bruta). */
  reaisM2: number
}

export function classificar(
  transacao: TransacaoItbi,
): { ok: true; transacao: TransacaoClassificada } | { ok: false; motivo: MotivoDescarte } {
  const natureza = naturezaDoItbi(transacao.natureza)
  if (!natureza) return { ok: false, motivo: 'natureza' }
  if (transacao.proporcao !== 100) return { ok: false, motivo: 'proporcao' }
  const tipo = tipoDoUso(transacao.uso)
  if (!tipo) return { ok: false, motivo: 'uso' }
  if (!(transacao.areaConstruida > AREA_MINIMA_M2)) return { ok: false, motivo: 'area' }
  if (!(transacao.valorDeclarado > 0)) return { ok: false, motivo: 'valor' }
  if (!(transacao.valorVenalProporcional > 0)) return { ok: false, motivo: 'sem_venal' }
  const razao = transacao.valorDeclarado / transacao.valorVenalProporcional
  if (razao < RAZAO_MINIMA || razao > RAZAO_MAXIMA) return { ok: false, motivo: 'razao' }
  return {
    ok: true,
    transacao: {
      sql: transacao.sql,
      data: transacao.data,
      tipo,
      natureza,
      reaisM2: transacao.valorDeclarado / transacao.areaConstruida,
    },
  }
}

// Estatística ------------------------------------------------------------------------------------

/** Percentil com interpolação linear (o tipo 7 do R, o padrão do numpy). Lista já ordenada. */
export function percentil(ordenados: number[], p: number): number {
  if (ordenados.length === 0) return NaN
  const posicao = (ordenados.length - 1) * p
  const abaixo = Math.floor(posicao)
  const acima = Math.ceil(posicao)
  return ordenados[abaixo]! + (ordenados[acima]! - ordenados[abaixo]!) * (posicao - abaixo)
}

export const mediana = (ordenados: number[]) => percentil(ordenados, 0.5)

/**
 * Apara os percentis 5–95 (inclusive). Com menos de `MINIMO_DE_TRANSACOES` valores, não apara: os
 * percentis de poucos pontos cortariam a própria amostra.
 */
export function aparar(valores: number[]): number[] {
  const ordenados = [...valores].sort((a, b) => a - b)
  if (ordenados.length < MINIMO_DE_TRANSACOES) return ordenados
  const piso = percentil(ordenados, PERCENTIL_INFERIOR)
  const teto = percentil(ordenados, PERCENTIL_SUPERIOR)
  return ordenados.filter((valor) => valor >= piso && valor <= teto)
}

// Agregação --------------------------------------------------------------------------------------

/** Último dia do mês `AAAA-MM`. */
export function ultimoDiaDoMes(anoMes: string): string {
  const [ano, mes] = anoMes.split('-').map(Number) as [number, number]
  const dia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  return `${anoMes}-${String(dia).padStart(2, '0')}`
}

/** Janela de 12 meses que termina no mês `fim` (AAAA-MM): do dia 1 de 11 meses antes ao último dia. */
export function janelaDe12Meses(fim: string): { inicio: string; fim: string } {
  const [ano, mes] = fim.split('-').map(Number) as [number, number]
  const inicio = new Date(Date.UTC(ano, mes - 12, 1))
  return { inicio: inicio.toISOString().slice(0, 10), fim: ultimoDiaDoMes(fim) }
}

export interface OpcoesDoCalculo {
  /** Mês final da janela (AAAA-MM). */
  fim: string
  /** Área privativa ÷ área bruta do IPTU (`fator_area_privativa`, 0,66): o R$/m² bruto é dividido por ele. */
  fatorAreaPrivativa: number
  /** Distrito (`chaveDeLugar`) → subprefeitura, para juntar vizinhos com poucos dados. */
  subprefeituraDoDistrito: ReadonlyMap<string, string>
  municipio?: string
  fonte?: string
}

export interface ResumoDoGrupo {
  distrito: string
  tipo: TipoImovel
  natureza: NaturezaPrecoM2
  /** Transações depois de aparar, só do distrito. */
  nProprio: number
  /** `distrito` (n próprio ≥ 10), `subprefeitura` (juntou vizinhos) ou `sem_dado`. */
  origem: 'distrito' | 'subprefeitura' | 'sem_dado'
}

/**
 * Medianas por distrito (e do município inteiro) a partir das transações já classificadas e com o
 * distrito achado (`null` = quadra sem distrito: entra só no município).
 */
export function calcularPrecosM2(
  transacoes: { transacao: TransacaoClassificada; distrito: string | null }[],
  opcoes: OpcoesDoCalculo,
): { precos: PrecoM2[]; grupos: ResumoDoGrupo[] } {
  if (!(opcoes.fatorAreaPrivativa > 0)) throw new Error('fatorAreaPrivativa precisa ser positivo')
  const janela = janelaDe12Meses(opcoes.fim)
  const municipio = opcoes.municipio ?? MUNICIPIO_SAO_PAULO
  const fonte = opcoes.fonte ?? FONTE_ITBI_SP

  // (distrito|tipo|natureza) → valores de R$/m²
  const grupos = new Map<string, number[]>()
  const chave = (distrito: string, tipo: TipoImovel, natureza: NaturezaPrecoM2) =>
    `${distrito}|${tipo}|${natureza}`
  for (const { transacao, distrito } of transacoes) {
    if (transacao.data < janela.inicio || transacao.data > janela.fim) continue
    const lugar = distrito ?? '?'
    const k = chave(lugar, transacao.tipo, transacao.natureza)
    const lista = grupos.get(k) ?? []
    lista.push(transacao.reaisM2)
    grupos.set(k, lista)
  }
  const aparados = new Map([...grupos].map(([k, valores]) => [k, aparar(valores)]))

  const linha = (
    distrito: string,
    tipo: TipoImovel,
    natureza: NaturezaPrecoM2,
    ordenados: number[],
  ): PrecoM2 => ({
    municipio,
    distrito,
    tipo,
    natureza,
    medianaCentavosM2: Math.round((mediana(ordenados) / opcoes.fatorAreaPrivativa) * 100),
    n: ordenados.length,
    periodoInicio: janela.inicio,
    periodoFim: janela.fim,
    fonte,
  })

  const precos: PrecoM2[] = []
  const resumo: ResumoDoGrupo[] = []
  const tipos: TipoImovel[] = ['apartamento', 'casa']
  const naturezas: NaturezaPrecoM2[] = ['mercado', 'arrematacao']
  const distritos = [...opcoes.subprefeituraDoDistrito.keys()].sort()
  for (const tipo of tipos) {
    for (const natureza of naturezas) {
      for (const distrito of distritos) {
        const proprios = aparados.get(chave(distrito, tipo, natureza)) ?? []
        if (proprios.length >= MINIMO_DE_TRANSACOES) {
          precos.push(linha(distrito, tipo, natureza, proprios))
          resumo.push({ distrito, tipo, natureza, nProprio: proprios.length, origem: 'distrito' })
          continue
        }
        const subprefeitura = opcoes.subprefeituraDoDistrito.get(distrito)
        const vizinhos = distritos.filter(
          (outro) => opcoes.subprefeituraDoDistrito.get(outro) === subprefeitura,
        )
        const juntos = vizinhos
          .flatMap((outro) => aparados.get(chave(outro, tipo, natureza)) ?? [])
          .sort((a, b) => a - b)
        if (juntos.length >= MINIMO_DE_TRANSACOES) {
          precos.push(linha(distrito, tipo, natureza, juntos))
          resumo.push({
            distrito,
            tipo,
            natureza,
            nProprio: proprios.length,
            origem: 'subprefeitura',
          })
        } else {
          resumo.push({ distrito, tipo, natureza, nProprio: proprios.length, origem: 'sem_dado' })
        }
      }
      // Município inteiro: todas as transações aparadas (inclusive as sem distrito).
      const todos = [...aparados]
        .filter(([k]) => k.endsWith(`|${tipo}|${natureza}`))
        .flatMap(([, valores]) => valores)
        .sort((a, b) => a - b)
      if (todos.length >= MINIMO_DE_TRANSACOES) {
        precos.push(linha(MUNICIPIO_INTEIRO, tipo, natureza, todos))
      }
    }
  }
  return { precos, grupos: resumo }
}
