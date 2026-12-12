// Alertas e resumos por e-mail (frente H, H2; notificacoes.md §2). A rotina `alertas` do motor roda a
// cada 15 min (`agendadoPara` = o minuto agendado, início da janela):
//
// 1. Registra os itens que só a rotina enxerga: leilão em menos de 48 h nos favoritos (todos os
//    usuários) e, para cada destinatário do grupo, as mudanças nos favoritos (`preco_caiu`,
//    `segunda_praca`, `encerrado`). `novo` e `passou_a_caber` são registrados pelo H1
//    (`compatibilidade.ts`) quando o recálculo vem de uma mudança no IMÓVEL: editar o perfil não
//    dispara alerta.
// 2. Para cada destinatário do grupo (imediato a cada 15 min; diário às 08:00; semanal na segunda às
//    08:00), prende até 5 itens pendentes à mensagem da janela (`chaveDaMensagemDeAlerta`), monta os
//    dados do e-mail e põe na fila `notificar`. A mensagem tem a chave de idempotência da janela: a
//    rotina repetida devolve os mesmos itens, e o envio (`envio.ts`) sai uma vez só (a mesma chave vai
//    como `Idempotency-Key` ao provedor).
//
// Regras:
// - O mesmo imóvel nunca vai duas vezes pelo mesmo motivo (PK de `alerta_item`).
// - Itens que não couberam nos 5 não esperam a próxima mensagem: ficam presos a `<chave>:excedente`
//   e o e-mail diz "mais N no feed" (sem rajada de e-mails depois de uma coleta grande).
// - Itens velhos demais para o grupo (ex.: acumulados enquanto os alertas estavam desligados) ficam
//   presos a `<chave>:vencido` e não aparecem.
// - Frequência efetiva = a escolhida em `/conta`, rebaixada ao que o plano permite (`LIMITES`); no M0,
//   com `beta_fechado`, todo mundo é Investidor e vale a escolhida.
// - Descadastro e conta marcada para exclusão ficam de fora (`destinatariosDeAlerta`) e são
//   conferidos de novo na hora do envio (`destinoAtualDoAlerta`).
import type { D1Database } from '@cloudflare/workers-types'
import { eq, inArray } from 'drizzle-orm'
import { LIMITES, type Plano } from '../assinatura'
import type { AmbienteComum } from '../contratos/ambiente'
import { DESLOCAMENTO_DE_SAO_PAULO_MS, DIA_MS, HORA_MS } from '../contratos/tempo'
import {
  chaveDaMensagemDeAlerta,
  JANELA_DO_ALERTA_IMEDIATO_MS,
  MAXIMO_DE_IMOVEIS_POR_ALERTA,
  urlDeDescadastro,
  type FrequenciaDeAlerta,
  type ItemDeAlerta,
  type NovoItemDeAlerta,
} from '../contratos/notificacoes'
import type { MensagemSaida } from '../contratos/portas'
import type { ResultadoCompatibilidade } from '../contratos/regras'
import { planoEfetivo } from '../cotas'
import { doUsuario, global, type Linha } from '../db/dono'
import {
  agruparItensDeAlerta,
  destinatariosDeAlerta,
  emailParaAlerta,
  eventosDosFavoritos,
  favoritosComLeilaoEntre,
  preferenciasDoUsuario,
  registrarItensDeAlerta,
  soltarItensDaMensagem,
  tokenDeDescadastro,
  type EventoDeFavorito,
} from '../db/notificacoes'
import { compatibilidade, imovel, imovelEvento, notificacao, perfilFinanceiro } from '../db/schema'
import type { DadosDoAlerta, ImovelDoAlerta, ModeloDeAlerta } from '../email/modelos'
import { ehModeloDeAlerta } from '../email/modelos'

/** Modelo do e-mail de cada frequência. */
export const MODELO_DA_FREQUENCIA: Record<FrequenciaDeAlerta, ModeloDeAlerta> = {
  imediato: 'alerta_imediato',
  diario: 'resumo_diario',
  semanal: 'resumo_semanal',
}

