// Preço do m² e aluguel por m² (preparo da fatia 3; mercado.md §1 e §2, D32, D41, D43). Catálogo
// global: nenhum dado de usuário.
//
// Quem usa:
// - frente D: `gravarPrecosM2` / `gravarAlugueisM2` (cargas mensais; os scripts offline podem gerar o
//   SQL equivalente para o wrangler, desde que respeitem as mesmas chaves) e as leituras abaixo para
//   montar `dadosMercado(imovel) → DadosMercado`;
// - painel (I3) e testes: as mesmas leituras.
//
// Município e distrito sempre por `chaveDeLugar` (shared/contratos/mercado.ts). O D1 aceita até 100
// parâmetros por instrução: as cargas vão em pedaços dentro de um `batch` (atômico).
import type { D1Database } from '@cloudflare/workers-types'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { novoId } from '../contratos/ids'
import {
  aluguelM2Schema,
  precoM2Schema,
  TODOS_OS_DORMITORIOS,
  type AluguelM2,
  type NaturezaPrecoM2,
  type PrecoM2,
} from '../contratos/mercado'
import type { TipoImovel } from '../contratos/dominio'
import { global } from './dono'
import { aluguelM2, precoM2 } from './schema'

/** Linhas por instrução: 10 colunas em `preco_m2`, 5 em `aluguel_m2` (limite de 100 parâmetros). */
const PRECOS_POR_INSTRUCAO = 9
const ALUGUEIS_POR_INSTRUCAO = 19

function emPedacos<T>(itens: T[], tamanho: number): T[][] {
  const pedacos: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) pedacos.push(itens.slice(i, i + tamanho))
  return pedacos
}

const excluido = (coluna: string) => sql.raw(`excluded.${coluna}`)

/**
 * Grava (upsert) linhas de `preco_m2` pela chave única (municipio, distrito, tipo, natureza,
 * periodo_fim): o mesmo período gravado de novo troca mediana, `n`, início e fonte. Valida cada linha
 * (`precoM2Schema`) antes de gravar; uma inválida lança e nada é gravado. Devolve quantas gravou.
 */
export async function gravarPrecosM2(d1: D1Database, linhas: PrecoM2[]): Promise<number> {
  if (linhas.length === 0) return 0
  const validas = linhas.map((linha) => precoM2Schema.parse(linha))
  const catalogo = global(d1)
  const instrucoes = emPedacos(validas, PRECOS_POR_INSTRUCAO).map((pedaco) =>
    catalogo
      .inserir(
        precoM2,
        pedaco.map((linha) => ({ id: novoId('pm2'), ...linha })),
      )
      .onConflictDoUpdate({
        target: [
          precoM2.municipio,
          precoM2.distrito,
          precoM2.tipo,
          precoM2.natureza,
          precoM2.periodoFim,
        ],
        set: {
          medianaCentavosM2: excluido('mediana_centavos_m2'),
          n: excluido('n'),
          periodoInicio: excluido('periodo_inicio'),
          fonte: excluido('fonte'),
        } as never,
      }),
  )
  const [primeira, ...resto] = instrucoes
  await catalogo.lote([primeira!, ...resto])
  return validas.length
}

/**
 * Os preços vigentes (o `periodo_fim` mais recente) de um município e tipo, para cada distrito
 * pedido e cada natureza que tiver dado. Peça `[distrito, MUNICIPIO_INTEIRO]` para ter o fallback do
 * município na mesma ida. Sem linha → o par (distrito, natureza) não aparece (a ficha usa a
 * avaliação, com aviso).
 */
export async function precosM2Vigentes(
  d1: D1Database,
  consulta: {
    municipio: string
    tipo: TipoImovel
    distritos: string[]
    naturezas?: NaturezaPrecoM2[]
  },
): Promise<PrecoM2[]> {
  const distritos = [...new Set(consulta.distritos)]
  if (distritos.length === 0) return []
  if (distritos.length > 80)
    throw new Error('precosM2Vigentes: no máximo 80 distritos por consulta')
  const condicoes = [
    eq(precoM2.municipio, consulta.municipio),
    eq(precoM2.tipo, consulta.tipo),
    inArray(precoM2.distrito, distritos),
  ]
  if (consulta.naturezas?.length) condicoes.push(inArray(precoM2.natureza, consulta.naturezas))
  const linhas = await global(d1)
    .selecionar(precoM2, and(...condicoes))
    .orderBy(desc(precoM2.periodoFim))
  const vistas = new Set<string>()
  const vigentes: PrecoM2[] = []
  for (const linha of linhas) {
    const chave = `${linha.distrito}|${linha.natureza}`
    if (vistas.has(chave)) continue
    vistas.add(chave)
    vigentes.push({
      municipio: linha.municipio,
      distrito: linha.distrito,
      tipo: linha.tipo as TipoImovel,
      natureza: linha.natureza as NaturezaPrecoM2,
      medianaCentavosM2: linha.medianaCentavosM2,
      n: linha.n,
      periodoInicio: linha.periodoInicio,
      periodoFim: linha.periodoFim,
      fonte: linha.fonte,
    })
  }
  return vigentes
}

/**
 * Grava (upsert) linhas de `aluguel_m2` pela chave primária (municipio, uf, dormitorios,
 * referencia). Valida cada linha (`aluguelM2Schema`); uma inválida lança e nada é gravado.
 */
export async function gravarAlugueisM2(d1: D1Database, linhas: AluguelM2[]): Promise<number> {
  if (linhas.length === 0) return 0
  const validas = linhas.map((linha) => aluguelM2Schema.parse(linha))
  const catalogo = global(d1)
  const instrucoes = emPedacos(validas, ALUGUEIS_POR_INSTRUCAO).map((pedaco) =>
    catalogo.inserir(aluguelM2, pedaco).onConflictDoUpdate({
      target: [aluguelM2.municipio, aluguelM2.uf, aluguelM2.dormitorios, aluguelM2.referencia],
      set: { centavosM2: excluido('centavos_m2') } as never,
    }),
  )
  const [primeira, ...resto] = instrucoes
  await catalogo.lote([primeira!, ...resto])
  return validas.length
}

/**
 * O aluguel por m² vigente (a `referencia` mais recente) de um município. Com `dormitorios`, tenta
 * primeiro a série daquele número de dormitórios e cai para "todos" (`TODOS_OS_DORMITORIOS`).
 * Sem dado → `null`.
 */
export async function aluguelM2Vigente(
  d1: D1Database,
  consulta: { municipio: string; uf: string; dormitorios?: number | null },
): Promise<AluguelM2 | null> {
  const dormitorios =
    consulta.dormitorios && consulta.dormitorios > 0
      ? [consulta.dormitorios, TODOS_OS_DORMITORIOS]
      : [TODOS_OS_DORMITORIOS]
  const linhas = await global(d1)
    .selecionar(
      aluguelM2,
      and(
        eq(aluguelM2.municipio, consulta.municipio),
        eq(aluguelM2.uf, consulta.uf),
        inArray(aluguelM2.dormitorios, dormitorios),
      ),
    )
    .orderBy(desc(aluguelM2.referencia))
  for (const preferido of dormitorios) {
    const linha = linhas.find((item) => item.dormitorios === preferido)
    if (linha) {
      return {
        municipio: linha.municipio,
        uf: linha.uf,
        dormitorios: linha.dormitorios,
        centavosM2: linha.centavosM2,
        referencia: linha.referencia,
      }
    }
  }
  return null
}
