// Fila `analise` e lotes da Batch API (analise.md §3, B5).
//
// Fila `analise` ({ imovelId, documentoIds, modo }):
//   1. extrai o texto dos documentos pendentes (textos.ts);
//   2. cria a análise `pendente` (uma por conjunto de documentos e versão de prompt);
//   3. modo `lote`: põe no lote `extracao` montando; modo `imediato`: analisa na hora (Sonnet).
// Rotina de 30 min: manda cada lote montando (com itens) ou enviado para a fila `lote_analise`.
// Fila `lote_analise` ({ loteId }):
//   - montando → monta os pedidos (texto do R2) e envia à Batch API;
//   - enviado → consulta; terminou → processa cada resultado:
//       extracao: conferência + Jev + Sonnet → grava os campos (em_lote), abre revisões e põe no lote
//                 `riscos`;
//       riscos:   riscos e resumo → análise `concluida`, enfileira `enriquecer` e `compatibilidade`.
// Custos de toda chamada vão para `custo_ia` (e para `analise.custo_usd`); passou do limite do dia →
// `alertarEquipe('custo_ia')`.
import type Anthropic from '@anthropic-ai/sdk'
import { alertarEquipe } from '../../../shared/alertas-equipe'
import {
  analiseSemCampos,
  concluirAnalise,
  concluirExtracao,
  Custos,
  VERSAO_PROMPT,
  analisarImediato,
  type ConfiguracaoDaAnalise,
  type DocumentoComAvisos,
} from '../../../shared/analise/analisar'
import { pedidoDeExtracao } from '../../../shared/analise/extracao'
import { clientesDaIa, custoDaResposta, type ClientesDaIa } from '../../../shared/analise/ia'
import type { BlocoDaResposta } from '../../../shared/analise/parser'
import { pedidoDeRiscos } from '../../../shared/analise/riscos'
import { TranscritorClaude } from '../../../shared/analise/transcritor'
import type { CamposAnalise, EtapaDoLote } from '../../../shared/contratos/analise'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import type { MensagensDasFilas } from '../../../shared/contratos/filas'
import { DESLOCAMENTO_DE_SAO_PAULO_MS } from '../../../shared/contratos/tempo'
import {
  adicionarAoLote,
  analiseExistente,
  analisesDoCatalogo,
  concluirLote,
  contextoDoImovel,
  criarAnalise,
  custoIaDoDia,
  gravarResultadoDaAnalise,
  loteMontando,
  lotePorId,
  lotesPendentes,
  marcarAnaliseFalhou,
  marcarLoteEnviado,
  registrarCustoIa,
  type CustoDeChamada,
  type LinhaAnalise,
} from '../../../shared/db/analises'
import { documentosPorIds } from '../../../shared/db/documentos'
import { carregarPremissas } from '../../../shared/db/premissas'
import { abrirRevisoes } from '../../../shared/db/revisoes'
import { flagLigada } from '../../../shared/flags'
import { documentosParaAnalise, fallbackDoWorkersAi, transcricaoLigada } from './textos'

export type Log = (evento: string, dados?: Record<string, unknown>) => void

export interface DependenciasDaAnalise {
  /** `fetch` das chamadas de IA (nos testes, o do simulador em memória). */
  fetchDaIa?: typeof fetch
  agora?: () => Date
  log?: Log
}

const logPadrao: Log = (evento, dados) =>
  console.log(JSON.stringify({ modulo: 'analise', evento, ...dados }))

interface Preparo {
  ia: ClientesDaIa
  config: ConfiguracaoDaAnalise
  agora: () => Date
  log: Log
}

async function preparar(
  ambiente: AmbienteDoMotor,
  dependencias: DependenciasDaAnalise,
): Promise<Preparo> {
  const log = dependencias.log ?? logPadrao
  const ia = clientesDaIa(ambiente, dependencias.fetchDaIa)
  const premissas = await carregarPremissas(ambiente.DB)
  return {
    ia,
    agora: dependencias.agora ?? (() => new Date()),
    log,
    config: {
      ia,
      jevLigado: await flagLigada(ambiente.DB, 'jev_verificador'),
      limiarJev: premissas.numeros.limiar_jev,
      log,
    },
  }
}

// Custo --------------------------------------------------------------------------------------------