/** Até onde a rotina procura mudanças nos favoritos (com folga para uma rodada perdida). */
const JANELA_DOS_EVENTOS_MS: Record<FrequenciaDeAlerta, number> = {
  imediato: DIA_MS,
  diario: DIA_MS + 2 * HORA_MS,
  semanal: 7 * DIA_MS + 2 * HORA_MS,
}

/** Item pendente mais velho que isto não aparece mais (fica preso a `<chave>:vencido`). */
const VALIDADE_DO_ITEM_MS: Record<FrequenciaDeAlerta, number> = {
  imediato: 2 * DIA_MS,
  diario: 2 * DIA_MS,
  semanal: 8 * DIA_MS,
}

/** "Leilão em menos de 48 h" nos favoritos. */
export const ANTECEDENCIA_DO_LEILAO_MS = 48 * HORA_MS
/** Imóvel visto pela primeira vez há menos que isto conta como `novo` no H1. */
export const IMOVEL_NOVO_ATE_MS = 7 * DIA_MS
/** Sem limite prático para os itens que sobram (excedentes e vencidos). */
const TODOS = 100_000
/** Destinatários por página. */
const POR_PAGINA = 100

const ORDEM_DA_FREQUENCIA: FrequenciaDeAlerta[] = ['imediato', 'diario', 'semanal']

/**
 * A frequência que vale: a escolhida, rebaixada ao máximo do plano (Grátis só semanal, Iniciante até
 * diário, Investidor qualquer uma).
 */
export function frequenciaEfetiva(escolhida: FrequenciaDeAlerta, plano: Plano): FrequenciaDeAlerta {
  const maxima = LIMITES[plano].alertas
  return ORDEM_DA_FREQUENCIA.indexOf(escolhida) >= ORDEM_DA_FREQUENCIA.indexOf(maxima)
    ? escolhida
    : maxima
}

// Itens que a rotina registra ---------------------------------------------------------------------

function numero(objeto: unknown, campo: string): number | null {
  if (!objeto || typeof objeto !== 'object') return null
  const valor = (objeto as Record<string, unknown>)[campo]
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null
}

function texto(objeto: unknown, campo: string): string | null {
  if (!objeto || typeof objeto !== 'object') return null
  const valor = (objeto as Record<string, unknown>)[campo]
  return typeof valor === 'string' ? valor : null
}

/**
 * Mudança no favorito que vira item (a `referencia` é o id do evento: cada queda de preço avisa).
 * Formato dos eventos: `shared/coleta/plano.ts` (frente A).
 */
export function itemDoEventoDeFavorito(evento: EventoDeFavorito): NovoItemDeAlerta | null {
  const base = { imovelId: evento.imovelId, referencia: evento.eventoId, perfilId: null }
  if (evento.tipo === 'preco') {
    const antes = numero(evento.antes, 'precoCentavos')
    const depois = numero(evento.depois, 'precoCentavos')
    return antes !== null && depois !== null && depois < antes
      ? { ...base, motivo: 'preco_caiu' }
      : null
  }
  if (evento.tipo === 'praca') {
    const antes = texto(evento.antes, 'modalidade')
    const depois = texto(evento.depois, 'modalidade')
    return depois === 'leilao_2_praca' && antes !== 'leilao_2_praca'
      ? { ...base, motivo: 'segunda_praca' }
      : null
  }
  if (evento.tipo === 'status') {
    return texto(evento.depois, 'status') === 'encerrado' ? { ...base, motivo: 'encerrado' } : null
  }
  return null
}

/** Registra as mudanças nos favoritos do usuário desde `desde`. Devolve quantos itens entraram. */
export async function registrarMudancasNosFavoritos(
  d1: D1Database,
  usuarioId: string,
  desde: Date,
  agora: Date,
): Promise<number> {
  const eventos = await eventosDosFavoritos(d1, usuarioId, {
    desde: desde.toISOString(),
    tipos: ['preco', 'praca', 'status'],
    limite: 500,
  })
  const itens = eventos
    .map(itemDoEventoDeFavorito)
    .filter((item): item is NovoItemDeAlerta => item !== null)
  return registrarItensDeAlerta(d1, usuarioId, itens, agora)
}

