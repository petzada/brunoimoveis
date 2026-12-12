// Job de compatibilidade (frente H, H1; notificacoes.md §1). Consumidor da fila `compatibilidade`:
//
// - `{ perfilId }` → recalcula o perfil contra todos os imóveis ATIVOS das cidades e dos tipos dele.
// - `{ imovelId }` → recalcula o imóvel (qualquer status: o encerramento também é transição) contra
//   todos os perfis cujas cidades e tipos casam com ele.
//
// As contas são da frente C (`avaliarCompatibilidade`, contratos.md §3), recebida por parâmetro: o
// motor passa a real; os testes passam `avaliarCompatibilidadeFalsa`. A gravação usa
// `gravarCompatibilidades` com `soSeMudou` (só reescreve quando o resultado ou a nota mudaram) e a
// camada de dados guarda a transição do resultado (`resultado_anterior`, `resultado_mudou_em`) para
// os alertas (H2). Linhas de imóveis que saíram do alcance do perfil (mudou a cidade ou o tipo) são
// apagadas, para o feed não mostrar compatibilidade velha.
//
// Atravessa usuários por natureza (é rotina da plataforma): lê perfis e ajustes pela porta
// `entreUsuarios`, e cada perfil recebe só os ajustes do próprio dono.
import type { D1Database } from '@cloudflare/workers-types'
import { and, eq, inArray } from 'drizzle-orm'
import type { AmbienteComum } from '../contratos/ambiente'
import type { Analise } from '../contratos/analise'
import type { MensagensDasFilas } from '../contratos/filas'
import {
  compatibilidadeSchema,
  type AjustesUsuario,
  type Compatibilidade,
  type DadosMercado,
  type EntradaRegras,
  type Imovel,
  type PerfilFinanceiro,
  type Premissas,
  type ResultadoCompatibilidade,
} from '../contratos/regras'
import type { NovoItemDeAlerta } from '../contratos/notificacoes'
import { ajustesDasLinhas, analiseDaLinha, imovelDaLinha } from '../db/conversores'
import {
  entreUsuarios,
  global,
  type CompatibilidadeCalculada,
  type EscopoEntreUsuarios,
  type Linha,
} from '../db/dono'
import { perfilDaLinha } from '../db/perfis'
import { carregarPremissas } from '../db/premissas'
import { ajusteUsuario, analise, compatibilidade, imovel, perfilFinanceiro } from '../db/schema'
import { registrarItensDeAlerta } from '../db/notificacoes'
import { dadosMercado } from '../mercado/dados-mercado'
import { itemDaTransicao } from './alertas'

export type AlvoDoRecalculo = MensagensDasFilas['compatibilidade']

/** O que o job precisa de fora. */
export interface DependenciasDoRecalculo {
  /** `avaliarCompatibilidade` da frente C (ou a falsa, nos testes). */
  avaliar: (entrada: EntradaRegras) => Compatibilidade
  /** `CHAVE_CIFRA_PERFIL` (base64), para abrir os valores do perfil. */
  chavePerfil: string
  /**
   * Dados de mercado do imóvel. Padrão: `dadosMercado(d1, imovel)` da frente D, a mesma que a ficha
   * usa (o "precisa ter" e a margem do feed e da ficha batem). Os testes podem passar outra.
   */
  mercado?: (imovel: Imovel) => DadosMercado | Promise<DadosMercado>
  /** Relógio (testes). */
  agora?: () => Date
}

export interface ResumoDoRecalculo {
  perfis: number
  imoveis: number
  /** Pares calculados pelas regras. */
  calculados: number
  /** Linhas inseridas ou reescritas (as iguais não contam). */
  gravados: number
  /** Linhas apagadas porque o imóvel saiu do alcance do perfil. */
  removidos: number
  /** Pares que falharam (perfil que não abre, regra que lançou, resultado fora do contrato). */
  falhas: number
  /** Itens de alerta (`novo`/`passou_a_caber`) registrados; só no recálculo por imóvel. */
  alertas: number
}

