// Painel interno (F13, frente I3; preparo da fatia 5, pedido #82): premissas, regras de modalidade,
// glossário, convites e lista de espera, custos de IA, métricas (PRD 7.3) e reprocessamento.
// Também as leituras públicas do glossário (I1 `/glossario`, I2 `/api/glossario`).
//
// Tudo pela porta `global` (catálogo e operação) ou com SQL agregado sem dado pessoal. A rota confere o
// papel antes de chamar (D35, operacao.md §5): especialista ou fundador; flags e convites em massa só
// fundador. Estas funções não conferem papel.
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm'
import type { RegraModalidade, TermoGlossario } from '../contratos/conteudo'
import type { Modalidade } from '../contratos/dominio'
import type { OperacaoDeIa, ProvedorDeIa } from '../contratos/ia'
import {
  CHAVES_EDITAVEIS_DE_PREMISSA,
  valorDePremissaValido,
  type ChaveEditavelDePremissa,
  type ConviteDoPainel,
  type CustosDeIa,
  type InscricaoNaLista,
  type Metrica,
  type MetricasDoPainel,
  type PedidoDePremissa,
  type PedidoDeRegraModalidade,
  type PedidoDeReprocessar,
  type PeriodoDoPainel,
  type PremissaEditavel,
  type ResumoDosConvites,
  type SituacaoNaLista,
} from '../contratos/painel'
import { DIA_MS } from '../contratos/tempo'
import { limitesDoDiaEmSaoPaulo } from './analises'
import { abrirBanco } from './banco'
import { entreUsuarios, global } from './dono'
import { convite, glossario, perfilFinanceiro, premissa, regraModalidade } from './schema'

// Premissas -------------------------------------------------------------------------------------

const ORDEM_DAS_PREMISSAS = new Map<string, number>(
  CHAVES_EDITAVEIS_DE_PREMISSA.map((chave, i) => [chave, i]),
)

function ehChaveEditavel(chave: string): chave is ChaveEditavelDePremissa {
  return ORDEM_DAS_PREMISSAS.has(chave)
}

/** As premissas do banco na ordem do contrato (chaves fora do contrato não aparecem). */
export async function listarPremissas(d1: D1Database): Promise<PremissaEditavel[]> {
  const linhas = await global(d1).selecionar(premissa)
  return linhas
    .filter((linha) => ehChaveEditavel(linha.chave))
    .sort((a, b) => ORDEM_DAS_PREMISSAS.get(a.chave)! - ORDEM_DAS_PREMISSAS.get(b.chave)!)
    .map((linha) => ({ ...linha, chave: linha.chave as ChaveEditavelDePremissa }))
}

export type ResultadoDaPremissa =
  /** `valorMudou`: `false` quando só a fonte/descrição mudou (o recálculo dos perfis é dispensável). */
  | { ok: true; premissa: PremissaEditavel; valorMudou: boolean }
  | { ok: false; motivo: 'chave_desconhecida' | 'valor_invalido' }

/**
 * Grava uma premissa (valor, e fonte/descrição se vierem) com quem mudou e quando. A chave precisa
 * existir no banco (as sementes da 0002 criam todas). Quem chama enfileira o recálculo de
 * compatibilidade de todos os perfis (`perfisParaRecalcular`).
 */
export async function gravarPremissa(
  d1: D1Database,
  chave: string,
  pedido: PedidoDePremissa,
  por: string,
  agora: Date = new Date(),
): Promise<ResultadoDaPremissa> {
  if (!ehChaveEditavel(chave)) return { ok: false, motivo: 'chave_desconhecida' }
  const valor = valorDePremissaValido(chave, pedido.valor)
  if (valor === null) return { ok: false, motivo: 'valor_invalido' }
  const anterior = await global(d1).primeiro(premissa, eq(premissa.chave, chave))
  const [linha] = (await global(d1)
    .atualizar(
      premissa,
      {
        valor,
        ...(pedido.fonte ? { fonte: pedido.fonte } : {}),
        ...(pedido.descricao ? { descricao: pedido.descricao } : {}),
        atualizadoPor: por,
        atualizadoEm: agora.toISOString(),
      },
      eq(premissa.chave, chave),
    )
    .returning()) as (typeof premissa.$inferSelect)[]
  if (!linha) return { ok: false, motivo: 'chave_desconhecida' }
  return { ok: true, premissa: { ...linha, chave }, valorMudou: anterior?.valor !== linha.valor }
}

/**
 * Perfis de todos os usuários, por id (para enfileirar `compatibilidade` `{ perfilId }` depois de
 * mudar uma premissa). Paginado: passe o último id em `depoisDe`.
 */