/**
 * Leilão (1º ou 2º) nos próximos 2 dias, nos favoritos de todos os usuários ativos. A `referencia` é a
 * data: o 1º e o 2º leilão avisam cada um uma vez. Devolve quantos itens entraram.
 */
export async function registrarLeiloesProximos(d1: D1Database, agora: Date): Promise<number> {
  const de = agora.toISOString()
  const ate = new Date(agora.getTime() + ANTECEDENCIA_DO_LEILAO_MS).toISOString()
  let total = 0
  let depoisDe: { usuarioId: string; imovelId: string } | undefined
  for (;;) {
    const pagina = await favoritosComLeilaoEntre(d1, { de, ate, depoisDe, limite: 500 })
    const porUsuario = new Map<string, NovoItemDeAlerta[]>()
    for (const linha of pagina) {
      const itens = porUsuario.get(linha.usuarioId) ?? []
      itens.push({ imovelId: linha.imovelId, motivo: 'leilao_48h', referencia: linha.dataLeilao })
      porUsuario.set(linha.usuarioId, itens)
    }
    for (const [usuarioId, itens] of porUsuario) {
      total += await registrarItensDeAlerta(d1, usuarioId, itens, agora)
    }
    if (pagina.length < 500) return total
    const ultima = pagina.at(-1)!
    depoisDe = { usuarioId: ultima.usuarioId, imovelId: ultima.imovelId }
  }
}

// Itens que o H1 registra ---------------------------------------------------------------------------

const CABE: readonly ResultadoCompatibilidade[] = ['cabe', 'apertado']

/**
 * Item de alerta de um par recalculado por mudança no imóvel (H1): `novo` quando o imóvel acabou de
 * entrar no catálogo e o perfil ainda não tinha resultado; `passou_a_caber` quando era `nao_cabe` e
 * agora cabe (ou fica apertado). Imóvel encerrado não avisa.
 */
export function itemDaTransicao(entrada: {
  anterior: ResultadoCompatibilidade | null
  atual: ResultadoCompatibilidade
  imovel: Pick<Linha<typeof imovel>, 'id' | 'status' | 'vistoPrimeiroEm'>
  perfilId: string
  agora: Date
}): NovoItemDeAlerta | null {
  const { anterior, atual, perfilId, agora } = entrada
  if (entrada.imovel.status !== 'ativo' || !CABE.includes(atual)) return null
  const base = { imovelId: entrada.imovel.id, perfilId }
  if (anterior === null) {
    const visto = Date.parse(entrada.imovel.vistoPrimeiroEm)
    return Number.isFinite(visto) && agora.getTime() - visto <= IMOVEL_NOVO_ATE_MS
      ? { ...base, motivo: 'novo' }
      : null
  }
  return anterior === 'nao_cabe' ? { ...base, motivo: 'passou_a_caber' } : null
}

// Montagem da mensagem ---------------------------------------------------------------------------

/** "SAO PAULO" → "Sao Paulo"; "vila mariana" → "Vila Mariana" (preposições em minúsculas). */
export function nomeProprio(texto: string): string {
  const minusculas = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])
  return texto
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((parte, i) =>
      i > 0 && minusculas.has(parte) ? parte : parte.charAt(0).toUpperCase() + parte.slice(1),
    )
    .join(' ')
}

function proximoLeilao(linha: Linha<typeof imovel>, agora: Date): string | null {
  const datas = [linha.dataLeilao1, linha.dataLeilao2].filter((d): d is string => Boolean(d))
  const futura = datas.filter((d) => Date.parse(d) >= agora.getTime()).sort()[0]
  return futura ?? datas.sort().at(-1) ?? null
}

const PESO: Record<ResultadoCompatibilidade, number> = { cabe: 2, apertado: 1, nao_cabe: 0 }

/**
 * Dados do e-mail: só o catálogo (público) e o resultado nos perfis do próprio destinatário. Itens
 * de leilão em 48 h cujo leilão já passou (resumo semanal) saem.
 */