/** Parâmetros por consulta no D1 (limite de 100): folga para não encostar. */
const PARAMETROS_POR_CONSULTA = 90
/** `compatibilidade` tem 9 colunas: 10 linhas por inserção = 90 parâmetros. */
const LINHAS_POR_INSERCAO = 10
/** Consultas por `batch` do D1. */
const CONSULTAS_POR_LOTE = 50

const MOTIVO = 'H1: recalcular a compatibilidade entre perfis e imóveis (rotina da plataforma)'

/** Põe na fila o recálculo (quem muda perfil, imóvel ou ajuste chama isto). */
export async function pedirRecalculo(
  ambiente: Pick<AmbienteComum, 'FILA_COMPATIBILIDADE'>,
  alvo: AlvoDoRecalculo,
): Promise<void> {
  await ambiente.FILA_COMPATIBILIDADE.send(alvo)
}

/** Cidade comparável: sem acento, sem espaço sobrando, em maiúsculas ("São Paulo" = "SAO PAULO"). */
export function cidadeComparavel(cidade: string): string {
  return cidade
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

/** O imóvel está nas cidades e nos tipos do perfil? (Bairros ficam para as regras: viram `nao_cabe`.) */
export function imovelNoAlcance(
  perfil: Pick<PerfilFinanceiro, 'cidades' | 'tipos'>,
  imovelAlvo: { uf: string; cidade: string; tipo: string },
): boolean {
  if (!(perfil.tipos as string[]).includes(imovelAlvo.tipo)) return false
  const cidade = cidadeComparavel(imovelAlvo.cidade)
  return perfil.cidades.some(
    (alvo) => alvo.uf === imovelAlvo.uf && cidadeComparavel(alvo.cidade) === cidade,
  )
}

function emPedacos<T>(itens: T[], tamanho: number): T[][] {
  const pedacos: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) pedacos.push(itens.slice(i, i + tamanho))
  return pedacos
}

function mensagemDoErro(erro: unknown): string {
  return (erro instanceof Error ? erro.message : String(erro)).slice(0, 300)
}

/** Análises do catálogo por id (só linhas sem dono: uploads de usuário nunca entram aqui). */
async function carregarAnalises(d1: D1Database, ids: string[]): Promise<Map<string, Analise>> {
  const unicos = [...new Set(ids)]
  const porId = new Map<string, Analise>()
  for (const pedaco of emPedacos(unicos, PARAMETROS_POR_CONSULTA)) {
    for (const linha of await global(d1).selecionar(analise, inArray(analise.id, pedaco))) {
      const lida = analiseDaLinha(linha)
      if (lida) porId.set(linha.id, lida)
    }
  }
  return porId
}

/**
 * `dadosMercado` lembrando cada consulta pelo que ela usa (lugar, tipo e dormitórios): recalcular um
 * perfil contra milhares de imóveis faz centenas de consultas, não milhares.
 */
function mercadoComMemoria(d1: D1Database): (alvo: Imovel) => Promise<DadosMercado> {
  const memoria = new Map<string, Promise<DadosMercado>>()
  return (alvo) => {
    const chave = [alvo.uf, alvo.cidade, alvo.distrito ?? '', alvo.tipo, alvo.quartos ?? ''].join(
      '|',
    )
    let dados = memoria.get(chave)
    if (!dados) {
      dados = dadosMercado(d1, alvo)
      memoria.set(chave, dados)
    }
    return dados
  }
}

interface Par {
  perfil: PerfilFinanceiro
  imovel: Linha<typeof imovel>
  ajustes: AjustesUsuario
}

interface Contexto {
  d1: D1Database
  motor: EscopoEntreUsuarios
  deps: DependenciasDoRecalculo
  premissas: Premissas
  agora: Date
}