export async function perfisParaRecalcular(
  d1: D1Database,
  opcoes: { depoisDe?: string; limite?: number } = {},
): Promise<string[]> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 500), 1), 1000)
  const linhas = await entreUsuarios(d1, 'painel: recalcular todos os perfis após mudar premissa')
    .selecionarCampos(
      { id: perfilFinanceiro.id },
      perfilFinanceiro,
      opcoes.depoisDe ? gt(perfilFinanceiro.id, opcoes.depoisDe) : undefined,
    )
    .orderBy(asc(perfilFinanceiro.id))
    .limit(limite)
  return linhas.map((linha) => linha.id)
}

// Regras de modalidade --------------------------------------------------------------------------

function regraDaLinha(linha: typeof regraModalidade.$inferSelect): RegraModalidade {
  return {
    modalidade: linha.modalidade as Modalidade,
    textoMd: linha.textoMd,
    citacaoFonte: linha.citacaoFonte ?? '',
    revisadoPor: linha.revisadoPor,
    revisadoEm: linha.revisadoEm,
  }
}

export async function listarRegrasModalidade(d1: D1Database): Promise<RegraModalidade[]> {
  const linhas = await global(d1)
    .selecionar(regraModalidade)
    .orderBy(asc(regraModalidade.modalidade))
  return linhas.map(regraDaLinha)
}

export async function regraDaModalidade(
  d1: D1Database,
  modalidade: Modalidade,
): Promise<RegraModalidade | null> {
  const linha = await global(d1).primeiro(
    regraModalidade,
    eq(regraModalidade.modalidade, modalidade),
  )
  return linha ? regraDaLinha(linha) : null
}

/** Cria ou troca o texto da modalidade; quem grava pelo painel fica como revisor (`por`, agora). */
export async function gravarRegraModalidade(
  d1: D1Database,
  modalidade: Modalidade,
  pedido: PedidoDeRegraModalidade,
  por: string,
  agora: Date = new Date(),
): Promise<RegraModalidade> {
  const valores = {
    textoMd: pedido.textoMd,
    citacaoFonte: pedido.citacaoFonte,
    revisadoPor: por,
    revisadoEm: agora.toISOString(),
  }
  const [linha] = await global(d1)
    .inserir(regraModalidade, { modalidade, ...valores })
    .onConflictDoUpdate({ target: regraModalidade.modalidade, set: valores })
    .returning()
  return regraDaLinha(linha)
}

// Glossário -------------------------------------------------------------------------------------

function termoDaLinha(linha: typeof glossario.$inferSelect): TermoGlossario {
  return { ...linha, longoMd: linha.longoMd ?? '' }
}

/** Ordem alfabética do português: acento e caixa não separam ("Ágio" fica no "A"; pedido #83). */
const ORDEM_DO_PORTUGUES = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/**
 * Termos em ordem alfabética do termo, em português (o `collate nocase` do SQLite compara bytes e
 * mandaria "Ágio" e "Ônus" para depois do "Z"; o glossário tem ~60 termos, ordenar aqui é barato).
 * Público (`/glossario`): `soPublicados: true`.
 */
export async function listarGlossario(
  d1: D1Database,
  opcoes: { soPublicados?: boolean } = {},
): Promise<TermoGlossario[]> {
  const linhas = await global(d1).selecionar(
    glossario,
    opcoes.soPublicados ? eq(glossario.publicado, true) : undefined,
  )
  return linhas
    .map(termoDaLinha)
    .sort(
      (a, b) =>
        ORDEM_DO_PORTUGUES.compare(a.termo, b.termo) ||
        (a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0),
    )
}

/** Um termo pela chave (`/glossario/[termo]`); com `soPublicado`, rascunho vira `null`. */
export async function termoDoGlossario(
  d1: D1Database,
  chave: string,
  opcoes: { soPublicado?: boolean } = {},
): Promise<TermoGlossario | null> {
  const linha = await global(d1).primeiro(
    glossario,
    opcoes.soPublicado
      ? and(eq(glossario.chave, chave), eq(glossario.publicado, true))
      : eq(glossario.chave, chave),
  )
  return linha ? termoDaLinha(linha) : null
}

/** Cria ou troca um termo (o schema `pedidoDeTermoSchema` valida antes). */
export async function gravarTermo(d1: D1Database, termo: TermoGlossario): Promise<TermoGlossario> {
  const { termo: nome, curto, longoMd, publicado } = termo
  const valores = { termo: nome, curto, longoMd, publicado }
  const [linha] = await global(d1)
    .inserir(glossario, termo)
    .onConflictDoUpdate({ target: glossario.chave, set: valores })
    .returning()
  return termoDaLinha(linha)
}