export async function dadosDosItens(
  d1: D1Database,
  usuarioId: string,
  itens: ItemDeAlerta[],
  agora: Date,
): Promise<ImovelDoAlerta[]> {
  const ids = [...new Set(itens.map((item) => item.imovelId))]
  if (ids.length === 0) return []
  const imoveis = new Map(
    (await global(d1).selecionar(imovel, inArray(imovel.id, ids))).map((l) => [l.id, l]),
  )
  const eu = doUsuario(d1, usuarioId)
  const nomes = new Map(
    (
      await eu.selecionarCampos(
        { id: perfilFinanceiro.id, nome: perfilFinanceiro.nome },
        perfilFinanceiro,
      )
    ).map((p) => [p.id, p.nome]),
  )
  const compatibilidades = await eu.compatibilidades(inArray(compatibilidade.imovelId, ids))
  // Preço antes da queda (motivo `preco_caiu`: a `referencia` é o id do evento, catálogo público).
  const idsDeEventos = itens
    .filter((item) => item.motivo === 'preco_caiu' && item.referencia)
    .map((item) => item.referencia)
  const precosAnteriores = new Map(
    idsDeEventos.length === 0
      ? []
      : (await global(d1).selecionar(imovelEvento, inArray(imovelEvento.id, idsDeEventos))).map(
          (evento) => [evento.id, numero(evento.antes, 'precoCentavos')],
        ),
  )

  const dados: ImovelDoAlerta[] = []
  for (const item of itens) {
    const linha = imoveis.get(item.imovelId)
    if (!linha) continue
    if (
      item.motivo === 'leilao_48h' &&
      item.referencia &&
      Date.parse(item.referencia) < agora.getTime()
    ) {
      continue
    }
    const doImovel = compatibilidades.filter((c) => c.imovelId === item.imovelId)
    const escolhida =
      doImovel.find((c) => c.perfilId === item.perfilId) ??
      [...doImovel].sort(
        (a, b) =>
          PESO[b.resultado as ResultadoCompatibilidade] -
            PESO[a.resultado as ResultadoCompatibilidade] || b.nota - a.nota,
      )[0]
    const custoTotal = (escolhida?.financeiro as { custoTotalCentavos?: unknown } | undefined)
      ?.custoTotalCentavos
    const bairro = [linha.bairro, linha.distrito].find((parte) => Boolean(parte?.trim()))
    dados.push({
      imovelId: linha.id,
      motivo: item.motivo,
      tipo: linha.tipo,
      bairro: bairro ? nomeProprio(bairro) : null,
      cidade: nomeProprio(linha.cidade),
      precoCentavos: linha.precoCentavos ?? null,
      precoAnteriorCentavos:
        item.motivo === 'preco_caiu' ? (precosAnteriores.get(item.referencia) ?? null) : null,
      custoTotalCentavos:
        typeof custoTotal === 'number' && Number.isFinite(custoTotal) && custoTotal >= 0
          ? Math.round(custoTotal)
          : null,
      resultado: (escolhida?.resultado as ResultadoCompatibilidade | undefined) ?? null,
      perfil: escolhida ? (nomes.get(escolhida.perfilId) ?? null) : null,
      dataLeilao:
        item.motivo === 'leilao_48h' && item.referencia
          ? item.referencia
          : proximoLeilao(linha, agora),
    })
  }
  return dados
}

type AmbienteDosAlertas = Pick<AmbienteComum, 'DB' | 'URL_BASE' | 'FILA_NOTIFICAR'>

/**
 * Prende os itens da janela à mensagem do usuário e devolve a `MensagemSaida` (ou `null` se não há
 * nada a mandar). Idempotente pela chave da janela.
 */