/** Roda as regras em cada par e devolve as linhas prontas para gravar. */
async function calcular(
  ctx: Contexto,
  pares: Par[],
  resumo: ResumoDoRecalculo,
): Promise<{ linhas: CompatibilidadeCalculada[]; primeiroErro: string | null }> {
  const analises = await carregarAnalises(
    ctx.d1,
    pares.map((par) => par.imovel.analiseId).filter((id): id is string => Boolean(id)),
  )
  const mercadoDe = ctx.deps.mercado ?? mercadoComMemoria(ctx.d1)
  const linhas: CompatibilidadeCalculada[] = []
  let primeiroErro: string | null = null
  for (const par of pares) {
    try {
      const imovelDoContrato = imovelDaLinha(par.imovel)
      const calculada = ctx.deps.avaliar({
        imovel: imovelDoContrato,
        analise: (par.imovel.analiseId && analises.get(par.imovel.analiseId)) || null,
        perfil: par.perfil,
        premissas: ctx.premissas,
        mercado: await mercadoDe(imovelDoContrato),
        ajustes: par.ajustes,
        agora: ctx.agora,
      })
      const valida = compatibilidadeSchema.parse(calculada)
      if (valida.perfilId !== par.perfil.id || valida.imovelId !== par.imovel.id) {
        throw new Error('a regra devolveu outro par perfil × imóvel')
      }
      linhas.push({
        perfilId: valida.perfilId,
        imovelId: valida.imovelId,
        resultado: valida.resultado,
        nota: valida.nota,
        motivos: valida.motivos,
        financeiro: valida.financeiro,
        calculadaEm: valida.calculadaEm,
      })
      resumo.calculados += 1
    } catch (erro) {
      resumo.falhas += 1
      primeiroErro ??= mensagemDoErro(erro)
    }
  }
  return { linhas, primeiroErro }
}

/** Soma `meta.changes` dos resultados do D1 (quantas linhas a escrita tocou). */
function alteracoes(resultados: unknown[]): number {
  let total = 0
  for (const resultado of resultados) {
    const mudou = (resultado as { meta?: { changes?: number } } | undefined)?.meta?.changes
    if (typeof mudou === 'number') total += mudou
  }
  return total
}

async function gravar(motor: EscopoEntreUsuarios, linhas: CompatibilidadeCalculada[]) {
  const consultas = emPedacos(linhas, LINHAS_POR_INSERCAO).map((pedaco) =>
    motor.gravarCompatibilidades(pedaco, { soSeMudou: true }),
  )
  let gravados = 0
  for (const lote of emPedacos(consultas, CONSULTAS_POR_LOTE)) {
    const [primeira, ...resto] = lote
    gravados += alteracoes(await motor.lote([primeira!, ...resto]))
  }
  return gravados
}

async function apagarPares(
  motor: EscopoEntreUsuarios,
  fixo: {
    coluna: typeof compatibilidade.perfilId | typeof compatibilidade.imovelId
    valor: string
  },
  variavel: typeof compatibilidade.perfilId | typeof compatibilidade.imovelId,
  ids: string[],
): Promise<number> {
  let removidos = 0
  for (const pedaco of emPedacos(ids, PARAMETROS_POR_CONSULTA)) {
    const resultado = await motor.apagar(
      compatibilidade,
      and(eq(fixo.coluna, fixo.valor), inArray(variavel, pedaco))!,
    )
    removidos += alteracoes([resultado])
  }
  return removidos
}

/** Se nada deu certo e houve falha, lança (a mensagem volta para a fila e, persistindo, vai à DLQ). */
function conferir(resumo: ResumoDoRecalculo, primeiroErro: string | null, alvo: AlvoDoRecalculo) {
  if (resumo.falhas === 0) return
  const dados = { alvo, ...resumo, erro: primeiroErro }
  if (resumo.calculados === 0) {
    throw new Error(
      `compatibilidade: nenhum par calculado (${primeiroErro ?? 'erro desconhecido'})`,
    )
  }
  console.error('compatibilidade: pares com falha (os demais foram gravados)', dados)
}