const diaEmSaoPaulo = (agora: Date) =>
  new Date(agora.getTime() - DESLOCAMENTO_DE_SAO_PAULO_MS).toISOString().slice(0, 10)

/** Grava o custo das chamadas e alerta a equipe quando o dia passa do limite (só na virada). */
export async function registrarCustos(
  ambiente: AmbienteDoMotor,
  chamadas: CustoDeChamada[],
  agora: Date,
): Promise<void> {
  if (chamadas.length === 0) return
  const dia = diaEmSaoPaulo(agora)
  const antes = await custoIaDoDia(ambiente.DB, dia)
  // `registrarCustoIa` grava em blocos (limite de 100 variáveis do D1, pedido #60).
  await registrarCustoIa(
    ambiente.DB,
    chamadas.map((chamada) => ({ ...chamada, em: chamada.em ?? agora.toISOString() })),
  )
  const depois = antes + chamadas.reduce((soma, c) => soma + c.custoUsd, 0)
  const limite = (await carregarPremissas(ambiente.DB)).numeros.custo_ia_alerta_usd_dia
  if (limite > 0 && antes <= limite && depois > limite) {
    await alertarEquipe(
      'custo_ia',
      { dia, custoUsd: depois.toFixed(2), limiteUsd: limite.toFixed(2) },
      ambiente,
    )
  }
}

// Fila `analise` -------------------------------------------------------------------------------------

export async function consumirAnalise(
  mensagem: MensagensDasFilas['analise'],
  ambiente: AmbienteDoMotor,
  dependencias: DependenciasDaAnalise = {},
): Promise<string | null> {
  const { imovelId, documentoIds, modo } = mensagem
  if (!imovelId) {
    // Upload (F8): chega na fatia 4, com o dono vindo da linha do documento.
    throw new Error('análise de upload (F8) ainda não implementada: chega na fatia 4')
  }
  const preparo = await preparar(ambiente, dependencias)
  const existente = await analiseExistente(ambiente.DB, imovelId, documentoIds, VERSAO_PROMPT)
  if (existente) {
    // Reentrega depois de criar a análise e antes de pô-la no lote (o consumidor caiu no meio):
    // sem isto ela ficaria `pendente` para sempre. Pôr no lote é idempotente.
    if (existente.status === 'pendente' && modo === 'lote') {
      await adicionarNoLote(ambiente, 'extracao', existente.id)
      preparo.log('analise_retomada_no_lote', { imovelId, analiseId: existente.id })
      return existente.id
    }
    preparo.log('analise_repetida', { imovelId, analiseId: existente.id })
    return existente.id
  }

  const linhas = await documentosPorIds(ambiente.DB, null, documentoIds)
  if (linhas.length !== documentoIds.length) {
    throw new Error('documento da análise não encontrado no catálogo')
  }
  const custosDoTexto: CustoDeChamada[] = []
  const transcritor = (await transcricaoLigada(ambiente.DB))
    ? new TranscritorClaude(preparo.ia.anthropic, (custo) =>
        custosDoTexto.push({ ...custo, imovelId }),
      )
    : undefined
  const documentos = await documentosParaAnalise(
    ambiente,
    null,
    linhas,
    { transcritor, fallback: fallbackDoWorkersAi(ambiente) },
    preparo.log,
  )

  const id = await criarAnalise(ambiente.DB, null, {
    imovelId,
    documentoIds,
    versaoPrompt: VERSAO_PROMPT,
  })
  await registrarCustos(
    ambiente,
    custosDoTexto.map((c) => ({ ...c, analiseId: id })),
    preparo.agora(),
  )
  if (documentos.length === 0) {
    await marcarAnaliseFalhou(ambiente.DB, null, id, 'nenhum documento com texto')
    return id
  }

  if (modo === 'lote') {
    await adicionarNoLote(ambiente, 'extracao', id)
    preparo.log('analise_no_lote', { imovelId, analiseId: id })
    return id
  }

  const contexto = await contextoDoImovel(ambiente.DB, imovelId)
  const criadaEm = preparo.agora().toISOString()
  try {
    const resultado = await analisarImediato(
      { imovelId, documentos, contexto, modo },
      preparo.config,
      { id, criadaEm },
    )
    await registrarCustos(ambiente, resultado.custos, preparo.agora())
    await finalizar(ambiente, resultado.analise, resultado.revisoes)
  } catch (erro) {
    await marcarAnaliseFalhou(ambiente.DB, null, id, mensagemDoErro(erro))
    throw erro
  }
  return id
}