export async function mensagemDeAlerta(
  ambiente: Pick<AmbienteComum, 'DB' | 'URL_BASE'>,
  destinatario: { usuarioId: string; email: string },
  frequencia: FrequenciaDeAlerta,
  janela: Date,
): Promise<MensagemSaida | null> {
  const d1 = ambiente.DB
  const { usuarioId } = destinatario
  const modelo = MODELO_DA_FREQUENCIA[frequencia]
  const chave = chaveDaMensagemDeAlerta(modelo, usuarioId, janela)
  const ate = janela.toISOString()

  await agruparItensDeAlerta(
    d1,
    usuarioId,
    `${chave}:vencido`,
    {
      limite: TODOS,
      registradosAte: new Date(janela.getTime() - VALIDADE_DO_ITEM_MS[frequencia]).toISOString(),
    },
    janela,
  )
  const itens = await agruparItensDeAlerta(
    d1,
    usuarioId,
    chave,
    { limite: MAXIMO_DE_IMOVEIS_POR_ALERTA, registradosAte: ate },
    janela,
  )
  if (itens.length === 0) return null
  const excedentes = await agruparItensDeAlerta(
    d1,
    usuarioId,
    `${chave}:excedente`,
    { limite: TODOS, registradosAte: ate },
    janela,
  )

  const imoveis = await dadosDosItens(d1, usuarioId, itens, janela)
  if (imoveis.length === 0) return null
  const dados: DadosDoAlerta & { destinoTipo: 'usuario'; destinoId: string } = {
    destinoTipo: 'usuario',
    destinoId: usuarioId,
    itens: imoveis,
    excedentes: excedentes.length,
    urlDescadastro: urlDeDescadastro(ambiente.URL_BASE, await tokenDeDescadastro(d1, usuarioId)),
    janela: janela.toISOString(),
  }
  return { destino: destinatario.email, modelo, dados, chaveIdempotencia: chave }
}

export interface ResumoDosAlertas {
  /** Itens de leilão em 48 h registrados nesta rodada. */
  leiloesProximos: number
  /** Itens de mudança nos favoritos registrados nesta rodada. */
  mudancasNosFavoritos: number
  /** Mensagens postas na fila, por frequência. */
  mensagens: Record<FrequenciaDeAlerta, number>
  /** Destinatários que falharam nesta rodada (os itens deles voltaram a pendentes). */
  falhas: number
}

/** Grupos que rodam na janela: imediato sempre; diário às 08:00; semanal às segundas 08:00. */
export function gruposDaJanela(janela: Date): FrequenciaDeAlerta[] {
  const emSaoPaulo = new Date(janela.getTime() + DESLOCAMENTO_DE_SAO_PAULO_MS)
  const oitoEmPonto = emSaoPaulo.getUTCHours() === 8 && emSaoPaulo.getUTCMinutes() === 0
  if (!oitoEmPonto) return ['imediato']
  return emSaoPaulo.getUTCDay() === 1 ? ['imediato', 'diario', 'semanal'] : ['imediato', 'diario']
}

/** Frequências escolhidas que podem cair no grupo depois do rebaixamento pelo plano. */
const ESCOLHAS_DO_GRUPO: Record<FrequenciaDeAlerta, FrequenciaDeAlerta[]> = {
  imediato: ['imediato'],
  diario: ['diario', 'imediato'],
  semanal: ['semanal', 'diario', 'imediato'],
}

/**
 * Um destinatário do grupo: registra as mudanças nos favoritos, prende os itens da janela e põe a
 * mensagem na fila. Se algo falhar depois de prender os itens e antes de a mensagem entrar na fila,
 * os itens voltam a pendentes (senão ficariam presos a uma chave que nunca sai, e o diário/semanal
 * só roda de novo amanhã ou na outra semana). Se a mensagem desta chave já foi tratada pelo envio
 * (linha em `notificacao`), não solta: soltar mandaria os mesmos imóveis de novo noutra chave.
 */
async function alertarDestinatario(
  ambiente: AmbienteDosAlertas,
  destinatario: { usuarioId: string; email: string },
  escolhida: FrequenciaDeAlerta,
  grupo: FrequenciaDeAlerta,
  janela: Date,
  desde: Date,
  resumo: ResumoDosAlertas,
): Promise<void> {
  const d1 = ambiente.DB
  const { usuarioId } = destinatario
  const plano = await planoEfetivo(d1, usuarioId, janela)
  if (frequenciaEfetiva(escolhida, plano) !== grupo) return
  resumo.mudancasNosFavoritos += await registrarMudancasNosFavoritos(d1, usuarioId, desde, janela)
  const chave = chaveDaMensagemDeAlerta(MODELO_DA_FREQUENCIA[grupo], usuarioId, janela)
  try {
    const mensagem = await mensagemDeAlerta(ambiente, destinatario, grupo, janela)
    if (!mensagem) return
    await ambiente.FILA_NOTIFICAR.send(mensagem)
    resumo.mensagens[grupo] += 1
  } catch (erro) {
    const jaTratada = await global(d1).primeiro(
      notificacao,
      eq(notificacao.chaveIdempotencia, chave),
    )
    if (!jaTratada) {
      await soltarItensDaMensagem(d1, usuarioId, chave)
      await soltarItensDaMensagem(d1, usuarioId, `${chave}:excedente`)
    }
    throw erro
  }
}