async function recalcularPerfil(ctx: Contexto, perfilId: string): Promise<ResumoDoRecalculo> {
  const resumo: ResumoDoRecalculo = vazio()
  const [linha] = await ctx.motor
    .selecionar(perfilFinanceiro, eq(perfilFinanceiro.id, perfilId))
    .limit(1)
  // Perfil apagado: as linhas dele já saíram em cascata.
  if (!linha) return resumo
  const perfil = await perfilDaLinha(linha, ctx.deps.chavePerfil)
  resumo.perfis = 1

  const ufs = [...new Set(perfil.cidades.map((cidade) => cidade.uf))]
  const noAlcance =
    ufs.length === 0 || perfil.tipos.length === 0
      ? []
      : (
          await global(ctx.d1).selecionar(
            imovel,
            and(inArray(imovel.uf, ufs), inArray(imovel.tipo, perfil.tipos)),
          )
        ).filter((candidato) => imovelNoAlcance(perfil, candidato))
  const ativos = noAlcance.filter((candidato) => candidato.status === 'ativo')
  resumo.imoveis = ativos.length

  // Só os ajustes do dono do perfil.
  const ajustesPorImovel = new Map<string, Linha<typeof ajusteUsuario>[]>()
  for (const ajuste of await ctx.motor.selecionar(
    ajusteUsuario,
    eq(ajusteUsuario.usuarioId, perfil.usuarioId),
  )) {
    const lista = ajustesPorImovel.get(ajuste.imovelId) ?? []
    lista.push(ajuste)
    ajustesPorImovel.set(ajuste.imovelId, lista)
  }

  const { linhas, primeiroErro } = await calcular(
    ctx,
    ativos.map((alvo) => ({
      perfil,
      imovel: alvo,
      ajustes: ajustesDasLinhas(ajustesPorImovel.get(alvo.id) ?? []),
    })),
    resumo,
  )
  resumo.gravados = await gravar(ctx.motor, linhas)

  // Imóveis que saíram das cidades ou dos tipos do perfil. Os encerrados que continuam no alcance
  // ficam (o último resultado vale para favoritos e alertas).
  const alcance = new Set(noAlcance.map((candidato) => candidato.id))
  const existentes = await ctx.motor.selecionarCampos(
    { imovelId: compatibilidade.imovelId },
    compatibilidade,
    eq(compatibilidade.perfilId, perfil.id),
  )
  resumo.removidos = await apagarPares(
    ctx.motor,
    { coluna: compatibilidade.perfilId, valor: perfil.id },
    compatibilidade.imovelId,
    existentes.map((linhaExistente) => linhaExistente.imovelId).filter((id) => !alcance.has(id)),
  )

  conferir(resumo, primeiroErro, { perfilId })
  return resumo
}

async function recalcularImovel(ctx: Contexto, imovelId: string): Promise<ResumoDoRecalculo> {
  const resumo: ResumoDoRecalculo = vazio()
  const alvo = await global(ctx.d1).primeiro(imovel, eq(imovel.id, imovelId))
  // Imóvel apagado: as linhas dele já saíram em cascata.
  if (!alvo) return resumo
  resumo.imoveis = 1

  // O filtro de cidade e tipo roda aqui (as cidades do perfil ficam em JSON): no beta são centenas
  // de perfis. Só os perfis no alcance são decifrados.
  const linhasNoAlcance = (await ctx.motor.selecionar(perfilFinanceiro)).filter((linha) =>
    imovelNoAlcance(
      { cidades: linha.cidades, tipos: linha.tipos as PerfilFinanceiro['tipos'] },
      alvo,
    ),
  )
  const perfis: PerfilFinanceiro[] = []
  let primeiroErro: string | null = null
  for (const linha of linhasNoAlcance) {
    try {
      perfis.push(await perfilDaLinha(linha, ctx.deps.chavePerfil))
    } catch (erro) {
      resumo.falhas += 1
      primeiroErro ??= `perfil ${linha.id}: ${mensagemDoErro(erro)}`
    }
  }
  resumo.perfis = perfis.length

  // Ajustes deste imóvel, por dono: cada perfil recebe só os do próprio usuário.
  const ajustesPorUsuario = new Map<string, Linha<typeof ajusteUsuario>[]>()
  for (const ajuste of await ctx.motor.selecionar(
    ajusteUsuario,
    eq(ajusteUsuario.imovelId, alvo.id),
  )) {
    const lista = ajustesPorUsuario.get(ajuste.usuarioId) ?? []
    lista.push(ajuste)
    ajustesPorUsuario.set(ajuste.usuarioId, lista)
  }

  const calculo = await calcular(
    ctx,
    perfis.map((perfil) => ({
      perfil,
      imovel: alvo,
      ajustes: ajustesDasLinhas(ajustesPorUsuario.get(perfil.usuarioId) ?? []),
    })),
    resumo,
  )
  primeiroErro ??= calculo.primeiroErro

  // Resultado de antes, para os alertas (H2): `novo` e `passou_a_caber` saem daqui, só quando o
  // recálculo vem de mudança no imóvel. Os itens são registrados ANTES de gravar: se a gravação
  // falhar, a nova tentativa vê o mesmo "antes" e o registro repetido não duplica.
  const existentes = await ctx.motor.selecionarCampos(
    { perfilId: compatibilidade.perfilId, resultado: compatibilidade.resultado },
    compatibilidade,
    eq(compatibilidade.imovelId, alvo.id),
  )
  resumo.alertas = await registrarAlertasDoImovel(ctx, alvo, perfis, existentes, calculo.linhas)
  resumo.gravados = await gravar(ctx.motor, calculo.linhas)

  // Perfis que deixaram de casar com o imóvel (cidade ou tipo do imóvel corrigidos na coleta).
  const alcance = new Set(linhasNoAlcance.map((linha) => linha.id))
  resumo.removidos = await apagarPares(
    ctx.motor,
    { coluna: compatibilidade.imovelId, valor: alvo.id },
    compatibilidade.perfilId,
    existentes.map((linhaExistente) => linhaExistente.perfilId).filter((id) => !alcance.has(id)),
  )

  conferir(resumo, primeiroErro, { imovelId })
  return resumo
}

