// Núcleo da análise (analise.md §1): extração → conferência → Jev/Sonnet → riscos e resumo. Sem
// banco: recebe os documentos já mascarados e devolve a `Analise` do contrato, os pedidos de revisão
// e o custo de cada chamada. O motor (lotes, fila `analise`) e, na fatia 4, o upload (F8) usam isto.
//
// - Modo `lote`: as etapas `extracao` e `riscos` vão pela Batch API; o motor chama
//   `concluirExtracao` e `concluirAnalise` com a resposta de cada etapa.
// - Modo `imediato`: `analisarImediato` faz tudo em chamadas diretas, com o Sonnet (analise.md §3).
import type Anthropic from '@anthropic-ai/sdk'
import {
  camposVazios,
  type Analise,
  type CamposAnalise,
  type PaginasSemTexto,
} from '../contratos/analise'
import type { ImovelBruto } from '../contratos/dominio'
import type { EntradaAnalise, Extrator } from '../contratos/portas'
import { novoId } from '../contratos/ids'
import type { CustoDeChamada } from '../db/analises'
import type { PedidoDeRevisao } from '../db/revisoes'
import { verificarCampos, pedidoDeExtracao, type ContextoDaVerificacao } from './extracao'
import { custoDaResposta, MODELOS_DE_IA, type ClientesDaIa } from './ia'
import { VerificadorJev } from './jev'
import { linhasComCitacoes, type BlocoDaResposta } from './parser'
import type { DocumentoDaAnalise } from './pedidos'
import { VERSAO_EXTRACAO } from './prompts/extracao.v1'
import { VERSAO_RISCOS } from './prompts/riscos.v1'
import { concluirRiscos, pedidoDeRiscos } from './riscos'
import { caracteresUteis, MINIMO_DE_CARACTERES } from './texto'

/** Versão dos prompts gravada em `analise.versao_prompt` (mudou → o painel permite reprocessar). */
export const VERSAO_PROMPT = `${VERSAO_EXTRACAO}+${VERSAO_RISCOS}`

export interface ConfiguracaoDaAnalise {
  ia: ClientesDaIa
  /** Flag `jev_verificador` (D39). */
  jevLigado: boolean
  /** Premissa `limiar_jev`. */
  limiarJev: number
  log?: (evento: string, dados?: Record<string, unknown>) => void
}

/** Documento com as páginas que eram imagem e ficaram sem texto (flag `transcricao_llm`, #52). */
export interface DocumentoComAvisos extends DocumentoDaAnalise {
  paginasSemTexto?: number[]
}

/**
 * Páginas escaneadas sem transcrição de um texto guardado: pouco texto e fora de `escaneadas` (as
 * que vieram da transcrição).
 */
export function paginasSemTextoDoGuardado(texto: {
  paginas: string[]
  escaneadas: number[]
}): number[] {
  return texto.paginas
    .map((pagina, i) => ({ numero: i + 1, pagina }))
    .filter(
      ({ numero, pagina }) =>
        caracteresUteis(pagina) < MINIMO_DE_CARACTERES && !texto.escaneadas.includes(numero),
    )
    .map(({ numero }) => numero)
}

/** Custos de uma análise, acumulados ao longo das etapas. */
export class Custos {
  readonly chamadas: CustoDeChamada[] = []
  readonly modelos = new Set<string>()
  constructor(
    private readonly analiseId: string | null,
    private readonly imovelId: string | null,
  ) {}

  registrar = (custo: CustoDeChamada) => {
    this.chamadas.push({ ...custo, analiseId: this.analiseId, imovelId: this.imovelId })
    this.modelos.add(custo.modelo)
  }

  get totalUsd(): number {
    return this.chamadas.reduce((soma, c) => soma + c.custoUsd, 0)
  }
}

function contextoDaVerificacao(
  config: ConfiguracaoDaAnalise,
  documentos: DocumentoDaAnalise[],
  contexto: Partial<ImovelBruto>,
  custos: Custos,
): ContextoDaVerificacao {
  return {
    anthropic: config.ia.anthropic,
    jev: config.jevLigado ? new VerificadorJev(config.ia.openrouter, custos.registrar) : null,
    limiarJev: config.limiarJev,
    documentos,
    contexto,
    aoCustar: custos.registrar,
    log: config.log,
  }
}

/** Etapa 1 concluída (resposta da extração, do lote ou direta): campos verificados e revisões. */
export async function concluirExtracao(
  resposta: { content: BlocoDaResposta[]; stop_reason?: string | null },
  documentos: DocumentoDaAnalise[],
  contexto: Partial<ImovelBruto>,
  config: ConfiguracaoDaAnalise,
  custos: Custos,
  origem: 'haiku' | 'sonnet' = 'haiku',
): Promise<{ campos: CamposAnalise; revisoes: PedidoDeRevisao[] }> {
  if (resposta.stop_reason === 'refusal') throw new Error('extração recusada pelo modelo')
  const { mapa } = pedidoDeExtracao(documentos, contexto)
  const linhas = linhasComCitacoes(resposta.content, mapa)
  return verificarCampos(
    linhas,
    contextoDaVerificacao(config, documentos, contexto, custos),
    origem,
  )
}