async function processarGrupo(
  ambiente: AmbienteDosAlertas,
  grupo: FrequenciaDeAlerta,
  janela: Date,
  resumo: ResumoDosAlertas,
): Promise<void> {
  const d1 = ambiente.DB
  const desde = new Date(janela.getTime() - JANELA_DOS_EVENTOS_MS[grupo])
  for (const escolhida of ESCOLHAS_DO_GRUPO[grupo]) {
    let depoisDe: string | undefined
    for (;;) {
      const pagina = await destinatariosDeAlerta(d1, {
        frequencia: escolhida,
        depoisDe,
        limite: POR_PAGINA,
      })
      for (const destinatario of pagina) {
        try {
          await alertarDestinatario(ambiente, destinatario, escolhida, grupo, janela, desde, resumo)
        } catch (erro) {
          // Um usuário com problema não segura os outros; a rotina lança no fim (`rodarAlertas`).
          resumo.falhas += 1
          console.error('alertas: destinatário falhou', {
            grupo,
            erro: erro instanceof Error ? erro.message.slice(0, 200) : 'erro',
          })
        }
      }
      if (pagina.length < POR_PAGINA) break
      depoisDe = pagina.at(-1)!.usuarioId
    }
  }
}

/** Início da janela de 15 min que contém o instante. */
export function inicioDaJanela(instante: number): Date {
  const tamanho = JANELA_DO_ALERTA_IMEDIATO_MS
  return new Date(Math.floor(instante / tamanho) * tamanho)
}

/**
 * A rotina dos alertas (motor, a cada 15 min). `agendadoPara` é o minuto agendado do cron; sem ele
 * (chamada manual), vale o início da janela atual.
 */
export async function rodarAlertas(
  ambiente: AmbienteDosAlertas,
  agendadoPara: number,
): Promise<ResumoDosAlertas> {
  const janela = inicioDaJanela(agendadoPara)
  const resumo: ResumoDosAlertas = {
    leiloesProximos: await registrarLeiloesProximos(ambiente.DB, janela),
    mudancasNosFavoritos: 0,
    mensagens: { imediato: 0, diario: 0, semanal: 0 },
    falhas: 0,
  }
  for (const grupo of gruposDaJanela(janela)) {
    await processarGrupo(ambiente, grupo, janela, resumo)
  }
  return resumo
}

/**
 * Na hora do envio de um alerta ou resumo: o e-mail atual do usuário, se a conta existe, não está
 * marcada para exclusão e os alertas por e-mail continuam ligados (a pessoa pode ter se descadastrado
 * depois de a mensagem entrar na fila). `null` = não enviar. `conta_apagada` só sai se a conta já não
 * existe (entrar de novo cancela a exclusão). Outros modelos passam direto.
 */
export async function destinoAtualDoAlerta(
  d1: D1Database,
  mensagem: MensagemSaida,
): Promise<string | null> {
  if (mensagem.modelo === 'conta_apagada') {
    // Só depois de a conta sumir de fato (a manutenção enfileira antes de apagar; ./conta.ts).
    const usuarioId = mensagem.dados.destinoId
    if (typeof usuarioId !== 'string') return null
    return (await doUsuario(d1, usuarioId).eu()) ? null : mensagem.destino
  }
  if (!ehModeloDeAlerta(mensagem.modelo)) return mensagem.destino
  const usuarioId = mensagem.dados.destinoId
  if (mensagem.dados.destinoTipo !== 'usuario' || typeof usuarioId !== 'string') return null
  const email = await emailParaAlerta(d1, usuarioId)
  if (!email) return null
  const { emailLigado } = await preferenciasDoUsuario(d1, usuarioId)
  return emailLigado ? email : null
}