/** Apaga um termo. `false` se não existia. */
export async function apagarTermo(d1: D1Database, chave: string): Promise<boolean> {
  const linhas = await global(d1)
    .apagar(glossario, eq(glossario.chave, chave))
    .returning({ chave: glossario.chave })
  return linhas.length > 0
}

// Convites e lista de espera ----------------------------------------------------------------------

const SITUACAO_SQL = sql`case
  when exists (select 1 from usuario u where u.email = l.email) then 'cadastrado'
  when l.convidado_em is not null then 'convidado'
  else 'aguardando' end`

/**
 * Lista de espera por ordem de inscrição (D30; o id é ULID da data de inscrição), com a situação de
 * cada e-mail. Paginada por id (`depoisDe`). Filtro opcional por situação.
 */
export async function listaDeEspera(
  d1: D1Database,
  opcoes: { situacao?: SituacaoNaLista; depoisDe?: string; limite?: number } = {},
): Promise<InscricaoNaLista[]> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 50), 1), 200)
  const depois = opcoes.depoisDe ? sql` and l.id > ${opcoes.depoisDe}` : sql``
  const situacao = opcoes.situacao ? sql` and ${SITUACAO_SQL} = ${opcoes.situacao}` : sql``
  // Operação (sem dono de usuário): o painel cruza com `usuario` só para saber se já se cadastrou.
  return abrirBanco(d1).all<InscricaoNaLista>(sql`
    select l.id as id, l.email as email, l.criado_em as criadoEm, l.aceite_versao as aceiteVersao,
      l.convidado_em as convidadoEm, ${SITUACAO_SQL} as situacao
    from lista_espera l
    where 1 = 1${depois}${situacao}
    order by l.id
    limit ${limite}`)
}

/** Convites por ordem de criação, paginados por id. */
export async function listarConvites(
  d1: D1Database,
  opcoes: { depoisDe?: string; limite?: number } = {},
): Promise<ConviteDoPainel[]> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 50), 1), 200)
  const linhas = await global(d1)
    .selecionar(convite, opcoes.depoisDe ? gt(convite.id, opcoes.depoisDe) : undefined)
    .orderBy(asc(convite.id))
    .limit(limite)
  return linhas.map(({ id, email, criadoPor, usadoEm, usadoPor }) => ({
    id,
    email,
    criadoPor,
    usadoEm,
    usadoPor,
  }))
}

/** Contagens do topo da tela de convites. */
export async function resumoDosConvites(d1: D1Database): Promise<ResumoDosConvites> {
  const [linha] = await abrirBanco(d1).all<Record<keyof ResumoDosConvites, number>>(sql`
    select
      (select count(*) from lista_espera) as inscritos,
      (select count(*) from lista_espera l where l.convidado_em is null
        and not exists (select 1 from usuario u where u.email = l.email)) as aguardando,
      (select count(*) from convite) as convites,
      (select count(*) from convite where usado_em is not null) as convitesUsados`)
  return {
    inscritos: Number(linha?.inscritos ?? 0),
    aguardando: Number(linha?.aguardando ?? 0),
    convites: Number(linha?.convites ?? 0),
    convitesUsados: Number(linha?.convitesUsados ?? 0),
  }
}

// Custos de IA ----------------------------------------------------------------------------------

/** Início do primeiro dia e fim do último (UTC, ISO) de um período em dias de São Paulo. */
export function limitesDoPeriodo(periodo: PeriodoDoPainel): { inicio: string; fim: string } {
  return {
    inicio: limitesDoDiaEmSaoPaulo(periodo.de).inicio,
    fim: limitesDoDiaEmSaoPaulo(periodo.ate).fim,
  }
}