async function adicionarNoLote(ambiente: AmbienteDoMotor, etapa: EtapaDoLote, id: string) {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const lote = await loteMontando(ambiente.DB, etapa)
    if (await adicionarAoLote(ambiente.DB, lote.id, [id])) return
  }
  throw new Error('não consegui pôr a análise num lote montando')
}

/** Grava a análise concluída, abre as revisões e avisa as filas seguintes. */
async function finalizar(
  ambiente: AmbienteDoMotor,
  analise: Parameters<typeof gravarResultadoDaAnalise>[2],
  revisoes: Parameters<typeof abrirRevisoes>[2],
) {
  await gravarResultadoDaAnalise(ambiente.DB, null, analise)
  await abrirRevisoes(ambiente.DB, analise.id, revisoes)
  if (analise.imovelId) {
    await ambiente.FILA_ENRIQUECER.send({ imovelId: analise.imovelId })
    await ambiente.FILA_COMPATIBILIDADE.send({ imovelId: analise.imovelId })
  }
}

const mensagemDoErro = (erro: unknown) =>
  (erro instanceof Error ? erro.message : String(erro)).slice(0, 500)

// Rotina e fila `lote_analise` -----------------------------------------------------------------------

/** Rotina de 30 min: cada lote a enviar ou a coletar vira uma mensagem de `lote_analise`. */
export async function rotinaDosLotes(ambiente: AmbienteDoMotor): Promise<number> {
  const lotes = await lotesPendentes(ambiente.DB)
  if (lotes.length > 0) {
    await ambiente.FILA_LOTE_ANALISE.sendBatch(lotes.map((lote) => ({ body: { loteId: lote.id } })))
  }
  return lotes.length
}

/** Documentos e contexto de uma análise do lote. */
async function insumos(
  ambiente: AmbienteDoMotor,
  linha: LinhaAnalise,
): Promise<{ documentos: DocumentoComAvisos[]; contexto: Awaited<ReturnType<typeof contextoDoImovel>> }> {
  const documentos = await documentosParaAnalise(
    ambiente,
    null,
    await documentosPorIds(ambiente.DB, null, linha.documentoIds),
    {},
  )
  return { documentos, contexto: await contextoDoImovel(ambiente.DB, linha.imovelId) }
}

function pedidoDaEtapa(
  etapa: EtapaDoLote,
  documentos: DocumentoComAvisos[],
  contexto: Awaited<ReturnType<typeof contextoDoImovel>>,
  campos: CamposAnalise | null,
) {
  return etapa === 'extracao'
    ? pedidoDeExtracao(documentos, contexto)
    : pedidoDeRiscos(documentos, contexto, campos!)
}