function vazio(): ResumoDoRecalculo {
  return { perfis: 0, imoveis: 0, calculados: 0, gravados: 0, removidos: 0, falhas: 0, alertas: 0 }
}

/** Registra os itens `novo`/`passou_a_caber` dos donos dos perfis. Devolve quantos entraram. */
async function registrarAlertasDoImovel(
  ctx: Contexto,
  alvo: Linha<typeof imovel>,
  perfis: PerfilFinanceiro[],
  existentes: { perfilId: string; resultado: string }[],
  linhas: CompatibilidadeCalculada[],
): Promise<number> {
  const antes = new Map(existentes.map((linha) => [linha.perfilId, linha.resultado]))
  const donos = new Map(perfis.map((perfil) => [perfil.id, perfil.usuarioId]))
  const porUsuario = new Map<string, NovoItemDeAlerta[]>()
  for (const linha of linhas) {
    const usuarioId = donos.get(linha.perfilId)
    if (!usuarioId) continue
    const item = itemDaTransicao({
      anterior: (antes.get(linha.perfilId) as ResultadoCompatibilidade | undefined) ?? null,
      atual: linha.resultado as ResultadoCompatibilidade,
      imovel: alvo,
      perfilId: linha.perfilId,
      agora: ctx.agora,
    })
    if (!item) continue
    const itens = porUsuario.get(usuarioId) ?? []
    itens.push(item)
    porUsuario.set(usuarioId, itens)
  }
  let total = 0
  for (const [usuarioId, itens] of porUsuario) {
    total += await registrarItensDeAlerta(ctx.d1, usuarioId, itens, ctx.agora)
  }
  return total
}

/**
 * Recalcula a compatibilidade de um perfil ou de um imóvel e grava. Idempotente: reprocessar a mesma
 * mensagem não reescreve nada (as linhas iguais ficam como estão).
 */
export async function recalcularCompatibilidade(
  d1: D1Database,
  alvo: AlvoDoRecalculo,
  deps: DependenciasDoRecalculo,
): Promise<ResumoDoRecalculo> {
  const ctx: Contexto = {
    d1,
    motor: entreUsuarios(d1, MOTIVO),
    deps,
    premissas: await carregarPremissas(d1),
    agora: deps.agora?.() ?? new Date(),
  }
  return 'perfilId' in alvo
    ? recalcularPerfil(ctx, alvo.perfilId)
    : recalcularImovel(ctx, alvo.imovelId)
}