/** Custos de IA agregados do período (`custo_ia`, uma linha por chamada). */
export async function custosDeIa(d1: D1Database, periodo: PeriodoDoPainel): Promise<CustosDeIa> {
  const { inicio, fim } = limitesDoPeriodo(periodo)
  const banco = abrirBanco(d1)
  const noPeriodo = sql`em >= ${inicio} and em < ${fim}`
  // Dia de São Paulo: UTC−3 fixo (contratos/tempo).
  const [porDia, porOperacao, porModelo, [total]] = await Promise.all([
    banco.all<{ dia: string; usd: number; chamadas: number }>(sql`
      select substr(strftime('%Y-%m-%dT%H:%M:%fZ', em, '-3 hours'), 1, 10) as dia,
        sum(custo_usd) as usd, count(*) as chamadas
      from custo_ia where ${noPeriodo} group by dia order by dia`),
    banco.all<{ operacao: OperacaoDeIa; usd: number; chamadas: number }>(sql`
      select operacao, sum(custo_usd) as usd, count(*) as chamadas
      from custo_ia where ${noPeriodo} group by operacao order by usd desc`),
    banco.all<{ provedor: ProvedorDeIa; modelo: string; usd: number; chamadas: number }>(sql`
      select provedor, modelo, sum(custo_usd) as usd, count(*) as chamadas
      from custo_ia where ${noPeriodo} group by provedor, modelo order by usd desc`),
    banco.all<{ usd: number | null; chamadas: number; emLote: number | null }>(sql`
      select sum(custo_usd) as usd, count(*) as chamadas,
        sum(case when lote then custo_usd else 0 end) as emLote
      from custo_ia where ${noPeriodo}`),
  ])
  const numeros = <T extends { usd: number; chamadas: number }>(linhas: T[]) =>
    linhas.map((linha) => ({ ...linha, usd: Number(linha.usd), chamadas: Number(linha.chamadas) }))
  return {
    periodo,
    totalUsd: Number(total?.usd ?? 0),
    chamadas: Number(total?.chamadas ?? 0),
    emLoteUsd: Number(total?.emLote ?? 0),
    porDia: numeros(porDia),
    porOperacao: numeros(porOperacao),
    porModelo: numeros(porModelo),
  }
}

// Métricas (PRD 7.3) ----------------------------------------------------------------------------

function metrica(
  numerador: number,
  denominador: number,
  meta: number | null,
  sentido: Metrica['sentido'],
): Metrica {
  return {
    valor: denominador > 0 ? numerador / denominador : null,
    numerador,
    denominador,
    meta,
    sentido,
  }
}

const SEM_DADO_NO_M0 = (meta: number): Metrica => metrica(0, 0, meta, 'minimo')

/**
 * Métricas do PRD 7.3 no período (dias de São Paulo), a partir de `rastreio_evento`, `usuario`,
 * `perfil_financeiro`, `analise`, `campo_revisao` e `custo_ia`. Definições em `MetricasDoPainel`.
 * Só agregados: nenhuma linha de usuário sai daqui.
 */
export async function metricasDoPainel(
  d1: D1Database,
  periodo: PeriodoDoPainel,
): Promise<MetricasDoPainel> {
  const { inicio, fim } = limitesDoPeriodo(periodo)
  const semanas = (Date.parse(fim) - Date.parse(inicio)) / (7 * DIA_MS)
  const banco = abrirBanco(d1)
  const umDia = (coluna: string) => sql.raw(`strftime('%Y-%m-%dT%H:%M:%fZ', ${coluna}, '+1 day')`)
  // Agregados que atravessam usuários (painel): só contagens saem.
  const [[ativacao], [aha], [uso], [qualidade], [correcoes]] = await Promise.all([
    banco.all<{ cadastros: number; ativados: number }>(sql`
      select count(*) as cadastros, coalesce(sum(case when
        exists (select 1 from perfil_financeiro p where p.usuario_id = u.id)
        and (select count(*) from rastreio_evento e where e.usuario_id = u.id
          and e.nome = 'ficha_aberta' and e.em >= u.criado_em and e.em < ${umDia('u.criado_em')}) >= 3
        then 1 else 0 end), 0) as ativados
      from usuario u where u.criado_em >= ${inicio} and u.criado_em < ${fim}`),
    banco.all<{ perfis: number; aha: number }>(sql`
      with primeiro as (
        select usuario_id, min(criado_em) as em from perfil_financeiro group by usuario_id)
      select count(*) as perfis, coalesce(sum(case when exists (
          select 1 from rastreio_evento e where e.usuario_id = p.usuario_id
            and e.nome = 'ficha_aberta' and json_extract(e.props, '$.resultado') = 'cabe'
            and e.em >= p.em and e.em < ${umDia('p.em')})
        then 1 else 0 end), 0) as aha
      from primeiro p where p.em >= ${inicio} and p.em < ${fim}`),
    banco.all<{ fichas: number; ativos: number; custo: number | null }>(sql`
      select
        (select count(*) from rastreio_evento where nome = 'ficha_aberta'
          and em >= ${inicio} and em < ${fim}) as fichas,
        (select count(distinct usuario_id) from rastreio_evento where usuario_id is not null
          and em >= ${inicio} and em < ${fim}) as ativos,
        (select sum(custo_usd) from custo_ia where em >= ${inicio} and em < ${fim}) as custo`),
    banco.all<{ campos: number; naoVerificados: number }>(sql`
      select count(*) as campos,
        coalesce(sum(case when json_extract(c.value, '$.status') in ('nao_verificado', 'corrigido') then 1 else 0 end), 0)
          as naoVerificados
      from analise a, json_each(a.campos) c
      where a.usuario_id is null and a.status = 'concluida'
        and a.concluida_em >= ${inicio} and a.concluida_em < ${fim}`),
    banco.all<{ corrigidos: number }>(sql`
      select count(*) as corrigidos from campo_revisao
      where revisado_em >= ${inicio} and revisado_em < ${fim}`),
  ])
  const fichas = Number(uso?.fichas ?? 0)
  const ativos = Number(uso?.ativos ?? 0)
  const campos = Number(qualidade?.campos ?? 0)
  return {
    periodo,
    ativacao: metrica(
      Number(ativacao?.ativados ?? 0),
      Number(ativacao?.cadastros ?? 0),
      0.5,
      'minimo',
    ),
    momentoAha: metrica(Number(aha?.aha ?? 0), Number(aha?.perfis ?? 0), 0.7, 'minimo'),
    northStar: metrica(fichas, ativos * semanas, 5, 'minimo'),
    qualidadeIa: metrica(Number(qualidade?.naoVerificados ?? 0), campos, 0.05, 'maximo'),
    correcoes: metrica(Number(correcoes?.corrigidos ?? 0), campos, 0.02, 'maximo'),
    custoIaPorUsuarioUsd: metrica(Number(uso?.custo ?? 0), ativos, null, 'maximo'),
    conversaoIsca: SEM_DADO_NO_M0(0.3),
    conversaoPago: SEM_DADO_NO_M0(0.05),
    retencao: SEM_DADO_NO_M0(0.6),
  }
}