/** Páginas sem texto de cada documento, para `Analise.paginasSemTexto` (pedido #55). */
export function paginasSemTextoDaAnalise(documentos: DocumentoComAvisos[]): PaginasSemTexto[] {
  return documentos
    .filter((doc) => (doc.paginasSemTexto?.length ?? 0) > 0)
    .map((doc) => ({ documentoId: doc.id, tipo: doc.tipo, paginas: doc.paginasSemTexto! }))
}

/**
 * Etapa 2 concluída (resposta dos riscos): riscos, resumo filtrado e as páginas sem texto, que vão
 * num campo próprio da análise (a ficha avisa à parte; o resumo não leva o aviso).
 */
export async function concluirAnalise(
  resposta: { content: BlocoDaResposta[]; stop_reason?: string | null },
  documentos: DocumentoComAvisos[],
  contexto: Partial<ImovelBruto>,
  campos: CamposAnalise,
  config: ConfiguracaoDaAnalise,
  custos: Custos,
): Promise<{ riscos: Analise['riscos']; resumo: string; paginasSemTexto: PaginasSemTexto[] }> {
  if (resposta.stop_reason === 'refusal') throw new Error('riscos recusados pelo modelo')
  const { mapa } = pedidoDeRiscos(documentos, contexto, campos)
  const { riscos, resumo } = await concluirRiscos(resposta.content, mapa, campos, {
    anthropic: config.ia.anthropic,
    documentos,
    contexto,
    aoCustar: custos.registrar,
    log: config.log,
  })
  return { riscos, resumo, paginasSemTexto: paginasSemTextoDaAnalise(documentos) }
}

async function chamar(
  anthropic: Anthropic,
  params: Anthropic.MessageCreateParamsNonStreaming,
  custos: Custos,
  operacao: 'extracao' | 'riscos',
): Promise<Anthropic.Message> {
  const resposta = await anthropic.messages.create(params)
  custos.registrar(custoDaResposta(params.model, resposta.usage, operacao))
  return resposta
}

export interface ResultadoDaAnalise {
  analise: Analise
  revisoes: PedidoDeRevisao[]
  custos: CustoDeChamada[]
}

/** Modo imediato (F8 e reprocessamento): tudo em chamadas diretas, extração com o Sonnet. */
export async function analisarImediato(
  entrada: Omit<EntradaAnalise, 'documentos'> & { documentos: DocumentoComAvisos[] },
  config: ConfiguracaoDaAnalise,
  meta: { id?: string; criadaEm?: string } = {},
): Promise<ResultadoDaAnalise> {
  const id = meta.id ?? novoId('ana')
  const custos = new Custos(id, entrada.imovelId)
  const extracao = pedidoDeExtracao(entrada.documentos, entrada.contexto, MODELOS_DE_IA.sonnet)
  const respostaExtracao = await chamar(config.ia.anthropic, extracao.params, custos, 'extracao')
  const { campos, revisoes } = await concluirExtracao(
    respostaExtracao as { content: BlocoDaResposta[]; stop_reason: string | null },
    entrada.documentos,
    entrada.contexto,
    config,
    custos,
    'sonnet',
  )
  const pedido = pedidoDeRiscos(entrada.documentos, entrada.contexto, campos)
  const respostaRiscos = await chamar(config.ia.anthropic, pedido.params, custos, 'riscos')
  const { riscos, resumo, paginasSemTexto } = await concluirAnalise(
    respostaRiscos as { content: BlocoDaResposta[]; stop_reason: string | null },
    entrada.documentos,
    entrada.contexto,
    campos,
    config,
    custos,
  )
  return {
    analise: {
      id,
      imovelId: entrada.imovelId,
      documentoIds: entrada.documentos.map((doc) => doc.id),
      campos,
      riscos,
      resumo,
      versaoPrompt: VERSAO_PROMPT,
      modelos: [...custos.modelos],
      custoUsd: custos.totalUsd,
      status: 'concluida',
      criadaEm: meta.criadaEm ?? new Date().toISOString(),
      ...(paginasSemTexto.length > 0 ? { paginasSemTexto } : {}),
    },
    revisoes,
    custos: custos.chamadas,
  }
}

/** A porta `Extrator` (contratos.md §3) no modo imediato. */
export class ExtratorClaude implements Extrator {
  constructor(private readonly config: ConfiguracaoDaAnalise) {}

  async analisar(entrada: EntradaAnalise): Promise<Analise> {
    return (await analisarImediato(entrada, this.config)).analise
  }
}

/** Análise vazia (status `falhou` ou em andamento), para gravar o estado sem campos. */
export function analiseSemCampos(
  base: Pick<Analise, 'id' | 'imovelId' | 'documentoIds' | 'criadaEm'>,
  status: Analise['status'],
): Analise {
  return {
    ...base,
    campos: camposVazios(),
    riscos: [],
    resumo: '',
    versaoPrompt: VERSAO_PROMPT,
    modelos: [],
    custoUsd: 0,
    status,
  }
}