export async function consumirLote(
  mensagem: MensagensDasFilas['lote_analise'],
  ambiente: AmbienteDoMotor,
  dependencias: DependenciasDaAnalise = {},
): Promise<void> {
  const lote = await lotePorId(ambiente.DB, mensagem.loteId)
  if (!lote || lote.status === 'concluido' || lote.status === 'falhou') return
  const preparo = await preparar(ambiente, dependencias)
  const etapa = lote.etapa as EtapaDoLote

  if (lote.status === 'montando') {
    const linhas = (await analisesDoCatalogo(ambiente.DB, lote.itens)).filter(
      (linha) => linha.loteId === lote.id && linha.status === 'em_lote',
    )
    if (linhas.length === 0) return
    const requests: Anthropic.Messages.BatchCreateParams.Request[] = []
    for (const linha of linhas) {
      const { documentos, contexto } = await insumos(ambiente, linha)
      if (documentos.length === 0) {
        await marcarAnaliseFalhou(ambiente.DB, null, linha.id, 'texto dos documentos indisponível')
        continue
      }
      const { params } = pedidoDaEtapa(etapa, documentos, contexto, linha.campos)
      requests.push({ custom_id: linha.id, params })
    }
    if (requests.length === 0) {
      await concluirLote(ambiente.DB, lote.id, { status: 'falhou', custoUsd: 0, erro: 'sem pedidos' }, preparo.agora())
      return
    }
    const criado = await preparo.ia.anthropic.messages.batches.create({ requests })
    if (!(await marcarLoteEnviado(ambiente.DB, lote.id, criado.id, preparo.agora()))) {
      // Outro consumidor enviou antes (não deveria, com max_concurrency 1): cancela o repetido.
      await preparo.ia.anthropic.messages.batches.cancel(criado.id)
    }
    preparo.log('lote_enviado', { loteId: lote.id, etapa, pedidos: requests.length })
    return
  }

  // Enviado: consulta e, se terminou, processa.
  const consultado = await preparo.ia.anthropic.messages.batches.retrieve(lote.batchIdAnthropic!)
  if (consultado.processing_status !== 'ended') return
  let custoDoLote = 0
  const pendentes = new Map(
    (await analisesDoCatalogo(ambiente.DB, lote.itens))
      .filter((linha) => linha.loteId === lote.id && linha.status === 'em_lote')
      .map((linha) => [linha.id, linha]),
  )
  for await (const item of await preparo.ia.anthropic.messages.batches.results(consultado.id)) {
    const linha = pendentes.get(item.custom_id)
    if (!linha) continue // já processada numa tentativa anterior
    if (item.result.type !== 'succeeded') {
      await marcarAnaliseFalhou(ambiente.DB, null, linha.id, `lote: ${item.result.type}`)
      continue
    }
    const custos = new Custos(linha.id, linha.imovelId)
    const mensagemDoLote = item.result.message
    custos.registrar(
      custoDaResposta(mensagemDoLote.model, mensagemDoLote.usage, etapa === 'extracao' ? 'extracao' : 'riscos', {
        lote: true,
      }),
    )
    try {
      await processarResultado(ambiente, preparo, etapa, linha, mensagemDoLote, custos)
    } catch (erro) {
      preparo.log('item_do_lote_falhou', { analiseId: linha.id, erro: mensagemDoErro(erro) })
      await marcarAnaliseFalhou(ambiente.DB, null, linha.id, mensagemDoErro(erro))
    }
    await registrarCustos(ambiente, custos.chamadas, preparo.agora())
    custoDoLote += custos.totalUsd
  }
  await concluirLote(ambiente.DB, lote.id, { status: 'concluido', custoUsd: (lote.custoUsd ?? 0) + custoDoLote }, preparo.agora())
  preparo.log('lote_concluido', { loteId: lote.id, etapa, custoUsd: custoDoLote })
}

async function processarResultado(
  ambiente: AmbienteDoMotor,
  preparo: Preparo,
  etapa: EtapaDoLote,
  linha: LinhaAnalise,
  mensagem: Anthropic.Message,
  custos: Custos,
): Promise<void> {
  const { documentos, contexto } = await insumos(ambiente, linha)
  const resposta = mensagem as unknown as { content: BlocoDaResposta[]; stop_reason: string | null }
  const base = {
    id: linha.id,
    imovelId: linha.imovelId,
    documentoIds: linha.documentoIds,
    criadaEm: linha.criadaEm,
  }
  if (etapa === 'extracao') {
    const { campos, revisoes } = await concluirExtracao(
      resposta,
      documentos,
      contexto,
      preparo.config,
      custos,
    )
    await gravarResultadoDaAnalise(ambiente.DB, null, {
      ...analiseSemCampos(base, 'em_lote'),
      campos,
      custoUsd: (linha.custoUsd ?? 0) + custos.totalUsd,
      modelos: [...new Set([...(linha.modelos ?? []), ...custos.modelos])],
    })
    await abrirRevisoes(ambiente.DB, linha.id, revisoes)
    await adicionarNoLote(ambiente, 'riscos', linha.id)
    return
  }
  // Riscos: os campos vêm da linha (com as correções do especialista que já tenham chegado).
  const campos = linha.campos!
  const { riscos, resumo, paginasSemTexto } = await concluirAnalise(
    resposta,
    documentos,
    contexto,
    campos,
    preparo.config,
    custos,
  )
  await finalizar(
    ambiente,
    {
      ...analiseSemCampos(base, 'concluida'),
      campos,
      riscos,
      resumo,
      ...(paginasSemTexto.length > 0 ? { paginasSemTexto } : {}),
      custoUsd: (linha.custoUsd ?? 0) + custos.totalUsd,
      modelos: [...new Set([...(linha.modelos ?? []), ...custos.modelos])],
    },
    [],
  )
}