// Reprocessar análises ----------------------------------------------------------------------------

export interface ImovelParaReprocessar {
  imovelId: string
  /** Documentos do catálogo ligados ao imóvel, em ordem de id (a mensagem da fila `analise`). */
  documentoIds: string[]
}

/**
 * Imóveis a reanalisar, por id (`depoisDe` = último id, para paginar), com os documentos para a
 * mensagem `{ imovelId, documentoIds, modo: 'lote' }` da fila `analise`. Só imóveis com documento.
 * `versaoAtual` é o `VERSAO_PROMPT` da frente B (a rota passa).
 */
export async function imoveisParaReprocessar(
  d1: D1Database,
  pedido: PedidoDeReprocessar,
  opcoes: { versaoAtual: string; depoisDe?: string; limite?: number; agora?: Date },
): Promise<{ itens: ImovelParaReprocessar[]; proximo: string | null }> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 100), 1), 100)
  const depois = opcoes.depoisDe ? sql` and i.id > ${opcoes.depoisDe}` : sql``
  let filtro
  if (pedido.alvo === 'falhas') {
    const agora = opcoes.agora ?? new Date()
    const desde = new Date(agora.getTime() - pedido.dias * DIA_MS).toISOString()
    filtro = sql`i.status = 'ativo' and exists (
      select 1 from analise a where a.imovel_id = i.id and a.usuario_id is null
        and a.status = 'falhou' and a.criada_em >= ${desde}
        and a.criada_em = (select max(b.criada_em) from analise b
          where b.imovel_id = i.id and b.usuario_id is null))`
  } else if (pedido.alvo === 'versao_antiga') {
    filtro = sql`i.status = 'ativo' and exists (
      select 1 from analise a where a.id = i.analise_id and a.versao_prompt <> ${opcoes.versaoAtual})`
  } else {
    const ids = [...new Set(pedido.imovelIds)]
    filtro = inArray(sql`i.id`, ids)
  }
  const linhas = await abrirBanco(d1).all<{ imovelId: string; documentoIds: string }>(sql`
    select i.id as imovelId,
      (select json_group_array(documento_id) from (
        select l.documento_id from imovel_documento l join documento d on d.id = l.documento_id
        where l.imovel_id = i.id and d.usuario_id is null order by l.documento_id)) as documentoIds
    from imovel i
    where ${filtro}${depois}
      and exists (select 1 from imovel_documento l where l.imovel_id = i.id)
    order by i.id
    limit ${limite + 1}`)
  const itens = linhas.slice(0, limite).map((linha) => ({
    imovelId: linha.imovelId,
    documentoIds: JSON.parse(linha.documentoIds) as string[],
  }))
  return { itens, proximo: linhas.length > limite ? (itens.at(-1)?.imovelId ?? null) : null }
}
